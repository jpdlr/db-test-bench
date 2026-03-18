import pg from 'pg';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

const { Pool } = pg;

/**
 * Supabase Direct adapter — connects to the Postgres database directly via `pg`.
 *
 * Requires environment variable:
 *   - SUPABASE_DB_URL (e.g., postgres://user:pass@db.xxx.supabase.co:5432/postgres)
 */
export class SupabaseDirectAdapter implements DatabaseAdapter {
  readonly id = 'supabase-direct';
  readonly name = 'Supabase Direct (Postgres)';
  readonly type = 'relational' as const;
  readonly deployment = 'cloud' as const;
  readonly status = 'ready' as const;
  readonly description = 'Direct Postgres connection to Supabase via pg. Requires SUPABASE_DB_URL.';
  readonly supportsSubscriptions = false;

  private pool: pg.Pool | null = null;

  async connect(): Promise<void> {
    const connectionString = process.env.SUPABASE_DB_URL;
    if (!connectionString) {
      throw new Error('Supabase Direct adapter requires SUPABASE_DB_URL environment variable.');
    }

    this.pool = new Pool({
      connectionString,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 10000,
    });

    // Test the connection immediately so failures show in the Dashboard
    const client = await this.pool.connect();
    client.release();
  }

  async disconnect(): Promise<void> {
    await this.pool?.end();
    this.pool = null;
  }

  isConnected(): boolean {
    return this.pool !== null;
  }

  async setup(): Promise<void> {
    this.assertConnected();
    // Table is pre-created — just clear any leftover data
    await this.pool!.query('DELETE FROM benchmark_records');
  }

  async teardown(): Promise<void> {
    this.assertConnected();
    // Only delete rows, never drop the table (shared with REST/Realtime adapters)
    await this.pool!.query('DELETE FROM benchmark_records');
  }

  async insert(record: BenchmarkRecord): Promise<void> {
    this.assertConnected();
    await this.pool!.query(
      'INSERT INTO benchmark_records (id, name, email, age, score, tags, metadata, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [record.id, record.name, record.email, record.age, record.score, JSON.stringify(record.tags), JSON.stringify(record.metadata), record.created_at]
    );
  }

  async bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    this.assertConnected();
    // Build a single multi-row INSERT for performance over remote connections
    const values: unknown[] = [];
    const placeholders: string[] = [];
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const base = i * 8;
      placeholders.push(`($${base+1}, $${base+2}, $${base+3}, $${base+4}, $${base+5}, $${base+6}, $${base+7}, $${base+8})`);
      values.push(r.id, r.name, r.email, r.age, r.score, JSON.stringify(r.tags), JSON.stringify(r.metadata), r.created_at);
    }
    await this.pool!.query(
      `INSERT INTO benchmark_records (id, name, email, age, score, tags, metadata, created_at) VALUES ${placeholders.join(', ')}`,
      values
    );
  }

  async findById(id: string): Promise<BenchmarkRecord | null> {
    this.assertConnected();
    const { rows } = await this.pool!.query('SELECT * FROM benchmark_records WHERE id = $1', [id]);
    return rows.length > 0 ? this.rowToRecord(rows[0]) : null;
  }

  async findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const { sql, params } = this.buildFilterClause(filter);
    const { rows } = await this.pool!.query(`SELECT * FROM benchmark_records WHERE ${sql}`, params);
    return rows.map((r: Record<string, unknown>) => this.rowToRecord(r));
  }

  async findAll(): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const { rows } = await this.pool!.query('SELECT * FROM benchmark_records');
    return rows.map((r: Record<string, unknown>) => this.rowToRecord(r));
  }

  async update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    this.assertConnected();
    const fields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    for (const [key, value] of Object.entries(changes)) {
      if (key === 'id') continue;
      fields.push(`${key} = $${paramIndex++}`);
      if (key === 'tags' || key === 'metadata') {
        values.push(JSON.stringify(value));
      } else {
        values.push(value);
      }
    }

    if (fields.length > 0) {
      values.push(id);
      await this.pool!.query(
        `UPDATE benchmark_records SET ${fields.join(', ')} WHERE id = $${paramIndex}`,
        values
      );
    }
  }

  async delete(id: string): Promise<void> {
    this.assertConnected();
    await this.pool!.query('DELETE FROM benchmark_records WHERE id = $1', [id]);
  }

  private assertConnected(): void {
    if (!this.pool) {
      throw new Error('Supabase Direct adapter is not connected. Call connect() first.');
    }
  }

  private rowToRecord(row: Record<string, unknown>): BenchmarkRecord {
    return {
      id: row.id as string,
      name: row.name as string,
      email: row.email as string,
      age: row.age as number,
      score: row.score as number,
      tags: typeof row.tags === 'string' ? JSON.parse(row.tags) : row.tags as string[],
      metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata as Record<string, unknown>,
      created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at as string,
    };
  }

  private buildFilterClause(filter: QueryFilter): { sql: string; params: unknown[] } {
    const field = filter.field as string;

    switch (filter.operator) {
      case 'eq':
        return { sql: `${field} = $1`, params: [filter.value] };
      case 'gt':
        return { sql: `${field} > $1`, params: [filter.value] };
      case 'gte':
        return { sql: `${field} >= $1`, params: [filter.value] };
      case 'lt':
        return { sql: `${field} < $1`, params: [filter.value] };
      case 'lte':
        return { sql: `${field} <= $1`, params: [filter.value] };
      case 'in': {
        const values = filter.value as unknown[];
        const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
        return { sql: `${field} IN (${placeholders})`, params: values };
      }
      case 'contains':
        return { sql: `${field} ILIKE $1`, params: [`%${filter.value}%`] };
      default:
        throw new Error(`Unsupported operator: ${filter.operator}`);
    }
  }
}
