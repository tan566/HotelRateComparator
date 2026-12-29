import cors from 'cors';
import express, { Express, Request, Response } from 'express';
import { createSearchRouter } from './routes/search';
import { createSupplierRouter } from './suppliers/router';
import {
  createTemporalClientService,
  TemporalClientService,
} from './temporal/client';
import { createDirectSearchService } from './temporal/directService';

export interface CreateAppOptions {
  temporalService?: TemporalClientService;
  corsOrigin?: string;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const executionMode = (process.env.EXECUTION_MODE || 'temporal').trim().toLowerCase();
  const temporalService =
    options.temporalService ??
    (executionMode === 'direct' ? createDirectSearchService() : createTemporalClientService());
  const corsOrigin = options.corsOrigin ?? process.env.CORS_ORIGIN ?? '*';

  app.use(
    cors({
      origin: corsOrigin === '*' ? true : corsOrigin.split(',').map((s) => s.trim()),
      credentials: false,
    })
  );
  app.use(express.json());

  app.get('/health', async (_req: Request, res: Response) => {
    const temporal = await temporalService.checkHealth();
    res.json({
      status: 'ok',
      service: 'hotel-rate-comparator-api',
      executionMode,
      temporal,
      timestamp: new Date().toISOString(),
    });
  });

  app.use(createSupplierRouter());
  app.use(createSearchRouter(temporalService));

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
