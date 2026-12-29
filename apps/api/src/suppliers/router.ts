import { Request, Response, Router } from 'express';
import {
  SimulationMode,
  SupplierId,
  SupplierSimulationConfig,
  VALID_SIMULATION_MODES,
} from '@hotel-rate/shared';
import { getBaseHotelsForCity } from './data';
import {
  abortableDelay,
  applyPricing,
  resetSimulationCounters,
  resolveSimulationConfig,
  shouldFailTransiently,
} from './simulator';

function parseOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function parseOptionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lowered = value.toLowerCase();
    if (lowered === 'true' || lowered === '1') return true;
    if (lowered === 'false' || lowered === '0') return false;
  }
  return undefined;
}

function createSupplierHandler(supplier: SupplierId) {
  return async (req: Request, res: Response): Promise<void> => {
    const source = req.method === 'POST' ? { ...req.query, ...req.body } : req.query;

    const city = typeof source.city === 'string' && source.city.trim() ? source.city.trim() : 'Mumbai';
    const checkIn =
      typeof source.checkIn === 'string' && source.checkIn.trim()
        ? source.checkIn.trim()
        : new Date().toISOString().slice(0, 10);
    const checkOut =
      typeof source.checkOut === 'string' && source.checkOut.trim()
        ? source.checkOut.trim()
        : new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

    const rawMode = typeof source.simulationMode === 'string' ? source.simulationMode : 'normal';
    const simulationMode: SimulationMode = VALID_SIMULATION_MODES.has(rawMode as SimulationMode)
      ? (rawMode as SimulationMode)
      : 'normal';

    const simulationKey =
      typeof source.simulationKey === 'string' && source.simulationKey.trim()
        ? source.simulationKey.trim()
        : `${supplier}:${simulationMode}:${city.toLowerCase()}:${checkIn}:${checkOut}`;

    const override: SupplierSimulationConfig = {};
    if (source.override && typeof source.override === 'object') {
      Object.assign(override, source.override);
    }

    const delayMs = parseOptionalNumber(source.delayMs);
    if (delayMs !== undefined) override.delayMs = Math.max(0, Math.min(delayMs, 60_000));

    const shouldTimeout = parseOptionalBoolean(source.shouldTimeout);
    if (shouldTimeout !== undefined) override.shouldTimeout = shouldTimeout;

    const empty = parseOptionalBoolean(source.empty);
    if (empty !== undefined) override.empty = empty;

    const alwaysFail = parseOptionalBoolean(source.alwaysFail);
    if (alwaysFail !== undefined) override.alwaysFail = alwaysFail;

    const failCount = parseOptionalNumber(source.failCount);
    if (failCount !== undefined) override.failCount = Math.max(0, Math.floor(failCount));

    const flatPrice = parseOptionalNumber(source.flatPrice);
    if (flatPrice !== undefined) override.flatPrice = flatPrice;

    const priceMultiplier = parseOptionalNumber(source.priceMultiplier);
    if (priceMultiplier !== undefined) override.priceMultiplier = priceMultiplier;

    const priceOffset = parseOptionalNumber(source.priceOffset);
    if (priceOffset !== undefined) override.priceOffset = priceOffset;

    const errorStatus = parseOptionalNumber(source.errorStatus);
    if (errorStatus !== undefined) override.errorStatus = errorStatus;

    if (typeof source.errorMessage === 'string' && source.errorMessage.trim()) {
      override.errorMessage = source.errorMessage.trim();
    }

    const config = resolveSimulationConfig(supplier, simulationMode, override);

    // Abort-aware delay handling so cancelled Temporal activities immediately free resources.
    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    if (config.shouldTimeout) {
      const completed = await abortableDelay(30_000, abortController.signal);
      if (!completed || res.writableEnded) return;
      res.status(504).json({
        supplier,
        error: `${supplier} timed out while fetching rates`,
      });
      return;
    }

    if (config.delayMs && config.delayMs > 0) {
      const completed = await abortableDelay(config.delayMs, abortController.signal);
      if (!completed || res.writableEnded) return;
    }

    if (config.alwaysFail) {
      res.status(config.errorStatus ?? 500).json({
        supplier,
        error: config.errorMessage ?? `${supplier} encountered an internal error`,
      });
      return;
    }

    if (config.failCount && config.failCount > 0) {
      const counterKey = `${supplier}:${simulationKey}`;
      const { shouldFail, attemptNumber } = shouldFailTransiently(counterKey, config.failCount);
      if (shouldFail) {
        res.status(config.errorStatus ?? 503).json({
          supplier,
          attempt: attemptNumber,
          error:
            config.errorMessage ??
            `${supplier} transient failure (${attemptNumber}/${config.failCount})`,
        });
        return;
      }
    }

    if (config.empty) {
      res.json([]);
      return;
    }

    const baseHotels = getBaseHotelsForCity(city, checkIn, checkOut);
    const pricedHotels = applyPricing(baseHotels, supplier, simulationMode, config);

    res.json(pricedHotels);
  };
}

export function createSupplierRouter(): Router {
  const router = Router();

  router.get('/supplierA/hotels', createSupplierHandler('supplierA'));
  router.post('/supplierA/hotels', createSupplierHandler('supplierA'));
  router.get('/supplierB/hotels', createSupplierHandler('supplierB'));
  router.post('/supplierB/hotels', createSupplierHandler('supplierB'));

  router.post('/api/simulations/reset', (_req: Request, res: Response) => {
    resetSimulationCounters();
    res.json({ ok: true, message: 'Simulation counters reset.' });
  });

  return router;
}
