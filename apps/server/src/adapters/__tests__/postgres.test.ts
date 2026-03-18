import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const mockRelease = vi.fn();
  const mockConnect = vi.fn();
  const mockEnd = vi.fn();
  const mockQuery = vi.fn();
  const mockPool = vi.fn(() => ({
    connect: mockConnect,
    end: mockEnd,
    query: mockQuery,
  }));

  const mockExecFile = vi.fn();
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
    mockRelease,
    mockConnect,
    mockEnd,
    mockQuery,
    mockPool,
    mockExecFile,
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

vi.mock('pg', () => ({
  default: {
    Pool: mocks.mockPool,
  },
}));

vi.mock('node:child_process', () => ({
  execFile: mocks.mockExecFile,
}));

vi.mock('node:fs/promises', () => ({
  access: mocks.mockAccess,
  mkdtemp: mocks.mockMkdtemp,
  rm: mocks.mockRm,
}));

vi.mock('node:net', () => ({
  createServer: mocks.mockCreateServer,
}));

import { PostgreSQLAdapter } from '../postgres.js';

describe('PostgreSQLAdapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.POSTGRES_URL;
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_BIN_DIR;

    mocks.mockConnect.mockResolvedValue({ release: mocks.mockRelease });
    mocks.mockQuery.mockResolvedValue({ rows: [] });
    mocks.mockEnd.mockResolvedValue(undefined);
    mocks.mockAccess.mockResolvedValue(undefined);
    mocks.mockMkdtemp.mockResolvedValue('/tmp/db-test-bench-pg-123');
    mocks.mockRm.mockResolvedValue(undefined);
    mocks.mockExecFile.mockImplementation((_file: string, _args: string[], callback: (error: Error | null, stdout?: string, stderr?: string) => void) => {
      callback(null, '', '');
    });
    mocks.mockAddress.mockReturnValue({ port: 55432 });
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

  it('bootstraps a disposable local PostgreSQL instance when no connection string is configured', async () => {
    const adapter = new PostgreSQLAdapter();

    await adapter.connect();

    expect(mocks.mockExecFile).toHaveBeenCalledWith(
      '/opt/homebrew/opt/postgresql@17/bin/initdb',
      ['-D', '/tmp/db-test-bench-pg-123', '-U', 'postgres', '-A', 'trust'],
      expect.any(Function)
    );
    expect(mocks.mockExecFile).toHaveBeenCalledWith(
      '/opt/homebrew/opt/postgresql@17/bin/createdb',
      ['-h', '127.0.0.1', '-p', '55432', '-U', 'postgres', 'db_test_bench'],
      expect.any(Function)
    );
    expect(mocks.mockPool).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionString: 'postgresql://postgres@127.0.0.1:55432/db_test_bench',
      })
    );
    expect(mocks.mockQuery).toHaveBeenCalledWith(expect.stringContaining('CREATE TABLE IF NOT EXISTS benchmark_records'));
    expect(adapter.isConnected()).toBe(true);
  });

  it('connects successfully with POSTGRES_URL', async () => {
    process.env.POSTGRES_URL = 'postgresql://postgres:postgres@localhost:5432/db_test_bench';
    const adapter = new PostgreSQLAdapter();

    await adapter.connect();

    expect(mocks.mockPool).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionString: process.env.POSTGRES_URL,
      })
    );
    expect(mocks.mockExecFile).not.toHaveBeenCalled();
    expect(mocks.mockConnect).toHaveBeenCalled();
    expect(mocks.mockRelease).toHaveBeenCalled();
    expect(adapter.isConnected()).toBe(true);
  });

  it('falls back to DATABASE_URL when POSTGRES_URL is absent', async () => {
    process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/db_test_bench';
    const adapter = new PostgreSQLAdapter();

    await adapter.connect();

    expect(mocks.mockPool).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionString: process.env.DATABASE_URL,
      })
    );
  });
});
