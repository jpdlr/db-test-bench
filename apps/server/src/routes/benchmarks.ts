import { v4 as uuidv4 } from 'uuid';
import type { FastifyInstance } from 'fastify';
import type { DatabaseAdapter, RunBenchmarkRequest, BenchmarkRun, BenchmarkProgressEvent } from '@db-test-bench/shared';
import { runBenchmark } from '../benchmarks/runner.js';

// In-memory store for benchmark runs
const runs = new Map<string, BenchmarkRun>();

// SSE listeners keyed by run ID
const sseListeners = new Map<string, Set<(event: BenchmarkProgressEvent) => void>>();

export function registerBenchmarkRoutes(
  app: FastifyInstance,
  adapterMap: Map<string, DatabaseAdapter>
) {
  // POST /api/benchmarks/run — start a benchmark run (returns immediately)
  app.post<{ Body: RunBenchmarkRequest }>('/api/benchmarks/run', async (request, reply) => {
    const { config } = request.body;

    if (!config || !config.adapterIds?.length || !config.operations?.length) {
      return reply.status(400).send({ error: 'Invalid benchmark config: adapterIds and operations are required' });
    }

    const runId = uuidv4();
    const run: BenchmarkRun = {
      id: runId,
      config,
      results: [],
      startedAt: new Date().toISOString(),
      status: 'running',
    };
    runs.set(runId, run);

    // Progress callback — updates the stored run and notifies SSE listeners
    const progressCallback = (event: BenchmarkProgressEvent) => {
      // Attach completed results to the stored run as they come in
      if (event.currentResult) {
        const existing = runs.get(runId);
        if (existing) {
          // Only add if not already present
          const alreadyHas = existing.results.some(
            r =>
              r.adapterId === event.currentResult!.adapterId &&
              r.operation === event.currentResult!.operation &&
              r.rowCount === event.currentResult!.rowCount
          );
          if (!alreadyHas) {
            existing.results.push(event.currentResult);
          }
        }
      }

      // Notify SSE listeners
      const listeners = sseListeners.get(runId);
      if (listeners) {
        for (const listener of listeners) {
          listener(event);
        }
      }
    };

    // Run benchmark in background — do NOT await
    runBenchmark(config, adapterMap, progressCallback, runId).then((completedRun) => {
      runs.set(completedRun.id, completedRun);

      // Send completion event to SSE listeners
      const listeners = sseListeners.get(runId);
      if (listeners) {
        const completeEvent: BenchmarkProgressEvent = {
          runId,
          adapterId: '',
          operation: 'single-insert',
          progress: 1,
        };
        for (const listener of listeners) {
          listener(completeEvent);
        }
      }
      sseListeners.delete(runId);
    }).catch(() => {
      const existing = runs.get(runId);
      if (existing) {
        existing.status = 'failed';
        existing.completedAt = new Date().toISOString();
      }
    });

    // Return immediately with the run ID
    return { id: runId, status: 'running' };
  });

  // GET /api/benchmarks — list all runs
  app.get('/api/benchmarks', async () => {
    return Array.from(runs.values()).map((run) => ({
      id: run.id,
      config: run.config,
      status: run.status,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      resultCount: run.results.length,
    }));
  });

  // GET /api/benchmarks/:id — get a specific run (including partial results)
  app.get<{ Params: { id: string } }>('/api/benchmarks/:id', async (request, reply) => {
    const run = runs.get(request.params.id);
    if (!run) {
      return reply.status(404).send({ error: `Run '${request.params.id}' not found` });
    }
    return run;
  });

  // GET /api/benchmarks/:id/stream — SSE stream of progress events
  app.get<{ Params: { id: string } }>('/api/benchmarks/:id/stream', async (request, reply) => {
    const runId = request.params.id;
    const existingRun = runs.get(runId);

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    // If run is already completed, send final event and close
    if (existingRun && (existingRun.status === 'completed' || existingRun.status === 'failed')) {
      reply.raw.write(`data: ${JSON.stringify({ runId, adapterId: '', operation: '', progress: 1 })}\n\n`);
      reply.raw.end();
      return reply;
    }

    // Send initial keepalive
    reply.raw.write(': connected\n\n');

    if (!sseListeners.has(runId)) {
      sseListeners.set(runId, new Set());
    }

    const listener = (event: BenchmarkProgressEvent) => {
      try {
        reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      } catch {
        // Client disconnected
      }

      if (event.progress >= 1) {
        try {
          reply.raw.end();
        } catch {
          // Already ended
        }
      }
    };

    sseListeners.get(runId)!.add(listener);

    // Clean up on client disconnect
    request.raw.on('close', () => {
      sseListeners.get(runId)?.delete(listener);
    });

    return reply;
  });
}
