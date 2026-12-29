import crypto from 'crypto';
import { Request, Response, Router } from 'express';
import { validateSearchRequest } from '@hotel-rate/shared';
import { TemporalClientService } from '../temporal/client';

export function createSearchRouter(temporalService: TemporalClientService): Router {
  const router = Router();

  router.post('/api/search-hotels', async (req: Request, res: Response): Promise<void> => {
    const validation = validateSearchRequest(req.body);
    if (!validation.valid || !validation.sanitized) {
      res.status(400).json({
        status: 'error',
        error: 'Validation failed',
        details: validation.errors,
      });
      return;
    }

    const { city, checkIn, checkOut, simulationMode } = validation.sanitized;
    const workflowId =
      validation.sanitized.workflowId ??
      `hotel-search-${city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomUUID().slice(0, 8)}`;

    const requestOrigin =
      process.env.VERCEL && req.headers.host
        ? `${String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim()}://${req.headers.host}`
        : undefined;
    const supplierBaseUrl =
      process.env.SUPPLIER_BASE_URL ||
      requestOrigin ||
      `http://localhost:${process.env.API_PORT || process.env.PORT || 4000}`;
    const envTimeout = Number(process.env.SUPPLIER_TIMEOUT_MS);
    const defaultTimeoutMs = Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : 5000;

    const supplierTimeoutMs =
      typeof req.body.supplierTimeoutMs === 'number' &&
      Number.isFinite(req.body.supplierTimeoutMs) &&
      req.body.supplierTimeoutMs >= 100
        ? req.body.supplierTimeoutMs
        : defaultTimeoutMs;

    try {
      const result = await temporalService.executeHotelSearch({
        workflowId,
        city,
        checkIn,
        checkOut,
        simulationMode,
        supplierAOverride: req.body.supplierAOverride,
        supplierBOverride: req.body.supplierBOverride,
        supplierTimeoutMs,
        supplierBaseUrl,
      });

      if (result.status === 'cancelled') {
        res.status(499).json(result);
        return;
      }

      if (result.status === 'error') {
        res.status(502).json(result);
        return;
      }

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isTemporalUnavailable =
        /failed to connect|unavailable|econnrefused|deadline exceeded/i.test(message);

      if (isTemporalUnavailable) {
        res.status(503).json({
          status: 'error',
          workflowId,
          error: 'Temporal server is unavailable',
          message:
            'Could not connect to Temporal. Start Temporal (`docker compose up -d` or `temporal server start-dev`) and run `npm run dev:worker`.',
          details: message,
        });
        return;
      }

      res.status(500).json({
        status: 'error',
        workflowId,
        error: 'Hotel search failed',
        message,
      });
    }
  });

  router.post(
    '/api/search-hotels/:workflowId/cancel',
    async (req: Request, res: Response): Promise<void> => {
      const workflowId = String(req.params.workflowId || '').trim();
      if (!workflowId) {
        res.status(400).json({ error: 'workflowId parameter is required.' });
        return;
      }

      try {
        const result = await temporalService.cancelHotelSearch(workflowId);
        const statusCode = result.status === 'not_found' ? 404 : 200;
        res.status(statusCode).json({ workflowId, ...result });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({
          workflowId,
          cancelled: false,
          error: 'Failed to cancel workflow',
          message,
        });
      }
    }
  );

  router.get(
    '/api/search-hotels/:workflowId/status',
    async (req: Request, res: Response): Promise<void> => {
      const workflowId = String(req.params.workflowId || '').trim();
      if (!workflowId) {
        res.status(400).json({ error: 'workflowId parameter is required.' });
        return;
      }

      try {
        const status = await temporalService.getHotelSearchStatus(workflowId);
        res.json(status);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const isNotFound = /not found/i.test(message);
        res.status(isNotFound ? 404 : 500).json({
          workflowId,
          error: isNotFound ? 'Workflow not found' : 'Failed to fetch workflow status',
          message,
        });
      }
    }
  );

  return router;
}
