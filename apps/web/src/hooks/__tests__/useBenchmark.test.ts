import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBenchmark } from '../useBenchmark';

class MockEventSource {
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(_url: string) {}

  close() {}
}

describe('useBenchmark', () => {
  beforeEach(() => {
    vi.stubGlobal('EventSource', MockEventSource);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps a pending run visible even if the initial run fetch fails', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'run-123', status: 'running' }),
      })
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'run-123', results: [], status: 'running' }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useBenchmark());

    await act(async () => {
      await result.current.startRun({
        adapterIds: ['sqlite'],
        operations: ['single-insert'],
        rowCount: 1000,
        rowCounts: [1000],
        concurrency: 1,
        payloadSize: 'small',
        iterations: 1,
      });
    });

    expect(result.current.currentRun).toEqual(
      expect.objectContaining({
        id: 'run-123',
        status: 'running',
      })
    );
    expect(result.current.error).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('/api/benchmarks/run', expect.any(Object));
    expect(fetchMock).toHaveBeenCalledWith('/api/benchmarks/run-123');
  });
});
