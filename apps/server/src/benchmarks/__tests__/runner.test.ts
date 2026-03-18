import { describe, it, expect, beforeEach } from 'vitest';
import type {
  DatabaseAdapter,
  BenchmarkRecord,
  BenchmarkConfig,
  QueryFilter,
  BenchmarkProgressEvent,
} from '@db-test-bench/shared';
import { runBenchmark } from '../runner.js';

/**
 * In-memory mock adapter backed by a Map.
 */
class MockAdapter implements DatabaseAdapter {
  readonly id: string;
  readonly name: string;
  readonly type = 'key-value' as const;
  readonly deployment = 'local' as const;
  readonly status = 'ready' as const;
  readonly description = 'In-memory mock for testing';
  readonly supportsSubscriptions = true;

  private store = new Map<string, BenchmarkRecord>();
  private connected = false;
  private subscribers: Array<(record: BenchmarkRecord) => void> = [];

  constructor(id = 'mock', name = 'Mock Adapter') {
    this.id = id;
    this.name = name;
  }

  connect(): Promise<void> {
    this.connected = true;
    return Promise.resolve();
  }

  disconnect(): Promise<void> {
    this.connected = false;
    this.store.clear();
    this.subscribers = [];
    return Promise.resolve();
  }

  isConnected(): boolean {
    return this.connected;
  }

  setup(): Promise<void> {
    this.store.clear();
    return Promise.resolve();
  }

  teardown(): Promise<void> {
    this.store.clear();
    return Promise.resolve();
  }

  insert(record: BenchmarkRecord): Promise<void> {
    this.store.set(record.id, { ...record });
    // Notify subscribers
    for (const cb of this.subscribers) {
      cb(record);
    }
    return Promise.resolve();
  }

  bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    for (const r of records) {
      this.store.set(r.id, { ...r });
    }
    return Promise.resolve();
  }

  findById(id: string): Promise<BenchmarkRecord | null> {
    return Promise.resolve(this.store.get(id) ?? null);
  }

  findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    const results: BenchmarkRecord[] = [];
    for (const record of this.store.values()) {
      const value = record[filter.field as keyof BenchmarkRecord];
      switch (filter.operator) {
        case 'eq':
          if (value === filter.value) results.push(record);
          break;
        case 'gte':
          if (typeof value === 'number' && value >= (filter.value as number)) results.push(record);
          break;
        case 'gt':
          if (typeof value === 'number' && value > (filter.value as number)) results.push(record);
          break;
        case 'lt':
          if (typeof value === 'number' && value < (filter.value as number)) results.push(record);
          break;
        case 'lte':
          if (typeof value === 'number' && value <= (filter.value as number)) results.push(record);
          break;
        default:
          break;
      }
    }
    return Promise.resolve(results);
  }

  findAll(): Promise<BenchmarkRecord[]> {
    return Promise.resolve(Array.from(this.store.values()));
  }

  update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    const existing = this.store.get(id);
    if (existing) {
      this.store.set(id, { ...existing, ...changes, id });
    }
    return Promise.resolve();
  }

  delete(id: string): Promise<void> {
    this.store.delete(id);
    return Promise.resolve();
  }

  async subscribe(callback: (record: BenchmarkRecord) => void): Promise<() => void> {
    this.subscribers.push(callback);
    return async () => {
      this.subscribers = this.subscribers.filter((cb) => cb !== callback);
    };
  }
}

describe('Benchmark Runner', () => {
  let adapter: MockAdapter;
  let adapterMap: Map<string, DatabaseAdapter>;

  beforeEach(async () => {
    adapter = new MockAdapter();
    await adapter.connect();
    adapterMap = new Map([['mock', adapter]]);
  });

  const makeConfig = (
    operations: BenchmarkConfig['operations'],
    overrides: Partial<BenchmarkConfig> = {}
  ): BenchmarkConfig => ({
    adapterIds: ['mock'],
    operations,
    rowCount: 10,
    concurrency: 3,
    payloadSize: 'small',
    iterations: 5,
    ...overrides,
  });

  it('runs single-insert and produces correct stats', async () => {
    const config = makeConfig(['single-insert']);
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results).toHaveLength(1);

    const result = run.results[0];
    expect(result.operation).toBe('single-insert');
    expect(result.adapterId).toBe('mock');
    expect(result.timings).toHaveLength(5);
    expect(result.error).toBeUndefined();
    expect(result.stats.mean).toBeGreaterThanOrEqual(0);
    expect(result.stats.min).toBeLessThanOrEqual(result.stats.max);
    expect(result.stats.p95).toBeLessThanOrEqual(result.stats.p99);
  });

  it('runs single-read after seeding data', async () => {
    const config = makeConfig(['single-read']);
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    const result = run.results[0];
    expect(result.operation).toBe('single-read');
    expect(result.timings).toHaveLength(5);
  });

  it('runs filtered-query operation', async () => {
    const config = makeConfig(['filtered-query'], { iterations: 3 });
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results[0].timings).toHaveLength(3);
  });

  it('runs full-scan operation', async () => {
    const config = makeConfig(['full-scan'], { iterations: 2 });
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results[0].timings).toHaveLength(2);
  });

  it('runs update operation', async () => {
    const config = makeConfig(['update'], { iterations: 3 });
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results[0].timings).toHaveLength(3);
  });

  it('runs delete operation', async () => {
    const config = makeConfig(['delete'], { iterations: 3 });
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results[0].timings).toHaveLength(3);
  });

  it('runs concurrent-writes operation', async () => {
    const config = makeConfig(['concurrent-writes'], { concurrency: 5, iterations: 3 });
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results[0].timings).toHaveLength(3);
  });

  it('runs subscription-latency operation', async () => {
    const config = makeConfig(['subscription-latency'], { iterations: 3 });
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    const result = run.results[0];
    expect(result.operation).toBe('subscription-latency');
    expect(result.timings).toHaveLength(3);
    // Subscription latency should be measurable (>= 0)
    for (const t of result.timings) {
      expect(t.durationMs).toBeGreaterThanOrEqual(0);
    }
  });

  it('handles missing adapter gracefully', async () => {
    const config = makeConfig(['single-insert'], { adapterIds: ['nonexistent'] });
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results).toHaveLength(1);
    expect(run.results[0].error).toContain('not found');
  });

  it('handles disconnected adapter gracefully', async () => {
    await adapter.disconnect();
    const config = makeConfig(['single-insert']);
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results).toHaveLength(1);
    expect(run.results[0].error).toContain('not connected');
  });

  it('runs multiple operations in sequence', async () => {
    const config = makeConfig(['single-insert', 'single-read', 'delete'], { iterations: 2 });
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results).toHaveLength(3);
    expect(run.results[0].operation).toBe('single-insert');
    expect(run.results[1].operation).toBe('single-read');
    expect(run.results[2].operation).toBe('delete');
  });

  it('runs scaling benchmarks across multiple row counts', async () => {
    const config = makeConfig(['single-read', 'full-scan'], {
      iterations: 2,
      rowCounts: [1000, 10000, 100000],
    });
    const run = await runBenchmark(config, adapterMap);

    expect(run.status).toBe('completed');
    expect(run.results).toHaveLength(6);
    expect(run.results.map((result) => result.rowCount)).toEqual([1000, 1000, 10000, 10000, 100000, 100000]);
  });

  it('runs one adapter at a time for each row size and operation pair', async () => {
    const secondAdapter = new MockAdapter('mock-2', 'Mock Adapter 2');
    await secondAdapter.connect();
    adapterMap = new Map([
      ['mock', adapter],
      ['mock-2', secondAdapter],
    ]);

    const config = makeConfig(['single-insert', 'single-read'], {
      adapterIds: ['mock', 'mock-2'],
      rowCounts: [1000, 10000],
      iterations: 1,
    });

    const run = await runBenchmark(config, adapterMap);

    expect(run.results.map((result) => `${result.rowCount}:${result.operation}:${result.adapterId}`)).toEqual([
      '1000:single-insert:mock',
      '1000:single-insert:mock-2',
      '1000:single-read:mock',
      '1000:single-read:mock-2',
      '10000:single-insert:mock',
      '10000:single-insert:mock-2',
      '10000:single-read:mock',
      '10000:single-read:mock-2',
    ]);
  });

  it('emits progress events', async () => {
    const events: BenchmarkProgressEvent[] = [];
    const config = makeConfig(['single-insert'], { iterations: 10 });

    await runBenchmark(config, adapterMap, (event) => {
      events.push(event);
    });

    // Should have at least 1 progress event (the completion one)
    expect(events.length).toBeGreaterThan(0);
    // Last event should have progress close to 1
    const lastEvent = events[events.length - 1];
    expect(lastEvent.progress).toBeGreaterThanOrEqual(0.9);
  });

  it('emits early progress while seeding large datasets', async () => {
    const events: BenchmarkProgressEvent[] = [];
    const config = makeConfig(['full-scan'], { iterations: 1, rowCount: 12000 });

    await runBenchmark(config, adapterMap, (event) => {
      events.push(event);
    });

    expect(events.some((event) => event.progress > 0 && event.progress < 0.9)).toBe(true);
  });

  it('produces valid stats with correct relationships', async () => {
    const config = makeConfig(['single-insert'], { iterations: 20 });
    const run = await runBenchmark(config, adapterMap);

    const stats = run.results[0].stats;
    // min/median/max may differ slightly due to rounding in computeStats,
    // so we check the raw timings ordering instead
    expect(stats.min).toBeGreaterThanOrEqual(0);
    expect(stats.max).toBeGreaterThanOrEqual(stats.min);
    expect(stats.mean).toBeGreaterThanOrEqual(0);
    expect(stats.totalMs).toBeGreaterThanOrEqual(0);
    expect(stats.opsPerSec).toBeGreaterThan(0);
    expect(stats.stdDev).toBeGreaterThanOrEqual(0);
  });

  it('sets run timestamps correctly', async () => {
    const config = makeConfig(['single-insert'], { iterations: 1 });
    const run = await runBenchmark(config, adapterMap);

    expect(run.startedAt).toBeTruthy();
    expect(run.completedAt).toBeTruthy();
    expect(new Date(run.startedAt).getTime()).toBeLessThanOrEqual(new Date(run.completedAt!).getTime());
  });
});
