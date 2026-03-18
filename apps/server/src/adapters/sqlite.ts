import Database from 'better-sqlite3';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

export class SQLiteAdapter implements DatabaseAdapter {
  readonly id = 'sqlite';
  readonly name = 'SQLite';
  readonly type = 'relational' as const;
  readonly deployment = 'local' as const;
  readonly status = 'ready' as const;
  readonly description = 'Embedded SQLite database via better-sqlite3. No external dependencies.';
  readonly supportsSubscriptions = false;

  private db: Database.Database | null = null;

  connect(): Promise<void> {
    this.db = new Database(':memory:');
    this.db.pragma('journal_mode = WAL');
    return Promise.resolve();
  }

  disconnect(): Promise<void> {
    this.db?.close();
    this.db = null;
    return Promise.resolve();
  }

  isConnected(): boolean {
    return this.db !== null;
  }

  setup(): Promise<void> {
    this.assertConnected();
    this.db!.exec(`
      CREATE TABLE IF NOT EXISTS benchmark_records (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        age INTEGER NOT NULL,
        score REAL NOT NULL,
        tags TEXT NOT NULL,
        metadata TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    return Promise.resolve();
  }

  teardown(): Promise<void> {
    this.assertConnected();
    this.db!.exec('DROP TABLE IF EXISTS benchmark_records');
    return Promise.resolve();
  }

  insert(record: BenchmarkRecord): Promise<void> {
    this.assertConnected();
    const stmt = this.db!.prepare(
      'INSERT INTO benchmark_records (id, name, email, age, score, tags, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    stmt.run(
      record.id,
      record.name,
      record.email,
      record.age,
      record.score,
      JSON.stringify(record.tags),
      JSON.stringify(record.metadata),
      record.created_at
    );
    return Promise.resolve();
  }

  bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    this.assertConnected();
    const stmt = this.db!.prepare(
      'INSERT INTO benchmark_records (id, name, email, age, score, tags, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertMany = this.db!.transaction((recs: BenchmarkRecord[]) => {
      for (const r of recs) {
        stmt.run(r.id, r.name, r.email, r.age, r.score, JSON.stringify(r.tags), JSON.stringify(r.metadata), r.created_at);
      }
    });
    insertMany(records);
    return Promise.resolve();
  }

  findById(id: string): Promise<BenchmarkRecord | null> {
    this.assertConnected();
    const row = this.db!.prepare('SELECT * FROM benchmark_records WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return Promise.resolve(row ? this.rowToRecord(row) : null);
  }

  findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const { sql, params } = this.buildFilterClause(filter);
    const rows = this.db!.prepare(`SELECT * FROM benchmark_records WHERE ${sql}`).all(...params) as Record<string, unknown>[];
    return Promise.resolve(rows.map((r) => this.rowToRecord(r)));
  }

  findAll(): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const rows = this.db!.prepare('SELECT * FROM benchmark_records').all() as Record<string, unknown>[];
    return Promise.resolve(rows.map((r) => this.rowToRecord(r)));
  }

  update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    this.assertConnected();
    const fields: string[] = [];
    const values: unknown[] = [];

    for (const [key, value] of Object.entries(changes)) {
      if (key === 'id') continue;
      fields.push(`${key} = ?`);
      if (key === 'tags' || key === 'metadata') {
        values.push(JSON.stringify(value));
      } else {
        values.push(value);
      }
    }

    if (fields.length > 0) {
      values.push(id);
      this.db!.prepare(`UPDATE benchmark_records SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    }
    return Promise.resolve();
  }

  delete(id: string): Promise<void> {
    this.assertConnected();
    this.db!.prepare('DELETE FROM benchmark_records WHERE id = ?').run(id);
    return Promise.resolve();
  }

  private assertConnected(): void {
    if (!this.db) {
      throw new Error('SQLite adapter is not connected. Call connect() first.');
    }
  }

  private rowToRecord(row: Record<string, unknown>): BenchmarkRecord {
    return {
      id: row.id as string,
      name: row.name as string,
      email: row.email as string,
      age: row.age as number,
      score: row.score as number,
      tags: JSON.parse(row.tags as string),
      metadata: JSON.parse(row.metadata as string),
      created_at: row.created_at as string,
    };
  }

  private buildFilterClause(filter: QueryFilter): { sql: string; params: unknown[] } {
    const field = filter.field as string;

    switch (filter.operator) {
      case 'eq':
        return { sql: `${field} = ?`, params: [filter.value] };
      case 'gt':
        return { sql: `${field} > ?`, params: [filter.value] };
      case 'gte':
        return { sql: `${field} >= ?`, params: [filter.value] };
      case 'lt':
        return { sql: `${field} < ?`, params: [filter.value] };
      case 'lte':
        return { sql: `${field} <= ?`, params: [filter.value] };
      case 'in': {
        const values = filter.value as unknown[];
        const placeholders = values.map(() => '?').join(', ');
        return { sql: `${field} IN (${placeholders})`, params: values };
      }
      case 'contains':
        return { sql: `${field} LIKE ?`, params: [`%${filter.value}%`] };
      default:
        throw new Error(`Unsupported operator: ${filter.operator}`);
    }
  }
}
