import { useState, useEffect, useCallback } from 'react';
import type { BenchmarkRun } from '@db-test-bench/shared';

interface UseHistoryReturn {
  runs: BenchmarkRun[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  getRun: (id: string) => Promise<BenchmarkRun>;
}

export function useHistory(): UseHistoryReturn {
  const [runs, setRuns] = useState<BenchmarkRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchRuns = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/benchmarks');
      if (!res.ok) throw new Error(`Failed to fetch history: ${res.statusText}`);
      const data: BenchmarkRun[] = await res.json();
      setRuns(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRuns();
  }, [fetchRuns]);

  const getRun = useCallback(async (id: string): Promise<BenchmarkRun> => {
    const res = await fetch(`/api/benchmarks/${id}`);
    if (!res.ok) throw new Error(`Failed to fetch run: ${res.statusText}`);
    return res.json();
  }, []);

  return { runs, loading, error, refresh: fetchRuns, getRun };
}
