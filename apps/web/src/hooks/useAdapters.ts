import { useState, useEffect, useCallback, useRef } from 'react';
import type { AdapterInfo } from '@db-test-bench/shared';

interface UseAdaptersReturn {
  adapters: AdapterInfo[];
  loading: boolean;
  error: string | null;
  connect: (id: string) => Promise<void>;
  disconnect: (id: string) => Promise<void>;
  connectAll: (ids?: string[]) => Promise<void>;
  disconnectAll: (ids?: string[]) => Promise<void>;
  refresh: () => Promise<void>;
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json() as { error?: string; message?: string };
    return data.error ?? data.message ?? fallback;
  } catch {
    try {
      const text = await res.text();
      return text || fallback;
    } catch {
      return fallback;
    }
  }
}

export function useAdapters(): UseAdaptersReturn {
  const [adapters, setAdapters] = useState<AdapterInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval>>();

  const fetchAdapters = useCallback(async () => {
    try {
      const res = await fetch('/api/adapters');
      if (!res.ok) throw new Error(`Failed to fetch adapters: ${res.statusText}`);
      const data: AdapterInfo[] = await res.json();
      setAdapters(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch adapters');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAdapters();
    intervalRef.current = setInterval(fetchAdapters, 10000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchAdapters]);

  const connect = useCallback(async (id: string) => {
    const res = await fetch(`/api/adapters/${id}/connect`, { method: 'POST' });
    if (!res.ok) {
      const message = await readErrorMessage(res, `Failed to connect adapter: ${res.statusText}`);
      setError(message);
      throw new Error(message);
    }
    setAdapters((prev) =>
      prev.map((a) => (a.id === id ? { ...a, connected: true } : a))
    );
    setError(null);
  }, []);

  const disconnect = useCallback(async (id: string) => {
    const res = await fetch(`/api/adapters/${id}/disconnect`, { method: 'POST' });
    if (!res.ok) {
      const message = await readErrorMessage(res, `Failed to disconnect adapter: ${res.statusText}`);
      setError(message);
      throw new Error(message);
    }
    setAdapters((prev) =>
      prev.map((a) => (a.id === id ? { ...a, connected: false } : a))
    );
    setError(null);
  }, []);

  const connectAll = useCallback(async (ids?: string[]) => {
    const targetIds = ids ?? adapters.filter((adapter) => !adapter.connected && adapter.status !== 'planned').map((adapter) => adapter.id);
    for (const id of targetIds) {
      await connect(id);
    }
  }, [adapters, connect]);

  const disconnectAll = useCallback(async (ids?: string[]) => {
    const targetIds = ids ?? adapters.filter((adapter) => adapter.connected).map((adapter) => adapter.id);
    for (const id of targetIds) {
      await disconnect(id);
    }
  }, [adapters, disconnect]);

  return { adapters, loading, error, connect, disconnect, connectAll, disconnectAll, refresh: fetchAdapters };
}
