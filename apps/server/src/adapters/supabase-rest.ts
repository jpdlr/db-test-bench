import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

/**
 * Supabase REST adapter — uses the PostgREST API via @supabase/supabase-js.
 *
 * Requires environment variables:
 *   - SUPABASE_URL
 *   - SUPABASE_ANON_KEY
 *
 * IMPORTANT: The `benchmark_records` table must already exist in your Supabase
 * project. Create it via the Supabase dashboard or SQL editor:
 *
 * ```sql
 * CREATE TABLE benchmark_records (
 *   id TEXT PRIMARY KEY,
 *   name TEXT NOT NULL,
 *   email TEXT NOT NULL,
 *   age INTEGER NOT NULL,
 *   score DOUBLE PRECISION NOT NULL,
 *   tags JSONB NOT NULL DEFAULT '[]',
 *   metadata JSONB NOT NULL DEFAULT '{}',
 *   created_at TIMESTAMPTZ NOT NULL DEFAULT now()
 * );
 * ALTER TABLE benchmark_records ENABLE ROW LEVEL SECURITY;
 * CREATE POLICY "Allow all" ON benchmark_records FOR ALL USING (true) WITH CHECK (true);
 * ```
 */
export class SupabaseRestAdapter implements DatabaseAdapter {
  readonly id = 'supabase-rest';
  readonly name = 'Supabase REST';
  readonly type = 'relational' as const;
  readonly deployment = 'cloud' as const;
  readonly status = 'ready' as const;
  readonly description = 'Supabase via PostgREST API. Requires SUPABASE_URL and SUPABASE_ANON_KEY.';
  readonly supportsSubscriptions = false;

  private client: SupabaseClient | null = null;
  private connected = false;
  private readonly TABLE = 'benchmark_records';

  async connect(): Promise<void> {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_ANON_KEY;

    if (!url || !key) {
      throw new Error(
        'Supabase REST adapter requires SUPABASE_URL and SUPABASE_ANON_KEY environment variables.'
      );
    }

    this.client = createClient(url, key);

    // Verify the table exists by trying a lightweight query
    const { error } = await this.client.from(this.TABLE).select('id').limit(1);
    if (error) {
      this.client = null;
      throw new Error(`Supabase REST: table '${this.TABLE}' not accessible — ${error.message}. Create it via the Supabase SQL Editor.`);
    }

    this.connected = true;
  }

  disconnect(): Promise<void> {
    this.client = null;
    this.connected = false;
    return Promise.resolve();
  }

  isConnected(): boolean {
    return this.connected;
  }

  async setup(): Promise<void> {
    // Table must already exist in Supabase. This is a no-op.
  }

  async teardown(): Promise<void> {
    this.assertConnected();
    const { error } = await this.client!.from(this.TABLE).delete().neq('id', '');
    if (error) throw new Error(`Teardown failed: ${error.message}`);
  }

  async insert(record: BenchmarkRecord): Promise<void> {
    this.assertConnected();
    const { error } = await this.client!.from(this.TABLE).insert(record);
    if (error) throw new Error(`Insert failed: ${error.message}`);
  }

  async bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    this.assertConnected();
    const { error } = await this.client!.from(this.TABLE).insert(records);
    if (error) throw new Error(`Bulk insert failed: ${error.message}`);
  }

  async findById(id: string): Promise<BenchmarkRecord | null> {
    this.assertConnected();
    const { data, error } = await this.client!
      .from(this.TABLE)
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(`findById failed: ${error.message}`);
    return (data as BenchmarkRecord) ?? null;
  }

  async findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    let query = this.client!.from(this.TABLE).select('*');
    const field = filter.field as string;

    switch (filter.operator) {
      case 'eq':
        query = query.eq(field, filter.value);
        break;
      case 'gt':
        query = query.gt(field, filter.value);
        break;
      case 'gte':
        query = query.gte(field, filter.value);
        break;
      case 'lt':
        query = query.lt(field, filter.value);
        break;
      case 'lte':
        query = query.lte(field, filter.value);
        break;
      case 'in':
        query = query.in(field, filter.value as unknown[]);
        break;
      case 'contains':
        query = query.ilike(field, `%${filter.value}%`);
        break;
    }

    const { data, error } = await query;
    if (error) throw new Error(`findByFilter failed: ${error.message}`);
    return (data as BenchmarkRecord[]) ?? [];
  }

  async findAll(): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const { data, error } = await this.client!.from(this.TABLE).select('*');
    if (error) throw new Error(`findAll failed: ${error.message}`);
    return (data as BenchmarkRecord[]) ?? [];
  }

  async update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    this.assertConnected();
    const { error } = await this.client!.from(this.TABLE).update(changes).eq('id', id);
    if (error) throw new Error(`Update failed: ${error.message}`);
  }

  async delete(id: string): Promise<void> {
    this.assertConnected();
    const { error } = await this.client!.from(this.TABLE).delete().eq('id', id);
    if (error) throw new Error(`Delete failed: ${error.message}`);
  }

  private assertConnected(): void {
    if (!this.connected || !this.client) {
      throw new Error('Supabase REST adapter is not connected. Call connect() first.');
    }
  }
}
