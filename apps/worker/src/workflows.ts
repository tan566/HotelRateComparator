import {
  ActivityCancellationType,
  CancellationScope,
  defineQuery,
  isCancellation,
  proxyActivities,
  setHandler,
  sleep,
} from '@temporalio/workflow';
import {
  ActivityFetchResult,
  compareSupplierRates,
  HotelComparisonResult,
  HotelRate,
  SupplierId,
  SupplierStatus,
  WorkflowInput,
  WorkflowProgress,
} from '@hotel-rate/shared';
import type { SupplierActivities } from './activities';

export const getProgressQuery = defineQuery<WorkflowProgress>('getProgress');

const DEFAULT_SUPPLIER_TIMEOUT_MS = 5000;

const activities = proxyActivities<SupplierActivities>({
  startToCloseTimeout: '15 seconds',
  cancellationType: ActivityCancellationType.TRY_CANCEL,
  retry: {
    initialInterval: '200ms',
    backoffCoefficient: 2,
    maximumInterval: '1s',
    maximumAttempts: 3,
  },
});

interface SupplierOutcome {
  supplier: SupplierId;
  hotels: HotelRate[] | null;
  status: SupplierStatus;
}

function extractErrorMessage(err: unknown): string {
  if (!err) return 'Unknown error';
  if (err instanceof Error) {
    const cause = (err as { cause?: Error }).cause;
    if (cause instanceof Error && cause.message) {
      return cause.message;
    }
    return err.message;
  }
  return String(err);
}

async function callSupplierWithDeadline(
  supplier: SupplierId,
  invoke: () => Promise<ActivityFetchResult>,
  timeoutMs: number,
  onStatusChange: (status: SupplierStatus) => void
): Promise<SupplierOutcome> {
  const startedAt = Date.now();
  const runningStatus: SupplierStatus = { supplier, state: 'running', count: 0 };
  onStatusChange(runningStatus);

  const activityScope = new CancellationScope();
  const timerScope = new CancellationScope();

  let timerExpired = false;

  const activityPromise = activityScope
    .run(invoke)
    .then((result) => ({ kind: 'SUCCESS' as const, result }))
    .catch((error: unknown) => ({ kind: 'ERROR' as const, error }));

  const timerPromise = timerScope
    .run(async () => {
      await sleep(timeoutMs);
      timerExpired = true;
      return { kind: 'TIMEOUT' as const };
    })
    .catch((error: unknown) => ({ kind: 'TIMER_CANCELLED' as const, error }));

  // Prevent unhandled rejections if the other branch settles first.
  void timerPromise;

  const winner = await Promise.race([activityPromise, timerPromise]);

  if (winner.kind === 'TIMEOUT' || (winner.kind === 'TIMER_CANCELLED' && timerExpired)) {
    activityScope.cancel();
    const status: SupplierStatus = {
      supplier,
      state: 'timed_out',
      latencyMs: Date.now() - startedAt,
      count: 0,
      cancelledReason: `Exceeded ${timeoutMs}ms limit — slow activity cancelled`,
    };
    onStatusChange(status);
    return { supplier, hotels: null, status };
  }

  // User cancelled the whole workflow while both activity and timer were pending.
  if (winner.kind === 'TIMER_CANCELLED' && isCancellation(winner.error)) {
    activityScope.cancel();
    throw winner.error;
  }

  // Activity settled before timer — cancel the timer cleanly.
  timerScope.cancel();

  if (winner.kind === 'SUCCESS') {
    const { hotels, latencyMs, attempts } = winner.result;
    const status: SupplierStatus = {
      supplier,
      state: hotels.length === 0 ? 'empty' : 'succeeded',
      latencyMs,
      attempts,
      count: hotels.length,
    };
    onStatusChange(status);
    return { supplier, hotels, status };
  }

  // Activity threw an error. If the workflow itself was cancelled, propagate cancellation.
  if (isCancellation(winner.error) && CancellationScope.current().consideredCancelled) {
    throw winner.error;
  }

  const status: SupplierStatus = {
    supplier,
    state: 'failed',
    latencyMs: Date.now() - startedAt,
    count: 0,
    error: extractErrorMessage(winner.error),
  };
  onStatusChange(status);
  return { supplier, hotels: null, status };
}

export async function hotelRateComparisonWorkflow(
  input: WorkflowInput
): Promise<HotelComparisonResult> {
  const startedAt = Date.now();
  const timeoutMs = input.supplierTimeoutMs ?? DEFAULT_SUPPLIER_TIMEOUT_MS;
  const simulationMode = input.simulationMode ?? 'normal';

  const progress: WorkflowProgress = {
    workflowId: input.workflowId,
    phase: 'starting',
    startedAt,
    updatedAt: startedAt,
    supplierStatuses: {
      supplierA: { supplier: 'supplierA', state: 'pending', count: 0 },
      supplierB: { supplier: 'supplierB', state: 'pending', count: 0 },
    },
  };

  setHandler(getProgressQuery, () => progress);

  const updateSupplierStatus = (status: SupplierStatus) => {
    progress.supplierStatuses[status.supplier] = status;
    progress.updatedAt = Date.now();
  };

  progress.phase = 'fetching';
  progress.updatedAt = Date.now();

  let outcomeA: SupplierOutcome;
  let outcomeB: SupplierOutcome;

  try {
    [outcomeA, outcomeB] = await Promise.all([
      callSupplierWithDeadline(
        'supplierA',
        () =>
          activities.fetchSupplierA({
            city: input.city,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
            simulationMode,
            simulationKey: input.workflowId,
            override: input.supplierAOverride,
            baseUrl: input.supplierBaseUrl,
          }),
        timeoutMs,
        updateSupplierStatus
      ),
      callSupplierWithDeadline(
        'supplierB',
        () =>
          activities.fetchSupplierB({
            city: input.city,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
            simulationMode,
            simulationKey: input.workflowId,
            override: input.supplierBOverride,
            baseUrl: input.supplierBaseUrl,
          }),
        timeoutMs,
        updateSupplierStatus
      ),
    ]);
  } catch (err) {
    if (isCancellation(err)) {
      progress.phase = 'cancelled';
      progress.message = 'Search was cancelled by user.';
      progress.updatedAt = Date.now();
      for (const id of ['supplierA', 'supplierB'] as SupplierId[]) {
        const current = progress.supplierStatuses[id];
        if (current.state === 'pending' || current.state === 'running') {
          progress.supplierStatuses[id] = {
            ...current,
            state: 'cancelled',
            cancelledReason: 'Workflow cancelled by user',
          };
        }
      }
      throw err;
    }
    progress.phase = 'failed';
    progress.message = extractErrorMessage(err);
    progress.updatedAt = Date.now();
    throw err;
  }

  progress.phase = 'comparing';
  progress.updatedAt = Date.now();

  const durationMs = Date.now() - startedAt;
  const supplierStatuses: Record<SupplierId, SupplierStatus> = {
    supplierA: outcomeA.status,
    supplierB: outcomeB.status,
  };

  // Both suppliers failed or timed out (neither returned an array response).
  if (outcomeA.hotels === null && outcomeB.hotels === null) {
    progress.phase = 'failed';
    const message =
      outcomeA.status.state === 'timed_out' && outcomeB.status.state === 'timed_out'
        ? `Both suppliers exceeded the ${timeoutMs}ms timeout and were cancelled.`
        : 'Both suppliers failed to return hotel rates.';
    progress.message = message;
    progress.updatedAt = Date.now();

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
    progress.phase = 'completed';
    progress.message = 'No hotels found';
    progress.updatedAt = Date.now();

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

  progress.phase = 'completed';
  progress.updatedAt = Date.now();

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

  progress.message = message;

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
}
