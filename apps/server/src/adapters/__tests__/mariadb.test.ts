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
    pid: 56789,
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

import { MariaDBAdapter } from '../mariadb.js';

describe('MariaDBAdapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.MARIADB_URL;
    delete process.env.MARIADB_HOST;
    delete process.env.MARIADB_PORT;
    delete process.env.MARIADB_USER;
    delete process.env.MARIADB_PASSWORD;
    delete process.env.MARIADB_DATABASE;
    delete process.env.MARIADB_BIN_DIR;

    mocks.adminQuery.mockResolvedValue([[], []]);
    mocks.adminEnd.mockResolvedValue(undefined);
    mocks.poolQuery.mockResolvedValue([[], []]);
    mocks.poolEnd.mockResolvedValue(undefined);
    mocks.getConnection.mockResolvedValue({ release: mocks.poolRelease });
    mocks.mockAccess.mockResolvedValue(undefined);
    mocks.mockMkdtemp.mockResolvedValue('/tmp/db-test-bench-mariadb-123');
    mocks.mockRm.mockResolvedValue(undefined);
    mocks.mockExecFile.mockImplementation((_file: string, _args: string[], callback: (error: Error | null, stdout?: string, stderr?: string) => void) => {
      callback(null, '', '');
    });
    mocks.mockAddress.mockReturnValue({ port: 53307 });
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

  it('bootstraps a disposable local MariaDB instance when no connection config is present', async () => {
    const adapter = new MariaDBAdapter();

    await adapter.connect();

    expect(mocks.mockExecFile).toHaveBeenCalledWith(
      '/opt/homebrew/opt/mariadb/bin/mariadb-install-db',
      [
        '--no-defaults',
        '--force',
        '--skip-name-resolve',
        '--auth-root-authentication-method=normal',
        '--skip-test-db',
        '--datadir=/tmp/db-test-bench-mariadb-123',
        '--basedir=/opt/homebrew/opt/mariadb',
      ],
      expect.any(Function)
    );
    expect(mocks.mockSpawn).toHaveBeenCalledWith(
      '/opt/homebrew/opt/mariadb/bin/mariadbd',
      expect.arrayContaining([
        '--no-defaults',
        '--datadir=/tmp/db-test-bench-mariadb-123',
        '--port=53307',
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
        port: 53307,
        user: 'root',
        database: 'db_test_bench',
      })
    );
    expect(mocks.poolQuery).toHaveBeenCalledWith(expect.stringContaining('CREATE TABLE IF NOT EXISTS benchmark_records'));
    expect(adapter.isConnected()).toBe(true);
  });

  it('retries ignorable install-db cleanup failures during local bootstrap', async () => {
    const installError = Object.assign(new Error('install failed'), {
      stderr: "Could not remove temporary table\nERROR: 1051 Unknown table 'mysql.tmp_proxies_priv'",
    });

    mocks.mockExecFile
      .mockImplementationOnce((_file: string, _args: string[], callback: (error: Error | null, stdout?: string, stderr?: string) => void) => {
        callback(installError);
      })
      .mockImplementation((_file: string, _args: string[], callback: (error: Error | null, stdout?: string, stderr?: string) => void) => {
        callback(null, '', '');
      });

    const adapter = new MariaDBAdapter();

    await adapter.connect();

    expect(mocks.mockExecFile).toHaveBeenNthCalledWith(
      1,
      '/opt/homebrew/opt/mariadb/bin/mariadb-install-db',
      expect.arrayContaining(['--force', '--skip-name-resolve']),
      expect.any(Function)
    );
    expect(mocks.mockExecFile).toHaveBeenNthCalledWith(
      2,
      '/opt/homebrew/opt/mariadb/bin/mariadb-install-db',
      expect.arrayContaining(['--force', '--skip-name-resolve']),
      expect.any(Function)
    );
    expect(adapter.isConnected()).toBe(true);
  });

  it('connects successfully with MARIADB_URL', async () => {
    process.env.MARIADB_URL = 'mysql://root:password@127.0.0.1:3306/db_test_bench';
    const adapter = new MariaDBAdapter();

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

  it('formats created_at values for MariaDB datetime writes', async () => {
    process.env.MARIADB_URL = 'mysql://root:password@127.0.0.1:3306/db_test_bench';
    const adapter = new MariaDBAdapter();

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
});
