// ── Benchmark Record ──

export interface BenchmarkRecord {
  id: string;
  name: string;
  email: string;
  age: number;
  score: number;
  tags: string[];
  metadata: Record<string, unknown>;
  created_at: string;
}

// ── Query Filter ──

export interface QueryFilter {
  field: keyof BenchmarkRecord;
  operator: 'eq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'contains';
  value: unknown;
}

// ── Adapter ──

export type AdapterType = 'relational' | 'document' | 'key-value' | 'realtime';
export type AdapterDeployment = 'local' | 'cloud';
export type AdapterStatus = 'ready' | 'experimental' | 'planned';

export interface AdapterInfo {
  id: string;
  name: string;
  type: AdapterType;
  deployment: AdapterDeployment;
  status: AdapterStatus;
  description: string;
  connected: boolean;
  supportsSubscriptions: boolean;
}

export interface DatabaseAdapter {
  readonly id: string;
  readonly name: string;
  readonly type: AdapterType;
  readonly deployment: AdapterDeployment;
  readonly status: AdapterStatus;
  readonly description: string;
  readonly supportsSubscriptions: boolean;

  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  setup(): Promise<void>;
  teardown(): Promise<void>;

  insert(record: BenchmarkRecord): Promise<void>;
  bulkInsert(records: BenchmarkRecord[]): Promise<void>;
  findById(id: string): Promise<BenchmarkRecord | null>;
  findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]>;
  findAll(): Promise<BenchmarkRecord[]>;
  update(id: string, changes: Partial<BenchmarkRecord>): Promise<void>;
  delete(id: string): Promise<void>;

  subscribe?(callback: (record: BenchmarkRecord) => void): Promise<() => void>;
}

// ── Benchmark Config ──

export type BenchmarkOperationType =
  | 'single-insert'
  | 'single-read'
  | 'filtered-query'
  | 'full-scan'
  | 'update'
  | 'delete'
  | 'concurrent-writes'
  | 'subscription-latency';

export type PayloadSize = 'small' | 'medium' | 'large';
export type BenchmarkTemplateId =
  | 'custom'
  | 'quick-smoke'
  | 'crud-sweep'
  | 'full-scale-breaker'
  | 'realtime-probe';

export interface BenchmarkConfig {
  adapterIds: string[];
  operations: BenchmarkOperationType[];
  rowCount: number;
  rowCounts?: number[];
  concurrency: number;
  payloadSize: PayloadSize;
  iterations: number;
  templateId?: BenchmarkTemplateId;
  templateLabel?: string;
}

// ── Benchmark Results ──

export interface OperationTiming {
  iteration: number;
  durationMs: number;
}

export interface OperationStats {
  min: number;
  max: number;
  mean: number;
  median: number;
  p95: number;
  p99: number;
  stdDev: number;
  totalMs: number;
  opsPerSec: number;
}

export interface OperationResult {
  operation: BenchmarkOperationType;
  adapterId: string;
  timings: OperationTiming[];
  stats: OperationStats;
  rowCount: number;
  error?: string;
}

export interface BenchmarkRun {
  id: string;
  config: BenchmarkConfig;
  results: OperationResult[];
  startedAt: string;
  completedAt?: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
}

// ── API Types ──

export interface RunBenchmarkRequest {
  config: BenchmarkConfig;
}

export interface BenchmarkProgressEvent {
  runId: string;
  adapterId: string;
  operation: BenchmarkOperationType;
  progress: number; // 0-1
  currentResult?: OperationResult;
}

// ── Data Generation ──

export function generateRecord(index: number): BenchmarkRecord {
  const id = crypto.randomUUID();
  return {
    id,
    name: `User ${index} ${id.slice(0, 8)}`,
    email: `user${index}_${id.slice(0, 6)}@testbench.dev`,
    age: 18 + (index % 62),
    score: Math.round((Math.random() * 100 + Number.EPSILON) * 100) / 100,
    tags: [`tag-${index % 10}`, `group-${index % 5}`, `level-${index % 3}`],
    metadata: {
      source: 'benchmark',
      batch: Math.floor(index / 100),
      nested: { value: index, flag: index % 2 === 0 },
    },
    created_at: new Date().toISOString(),
  };
}

export function generateRecords(count: number): BenchmarkRecord[] {
  return Array.from({ length: count }, (_, i) => generateRecord(i));
}

// ── Stats Helpers ──

export function computeStats(timings: OperationTiming[]): OperationStats {
  const durations = timings.map((t) => t.durationMs).sort((a, b) => a - b);
  const n = durations.length;

  if (n === 0) {
    return { min: 0, max: 0, mean: 0, median: 0, p95: 0, p99: 0, stdDev: 0, totalMs: 0, opsPerSec: 0 };
  }

  const sum = durations.reduce((a, b) => a + b, 0);
  const mean = sum / n;
  const median = n % 2 === 0 ? (durations[n / 2 - 1] + durations[n / 2]) / 2 : durations[Math.floor(n / 2)];
  const p95 = durations[Math.ceil(n * 0.95) - 1];
  const p99 = durations[Math.ceil(n * 0.99) - 1];
  const variance = durations.reduce((acc, d) => acc + (d - mean) ** 2, 0) / n;
  const stdDev = Math.sqrt(variance);

  return {
    min: durations[0],
    max: durations[n - 1],
    mean: Math.round(mean * 1000) / 1000,
    median: Math.round(median * 1000) / 1000,
    p95: Math.round(p95 * 1000) / 1000,
    p99: Math.round(p99 * 1000) / 1000,
    stdDev: Math.round(stdDev * 1000) / 1000,
    totalMs: Math.round(sum * 1000) / 1000,
    opsPerSec: Math.round((n / (sum / 1000)) * 100) / 100,
  };
}
