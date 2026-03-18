import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const adminQuery = vi.fn();
  const adminEnd = vi.fn();
  const createConnection = vi.fn(async () => ({
    query: adminQuery,
    end: adminEnd,
  }));

  const poolQuery = vi.fn();
  const poolEnd = vi.fn();
  const poolRelease = vi.fn();
  const getConnection = vi.fn(async () => ({
    release: poolRelease,
  }));
  const createPool = vi.fn(() => ({
    query: poolQuery,
    end: poolEnd,
    getConnection,
  }));

  const mockExecFile = vi.fn();
  const mockSpawn = vi.fn(() => ({
    pid: 45678,
    unref: vi.fn(),
  }));
  const mockAccess = vi.fn();
  const mockMkdtemp = vi.fn();
  const mockRm = vi.fn();
  const mockListen = vi.fn();
  const mockClose = vi.fn();
  const mockOn = vi.fn();
  const mockAddress = vi.fn();
  const mockCreateServer = vi.fn(() => ({
    on: mockOn,
    listen: mockListen,
    address: mockAddress,
    close: mockClose,
  }));

  return {
    adminQuery,
    adminEnd,
    createConnection,
    poolQuery,
    poolEnd,
    poolRelease,
    getConnection,
    createPool,
    mockExecFile,
    mockSpawn,
    mockAccess,
    mockMkdtemp,
    mockRm,
    mockListen,
    mockClose,
    mockOn,
    mockAddress,
    mockCreateServer,
  };
});

vi.mock('mysql2/promise', () => ({
  default: {
    createConnection: mocks.createConnection,
    createPool: mocks.createPool,
  },
}));

vi.mock('node:child_process', () => ({
  execFile: mocks.mockExecFile,
  spawn: mocks.mockSpawn,
}));

vi.mock('node:fs/promises', () => ({
  access: mocks.mockAccess,
  mkdtemp: mocks.mockMkdtemp,
  rm: mocks.mockRm,
}));

vi.mock('node:net', () => ({
  createServer: mocks.mockCreateServer,
}));

import { MySQLAdapter } from '../mysql.js';

describe('MySQLAdapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.MYSQL_URL;
    delete process.env.MYSQL_HOST;
    delete process.env.MYSQL_PORT;
    delete process.env.MYSQL_USER;
    delete process.env.MYSQL_PASSWORD;
    delete process.env.MYSQL_DATABASE;
    delete process.env.MYSQL_BIN_DIR;

    mocks.adminQuery.mockResolvedValue([[], []]);
    mocks.adminEnd.mockResolvedValue(undefined);
    mocks.poolQuery.mockResolvedValue([[], []]);
    mocks.poolEnd.mockResolvedValue(undefined);
    mocks.getConnection.mockResolvedValue({ release: mocks.poolRelease });
    mocks.mockAccess.mockResolvedValue(undefined);
    mocks.mockMkdtemp.mockResolvedValue('/tmp/db-test-bench-mysql-123');
    mocks.mockRm.mockResolvedValue(undefined);
    mocks.mockExecFile.mockImplementation((_file: string, _args: string[], callback: (error: Error | null, stdout?: string, stderr?: string) => void) => {
      callback(null, '', '');
    });
    mocks.mockAddress.mockReturnValue({ port: 53306 });
    mocks.mockOn.mockReturnValue(undefined);
    mocks.mockListen.mockImplementation((_port: number, _host: string, callback?: () => void) => {
      callback?.();
      return undefined;
    });
    mocks.mockClose.mockImplementation((callback?: (error?: Error) => void) => {
      callback?.();
      return undefined;
    });
  });

  it('bootstraps a disposable local MySQL instance when no connection config is present', async () => {
    const adapter = new MySQLAdapter();

    await adapter.connect();

    expect(mocks.mockExecFile).toHaveBeenCalledWith(
      '/opt/homebrew/opt/mysql@8.4/bin/mysqld',
      [
        '--initialize-insecure',
        '--datadir=/tmp/db-test-bench-mysql-123',
        '--basedir=/opt/homebrew/opt/mysql@8.4',
      ],
      expect.any(Function)
    );
    expect(mocks.mockSpawn).toHaveBeenCalledWith(
      '/opt/homebrew/opt/mysql@8.4/bin/mysqld',
      expect.arrayContaining([
        '--datadir=/tmp/db-test-bench-mysql-123',
        '--port=53306',
        '--bind-address=127.0.0.1',
      ]),
      expect.objectContaining({
        detached: true,
        stdio: 'ignore',
      })
    );
    expect(mocks.createPool).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '127.0.0.1',
        port: 53306,
        user: 'root',
        database: 'db_test_bench',
      })
    );
    expect(mocks.poolQuery).toHaveBeenCalledWith(expect.stringContaining('CREATE TABLE IF NOT EXISTS benchmark_records'));
    expect(adapter.isConnected()).toBe(true);
  });

  it('connects successfully with MYSQL_URL', async () => {
    process.env.MYSQL_URL = 'mysql://root:password@127.0.0.1:3306/db_test_bench';
    const adapter = new MySQLAdapter();

    await adapter.connect();

    expect(mocks.createConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '127.0.0.1',
        port: 3306,
        user: 'root',
        password: 'password',
      })
    );
    expect(mocks.mockExecFile).not.toHaveBeenCalled();
    expect(mocks.createPool).toHaveBeenCalledWith(
      expect.objectContaining({
        database: 'db_test_bench',
      })
    );
  });

  it('falls back to MYSQL_HOST and MYSQL_USER vars', async () => {
    process.env.MYSQL_HOST = '127.0.0.1';
    process.env.MYSQL_USER = 'root';
    process.env.MYSQL_DATABASE = 'bench_local';
    const adapter = new MySQLAdapter();

    await adapter.connect();

    expect(mocks.createPool).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '127.0.0.1',
        user: 'root',
        database: 'bench_local',
      })
    );
  });

  it('formats created_at values for MySQL datetime writes', async () => {
    process.env.MYSQL_URL = 'mysql://root:password@127.0.0.1:3306/db_test_bench';
    const adapter = new MySQLAdapter();

    await adapter.connect();
    await adapter.insert({
      id: 'record-1',
      name: 'Test User',
      email: 'test@example.com',
      age: 30,
      score: 99.5,
      tags: ['alpha'],
      metadata: { source: 'test' },
      created_at: '2026-03-18T12:35:29.327Z',
    });

    expect(mocks.poolQuery).toHaveBeenLastCalledWith(
      expect.stringContaining('INSERT INTO benchmark_records'),
      [
        'record-1',
        'Test User',
        'test@example.com',
        30,
        99.5,
        '["alpha"]',
        '{"source":"test"}',
        '2026-03-18 12:35:29.327000',
      ]
    );
  });

  it('normalizes MySQL datetime reads back to ISO timestamps', async () => {
    process.env.MYSQL_URL = 'mysql://root:password@127.0.0.1:3306/db_test_bench';
    const adapter = new MySQLAdapter();

    await adapter.connect();
    mocks.poolQuery.mockResolvedValueOnce([[
      {
        id: 'record-1',
        name: 'Test User',
        email: 'test@example.com',
        age: 30,
        score: 99.5,
        tags: '["alpha"]',
        metadata: '{"source":"test"}',
        created_at: '2026-03-18 12:35:29.327000',
      },
    ], []]);

    const record = await adapter.findById('record-1');

    expect(record?.created_at).toBe('2026-03-18T12:35:29.327Z');
  });
});
