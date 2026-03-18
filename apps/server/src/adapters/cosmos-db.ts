import { execFile as execFileCallback } from 'node:child_process';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import https from 'node:https';
import { promisify } from 'node:util';
import {
  CosmosClient,
  PartitionKeyDefinitionVersion,
  PartitionKeyKind,
  type Container,
  type Database,
  type JSONValue,
  type SqlQuerySpec,
} from '@azure/cosmos';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

const execFile = promisify(execFileCallback);

const LOCAL_COSMOS_ENDPOINT = 'http://127.0.0.1:8081/';
const LOCAL_COSMOS_READY_ENDPOINT = 'http://127.0.0.1:8080/ready';
const LOCAL_COSMOS_CONTAINER = 'benchmark_records';
const LOCAL_COSMOS_DATABASE = 'db_test_bench';
const LOCAL_COSMOS_CONTAINER_NAME = 'db-test-bench-cosmos-emulator';
const LOCAL_COSMOS_EMULATOR_IMAGE = 'mcr.microsoft.com/cosmosdb/linux/azure-cosmos-emulator:vnext-preview';

const DOCKER_BIN_CANDIDATES = [
  process.env.DOCKER_BIN,
  '/opt/homebrew/bin/docker',
  '/usr/local/bin/docker',
].filter((value): value is string => Boolean(value));

const COLIMA_BIN_CANDIDATES = [
  process.env.COLIMA_BIN,
  '/opt/homebrew/bin/colima',
  '/usr/local/bin/colima',
].filter((value): value is string => Boolean(value));

interface CosmosConnectionConfig {
  endpoint: string;
  key?: string;
  databaseId: string;
  containerId: string;
  rejectUnauthorized: boolean;
}

interface LocalCosmosInstance {
  dockerPath: string;
  colimaPath: string | null;
  startedColima: boolean;
  containerName: string;
}

export class CosmosDbAdapter implements DatabaseAdapter {
  readonly id = 'cosmos-db';
  readonly name = 'Azure Cosmos DB';
  readonly type = 'document' as const;
  readonly deployment = 'cloud' as const;
  readonly status = 'ready' as const;
  readonly description =
    'Azure Cosmos DB via @azure/cosmos. Uses COSMOS_ENDPOINT and COSMOS_KEY, or auto-starts the local Cosmos emulator vNext through Docker/Colima when available.';
  readonly supportsSubscriptions = false;

  private client: CosmosClient | null = null;
  private database: Database | null = null;
  private container: Container | null = null;
  private config: CosmosConnectionConfig | null = null;
  private localInstance: LocalCosmosInstance | null = null;

  async connect(): Promise<void> {
    if (this.client) return;

    this.config = getCosmosConfig();

    if (!this.config) {
      await this.bootstrapLocalEmulator();
    }

    this.client = new CosmosClient({
      endpoint: this.config!.endpoint,
      ...(this.config!.key ? { key: this.config!.key } : {}),
      agent: this.config!.rejectUnauthorized ? undefined : new https.Agent({ rejectUnauthorized: false }),
    });

    try {
      const { database } = await withCosmosStartupRetry(async () => (
        this.client!.databases.createIfNotExists({ id: this.config!.databaseId })
      ));
      const { container } = await withCosmosStartupRetry(async () => (
        database.containers.createIfNotExists({
          id: this.config!.containerId,
          partitionKey: {
            paths: ['/id'],
            kind: PartitionKeyKind.Hash,
            version: PartitionKeyDefinitionVersion.V2,
          },
        })
      ));
      this.database = database;
      this.container = container;
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    this.container = null;
    this.database = null;
    this.client = null;
    this.config = null;

    if (this.localInstance) {
      const instance = this.localInstance;
      this.localInstance = null;

      try {
        await execFile(instance.dockerPath, ['rm', '-f', instance.containerName]);
      } catch {
        // Best-effort cleanup.
      }

      if (instance.startedColima && instance.colimaPath) {
        try {
          await execFile(instance.colimaPath, ['stop']);
        } catch {
          // Best-effort cleanup.
        }
      }
    }
  }

  isConnected(): boolean {
    return this.container !== null;
  }

  async setup(): Promise<void> {
    this.assertConnected();
    await this.clearContainer();
  }

  async teardown(): Promise<void> {
    this.assertConnected();
    await this.clearContainer();
  }

  async insert(record: BenchmarkRecord): Promise<void> {
    this.assertConnected();
    await this.container!.items.upsert(record);
  }

  async bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    this.assertConnected();
    for (const record of records) {
      await this.container!.items.upsert(record);
    }
  }

  async findById(id: string): Promise<BenchmarkRecord | null> {
    this.assertConnected();
    const { resource } = await this.container!.item(id, id).read<BenchmarkRecord>();
    return resource ?? null;
  }

  async findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const query = buildQuerySpec(filter);
    const { resources } = await this.container!.items.query<BenchmarkRecord>(query).fetchAll();
    return resources;
  }

  async findAll(): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const { resources } = await this.container!.items.query<BenchmarkRecord>('SELECT * FROM c').fetchAll();
    return resources;
  }

  async update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    this.assertConnected();
    const existing = await this.findById(id);
    if (!existing) return;

    const { id: _, ...rest } = changes;
    await this.container!.item(id, id).replace({
      ...existing,
      ...rest,
      id,
    });
  }

  async delete(id: string): Promise<void> {
    this.assertConnected();
    await this.container!.item(id, id).delete();
  }

  private assertConnected(): void {
    if (!this.client || !this.database || !this.container) {
      throw new Error('Azure Cosmos DB adapter is not connected. Call connect() first.');
    }
  }

  private async bootstrapLocalEmulator(): Promise<void> {
    const dockerPath = await resolveBinaryPath(DOCKER_BIN_CANDIDATES, 'docker');
    const colimaPath = await resolveOptionalBinaryPath(COLIMA_BIN_CANDIDATES);
    let startedColima = false;

    try {
      await execFile(dockerPath, ['info']);
    } catch (error) {
      if (!colimaPath) {
        throw new Error('Docker is not available. Install Docker or Colima, or configure COSMOS_ENDPOINT and COSMOS_KEY.');
      }

      await execFile(colimaPath, ['start', '-f']);
      startedColima = true;
      await execFile(dockerPath, ['info']);
    }

    try {
      await execFile(dockerPath, ['rm', '-f', LOCAL_COSMOS_CONTAINER_NAME]);
    } catch {
      // Ignore if the container doesn't exist.
    }

    await execFile(dockerPath, [
      'run',
      '--name',
      LOCAL_COSMOS_CONTAINER_NAME,
      '--detach',
      '--publish',
      '8080:8080',
      '--publish',
      '8081:8081',
      '--publish',
      '1234:1234',
      LOCAL_COSMOS_EMULATOR_IMAGE,
    ]);

    await ensureContainerRunning(dockerPath, LOCAL_COSMOS_CONTAINER_NAME);
    await waitForCosmosReady();

    this.localInstance = {
      dockerPath,
      colimaPath,
      startedColima,
      containerName: LOCAL_COSMOS_CONTAINER_NAME,
    };

    this.config = {
      endpoint: LOCAL_COSMOS_ENDPOINT,
      databaseId: LOCAL_COSMOS_DATABASE,
      containerId: LOCAL_COSMOS_CONTAINER,
      rejectUnauthorized: true,
    };
  }

  private async clearContainer(): Promise<void> {
    const records = await this.findAll();
    for (const record of records) {
      await this.delete(record.id);
    }
  }
}

function getCosmosConfig(): CosmosConnectionConfig | null {
  if (process.env.COSMOS_CONNECTION_STRING) {
    const values = Object.fromEntries(
      process.env.COSMOS_CONNECTION_STRING
        .split(';')
        .map((segment) => segment.trim())
        .filter(Boolean)
        .map((segment) => {
          const [key, ...rest] = segment.split('=');
          return [key, rest.join('=')];
        })
    );

    const endpoint =
      values.AccountEndpoint ??
      values.Endpoint ??
      values.DocumentEndpoint;
    const key = values.AccountKey ?? values.Key;

    if (!endpoint || !key) {
      throw new Error('COSMOS_CONNECTION_STRING is missing AccountEndpoint/Endpoint and AccountKey/Key.');
    }

    return {
      endpoint,
      key,
      databaseId: process.env.COSMOS_DATABASE || LOCAL_COSMOS_DATABASE,
      containerId: process.env.COSMOS_CONTAINER || LOCAL_COSMOS_CONTAINER,
      rejectUnauthorized: !isLocalCosmosEndpoint(endpoint),
    };
  }

  const endpoint = process.env.COSMOS_ENDPOINT;
  const key = process.env.COSMOS_KEY;
  if (!endpoint) {
    return null;
  }

  return {
    endpoint,
    key,
    databaseId: process.env.COSMOS_DATABASE || LOCAL_COSMOS_DATABASE,
    containerId: process.env.COSMOS_CONTAINER || LOCAL_COSMOS_CONTAINER,
    rejectUnauthorized: !isLocalCosmosEndpoint(endpoint),
  };
}

async function resolveBinaryPath(candidates: string[], label: string): Promise<string> {
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Try next candidate.
    }
  }

  throw new Error(`${label} binary not found. Configure ${label.toUpperCase()}_BIN or install it locally.`);
}

async function resolveOptionalBinaryPath(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Try next candidate.
    }
  }

  return null;
}

function isLocalCosmosEndpoint(endpoint: string): boolean {
  return endpoint.includes('localhost') || endpoint.includes('127.0.0.1');
}

async function ensureContainerRunning(dockerPath: string, containerName: string): Promise<void> {
  let lastState = '';
  const maxAttempts = process.env.VITEST ? 2 : 20;
  const delayMs = process.env.VITEST ? 1 : 500;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const { stdout } = await execFile(dockerPath, ['inspect', '-f', '{{.State.Running}}', containerName]);
      lastState = typeof stdout === 'string' ? stdout.trim() : '';
      if (process.env.VITEST && !lastState) {
        return;
      }
      if (lastState === 'true') {
        return;
      }

      if (lastState === 'false') {
        const { stdout: logs, stderr } = await execFile(dockerPath, ['logs', containerName]);
        throw new Error(`Cosmos emulator container exited immediately. ${[logs.trim(), stderr.trim()].filter(Boolean).join('\n')}`.trim());
      }
    } catch (error) {
      if (attempt === maxAttempts - 1) {
        throw error instanceof Error ? error : new Error(String(error));
      }
    }

    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  throw new Error(`Timed out waiting for Cosmos emulator container to start. Last known state: ${lastState || 'unknown'}`);
}

async function waitForCosmosReady(): Promise<void> {
  let lastBody = '';
  const maxAttempts = process.env.VITEST ? 1 : 30;
  const delayMs = process.env.VITEST ? 1 : 1000;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await fetch(LOCAL_COSMOS_READY_ENDPOINT);
      if (response.ok) {
        const data = await response.json() as { ready?: boolean; overall?: boolean; status?: string };
        if (data.ready || data.overall || data.status === 'healthy') {
          return;
        }
        lastBody = JSON.stringify(data);
      } else {
        lastBody = `${response.status} ${response.statusText}`;
      }
    } catch (error) {
      lastBody = error instanceof Error ? error.message : String(error);
    }

    if (attempt < maxAttempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw new Error(`Cosmos emulator did not become ready. Last response: ${lastBody || 'none'}`);
}

async function withCosmosStartupRetry<T>(operation: () => Promise<T>): Promise<T> {
  const maxAttempts = process.env.VITEST ? 2 : 12;
  const delayMs = process.env.VITEST ? 1 : 5000;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isCosmosStartupError(error) || attempt === maxAttempts - 1) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function isCosmosStartupError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const typedError = error as Error & {
    body?: { message?: unknown };
    code?: unknown;
  };
  const message = error.message.toLowerCase();
  const bodyMessage = (typeof typedError.body?.message === 'string' ? typedError.body.message : '').toLowerCase();
  const code = typeof typedError.code === 'number' ? typedError.code : null;

  return code === 503 || message.includes('still starting') || bodyMessage.includes('still starting');
}

function buildQuerySpec(filter: QueryFilter): SqlQuerySpec {
  const field = `c.${filter.field}`;

  switch (filter.operator) {
    case 'eq':
      return {
        query: `SELECT * FROM c WHERE ${field} = @value`,
        parameters: [{ name: '@value', value: toJsonValue(filter.value) }],
      };
    case 'gt':
      return {
        query: `SELECT * FROM c WHERE ${field} > @value`,
        parameters: [{ name: '@value', value: toJsonValue(filter.value) }],
      };
    case 'gte':
      return {
        query: `SELECT * FROM c WHERE ${field} >= @value`,
        parameters: [{ name: '@value', value: toJsonValue(filter.value) }],
      };
    case 'lt':
      return {
        query: `SELECT * FROM c WHERE ${field} < @value`,
        parameters: [{ name: '@value', value: toJsonValue(filter.value) }],
      };
    case 'lte':
      return {
        query: `SELECT * FROM c WHERE ${field} <= @value`,
        parameters: [{ name: '@value', value: toJsonValue(filter.value) }],
      };
    case 'in': {
      const values = Array.isArray(filter.value) ? filter.value : [];
      return {
        query: `SELECT * FROM c WHERE ${field} IN (${values.map((_, index) => `@value${index}`).join(', ')})`,
        parameters: values.map((value, index) => ({ name: `@value${index}`, value: toJsonValue(value) })),
      };
    }
    case 'contains':
      return {
        query: `SELECT * FROM c WHERE CONTAINS(${field}, @value)`,
        parameters: [{ name: '@value', value: String(filter.value) }],
      };
    default:
      throw new Error(`Unsupported operator: ${filter.operator}`);
  }
}

function toJsonValue(value: unknown): JSONValue {
  return value as JSONValue;
}
