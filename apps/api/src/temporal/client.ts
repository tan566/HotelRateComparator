import {
  Client,
  Connection,
  WorkflowExecutionAlreadyStartedError,
  WorkflowFailedError,
  WorkflowNotFoundError,
} from '@temporalio/client';
import {
  HotelComparisonResult,
  WorkflowInput,
  WorkflowProgress,
} from '@hotel-rate/shared';

export interface TemporalConfig {
  address: string;
  namespace: string;
  taskQueue: string;
  apiKey?: string;
  tls: boolean;
}

export function getTemporalConfig(): TemporalConfig {
  const apiKey = process.env.TEMPORAL_API_KEY?.trim() || undefined;
  const tlsEnv = process.env.TEMPORAL_TLS?.trim().toLowerCase();
  const tls =
    tlsEnv === 'true' ||
    tlsEnv === '1' ||
    (tlsEnv !== 'false' && tlsEnv !== '0' && Boolean(apiKey));

  return {
    address: process.env.TEMPORAL_ADDRESS || 'localhost:7233',
    namespace: process.env.TEMPORAL_NAMESPACE || 'default',
    taskQueue: process.env.TEMPORAL_TASK_QUEUE || 'hotel-rate-comparator',
    apiKey,
    tls,
  };
}

export interface TemporalClientService {
  executeHotelSearch(input: WorkflowInput): Promise<HotelComparisonResult>;
  cancelHotelSearch(workflowId: string): Promise<{ cancelled: boolean; status: string; message: string }>;
  getHotelSearchStatus(workflowId: string): Promise<{
    workflowId: string;
    executionStatus: string;
    progress?: WorkflowProgress;
  }>;
  checkHealth(): Promise<{ connected: boolean; address: string; namespace: string; error?: string }>;
}

export function createTemporalClientService(): TemporalClientService {
  let clientPromise: Promise<Client> | null = null;
  const config = getTemporalConfig();

  async function getClient(): Promise<Client> {
    if (!clientPromise) {
      clientPromise = Connection.connect({
        address: config.address,
        ...(config.tls ? { tls: true } : {}),
        ...(config.apiKey
          ? {
              apiKey: config.apiKey,
              metadata: { 'temporal-namespace': config.namespace },
            }
          : {}),
      })
        .then((connection) => new Client({ connection, namespace: config.namespace }))
        .catch((err) => {
          clientPromise = null;
          throw err;
        });
    }
    return clientPromise;
  }

  return {
    async executeHotelSearch(input: WorkflowInput): Promise<HotelComparisonResult> {
      const client = await getClient();

      let handle;
      try {
        handle = await client.workflow.start('hotelRateComparisonWorkflow', {
          taskQueue: config.taskQueue,
          workflowId: input.workflowId,
          args: [input],
          workflowExecutionTimeout: '60s',
        });
      } catch (err) {
        if (err instanceof WorkflowExecutionAlreadyStartedError) {
          handle = client.workflow.getHandle(input.workflowId);
        } else {
          throw err;
        }
      }

      try {
        const result = (await handle.result()) as HotelComparisonResult;
        return result;
      } catch (err) {
        if (err instanceof WorkflowFailedError) {
          const isCancelled =
            err.cause?.name === 'CancelledFailure' ||
            err.message.toLowerCase().includes('cancel');
          if (isCancelled) {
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
                supplierA: { supplier: 'supplierA', state: 'cancelled', count: 0, cancelledReason: 'Cancelled by user' },
                supplierB: { supplier: 'supplierB', state: 'cancelled', count: 0, cancelledReason: 'Cancelled by user' },
              },
              message: 'Search was cancelled by user.',
              durationMs: 0,
              simulationMode: input.simulationMode ?? 'normal',
            };
          }
        }
        throw err;
      }
    },

    async cancelHotelSearch(workflowId: string) {
      const client = await getClient();
      const handle = client.workflow.getHandle(workflowId);
      try {
        await handle.cancel();
        return {
          cancelled: true,
          status: 'cancelling',
          message: `Cancellation requested for workflow "${workflowId}".`,
        };
      } catch (err) {
        if (err instanceof WorkflowNotFoundError) {
          return {
            cancelled: false,
            status: 'not_found',
            message: `Workflow "${workflowId}" was not found or already cleaned up.`,
          };
        }
        throw err;
      }
    },

    async getHotelSearchStatus(workflowId: string) {
      const client = await getClient();
      const handle = client.workflow.getHandle(workflowId);
      const description = await handle.describe();
      const executionStatus = description.status.name;

      let progress: WorkflowProgress | undefined;
      try {
        progress = (await handle.query('getProgress')) as WorkflowProgress;
      } catch {
        // Query may be unavailable if workflow is not initialized or already terminated.
      }

      return {
        workflowId,
        executionStatus,
        progress,
      };
    },

    async checkHealth() {
      try {
        const client = await getClient();
        await client.connection.workflowService.getSystemInfo({});
        return {
          connected: true,
          address: config.address,
          namespace: config.namespace,
        };
      } catch (err) {
        return {
          connected: false,
          address: config.address,
          namespace: config.namespace,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  };
}
