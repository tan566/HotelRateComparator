import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Context } from '@temporalio/activity';
import { WorkflowFailedError } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { ActivityFetchResult, HotelComparisonResult, WorkflowInput } from '@hotel-rate/shared';
import { SupplierActivities } from '@hotel-rate/worker/activities';

const WORKFLOWS_PATH = path.resolve(__dirname, '../../apps/worker/dist/workflows.js');

function makeInput(overrides: Partial<WorkflowInput> = {}): WorkflowInput {
  return {
    workflowId: `wf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    city: 'Mumbai',
    checkIn: '2026-12-30',
    checkOut: '2027-01-02',
    supplierTimeoutMs: 5000,
    ...overrides,
  };
}

function makeActivityResult(
  supplier: 'supplierA' | 'supplierB',
  prices: Array<{ hotelId: string; name: string; price: number }>,
  attempts = 1
): ActivityFetchResult {
  return {
    supplier,
    hotels: prices,
    latencyMs: 50,
    attempts,
  };
}

function abortableWait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal.aborted) {
      clearTimeout(timer);
      reject(new Error('Activity cancelled'));
      return;
    }
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new Error('Activity cancelled'));
      },
      { once: true }
    );
  });
}

describe('hotelRateComparisonWorkflow (Temporal TestWorkflowEnvironment)', () => {
  let testEnv: TestWorkflowEnvironment;
  let bundlePath: string;

  beforeAll(async () => {
    // Pre-bundle the workflow in a plain Node subprocess once to avoid Jest's dynamic import VM restriction
    // and speed up all workflow tests.
    bundlePath = path.join(os.tmpdir(), `hotel-rate-wf-bundle-${process.pid}.js`);
    const script = `
      const fs = require('fs');
      const { bundleWorkflowCode } = require('@temporalio/worker');
      bundleWorkflowCode({ workflowsPath: ${JSON.stringify(WORKFLOWS_PATH)} })
        .then((bundle) => fs.writeFileSync(${JSON.stringify(bundlePath)}, bundle.code, 'utf8'))
        .catch((err) => { console.error(err); process.exit(1); });
    `;
    execFileSync(process.execPath, ['-e', script], { stdio: 'inherit' });
    testEnv = await TestWorkflowEnvironment.createTimeSkipping();
  }, 60_000);

  afterAll(async () => {
    await testEnv?.teardown();
    if (bundlePath && fs.existsSync(bundlePath)) {
      fs.rmSync(bundlePath, { force: true });
    }
  });

  async function runWithActivities(
    activities: SupplierActivities,
    input: WorkflowInput
  ): Promise<HotelComparisonResult> {
    const taskQueue = `test-queue-${Math.random().toString(36).slice(2, 8)}`;
    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue,
      workflowBundle: { codePath: bundlePath },
      activities,
    });

    return worker.runUntil(
      testEnv.client.workflow.execute('hotelRateComparisonWorkflow', {
        taskQueue,
        workflowId: input.workflowId,
        args: [input],
      })
    ) as Promise<HotelComparisonResult>;
  }

  test('Basic 1: Supplier A cheaper -> returns Supplier A', async () => {
    const result = await runWithActivities(
      {
        fetchSupplierA: async () =>
          makeActivityResult('supplierA', [{ hotelId: 'h1', name: 'Taj Palace', price: 8500 }]),
        fetchSupplierB: async () =>
          makeActivityResult('supplierB', [{ hotelId: 'h1', name: 'Taj Palace', price: 10200 }]),
      },
      makeInput()
    );

    expect(result.status).toBe('success');
    expect(result.bestOffer).toEqual({
      hotelId: 'h1',
      name: 'Taj Palace',
      price: 8500,
      supplier: 'supplierA',
    });
  });

  test('Basic 2: Supplier B cheaper -> returns Supplier B', async () => {
    const result = await runWithActivities(
      {
        fetchSupplierA: async () =>
          makeActivityResult('supplierA', [{ hotelId: 'h1', name: 'Taj Palace', price: 11000 }]),
        fetchSupplierB: async () =>
          makeActivityResult('supplierB', [{ hotelId: 'h1', name: 'Taj Palace', price: 9200 }]),
      },
      makeInput()
    );

    expect(result.status).toBe('success');
    expect(result.bestOffer?.supplier).toBe('supplierB');
    expect(result.bestOffer?.price).toBe(9200);
  });

  test('Basic 3: Both return same rate -> picks Supplier A deterministically', async () => {
    const result = await runWithActivities(
      {
        fetchSupplierA: async () =>
          makeActivityResult('supplierA', [{ hotelId: 'h1', name: 'Oberoi', price: 9999 }]),
        fetchSupplierB: async () =>
          makeActivityResult('supplierB', [{ hotelId: 'h1', name: 'Oberoi', price: 9999 }]),
      },
      makeInput()
    );

    expect(result.status).toBe('success');
    expect(result.bestOffer?.supplier).toBe('supplierA');
    expect(result.comparedOffers[0].isTie).toBe(true);
  });

  test('Basic 4: Supplier A fails, B succeeds -> returns B result', async () => {
    const result = await runWithActivities(
      {
        fetchSupplierA: async () => {
          throw new Error('Supplier A 500 error');
        },
        fetchSupplierB: async () =>
          makeActivityResult('supplierB', [{ hotelId: 'h1', name: 'Trident', price: 7800 }]),
      },
      makeInput()
    );

    expect(result.status).toBe('success');
    expect(result.bestOffer?.supplier).toBe('supplierB');
    expect(result.supplierStatuses.supplierA.state).toBe('failed');
    expect(result.supplierStatuses.supplierB.state).toBe('succeeded');
  });

  test('Basic 5: Both fail -> returns error status', async () => {
    const result = await runWithActivities(
      {
        fetchSupplierA: async () => {
          throw new Error('Supplier A down');
        },
        fetchSupplierB: async () => {
          throw new Error('Supplier B down');
        },
      },
      makeInput()
    );

    expect(result.status).toBe('error');
    expect(result.bestOffer).toBeNull();
    expect(result.supplierStatuses.supplierA.state).toBe('failed');
    expect(result.supplierStatuses.supplierB.state).toBe('failed');
  });

  test('Basic 6: One returns empty -> uses available result', async () => {
    const result = await runWithActivities(
      {
        fetchSupplierA: async () => makeActivityResult('supplierA', []),
        fetchSupplierB: async () =>
          makeActivityResult('supplierB', [{ hotelId: 'h1', name: 'Leela', price: 12400 }]),
      },
      makeInput()
    );

    expect(result.status).toBe('success');
    expect(result.bestOffer?.supplier).toBe('supplierB');
    expect(result.supplierStatuses.supplierA.state).toBe('empty');
  });

  test('Basic 7: Both return empty -> returns "No hotels found"', async () => {
    const result = await runWithActivities(
      {
        fetchSupplierA: async () => makeActivityResult('supplierA', []),
        fetchSupplierB: async () => makeActivityResult('supplierB', []),
      },
      makeInput()
    );

    expect(result.status).toBe('empty');
    expect(result.message).toBe('No hotels found');
    expect(result.bestOffer).toBeNull();
  });

  test('Advanced 1: Slow supplier (>5s) is cancelled and fast result is returned', async () => {
    let supplierBCancelled = false;

    const result = await runWithActivities(
      {
        fetchSupplierA: async () =>
          makeActivityResult('supplierA', [{ hotelId: 'h1', name: 'Fast Inn', price: 6500 }]),
        fetchSupplierB: async () => {
          const signal = Context.current().cancellationSignal;
          signal.addEventListener('abort', () => {
            supplierBCancelled = true;
          });
          await abortableWait(10_000, signal);
          return makeActivityResult('supplierB', [{ hotelId: 'h1', name: 'Fast Inn', price: 4000 }]);
        },
      },
      makeInput({ supplierTimeoutMs: 5000 })
    );

    expect(result.status).toBe('success');
    expect(result.bestOffer?.supplier).toBe('supplierA');
    expect(result.bestOffer?.price).toBe(6500);
    expect(result.supplierStatuses.supplierB.state).toBe('timed_out');
    expect(supplierBCancelled).toBe(true);
  });

  test('Advanced 2: Supplier A fails 2x before succeeding -> succeeds within retry policy', async () => {
    let attemptCount = 0;

    const result = await runWithActivities(
      {
        fetchSupplierA: async () => {
          attemptCount += 1;
          if (attemptCount <= 2) {
            throw new Error(`Transient 503 failure #${attemptCount}`);
          }
          return makeActivityResult(
            'supplierA',
            [{ hotelId: 'h1', name: 'Resilient Grand', price: 7100 }],
            Context.current().info.attempt
          );
        },
        fetchSupplierB: async () =>
          makeActivityResult('supplierB', [{ hotelId: 'h1', name: 'Resilient Grand', price: 8800 }]),
      },
      makeInput()
    );

    expect(attemptCount).toBe(3);
    expect(result.status).toBe('success');
    expect(result.bestOffer?.supplier).toBe('supplierA');
    expect(result.supplierStatuses.supplierA.attempts).toBe(3);
  });

  test('Advanced 3: User cancels workflow mid-way -> workflow stops gracefully as CANCELLED', async () => {
    const taskQueue = `test-cancel-${Math.random().toString(36).slice(2, 8)}`;
    let aStarted!: () => void;
    const bothStarted = new Promise<void>((resolve) => {
      aStarted = resolve;
    });

    const activities: SupplierActivities = {
      fetchSupplierA: async () => {
        aStarted();
        await abortableWait(30_000, Context.current().cancellationSignal);
        return makeActivityResult('supplierA', []);
      },
      fetchSupplierB: async () => {
        await abortableWait(30_000, Context.current().cancellationSignal);
        return makeActivityResult('supplierB', []);
      },
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue,
      workflowBundle: { codePath: bundlePath },
      activities,
    });

    const input = makeInput({ supplierTimeoutMs: 20_000 });

    await worker.runUntil(async () => {
      const handle = await testEnv.client.workflow.start('hotelRateComparisonWorkflow', {
        taskQueue,
        workflowId: input.workflowId,
        args: [input],
      });

      await bothStarted;
      await handle.cancel();

      await expect(handle.result()).rejects.toThrow(WorkflowFailedError);
      const description = await handle.describe();
      expect(description.status.name).toBe('CANCELLED');
    });
  });
});
