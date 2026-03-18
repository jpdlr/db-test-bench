import { execFile as execFileCallback, spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import mysql from 'mysql2/promise';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

const execFile = promisify(execFileCallback);

const MYSQL_BIN_DIR_CANDIDATES = [
  process.env.MYSQL_BIN_DIR,
  '/opt/homebrew/opt/mysql@8.4/bin',
  '/opt/homebrew/opt/mysql/bin',
  '/usr/local/opt/mysql@8.4/bin',
  '/usr/local/opt/mysql/bin',
].filter((value): value is string => Boolean(value));

interface MySqlConnectionConfig {
  host: string;
  port: number;
  user: string;
  password?: string;
  database: string;
}

interface LocalMySqlInstance {
  dataDir: string;
  port: number;
  user: string;
  database: string;
  mysqladminPath: string;
  processId: number;
}

export class MySQLAdapter implements DatabaseAdapter {
  readonly id = 'mysql';
  readonly name = 'MySQL';
  readonly type = 'relational' as const;
  readonly deployment = 'local' as const;
  readonly status = 'ready' as const;
  readonly description = 'Direct MySQL via mysql2. Uses MYSQL_URL or MYSQL_HOST/MYSQL_PORT/MYSQL_USER/MYSQL_PASSWORD/MYSQL_DATABASE, or auto-starts a disposable local MySQL instance when local binaries are available.';
  readonly supportsSubscriptions = false;

  private pool: mysql.Pool | null = null;
  private config: MySqlConnectionConfig | null = null;
  private localInstance: LocalMySqlInstance | null = null;

  async connect(): Promise<void> {
    if (this.pool) return;

    this.config = getMySqlConfig();

    if (!this.config) {
      await this.bootstrapLocalInstance();
    }

    const adminConnection = await mysql.createConnection({
      host: this.config!.host,
      port: this.config!.port,
      user: this.config!.user,
      password: this.config!.password,
      multipleStatements: false,
    });

    try {
      await adminConnection.query(`CREATE DATABASE IF NOT EXISTS \`${this.config!.database}\``);
    } finally {
      await adminConnection.end();
    }

    this.pool = mysql.createPool({
      host: this.config!.host,
      port: this.config!.port,
      user: this.config!.user,
      password: this.config!.password,
      database: this.config!.database,
      waitForConnections: true,
      connectionLimit: 5,
      namedPlaceholders: true,
      timezone: 'Z',
      dateStrings: true,
    });

    try {
      const connection = await this.pool.getConnection();
      connection.release();
      await this.ensureSchema();
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    await this.pool?.end();
    this.pool = null;
    this.config = null;

    if (this.localInstance) {
      const instance = this.localInstance;
      this.localInstance = null;

      try {
        await execFile(instance.mysqladminPath, [
          '--protocol=tcp',
          '-h',
          '127.0.0.1',
          '-P',
          String(instance.port),
          '-u',
          instance.user,
          'shutdown',
        ]);
      } catch {
        try {
          process.kill(instance.processId, 'SIGTERM');
        } catch {
          // Best-effort cleanup.
        }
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
      'INSERT INTO benchmark_records (id, name, email, age, score, tags, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        record.id,
        record.name,
        record.email,
        record.age,
        record.score,
        JSON.stringify(record.tags),
        JSON.stringify(record.metadata),
        formatMySqlDateTime(record.created_at),
      ]
    );
  }

  async bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    this.assertConnected();
    if (records.length === 0) return;

    const values = records.map((record) => [
      record.id,
      record.name,
      record.email,
      record.age,
      record.score,
      JSON.stringify(record.tags),
      JSON.stringify(record.metadata),
      formatMySqlDateTime(record.created_at),
    ]);

    await this.pool!.query(
      'INSERT INTO benchmark_records (id, name, email, age, score, tags, metadata, created_at) VALUES ?',
      [values]
    );
  }

  async findById(id: string): Promise<BenchmarkRecord | null> {
    this.assertConnected();
    const [rows] = await this.pool!.query<mysql.RowDataPacket[]>('SELECT * FROM benchmark_records WHERE id = ?', [id]);
    return rows.length > 0 ? this.rowToRecord(rows[0]) : null;
  }

  async findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const { sql, params } = this.buildFilterClause(filter);
    const [rows] = await this.pool!.query<mysql.RowDataPacket[]>(`SELECT * FROM benchmark_records WHERE ${sql}`, params);
    return rows.map((row) => this.rowToRecord(row));
  }

  async findAll(): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const [rows] = await this.pool!.query<mysql.RowDataPacket[]>('SELECT * FROM benchmark_records');
    return rows.map((row) => this.rowToRecord(row));
  }

  async update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    this.assertConnected();
    const fields: string[] = [];
    const values: unknown[] = [];

    for (const [key, value] of Object.entries(changes)) {
      if (key === 'id') continue;
      fields.push(`${key} = ?`);
      if (key === 'tags' || key === 'metadata') {
        values.push(JSON.stringify(value));
      } else if (key === 'created_at' && typeof value === 'string') {
        values.push(formatMySqlDateTime(value));
      } else {
        values.push(value);
      }
    }

    if (fields.length === 0) return;

    values.push(id);
    await this.pool!.query(`UPDATE benchmark_records SET ${fields.join(', ')} WHERE id = ?`, values);
  }

  async delete(id: string): Promise<void> {
    this.assertConnected();
    await this.pool!.query('DELETE FROM benchmark_records WHERE id = ?', [id]);
  }

  private assertConnected(): void {
    if (!this.pool) {
      throw new Error('MySQL adapter is not connected. Call connect() first.');
    }
  }

  private async ensureSchema(): Promise<void> {
    this.assertConnected();
    await this.pool!.query(`
      CREATE TABLE IF NOT EXISTS benchmark_records (
        id VARCHAR(191) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL,
        age INT NOT NULL,
        score DOUBLE NOT NULL,
        tags JSON NOT NULL,
        metadata JSON NOT NULL,
        created_at DATETIME(6) NOT NULL
      )
    `);
  }

  private async bootstrapLocalInstance(): Promise<void> {
    const { mysqldPath, mysqladminPath, baseDir } = await resolveMySqlPaths();
    const dataDir = await mkdtemp(join(tmpdir(), 'db-test-bench-mysql-'));
    const port = await reservePort();
    const user = 'root';
    const database = 'db_test_bench';
    const pidFile = join(dataDir, 'mysqld.pid');
    const socketPath = join(dataDir, 'mysql.sock');

    try {
      await execFile(mysqldPath, [
        '--initialize-insecure',
        `--datadir=${dataDir}`,
        `--basedir=${baseDir}`,
      ]);

      const child = spawn(
        mysqldPath,
        [
          `--datadir=${dataDir}`,
          `--basedir=${baseDir}`,
          `--pid-file=${pidFile}`,
          `--socket=${socketPath}`,
          `--port=${port}`,
          '--bind-address=127.0.0.1',
          '--skip-networking=0',
        ],
        {
          detached: true,
          stdio: 'ignore',
        }
      );
      child.unref();

      if (!child.pid) {
        throw new Error('Failed to launch local MySQL server.');
      }

      await waitForServer({
        host: '127.0.0.1',
        port,
        user,
      });

      this.localInstance = {
        dataDir,
        port,
        user,
        database,
        mysqladminPath,
        processId: child.pid,
      };
      this.config = {
        host: '127.0.0.1',
        port,
        user,
        database,
      };
    } catch (error) {
      await rm(dataDir, { recursive: true, force: true });
      throw wrapBootstrapError(error);
    }
  }

  private rowToRecord(row: mysql.RowDataPacket): BenchmarkRecord {
    return {
      id: row.id as string,
      name: row.name as string,
      email: row.email as string,
      age: Number(row.age),
      score: Number(row.score),
      tags: parseJsonField(row.tags),
      metadata: parseJsonField(row.metadata),
      created_at: parseMySqlDateTime(row.created_at),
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

function getMySqlConfig(): MySqlConnectionConfig | null {
  const mysqlUrl = process.env.MYSQL_URL;
  if (mysqlUrl) {
    const parsed = new URL(mysqlUrl);
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port ? Number(parsed.port) : 3306,
      user: decodeURIComponent(parsed.username || 'root'),
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      database: parsed.pathname.replace(/^\//, '') || 'db_test_bench',
    };
  }

  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  if (!host || !user) {
    return null;
  }

  return {
    host,
    port: process.env.MYSQL_PORT ? Number(process.env.MYSQL_PORT) : 3306,
    user,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE || 'db_test_bench',
  };
}

async function resolveMySqlPaths(): Promise<{ mysqldPath: string; mysqladminPath: string; baseDir: string }> {
  for (const dir of MYSQL_BIN_DIR_CANDIDATES) {
    const mysqldPath = join(dir, 'mysqld');
    const mysqladminPath = join(dir, 'mysqladmin');

    try {
      await access(mysqldPath, constants.X_OK);
      await access(mysqladminPath, constants.X_OK);
      return {
        mysqldPath,
        mysqladminPath,
        baseDir: join(dir, '..'),
      };
    } catch {
      // Try next candidate.
    }
  }

  throw new Error(
    'MySQL auto-bootstrap requires local MySQL binaries, but no mysql bin directory was found. Set MYSQL_URL, MYSQL_HOST/MYSQL_USER, or MYSQL_BIN_DIR.'
  );
}

async function reservePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Failed to reserve a local MySQL port.')));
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

async function waitForServer(config: Pick<MySqlConnectionConfig, 'host' | 'port' | 'user' | 'password'>): Promise<void> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const connection = await mysql.createConnection({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        connectTimeout: 1000,
      });
      await connection.end();
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Timed out waiting for MySQL to start.');
}

function wrapBootstrapError(error: unknown): Error {
  if (error instanceof Error) {
    return new Error(`Failed to bootstrap local MySQL: ${error.message}`);
  }

  return new Error(`Failed to bootstrap local MySQL: ${String(error)}`);
}

function parseJsonField(value: unknown): any {
  if (typeof value === 'string') {
    return JSON.parse(value);
  }

  return value;
}

function formatMySqlDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid created_at value: ${value}`);
  }

  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const seconds = String(date.getUTCSeconds()).padStart(2, '0');
  const micros = `${String(date.getUTCMilliseconds()).padStart(3, '0')}000`;

  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}.${micros}`;
}

function parseMySqlDateTime(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value !== 'string') {
    throw new Error(`Unexpected MySQL datetime value: ${String(value)}`);
  }

  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const withTimezone = /(?:Z|[+-]\d{2}:\d{2})$/.test(normalized) ? normalized : `${normalized}Z`;
  const date = new Date(withTimezone);

  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid MySQL datetime value: ${value}`);
  }

  return date.toISOString();
}
