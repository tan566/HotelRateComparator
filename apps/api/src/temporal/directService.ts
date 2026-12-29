import {
  compareSupplierRates,
  HotelComparisonResult,
  HotelRate,
  SupplierId,
  SupplierStatus,
  WorkflowInput,
  WorkflowProgress,
} from '@hotel-rate/shared';
import { getBaseHotelsForCity } from '../suppliers/data';
import {
  abortableDelay,
  applyPricing,
  resolveSimulationConfig,
  shouldFailTransiently,
} from '../suppliers/simulator';
import { TemporalClientService } from './client';

const DEFAULT_SUPPLIER_TIMEOUT_MS = 5000;
const MAX_ATTEMPTS = 3;
const INITIAL_RETRY_MS = 200;
const BACKOFF_COEFFICIENT = 2;
const MAX_RETRY_MS = 1000;
const EXECUTION_TTL_MS = 60_000;

interface SupplierOutcome {
  supplier: SupplierId;
  hotels: HotelRate[] | null;
  status: SupplierStatus;
}

interface TrackedExecution {
  controller: AbortController;
  executionStatus: string;
  progress: WorkflowProgress;
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Cancelled'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Cancelled'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchSupplierInProcessAttempt(
  supplier: SupplierId,
  input: WorkflowInput,
  signal: AbortSignal,
  attempt: number
): Promise<HotelRate[]> {
  const simulationMode = input.simulationMode ?? 'normal';
  const override = supplier === 'supplierA' ? input.supplierAOverride : input.supplierBOverride;
  const config = resolveSimulationConfig(supplier, simulationMode, override);

  if (config.shouldTimeout) {
    const completed = await abortableDelay(30_000, signal);
    if (!completed) throw new Error(`${supplier} cancelled`);
    throw new Error(`${supplier} timed out while fetching rates`);
  }

  if (config.delayMs && config.delayMs > 0) {
    const completed = await abortableDelay(config.delayMs, signal);
    if (!completed) throw new Error(`${supplier} cancelled`);
  }

  if (config.alwaysFail) {
    const status = config.errorStatus ?? 500;
    const msg = config.errorMessage ?? `${supplier} encountered an internal error`;
    throw new Error(`${supplier} request failed on attempt ${attempt} (HTTP ${status}: ${msg})`);
  }

  if (config.failCount && config.failCount > 0) {
    const counterKey = `${supplier}:${input.workflowId}`;
    const { shouldFail, attemptNumber } = shouldFailTransiently(counterKey, config.failCount);
    if (shouldFail) {
      const status = config.errorStatus ?? 503;
      const msg =
        config.errorMessage ?? `${supplier} transient failure (${attemptNumber}/${config.failCount})`;
      throw new Error(`${supplier} request failed on attempt ${attempt} (HTTP ${status}: ${msg})`);
    }
  }

  if (config.empty) {
    return [];
  }

  const baseHotels = getBaseHotelsForCity(input.city, input.checkIn, input.checkOut);
  return applyPricing(baseHotels, supplier, simulationMode, config);
}

async function fetchSupplierHttpAttempt(
  supplier: SupplierId,
  baseUrl: string,
  input: WorkflowInput,
  signal: AbortSignal,
  attempt: number
): Promise<HotelRate[]> {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/${supplier}/hotels`;
  const override = supplier === 'supplierA' ? input.supplierAOverride : input.supplierBOverride;

  const body: Record<string, unknown> = {
    city: input.city,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    simulationMode: input.simulationMode ?? 'normal',
    simulationKey: input.workflowId,
  };
  if (override) {
    body.override = override;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { error?: string; message?: string };
      if (errBody?.error) detail = `${detail}: ${errBody.error}`;
      else if (errBody?.message) detail = `${detail}: ${errBody.message}`;
    } catch {
      // Response body wasn't JSON.
    }
    throw new Error(`${supplier} request failed on attempt ${attempt} (${detail})`);
  }

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data)) {
    throw new Error(`${supplier} returned an invalid response payload`);
  }

  return data.map((item: Partial<HotelRate>) => ({
    hotelId: String(item.hotelId ?? ''),
    name: String(item.name ?? ''),
    price: Number(item.price ?? 0),
  }));
}

async function fetchSupplierWithRetry(
  supplier: SupplierId,
  input: WorkflowInput,
  signal: AbortSignal
): Promise<{ hotels: HotelRate[]; latencyMs: number; attempts: number }> {
  const explicitBaseUrl = process.env.SUPPLIER_BASE_URL?.trim() || undefined;
  let delayMs = INITIAL_RETRY_MS;
  let lastError: Error = new Error(`${supplier} request failed`);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const attemptStartedAt = Date.now();
    try {
      const hotels = explicitBaseUrl
        ? await fetchSupplierHttpAttempt(supplier, explicitBaseUrl, input, signal, attempt)
        : await fetchSupplierInProcessAttempt(supplier, input, signal, attempt);

      return {
        hotels,
        latencyMs: Date.now() - attemptStartedAt,
        attempts: attempt,
      };
    } catch (err) {
      if (signal.aborted) {
        throw new Error(`${supplier} cancelled`);
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < MAX_ATTEMPTS) {
        await abortableSleep(delayMs, signal);
        delayMs = Math.min(delayMs * BACKOFF_COEFFICIENT, MAX_RETRY_MS);
      }
    }
  }

  throw lastError;
}

async function callSupplierWithDeadline(
  supplier: SupplierId,
  input: WorkflowInput,
  timeoutMs: number,
  parentSignal: AbortSignal,
  onStatusChange: (status: SupplierStatus) => void
): Promise<SupplierOutcome> {
  const startedAt = Date.now();
  onStatusChange({ supplier, state: 'running', count: 0 });

  const localController = new AbortController();
  let timedOut = false;

  const onParentAbort = () => localController.abort();
  if (parentSignal.aborted) {
    localController.abort();
  } else {
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    localController.abort();
  }, timeoutMs);

  try {
    const result = await fetchSupplierWithRetry(supplier, input, localController.signal);
    const status: SupplierStatus = {
      supplier,
      state: result.hotels.length === 0 ? 'empty' : 'succeeded',
      latencyMs: result.latencyMs,
      attempts: result.attempts,
      count: result.hotels.length,
    };
    onStatusChange(status);
    return { supplier, hotels: result.hotels, status };
  } catch (err) {
    if (timedOut) {
      const status: SupplierStatus = {
        supplier,
        state: 'timed_out',
        latencyMs: Date.now() - startedAt,
        count: 0,
        cancelledReason: `Exceeded ${timeoutMs}ms limit — slow request cancelled`,
      };
      onStatusChange(status);
      return { supplier, hotels: null, status };
    }

    if (parentSignal.aborted) {
      throw new Error('Cancelled');
    }

    const status: SupplierStatus = {
      supplier,
      state: 'failed',
      latencyMs: Date.now() - startedAt,
      count: 0,
      error: err instanceof Error ? err.message : String(err),
    };
    onStatusChange(status);
    return { supplier, hotels: null, status };
  } finally {
    clearTimeout(timer);
    parentSignal.removeEventListener('abort', onParentAbort);
  }
}

export function createDirectSearchService(): TemporalClientService {
  const executions = new Map<string, TrackedExecution>();

  function scheduleCleanup(workflowId: string): void {
    const timer = setTimeout(() => {
      executions.delete(workflowId);
    }, EXECUTION_TTL_MS);
    timer.unref?.();
  }

  return {
    async executeHotelSearch(input: WorkflowInput): Promise<HotelComparisonResult> {
      const startedAt = Date.now();
      const timeoutMs = input.supplierTimeoutMs ?? DEFAULT_SUPPLIER_TIMEOUT_MS;
      const simulationMode = input.simulationMode ?? 'normal';

      const controller = new AbortController();
      const progress: WorkflowProgress = {
        workflowId: input.workflowId,
        phase: 'fetching',
        startedAt,
        updatedAt: startedAt,
        supplierStatuses: {
          supplierA: { supplier: 'supplierA', state: 'pending', count: 0 },
          supplierB: { supplier: 'supplierB', state: 'pending', count: 0 },
        },
      };

      const tracked: TrackedExecution = {
        controller,
        executionStatus: 'RUNNING',
        progress,
      };
      executions.set(input.workflowId, tracked);

      const updateSupplierStatus = (status: SupplierStatus) => {
        progress.supplierStatuses[status.supplier] = status;
        progress.updatedAt = Date.now();
      };

      let outcomeA: SupplierOutcome;
      let outcomeB: SupplierOutcome;

      try {
        [outcomeA, outcomeB] = await Promise.all([
          callSupplierWithDeadline('supplierA', input, timeoutMs, controller.signal, updateSupplierStatus),
          callSupplierWithDeadline('supplierB', input, timeoutMs, controller.signal, updateSupplierStatus),
        ]);
      } catch (err) {
        if (controller.signal.aborted) {
          tracked.executionStatus = 'CANCELLED';
          progress.phase = 'cancelled';
          progress.message = 'Search was cancelled by user.';
          progress.updatedAt = Date.now();
          for (const id of ['supplierA', 'supplierB'] as SupplierId[]) {
            const current = progress.supplierStatuses[id];
            if (current.state === 'pending' || current.state === 'running') {
              progress.supplierStatuses[id] = {
                ...current,
                state: 'cancelled',
                cancelledReason: 'Cancelled by user',
              };
            }
          }
          scheduleCleanup(input.workflowId);
          return {
            status: 'cancelled',
            workflowId: input.workflowId,
            city: input.city,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
            bestOffer: null,
            hotels: [],
            comparedOffers: [],
            supplierStatuses: {
              supplierA: progress.supplierStatuses.supplierA,
              supplierB: progress.supplierStatuses.supplierB,
            },
            message: 'Search was cancelled by user.',
            durationMs: Date.now() - startedAt,
            simulationMode,
          };
        }

        tracked.executionStatus = 'FAILED';
        progress.phase = 'failed';
        progress.message = err instanceof Error ? err.message : String(err);
        progress.updatedAt = Date.now();
        scheduleCleanup(input.workflowId);
        throw err;
      }

      progress.phase = 'comparing';
      progress.updatedAt = Date.now();

      const durationMs = Date.now() - startedAt;
      const supplierStatuses: Record<SupplierId, SupplierStatus> = {
        supplierA: outcomeA.status,
        supplierB: outcomeB.status,
      };

      if (outcomeA.hotels === null && outcomeB.hotels === null) {
        const message =
          outcomeA.status.state === 'timed_out' && outcomeB.status.state === 'timed_out'
            ? `Both suppliers exceeded the ${timeoutMs}ms timeout and were cancelled.`
            : 'Both suppliers failed to return hotel rates.';
        tracked.executionStatus = 'COMPLETED';
        progress.phase = 'failed';
        progress.message = message;
        progress.updatedAt = Date.now();
        scheduleCleanup(input.workflowId);

        return {
          status: 'error',
          workflowId: input.workflowId,
          city: input.city,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          bestOffer: null,
          hotels: [],
          comparedOffers: [],
          supplierStatuses,
          message,
          durationMs,
          simulationMode,
        };
      }

      const comparison = compareSupplierRates(outcomeA.hotels, outcomeB.hotels);

      if (!comparison.bestOffer || comparison.hotels.length === 0) {
        tracked.executionStatus = 'COMPLETED';
        progress.phase = 'completed';
        progress.message = 'No hotels found';
        progress.updatedAt = Date.now();
        scheduleCleanup(input.workflowId);

        return {
          status: 'empty',
          workflowId: input.workflowId,
          city: input.city,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          bestOffer: null,
          hotels: [],
          comparedOffers: [],
          supplierStatuses,
          message: 'No hotels found',
          durationMs,
          simulationMode,
        };
      }

      const notes: string[] = [];
      if (outcomeA.status.state === 'timed_out') notes.push('Supplier A timed out and was cancelled.');
      if (outcomeB.status.state === 'timed_out') notes.push('Supplier B timed out and was cancelled.');
      if (outcomeA.status.state === 'failed') notes.push('Supplier A failed; using Supplier B rates.');
      if (outcomeB.status.state === 'failed') notes.push('Supplier B failed; using Supplier A rates.');
      if (outcomeA.status.state === 'empty') notes.push('Supplier A returned no hotels.');
      if (outcomeB.status.state === 'empty') notes.push('Supplier B returned no hotels.');
      if (outcomeA.status.attempts && outcomeA.status.attempts > 1) {
        notes.push(`Supplier A succeeded after ${outcomeA.status.attempts} attempts.`);
      }
      if (outcomeB.status.attempts && outcomeB.status.attempts > 1) {
        notes.push(`Supplier B succeeded after ${outcomeB.status.attempts} attempts.`);
      }

      const message =
        notes.length > 0
          ? `Found ${comparison.hotels.length} hotels. ${notes.join(' ')}`
          : `Compared ${comparison.hotels.length} hotels across Supplier A & Supplier B.`;

      tracked.executionStatus = 'COMPLETED';
      progress.phase = 'completed';
      progress.message = message;
      progress.updatedAt = Date.now();
      scheduleCleanup(input.workflowId);

      return {
        status: 'success',
        workflowId: input.workflowId,
        city: input.city,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        bestOffer: comparison.bestOffer,
        hotels: comparison.hotels,
        comparedOffers: comparison.comparedOffers,
        supplierStatuses,
        message,
        durationMs,
        simulationMode,
      };
    },

    async cancelHotelSearch(workflowId: string) {
      const tracked = executions.get(workflowId);
      if (!tracked || tracked.executionStatus !== 'RUNNING') {
        return {
          cancelled: false,
          status: 'not_found',
          message: `Workflow "${workflowId}" was not found or already completed.`,
        };
      }
      tracked.controller.abort();
      return {
        cancelled: true,
        status: 'cancelling',
        message: `Cancellation requested for workflow "${workflowId}".`,
      };
    },

    async getHotelSearchStatus(workflowId: string) {
      const tracked = executions.get(workflowId);
      if (!tracked) {
        throw new Error(`Workflow "${workflowId}" not found`);
      }
      return {
        workflowId,
        executionStatus: tracked.executionStatus,
        progress: tracked.progress,
      };
    },

    async checkHealth() {
      return {
        connected: true,
        address: 'in-process',
        namespace: 'direct',
      };
    },
  };
}

