import { createClient, SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

/**
 * Supabase Realtime adapter — CRUD via PostgREST, subscriptions via Realtime channels.
 *
 * Requires environment variables:
 *   - SUPABASE_URL
 *   - SUPABASE_ANON_KEY
 *
 * The `benchmark_records` table must already exist (see supabase-rest.ts for schema).
 * Additionally, Realtime must be enabled for the table in Supabase dashboard.
 */
export class SupabaseRealtimeAdapter implements DatabaseAdapter {
  readonly id = 'supabase-realtime';
  readonly name = 'Supabase Realtime';
  readonly type = 'realtime' as const;
  readonly deployment = 'cloud' as const;
  readonly status = 'ready' as const;
  readonly description = 'Supabase with Realtime subscriptions. Requires SUPABASE_URL and SUPABASE_ANON_KEY.';
  readonly supportsSubscriptions = true;

  private client: SupabaseClient | null = null;
  private connected = false;
  private channels: RealtimeChannel[] = [];
  private readonly TABLE = 'benchmark_records';

  connect(): Promise<void> {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_ANON_KEY;

    if (!url || !key) {
      throw new Error(
        'Supabase Realtime adapter requires SUPABASE_URL and SUPABASE_ANON_KEY environment variables.'
      );
    }

    this.client = createClient(url, key);
    this.connected = true;
    return Promise.resolve();
  }

  async disconnect(): Promise<void> {
    for (const channel of this.channels) {
      await this.client?.removeChannel(channel);
    }
    this.channels = [];
    this.client = null;
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async setup(): Promise<void> {
    // Table must already exist in Supabase.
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

  async subscribe(callback: (record: BenchmarkRecord) => void): Promise<() => void> {
    this.assertConnected();

    const channel = this.client!
      .channel(`benchmark-records-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: this.TABLE },
        (payload) => {
          callback(payload.new as BenchmarkRecord);
        }
      )
      .subscribe();

    this.channels.push(channel);

    return async () => {
      await this.client?.removeChannel(channel);
      this.channels = this.channels.filter((c) => c !== channel);
    };
  }

  private assertConnected(): void {
    if (!this.connected || !this.client) {
      throw new Error('Supabase Realtime adapter is not connected. Call connect() first.');
    }
  }
}
