import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

/**
 * SpacetimeDB adapter — connects to a SpacetimeDB module via WebSocket.
 *
 * Requires environment variables:
 *   - SPACETIMEDB_HOST (e.g., https://maincloud.spacetimedb.com)
 *   - SPACETIMEDB_MODULE (e.g., dbtestbench-f2t5d)
 *
 * SpacetimeDB architecture:
 *   - All writes happen via "reducers" (server-side functions in WASM)
 *   - All reads happen via subscriptions (client-side cache)
 *   - The client maintains an in-memory replica of subscribed tables
 */
export class SpacetimeDBAdapter implements DatabaseAdapter {
  readonly id = 'spacetimedb';
  readonly name = 'SpacetimeDB';
  readonly type = 'realtime' as const;
  readonly deployment = 'local' as const;
  readonly status = 'experimental' as const;
  readonly description = 'SpacetimeDB with WASM reducers via WebSocket. Requires SPACETIMEDB_HOST and SPACETIMEDB_MODULE.';
  readonly supportsSubscriptions = true;

  private conn: any = null;
  private _connected = false;
  private token: string | null = null;

  async connect(): Promise<void> {
    const host = process.env.SPACETIMEDB_HOST;
    const moduleName = process.env.SPACETIMEDB_MODULE;

    if (!host) {
      throw new Error('SpacetimeDB adapter requires SPACETIMEDB_HOST environment variable.');
    }
    if (!moduleName) {
      throw new Error('SpacetimeDB adapter requires SPACETIMEDB_MODULE environment variable.');
    }

    // Dynamic import to avoid TS portability issues with generated bindings
    const { DbConnection } = await import('./spacetimedb-bindings/index.js');

    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('SpacetimeDB connection timed out after 15s'));
      }, 15000);

      try {
        const builder = DbConnection.builder()
          .withUri(host)
          .withDatabaseName(moduleName)
          .onConnect((_ctx: unknown, _identity: unknown, token: string) => {
            this.token = token;
            this._connected = true;

            // Subscribe to the benchmark_record table
            this.conn.subscriptionBuilder()
              .onApplied(() => {
                clearTimeout(timeout);
                resolve();
              })
              .onError((error: unknown) => {
                clearTimeout(timeout);
                reject(new Error(`Subscription failed: ${error}`));
              })
              .subscribe('SELECT * FROM benchmark_record');
          })
          .onConnectError((_ctx: unknown, error: unknown) => {
            clearTimeout(timeout);
            reject(new Error(`SpacetimeDB connection failed: ${error}`));
          })
          .onDisconnect(() => {
            this._connected = false;
          });

        if (this.token) {
          builder.withToken(this.token);
        }

        this.conn = builder.build();
      } catch (err) {
        clearTimeout(timeout);
        reject(err);
      }
    });
  }

  async disconnect(): Promise<void> {
    if (this.conn) {
      this.conn.disconnect();
      this.conn = null;
    }
    this._connected = false;
  }

  isConnected(): boolean {
    return this._connected;
  }

  async setup(): Promise<void> {
    // Tables are defined in the WASM module — nothing to create
  }

  async teardown(): Promise<void> {
    this.assertConnected();
    await this.callReducer('delete_all_records');
    // Wait for the subscription cache to sync
    await this.waitForSync(500);
  }

  async insert(record: BenchmarkRecord): Promise<void> {
    this.assertConnected();
    await this.callReducer('insert_record',
      record.id,
      record.name,
      record.email,
      record.age,
      record.score,
      JSON.stringify(record.tags),
      JSON.stringify(record.metadata),
      record.created_at,
    );
  }

  async bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    this.assertConnected();
    const payload = JSON.stringify(records.map(r => ({
      id: r.id,
      name: r.name,
      email: r.email,
      age: r.age,
      score: r.score,
      tags: r.tags,
      metadata: r.metadata,
      created_at: r.created_at,
    })));
    await this.callReducer('bulk_insert_records', payload);
  }

  async findById(id: string): Promise<BenchmarkRecord | null> {
    this.assertConnected();
    const row = this.conn.db.benchmark_record.id.find(id);
    if (!row) return null;
    return this.rowToRecord(row);
  }

  async findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const all = this.getAllFromCache();
    return all.filter(record => {
      const value = record[filter.field];
      switch (filter.operator) {
        case 'eq': return value === filter.value;
        case 'gt': return (value as number) > (filter.value as number);
        case 'gte': return (value as number) >= (filter.value as number);
        case 'lt': return (value as number) < (filter.value as number);
        case 'lte': return (value as number) <= (filter.value as number);
        case 'in': return (filter.value as unknown[]).includes(value);
        case 'contains': return typeof value === 'string' && value.includes(filter.value as string);
        default: return false;
      }
    });
  }

  async findAll(): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    return this.getAllFromCache();
  }

  async update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    this.assertConnected();
    const existing = await this.findById(id);
    if (!existing) return;
    const merged = { ...existing, ...changes, id };
    await this.callReducer('update_record',
      merged.id,
      merged.name,
      merged.email,
      merged.age,
      merged.score,
      JSON.stringify(merged.tags),
      JSON.stringify(merged.metadata),
      merged.created_at,
    );
  }

  async delete(id: string): Promise<void> {
    this.assertConnected();
    await this.callReducer('delete_record', id);
  }

  async subscribe(callback: (record: BenchmarkRecord) => void): Promise<() => void> {
    this.assertConnected();
    const handle = this.conn.db.benchmark_record.onInsert((_ctx: unknown, row: any) => {
      callback(this.rowToRecord(row));
    });

    return async () => {
      if (handle && typeof handle === 'function') {
        handle();
      }
    };
  }

  // ── Private helpers ──

  private getAllFromCache(): BenchmarkRecord[] {
    const rows = Array.from(this.conn.db.benchmark_record.iter());
    return rows.map((row: any) => this.rowToRecord(row));
  }

  private rowToRecord(row: any): BenchmarkRecord {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      age: row.age,
      score: row.score,
      tags: this.safeJsonParse(row.tagsJson, []),
      metadata: this.safeJsonParse(row.metadataJson, {}),
      created_at: row.createdAt,
    };
  }

  private safeJsonParse(str: string, fallback: any): any {
    try {
      return JSON.parse(str);
    } catch {
      return fallback;
    }
  }

  private async callReducer(name: string, ...args: any[]): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      try {
        const reducers = this.conn.reducers;
        const camelName = name.replace(/_([a-z])/g, (_: string, c: string) => c.toUpperCase());
        if (typeof reducers[camelName] !== 'function') {
          throw new Error(`Reducer "${camelName}" not found`);
        }
        reducers[camelName](...args);
        // Reducers are fire-and-forget over WebSocket — short delay to ensure message is sent
        setTimeout(resolve, 5);
      } catch (err) {
        reject(err);
      }
    });
  }

  private waitForSync(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private assertConnected(): void {
    if (!this._connected || !this.conn) {
      throw new Error('SpacetimeDB adapter is not connected. Call connect() first.');
    }
  }
}
