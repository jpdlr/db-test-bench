import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';
import { registerAdapterRoutes } from '../adapters.js';

class MockAdapter implements DatabaseAdapter {
  readonly id = 'postgresql';
  readonly name = 'PostgreSQL';
  readonly type = 'relational' as const;
  readonly deployment = 'local' as const;
  readonly status = 'ready' as const;
  readonly description = 'Test PostgreSQL adapter';
  readonly supportsSubscriptions = false;

  private connected = false;

  constructor(private readonly shouldFail = false) {}

  async connect(): Promise<void> {
    if (this.shouldFail) {
      throw new Error('PostgreSQL adapter requires POSTGRES_URL or DATABASE_URL.');
    }

    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async setup(): Promise<void> {}
  async teardown(): Promise<void> {}
  async insert(_record: BenchmarkRecord): Promise<void> {}
  async bulkInsert(_records: BenchmarkRecord[]): Promise<void> {}
  async findById(_id: string): Promise<BenchmarkRecord | null> { return null; }
  async findByFilter(_filter: QueryFilter): Promise<BenchmarkRecord[]> { return []; }
  async findAll(): Promise<BenchmarkRecord[]> { return []; }
  async update(_id: string, _changes: Partial<BenchmarkRecord>): Promise<void> {}
  async delete(_id: string): Promise<void> {}
}

describe('adapter routes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns adapter metadata including deployment and status', async () => {
    const app = Fastify();
    registerAdapterRoutes(app, new Map([['postgresql', new MockAdapter()]]));

    const response = await app.inject({
      method: 'GET',
      url: '/api/adapters',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      expect.objectContaining({
        id: 'postgresql',
        deployment: 'local',
        status: 'ready',
      }),
    ]);
  });

  it('returns the underlying connect error message', async () => {
    const app = Fastify();
    registerAdapterRoutes(app, new Map([['postgresql', new MockAdapter(true)]]));

    const response = await app.inject({
      method: 'POST',
      url: '/api/adapters/postgresql/connect',
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: 'PostgreSQL adapter requires POSTGRES_URL or DATABASE_URL.',
    });
  });

  it('connects an adapter successfully', async () => {
    const app = Fastify();
    registerAdapterRoutes(app, new Map([['postgresql', new MockAdapter()]]));

    const response = await app.inject({
      method: 'POST',
      url: '/api/adapters/postgresql/connect',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      message: 'Connected',
      id: 'postgresql',
    });
  });
});
