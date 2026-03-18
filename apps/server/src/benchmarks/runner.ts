import { v4 as uuidv4 } from 'uuid';
import {
  BenchmarkConfig,
  BenchmarkRun,
  BenchmarkProgressEvent,
  BenchmarkOperationType,
  OperationResult,
  OperationTiming,
  DatabaseAdapter,
  generateRecord,
  computeStats,
} from '@db-test-bench/shared';

export type ProgressCallback = (event: BenchmarkProgressEvent) => void;
const BULK_INSERT_CHUNK_SIZE = 5000;

export async function runBenchmark(
  config: BenchmarkConfig,
  adapterMap: Map<string, DatabaseAdapter>,
  onProgress?: ProgressCallback,
  existingRunId?: string
): Promise<BenchmarkRun> {
  const runId = existingRunId ?? uuidv4();
  const run: BenchmarkRun = {
    id: runId,
    config,
    results: [],
    startedAt: new Date().toISOString(),
    status: 'running',
  };

  const rowCounts = getRowCounts(config);
  const totalSteps = config.adapterIds.length * config.operations.length * rowCounts.length;
  let completedSteps = 0;

  try {
    for (const rowCount of rowCounts) {
      const configForRowCount: BenchmarkConfig = {
        ...config,
        rowCount,
      };

      for (const operation of config.operations) {
        for (const adapterId of config.adapterIds) {
          const adapter = adapterMap.get(adapterId);
          if (!adapter) {
            run.results.push(createErrorResult(operation, adapterId, rowCount, `Adapter '${adapterId}' not found`));
            completedSteps++;
            continue;
          }

          if (!adapter.isConnected()) {
            run.results.push(createErrorResult(operation, adapterId, rowCount, `Adapter '${adapterId}' is not connected`));
            completedSteps++;
            continue;
          }

          try {
            // Setup before each operation
            await adapter.setup();

            const result = await executeOperation(adapter, operation, configForRowCount, runId, onProgress, completedSteps, totalSteps);
            run.results.push(result);

            // Teardown after each operation
            await adapter.teardown();
          } catch (err) {
            const errorMsg = err instanceof Error ? err.message : String(err);
            run.results.push(createErrorResult(operation, adapterId, rowCount, errorMsg));

            // Try to teardown even on error
            try {
              await adapter.teardown();
            } catch {
              // Ignore teardown errors
            }
          }

          completedSteps++;
          onProgress?.({
            runId,
            adapterId,
            operation,
            progress: completedSteps / totalSteps,
            currentResult: run.results[run.results.length - 1],
          });
        }
      }
    }

    run.status = 'completed';
  } catch (err) {
    run.status = 'failed';
  }

  run.completedAt = new Date().toISOString();
  return run;
}

function getRowCounts(config: BenchmarkConfig): number[] {
  if (config.rowCounts && config.rowCounts.length > 0) {
    return [...new Set(config.rowCounts)].sort((a, b) => a - b);
  }

  return [config.rowCount];
}

async function executeOperation(
  adapter: DatabaseAdapter,
  operation: BenchmarkOperationType,
  config: BenchmarkConfig,
  runId: string,
  onProgress?: ProgressCallback,
  completedSteps = 0,
  totalSteps = 1
): Promise<OperationResult> {
  const adapterId = adapter.id;
  const timings: OperationTiming[] = [];

  emitStepProgress(onProgress, runId, adapterId, operation, completedSteps, totalSteps, 0.01);

  switch (operation) {
    case 'single-insert': {
      for (let i = 0; i < config.iterations; i++) {
        const record = generateRecord(i);
        const start = performance.now();
        await adapter.insert(record);
        timings.push({ iteration: i, durationMs: performance.now() - start });

        emitIterationProgress(onProgress, runId, adapterId, operation, i, config.iterations, completedSteps, totalSteps);
      }
      break;
    }

    case 'single-read': {
      const seedIds = await seedRecords(
        adapter,
        config.rowCount,
        config.iterations,
        (seedProgress) => emitStepProgress(onProgress, runId, adapterId, operation, completedSteps, totalSteps, seedProgress * 0.35)
      );

      for (let i = 0; i < config.iterations; i++) {
        const targetId = seedIds[i % seedIds.length];
        const start = performance.now();
        await adapter.findById(targetId);
        timings.push({ iteration: i, durationMs: performance.now() - start });

        emitStepProgress(
          onProgress,
          runId,
          adapterId,
          operation,
          completedSteps,
          totalSteps,
          0.35 + (((i + 1) / config.iterations) * 0.65)
        );
      }
      break;
    }

    case 'filtered-query': {
      await seedRecords(
        adapter,
        config.rowCount,
        0,
        (seedProgress) => emitStepProgress(onProgress, runId, adapterId, operation, completedSteps, totalSteps, seedProgress * 0.35)
      );

      for (let i = 0; i < config.iterations; i++) {
        const start = performance.now();
        await adapter.findByFilter({ field: 'age', operator: 'gte', value: 30 });
        timings.push({ iteration: i, durationMs: performance.now() - start });

        emitStepProgress(
          onProgress,
          runId,
          adapterId,
          operation,
          completedSteps,
          totalSteps,
          0.35 + (((i + 1) / config.iterations) * 0.65)
        );
      }
      break;
    }

    case 'full-scan': {
      await seedRecords(
        adapter,
        config.rowCount,
        0,
        (seedProgress) => emitStepProgress(onProgress, runId, adapterId, operation, completedSteps, totalSteps, seedProgress * 0.35)
      );

      for (let i = 0; i < config.iterations; i++) {
        const start = performance.now();
        await adapter.findAll();
        timings.push({ iteration: i, durationMs: performance.now() - start });

        emitStepProgress(
          onProgress,
          runId,
          adapterId,
          operation,
          completedSteps,
          totalSteps,
          0.35 + (((i + 1) / config.iterations) * 0.65)
        );
      }
      break;
    }

    case 'update': {
      const seedIds = await seedRecords(
        adapter,
        config.rowCount,
        config.iterations,
        (seedProgress) => emitStepProgress(onProgress, runId, adapterId, operation, completedSteps, totalSteps, seedProgress * 0.35)
      );

      for (let i = 0; i < config.iterations; i++) {
        const targetId = seedIds[i % seedIds.length];
        const start = performance.now();
        await adapter.update(targetId, { score: Math.random() * 100 });
        timings.push({ iteration: i, durationMs: performance.now() - start });

        emitStepProgress(
          onProgress,
          runId,
          adapterId,
          operation,
          completedSteps,
          totalSteps,
          0.35 + (((i + 1) / config.iterations) * 0.65)
        );
      }
      break;
    }

    case 'delete': {
      // Re-seed for each iteration since we're deleting
      for (let i = 0; i < config.iterations; i++) {
        const record = generateRecord(i);
        await adapter.insert(record);

        const start = performance.now();
        await adapter.delete(record.id);
        timings.push({ iteration: i, durationMs: performance.now() - start });

        emitIterationProgress(onProgress, runId, adapterId, operation, i, config.iterations, completedSteps, totalSteps);
      }
      break;
    }

    case 'concurrent-writes': {
      for (let i = 0; i < config.iterations; i++) {
        const records = Array.from({ length: config.concurrency }, (_, j) =>
          generateRecord(i * config.concurrency + j)
        );

        const start = performance.now();
        await Promise.all(records.map((r) => adapter.insert(r)));
        timings.push({ iteration: i, durationMs: performance.now() - start });

        emitIterationProgress(onProgress, runId, adapterId, operation, i, config.iterations, completedSteps, totalSteps);
      }
      break;
    }

    case 'subscription-latency': {
      if (!adapter.subscribe) {
        return createErrorResult(operation, adapterId, config.rowCount, `Adapter '${adapterId}' does not support subscriptions`);
      }

      for (let i = 0; i < config.iterations; i++) {
        const record = generateRecord(i);
        let resolveLatency: (ms: number) => void;
        const latencyPromise = new Promise<number>((resolve) => {
          resolveLatency = resolve;
        });

        const unsubscribe = await adapter.subscribe(() => {
          resolveLatency(performance.now() - writeStart);
        });

        // Small delay to ensure subscription is active
        await new Promise((r) => setTimeout(r, 50));

        const writeStart = performance.now();
        await adapter.insert(record);

        // Wait for callback with a timeout
        const durationMs = await Promise.race([
          latencyPromise,
          new Promise<number>((resolve) => setTimeout(() => resolve(-1), 10000)),
        ]);

        await unsubscribe();

        if (durationMs === -1) {
          return createErrorResult(operation, adapterId, config.rowCount, 'Subscription latency timed out (10s)');
        }

        timings.push({ iteration: i, durationMs });
        emitIterationProgress(onProgress, runId, adapterId, operation, i, config.iterations, completedSteps, totalSteps);
      }
      break;
    }
  }

  return {
    operation,
    adapterId,
    timings,
    stats: computeStats(timings),
    rowCount: config.rowCount,
  };
}

function emitIterationProgress(
  onProgress: ProgressCallback | undefined,
  runId: string,
  adapterId: string,
  operation: BenchmarkOperationType,
  iteration: number,
  totalIterations: number,
  completedSteps: number,
  totalSteps: number
): void {
  if (!onProgress) return;

  // Only emit every 10% to avoid flooding
  if (iteration % Math.max(1, Math.floor(totalIterations / 10)) !== 0) return;

  const stepProgress = (iteration + 1) / totalIterations;
  const overallProgress = (completedSteps + stepProgress) / totalSteps;

  onProgress({
    runId,
    adapterId,
    operation,
    progress: Math.min(overallProgress, 0.99), // Reserve 1.0 for completion
  });
}

function emitStepProgress(
  onProgress: ProgressCallback | undefined,
  runId: string,
  adapterId: string,
  operation: BenchmarkOperationType,
  completedSteps: number,
  totalSteps: number,
  stepProgress: number
): void {
  if (!onProgress) return;

  const overallProgress = (completedSteps + Math.min(Math.max(stepProgress, 0), 0.99)) / totalSteps;
  onProgress({
    runId,
    adapterId,
    operation,
    progress: Math.min(overallProgress, 0.99),
  });
}

async function seedRecords(
  adapter: DatabaseAdapter,
  rowCount: number,
  retainIdsCount: number,
  onSeedProgress?: (progress: number) => void
): Promise<string[]> {
  const retainedIds: string[] = [];
  let inserted = 0;

  while (inserted < rowCount) {
    const chunkSize = Math.min(BULK_INSERT_CHUNK_SIZE, rowCount - inserted);
    const records = Array.from({ length: chunkSize }, (_, index) => generateRecord(inserted + index));
    await adapter.bulkInsert(records);

    if (retainIdsCount > 0 && retainedIds.length < retainIdsCount) {
      const remaining = retainIdsCount - retainedIds.length;
      retainedIds.push(...records.slice(0, remaining).map((record) => record.id));
    }

    inserted += chunkSize;
    onSeedProgress?.(inserted / rowCount);
  }

  return retainedIds;
}


function createErrorResult(
  operation: BenchmarkOperationType,
  adapterId: string,
  rowCount: number,
  error: string
): OperationResult {
  return {
    operation,
    adapterId,
    timings: [],
    stats: computeStats([]),
    rowCount,
    error,
  };
}
