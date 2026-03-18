import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const createIfNotExistsDatabase = vi.fn();
  const createIfNotExistsContainer = vi.fn();
  const queryFetchAll = vi.fn();
  const query = vi.fn(() => ({
    fetchAll: queryFetchAll,
  }));
  const upsert = vi.fn();
  const itemRead = vi.fn();
  const itemReplace = vi.fn();
  const itemDelete = vi.fn();
  const item = vi.fn(() => ({
    read: itemRead,
    replace: itemReplace,
    delete: itemDelete,
  }));

  const container = {
    items: {
      query,
      upsert,
    },
    item,
  };

  const database = {
    containers: {
      createIfNotExists: createIfNotExistsContainer,
    },
  };

  const cosmosClient = vi.fn(() => ({
    databases: {
      createIfNotExists: createIfNotExistsDatabase,
    },
  }));

  const mockExecFile = vi.fn();
  const mockAccess = vi.fn();
  const mockFetch = vi.fn();

  return {
    createIfNotExistsDatabase,
    createIfNotExistsContainer,
    queryFetchAll,
    query,
    upsert,
    itemRead,
    itemReplace,
    itemDelete,
    item,
    container,
    database,
    cosmosClient,
    mockExecFile,
    mockAccess,
    mockFetch,
  };
});

vi.mock('@azure/cosmos', () => ({
  CosmosClient: mocks.cosmosClient,
  PartitionKeyKind: {
    Hash: 'Hash',
    MultiHash: 'MultiHash',
  },
  PartitionKeyDefinitionVersion: {
    V1: 1,
    V2: 2,
  },
}));

vi.mock('node:child_process', () => ({
  execFile: mocks.mockExecFile,
}));

vi.mock('node:fs/promises', () => ({
  access: mocks.mockAccess,
}));

import { CosmosDbAdapter } from '../cosmos-db.js';

describe('CosmosDbAdapter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.COSMOS_CONNECTION_STRING;
    delete process.env.COSMOS_ENDPOINT;
    delete process.env.COSMOS_KEY;
    delete process.env.COSMOS_DATABASE;
    delete process.env.COSMOS_CONTAINER;
    delete process.env.DOCKER_BIN;
    delete process.env.COLIMA_BIN;

    vi.stubGlobal('fetch', mocks.mockFetch);

    mocks.createIfNotExistsDatabase.mockResolvedValue({ database: mocks.database });
    mocks.createIfNotExistsContainer.mockResolvedValue({ container: mocks.container });
    mocks.queryFetchAll.mockResolvedValue({ resources: [] });
    mocks.upsert.mockResolvedValue({});
    mocks.itemRead.mockResolvedValue({ resource: null });
    mocks.itemReplace.mockResolvedValue({});
    mocks.itemDelete.mockResolvedValue({});
    mocks.mockAccess.mockResolvedValue(undefined);
    mocks.mockFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ ready: true, status: 'healthy' }),
    });
    mocks.mockExecFile.mockImplementation((_file: string, args: string[], callback: (error: Error | null, stdout?: string, stderr?: string) => void) => {
      if (args.includes('info')) {
        callback(null, 'ok', '');
        return;
      }

      if (args.includes('inspect')) {
        callback(null, 'true\n', '');
        return;
      }

      callback(null, 'ok\n', '');
    });
  });

  it('bootstraps the local Cosmos emulator when no cloud config is present', async () => {
    const adapter = new CosmosDbAdapter();

    await adapter.connect();

    expect(mocks.mockExecFile).toHaveBeenCalledWith('/opt/homebrew/bin/docker', ['info'], expect.any(Function));
    expect(mocks.mockExecFile).toHaveBeenCalledWith(
      '/opt/homebrew/bin/docker',
      expect.arrayContaining([
        'run',
        '--name',
        'db-test-bench-cosmos-emulator',
        '--detach',
        '8080:8080',
        '1234:1234',
        'mcr.microsoft.com/cosmosdb/linux/azure-cosmos-emulator:vnext-preview',
      ]),
      expect.any(Function)
    );
    expect(mocks.cosmosClient).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'http://127.0.0.1:8081/',
      })
    );
    expect(adapter.isConnected()).toBe(true);
  });

  it('connects with explicit COSMOS_ENDPOINT and COSMOS_KEY', async () => {
    process.env.COSMOS_ENDPOINT = 'https://example.documents.azure.com:443/';
    process.env.COSMOS_KEY = 'secret-key';
    const adapter = new CosmosDbAdapter();

    await adapter.connect();

    expect(mocks.mockExecFile).not.toHaveBeenCalled();
    expect(mocks.cosmosClient).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'https://example.documents.azure.com:443/',
        key: 'secret-key',
      })
    );
  });

  it('retries emulator startup errors before connecting', async () => {
    const startupError = new Error('pgcosmos extension is still starting; retry request shortly') as Error & {
      code?: number;
      body?: { message?: string };
    };
    startupError.code = 503;
    startupError.body = {
      message: 'pgcosmos extension is still starting; retry request shortly',
    };

    mocks.createIfNotExistsDatabase
      .mockRejectedValueOnce(startupError)
      .mockResolvedValueOnce({ database: mocks.database });

    const adapter = new CosmosDbAdapter();

    await adapter.connect();

    expect(mocks.createIfNotExistsDatabase).toHaveBeenCalledTimes(2);
    expect(adapter.isConnected()).toBe(true);
  });

  it('queries items using Cosmos SQL', async () => {
    process.env.COSMOS_ENDPOINT = 'https://example.documents.azure.com:443/';
    process.env.COSMOS_KEY = 'secret-key';
    const adapter = new CosmosDbAdapter();

    await adapter.connect();
    await adapter.findByFilter({
      field: 'email',
      operator: 'contains',
      value: 'testbench.dev',
    });

    expect(mocks.query).toHaveBeenCalledWith({
      query: 'SELECT * FROM c WHERE CONTAINS(c.email, @value)',
      parameters: [{ name: '@value', value: 'testbench.dev' }],
    });
  });
});
