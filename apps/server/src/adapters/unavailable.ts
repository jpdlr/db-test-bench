import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

interface UnavailableAdapterOptions {
  id: string;
  name: string;
  type: DatabaseAdapter['type'];
  deployment: DatabaseAdapter['deployment'];
  status?: DatabaseAdapter['status'];
  description: string;
  supportsSubscriptions?: boolean;
}

export class UnavailableAdapter implements DatabaseAdapter {
  readonly id: string;
  readonly name: string;
  readonly type: DatabaseAdapter['type'];
  readonly deployment: DatabaseAdapter['deployment'];
  readonly status: DatabaseAdapter['status'];
  readonly description: string;
  readonly supportsSubscriptions: boolean;

  constructor(options: UnavailableAdapterOptions) {
    this.id = options.id;
    this.name = options.name;
    this.type = options.type;
    this.deployment = options.deployment;
    this.status = options.status ?? 'planned';
    this.description = options.description;
    this.supportsSubscriptions = options.supportsSubscriptions ?? false;
  }

  async connect(): Promise<void> {
    throw new Error(`${this.name} is not wired up yet. Add the client dependency and adapter implementation to enable it.`);
  }

  async disconnect(): Promise<void> {}

  isConnected(): boolean {
    return false;
  }

  async setup(): Promise<void> {
    throw new Error(`${this.name} cannot run benchmarks yet.`);
  }

  async teardown(): Promise<void> {}

  async insert(_record: BenchmarkRecord): Promise<void> {
    throw new Error(`${this.name} cannot run benchmarks yet.`);
  }

  async bulkInsert(_records: BenchmarkRecord[]): Promise<void> {
    throw new Error(`${this.name} cannot run benchmarks yet.`);
  }

  async findById(_id: string): Promise<BenchmarkRecord | null> {
    throw new Error(`${this.name} cannot run benchmarks yet.`);
  }

  async findByFilter(_filter: QueryFilter): Promise<BenchmarkRecord[]> {
    throw new Error(`${this.name} cannot run benchmarks yet.`);
  }

  async findAll(): Promise<BenchmarkRecord[]> {
    throw new Error(`${this.name} cannot run benchmarks yet.`);
  }

  async update(_id: string, _changes: Partial<BenchmarkRecord>): Promise<void> {
    throw new Error(`${this.name} cannot run benchmarks yet.`);
  }

  async delete(_id: string): Promise<void> {
    throw new Error(`${this.name} cannot run benchmarks yet.`);
  }
}
