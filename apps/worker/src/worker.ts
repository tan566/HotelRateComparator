import dotenv from 'dotenv';
import path from 'path';
import { NativeConnection, Worker } from '@temporalio/worker';
import * as activities from './activities';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

async function run(): Promise<void> {
  const address = process.env.TEMPORAL_ADDRESS || 'localhost:7233';
  const namespace = process.env.TEMPORAL_NAMESPACE || 'default';
  const taskQueue = process.env.TEMPORAL_TASK_QUEUE || 'hotel-rate-comparator';
  const apiKey = process.env.TEMPORAL_API_KEY?.trim() || undefined;
  const tlsEnv = process.env.TEMPORAL_TLS?.trim().toLowerCase();
  const tls =
    tlsEnv === 'true' ||
    tlsEnv === '1' ||
    (tlsEnv !== 'false' && tlsEnv !== '0' && Boolean(apiKey));

  console.log(
    `[worker] Connecting to Temporal at ${address} (namespace: ${namespace}, tls: ${tls}, apiKey: ${apiKey ? 'set' : 'none'})...`
  );
  const connection = await NativeConnection.connect({
    address,
    ...(tls ? { tls: true } : {}),
    ...(apiKey
      ? {
          apiKey,
          metadata: { 'temporal-namespace': namespace },
        }
      : {}),
  });

  try {
    const worker = await Worker.create({
      connection,
      namespace,
      taskQueue,
      workflowsPath: require.resolve('./workflows'),
      activities,
    });

    console.log(`[worker] Temporal Worker running on task queue "${taskQueue}"`);
    await worker.run();
  } finally {
    await connection.close();
  }
}

run().catch((err) => {
  console.error('[worker] Fatal error:', err);
  process.exit(1);
});
