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
export interface QueryFilter {
    field: keyof BenchmarkRecord;
    operator: 'eq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'contains';
    value: unknown;
}
export type AdapterType = 'relational' | 'document' | 'key-value' | 'realtime';
export interface AdapterInfo {
    id: string;
    name: string;
    type: AdapterType;
    description: string;
    connected: boolean;
    supportsSubscriptions: boolean;
}
export interface DatabaseAdapter {
    readonly id: string;
    readonly name: string;
    readonly type: AdapterType;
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
export type BenchmarkOperationType = 'single-insert' | 'single-read' | 'filtered-query' | 'full-scan' | 'update' | 'delete' | 'concurrent-writes' | 'subscription-latency';
export type PayloadSize = 'small' | 'medium' | 'large';
export type BenchmarkTemplateId = 'custom' | 'quick-smoke' | 'crud-sweep' | 'full-scale-breaker' | 'realtime-probe';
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
export interface RunBenchmarkRequest {
    config: BenchmarkConfig;
}
export interface BenchmarkProgressEvent {
    runId: string;
    adapterId: string;
    operation: BenchmarkOperationType;
    progress: number;
    currentResult?: OperationResult;
}
export declare function generateRecord(index: number): BenchmarkRecord;
export declare function generateRecords(count: number): BenchmarkRecord[];
export declare function computeStats(timings: OperationTiming[]): OperationStats;
//# sourceMappingURL=index.d.ts.map
