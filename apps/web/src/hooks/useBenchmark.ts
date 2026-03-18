import { useState, useCallback, useRef, useEffect } from 'react';
import type {
  BenchmarkConfig,
  BenchmarkRun,
  BenchmarkProgressEvent,
} from '@db-test-bench/shared';

interface UseBenchmarkReturn {
  currentRun: BenchmarkRun | null;
  progress: BenchmarkProgressEvent | null;
  loading: boolean;
  error: string | null;
  startRun: (config: BenchmarkConfig) => Promise<void>;
  clearRun: () => void;
}

export function useBenchmark(): UseBenchmarkReturn {
  const [currentRun, setCurrentRun] = useState<BenchmarkRun | null>(null);
  const [progress, setProgress] = useState<BenchmarkProgressEvent | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const cleanup = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = undefined;
    }
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const pollResults = useCallback((runId: string) => {
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/benchmarks/${runId}`);
        if (!res.ok) return;
        const run: BenchmarkRun = await res.json();
        setCurrentRun(run);
        if (run.status === 'completed' || run.status === 'failed') {
          if (pollRef.current) clearInterval(pollRef.current);
          setLoading(false);
          setProgress(null);
        }
      } catch {
        // Polling failure is non-fatal; will retry
      }
    }, 1500);
  }, []);

  const subscribeSSE = useCallback((runId: string) => {
    const es = new EventSource(`/api/benchmarks/${runId}/stream`);
    eventSourceRef.current = es;

    // Default SSE event (no event: prefix, just data:)
    es.onmessage = (event) => {
      try {
        const data: BenchmarkProgressEvent = JSON.parse(event.data);
        setProgress(data);

        if (data.progress >= 1) {
          es.close();
          // Final poll to get complete results
          fetch(`/api/benchmarks/${runId}`)
            .then(res => res.json())
            .then((run: BenchmarkRun) => {
              setCurrentRun(run);
              setLoading(false);
              setProgress(null);
            })
            .catch(() => {});
        }
      } catch {
        // Ignore parse errors
      }
    };

    es.onerror = () => {
      es.close();
      // Fall back to polling (already running)
    };
  }, []);

  const fetchRun = useCallback(async (runId: string): Promise<BenchmarkRun | null> => {
    try {
      const runRes = await fetch(`/api/benchmarks/${runId}`);
      if (!runRes.ok) {
        return null;
      }

      return await runRes.json();
    } catch {
      return null;
    }
  }, []);

  const readErrorMessage = useCallback(async (res: Response): Promise<string> => {
    try {
      const data = await res.json() as { error?: string; message?: string };
      return data.error ?? data.message ?? `Failed to start benchmark: ${res.statusText}`;
    } catch {
      try {
        const text = await res.text();
        return text || `Failed to start benchmark: ${res.statusText}`;
      } catch {
        return `Failed to start benchmark: ${res.statusText}`;
      }
    }
  }, []);

  const startRun = useCallback(
    async (config: BenchmarkConfig) => {
      cleanup();
      setLoading(true);
      setError(null);
      setProgress(null);
      setCurrentRun(null);

      try {
        const res = await fetch('/api/benchmarks/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ config }),
        });
        if (!res.ok) {
          throw new Error(await readErrorMessage(res));
        }
        const { id: runId } = await res.json();

        setCurrentRun({
          id: runId,
          config,
          results: [],
          startedAt: new Date().toISOString(),
          status: 'running',
        });

        // Start live updates immediately, even if the initial fetch fails.
        subscribeSSE(runId);
        pollResults(runId);

        const run = await fetchRun(runId);
        if (run) {
          setCurrentRun(run);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to start benchmark');
        setLoading(false);
      }
    },
    [cleanup, subscribeSSE, pollResults, fetchRun, readErrorMessage]
  );

  const clearRun = useCallback(() => {
    cleanup();
    setCurrentRun(null);
    setProgress(null);
    setLoading(false);
    setError(null);
  }, [cleanup]);

  return { currentRun, progress, loading, error, startRun, clearRun };
}
