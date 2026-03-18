import { execFile as execFileCallback } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import pg from 'pg';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

const { Pool } = pg;
const execFile = promisify(execFileCallback);

const POSTGRES_BIN_DIR_CANDIDATES = [
  process.env.POSTGRES_BIN_DIR,
  '/opt/homebrew/opt/postgresql@17/bin',
  '/opt/homebrew/opt/postgresql/bin',
  '/usr/local/opt/postgresql@17/bin',
  '/usr/local/opt/postgresql/bin',
].filter((value): value is string => Boolean(value));

interface LocalPostgresInstance {
  dataDir: string;
  port: number;
  dbName: string;
  user: string;
  pgCtlPath: string;
}

export class PostgreSQLAdapter implements DatabaseAdapter {
  readonly id = 'postgresql';
  readonly name = 'PostgreSQL';
  readonly type = 'relational' as const;
  readonly deployment = 'local' as const;
  readonly status = 'ready' as const;
  readonly description = 'Direct PostgreSQL via pg. Uses POSTGRES_URL or DATABASE_URL, or auto-starts a disposable local PostgreSQL 17 instance.';
  readonly supportsSubscriptions = false;

  private pool: pg.Pool | null = null;
  private connectionString: string | null = null;
  private localInstance: LocalPostgresInstance | null = null;

  async connect(): Promise<void> {
    if (this.pool) return;

    this.connectionString = process.env.POSTGRES_URL ?? process.env.DATABASE_URL ?? null;

    if (!this.connectionString) {
      await this.bootstrapLocalInstance();
    }

    this.pool = new Pool({
      connectionString: this.connectionString!,
      connectionTimeoutMillis: 10000,
    });

    try {
      const client = await this.pool.connect();
      client.release();
      await this.ensureSchema();
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    await this.pool?.end();
    this.pool = null;
    this.connectionString = null;

    if (this.localInstance) {
      const instance = this.localInstance;
      this.localInstance = null;

      try {
        await execFile(instance.pgCtlPath, ['-D', instance.dataDir, '-m', 'immediate', 'stop']);
      } catch {
        // Best-effort cleanup.
      }

      await rm(instance.dataDir, { recursive: true, force: true });
    }
  }

  isConnected(): boolean {
    return this.pool !== null;
  }

  async setup(): Promise<void> {
    this.assertConnected();
    await this.ensureSchema();
    await this.pool!.query('DELETE FROM benchmark_records');
  }

  async teardown(): Promise<void> {
    this.assertConnected();
    await this.pool!.query('DELETE FROM benchmark_records');
  }

  async insert(record: BenchmarkRecord): Promise<void> {
    this.assertConnected();
    await this.pool!.query(
      'INSERT INTO benchmark_records (id, name, email, age, score, tags, metadata, created_at) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)',
      [record.id, record.name, record.email, record.age, record.score, JSON.stringify(record.tags), JSON.stringify(record.metadata), record.created_at]
    );
  }

  async bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    this.assertConnected();
    const values: unknown[] = [];
    const placeholders: string[] = [];

    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      const base = i * 8;
      placeholders.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}::jsonb, $${base + 7}::jsonb, $${base + 8})`);
      values.push(
        record.id,
        record.name,
        record.email,
        record.age,
        record.score,
        JSON.stringify(record.tags),
        JSON.stringify(record.metadata),
        record.created_at
      );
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
    return rows.map((row: Record<string, unknown>) => this.rowToRecord(row));
  }

  async findAll(): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const { rows } = await this.pool!.query('SELECT * FROM benchmark_records');
    return rows.map((row: Record<string, unknown>) => this.rowToRecord(row));
  }

  async update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    this.assertConnected();
    const fields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    for (const [key, value] of Object.entries(changes)) {
      if (key === 'id') continue;
      if (key === 'tags' || key === 'metadata') {
        fields.push(`${key} = $${paramIndex++}::jsonb`);
        values.push(JSON.stringify(value));
      } else {
        fields.push(`${key} = $${paramIndex++}`);
        values.push(value);
      }
    }

    if (fields.length === 0) return;

    values.push(id);
    await this.pool!.query(
      `UPDATE benchmark_records SET ${fields.join(', ')} WHERE id = $${paramIndex}`,
      values
    );
  }

  async delete(id: string): Promise<void> {
    this.assertConnected();
    await this.pool!.query('DELETE FROM benchmark_records WHERE id = $1', [id]);
  }

  private assertConnected(): void {
    if (!this.pool) {
      throw new Error('PostgreSQL adapter is not connected. Call connect() first.');
    }
  }

  private async ensureSchema(): Promise<void> {
    this.assertConnected();
    await this.pool!.query(`
      CREATE TABLE IF NOT EXISTS benchmark_records (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        age INTEGER NOT NULL,
        score DOUBLE PRECISION NOT NULL,
        tags JSONB NOT NULL DEFAULT '[]'::jsonb,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL
      )
    `);
  }

  private async bootstrapLocalInstance(): Promise<void> {
    const initdbPath = await resolveBinaryPath('initdb');
    const pgCtlPath = await resolveBinaryPath('pg_ctl');
    const createdbPath = await resolveBinaryPath('createdb');

    const dataDir = await mkdtemp(join(tmpdir(), 'db-test-bench-pg-'));
    const port = await reservePort();
    const user = 'postgres';
    const dbName = 'db_test_bench';

    try {
      await execFile(initdbPath, ['-D', dataDir, '-U', user, '-A', 'trust']);
      await execFile(pgCtlPath, ['-D', dataDir, '-l', join(dataDir, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1`, 'start']);

      await waitForServer(`postgresql://${user}@127.0.0.1:${port}/postgres`);
      await execFile(createdbPath, ['-h', '127.0.0.1', '-p', String(port), '-U', user, dbName]);

      this.localInstance = {
        dataDir,
        port,
        dbName,
        user,
        pgCtlPath,
      };
      this.connectionString = `postgresql://${user}@127.0.0.1:${port}/${dbName}`;
    } catch (error) {
      try {
        await execFile(pgCtlPath, ['-D', dataDir, '-m', 'immediate', 'stop']);
      } catch {
        // Ignore cleanup failure during bootstrap failure.
      }
      await rm(dataDir, { recursive: true, force: true });
      throw wrapBootstrapError(error);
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
        const placeholders = values.map((_, index) => `$${index + 1}`).join(', ');
        return { sql: `${field} IN (${placeholders})`, params: values };
      }
      case 'contains':
        return { sql: `${field}::text ILIKE $1`, params: [`%${filter.value}%`] };
      default:
        throw new Error(`Unsupported operator: ${filter.operator}`);
    }
  }
}

async function resolveBinaryPath(binaryName: string): Promise<string> {
  for (const dir of POSTGRES_BIN_DIR_CANDIDATES) {
    const fullPath = join(dir, binaryName);
    try {
      await access(fullPath, constants.X_OK);
      return fullPath;
    } catch {
      // Try next candidate.
    }
  }

  throw new Error(
    `PostgreSQL auto-bootstrap requires ${binaryName}, but no local PostgreSQL binary directory was found. Set POSTGRES_URL, DATABASE_URL, or POSTGRES_BIN_DIR.`
  );
}

async function reservePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Failed to reserve a local PostgreSQL port.')));
        return;
      }

      const { port } = address;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

async function waitForServer(connectionString: string): Promise<void> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 20; attempt++) {
    const pool = new Pool({
      connectionString,
      connectionTimeoutMillis: 1000,
    });

    try {
      const client = await pool.connect();
      client.release();
      await pool.end();
      return;
    } catch (error) {
      lastError = error;
      await pool.end().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Timed out waiting for PostgreSQL to start.');
}

function wrapBootstrapError(error: unknown): Error {
  if (error instanceof Error) {
    return new Error(`Failed to bootstrap local PostgreSQL: ${error.message}`);
  }

  return new Error(`Failed to bootstrap local PostgreSQL: ${String(error)}`);
}
