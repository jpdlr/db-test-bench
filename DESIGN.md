# DB Test Bench — Design Document

## Overview

DB Test Bench is a visual benchmarking tool that runs standardized performance tests across multiple database engines and access patterns. It provides a side-by-side comparison dashboard to help developers make informed decisions about which database fits their use case.

## Goals

1. **Apples-to-apples comparison** — Run identical operations across all adapters using a shared interface.
2. **Access pattern awareness** — Don't just benchmark "the database"; benchmark the way you'd actually use it (REST, direct connection, WebSocket subscriptions, reducers).
3. **Visual and exportable** — MD3-styled dashboard with charts, cards, and CSV/JSON export.
4. **Extensible** — Adding a new database should only require writing a single adapter module.

## Database Adapters

### SQLite (Baseline)

- **Type:** Embedded relational
- **Access:** Direct in-process via `better-sqlite3`
- **Why:** Zero-latency baseline. Every benchmark result is measured against SQLite to show the cost of going over the network.
- **Setup:** None — embedded in the server process.

### Supabase — Direct PostgreSQL

- **Type:** Managed PostgreSQL
- **Access:** Direct TCP connection via `pg` / `postgres.js`
- **Why:** Shows raw PostgreSQL performance through Supabase's managed instance.
- **Setup:** Free tier project (500 MB, 2 direct connections).

### Supabase — REST (PostgREST)

- **Type:** Managed PostgreSQL behind REST API
- **Access:** HTTP via `@supabase/supabase-js` client
- **Why:** Most common Supabase access pattern. Benchmarks the overhead of the PostgREST translation layer vs direct pg.
- **Setup:** Same Supabase project as above.

### Supabase — Realtime

- **Type:** PostgreSQL Change Data Capture over WebSocket
- **Access:** WebSocket subscription via `@supabase/supabase-js`
- **Why:** Measures subscription latency — time from write to client notification. Different metric than raw throughput.
- **Setup:** Same Supabase project, Realtime enabled on target tables.

### Firebase — Firestore

- **Type:** Document database (collections / documents)
- **Access:** SDK over gRPC/HTTP
- **Why:** Industry-standard NoSQL document store. Tests collection queries, document reads, compound queries.
- **Setup:** Firebase Spark plan (free). 1 GB storage, 50k reads/day, 20k writes/day.

### Firebase — Realtime Database

- **Type:** JSON tree
- **Access:** WebSocket (persistent connection)
- **Why:** Compares Firebase's two engines. RTDB is simpler and faster for small reads but lacks Firestore's query flexibility.
- **Setup:** Same Firebase project. Spark plan: 1 GB storage, 100 simultaneous connections.

### SpacetimeDB

- **Type:** Relational database with WASM reducers
- **Access:** WebSocket client SDK — calls reducers, subscribes to table changes
- **Why:** Novel architecture where server logic runs inside the DB. No separate backend. Tests whether the reducer model adds or removes overhead.
- **Setup:** Local `spacetimedb` binary. No cloud dependency.

## Benchmark Suite

Each benchmark runs a configurable number of iterations and records individual timings (not just averages) for statistical analysis.

### Operations

| Benchmark | Description | Metrics |
|---|---|---|
| **Single Insert** | Insert one row/document | p50, p95, p99 latency (ms) |
| **Bulk Insert** | Insert N rows in one operation (1k, 10k, 100k) | Total time, rows/sec |
| **Single Read (by PK)** | Fetch one row by primary key / document ID | p50, p95, p99 latency |
| **Filtered Query** | Range query with WHERE / compound filter | Latency, rows returned/sec |
| **Full Table Scan** | Read all rows from a table of known size | Latency, rows/sec |
| **Update (by PK)** | Update one row/document by key | p50, p95, p99 latency |
| **Delete (by PK)** | Delete one row/document by key | p50, p95, p99 latency |
| **Concurrent Writes** | N parallel insert operations | Total time, success rate, conflicts |
| **Subscription Latency** | Time from write commit to client notification | p50, p95, p99 (Supabase Realtime, Firebase RTDB, SpacetimeDB only) |

### Test Data Shape

A standardized "record" used across all adapters:

```typescript
interface BenchmarkRecord {
  id: string;           // UUID
  name: string;         // ~50 chars
  email: string;        // ~30 chars
  age: number;          // integer
  score: number;        // float
  tags: string[];       // 3-5 short strings
  metadata: object;     // nested JSON, ~200 bytes
  created_at: string;   // ISO timestamp
}
```

Relational adapters flatten `tags` into a joined table or array column. Document adapters store natively.

### Configuration

Users can tune:
- **Row count** — 100 / 1,000 / 10,000 / 100,000
- **Concurrency** — 1 / 5 / 10 / 50 parallel clients
- **Payload size** — small (minimal fields) / medium (all fields) / large (+ 1 KB blob)
- **Iterations** — Number of times to repeat each benchmark for statistical stability

## Architecture

```
db-test-bench/
├── apps/
│   ├── web/                  → React + Vite + TypeScript frontend
│   │   ├── src/
│   │   │   ├── components/   → Dashboard, charts, config panels
│   │   │   ├── hooks/        → useBenchmark, useResults
│   │   │   ├── theme/        → MD3 tokens, light/dark themes
│   │   │   └── types/        → Shared frontend types
│   │   └── ...
│   └── server/               → Node.js benchmark runner
│       ├── src/
│       │   ├── adapters/     → One file per DB adapter
│       │   ├── benchmarks/   → Benchmark definitions and runner
│       │   ├── routes/       → API endpoints
│       │   └── types/        → Shared server types
│       └── ...
├── packages/
│   └── shared/               → Adapter interface, benchmark types, result schemas
├── DESIGN.md
├── README.md
└── package.json              → Workspace root (pnpm workspaces)
```

### Adapter Interface

Every adapter implements:

```typescript
interface DatabaseAdapter {
  name: string;
  type: 'relational' | 'document' | 'key-value' | 'realtime';

  // Lifecycle
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  setup(): Promise<void>;      // Create tables/collections
  teardown(): Promise<void>;   // Drop tables/collections

  // CRUD
  insert(record: BenchmarkRecord): Promise<void>;
  bulkInsert(records: BenchmarkRecord[]): Promise<void>;
  findById(id: string): Promise<BenchmarkRecord | null>;
  findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]>;
  findAll(): Promise<BenchmarkRecord[]>;
  update(id: string, changes: Partial<BenchmarkRecord>): Promise<void>;
  delete(id: string): Promise<void>;

  // Optional — only for subscription-capable adapters
  subscribe?(callback: (record: BenchmarkRecord) => void): Promise<() => void>;
}
```

### Benchmark Runner

The server exposes a REST API consumed by the frontend:

```
POST /api/benchmarks/run     → Start a benchmark run (params in body)
GET  /api/benchmarks/:id     → Get results for a specific run
GET  /api/benchmarks          → List all past runs
GET  /api/adapters            → List available adapters and their status
```

The runner:
1. Validates the requested adapters are connected.
2. Runs `setup()` on each adapter (fresh tables).
3. Executes each benchmark operation, recording per-operation timings.
4. Runs `teardown()` on each adapter.
5. Returns structured results with statistical summaries.

### Frontend Dashboard

- **Home:** Overview cards for each adapter (name, type, connection status).
- **Configure:** Select adapters, choose benchmarks, set parameters.
- **Run:** Live progress bars per adapter/benchmark. Results stream in via SSE.
- **Results:** Side-by-side bar charts, latency distribution histograms, data table with sortable columns.
- **History:** Past runs with diff comparison.
- **Export:** Download results as JSON or CSV.

### Tech Stack

| Layer | Tech |
|---|---|
| Frontend | React 19, Vite, TypeScript, Recharts (charts), CSS variables (MD3 theming) |
| Server | Node.js, Fastify, TypeScript |
| Monorepo | pnpm workspaces |
| Testing | Vitest + React Testing Library |
| Build | Vite (frontend), tsup (server) |

## Credential Management

Database credentials are provided via environment variables:

```env
# Supabase
SUPABASE_URL=https://xxx.supabase.co
SUPABASE_ANON_KEY=xxx
SUPABASE_DB_URL=postgresql://...

# Firebase
FIREBASE_PROJECT_ID=xxx
FIREBASE_API_KEY=xxx

# SpacetimeDB
SPACETIMEDB_HOST=http://localhost:3000
SPACETIMEDB_MODULE=db-test-bench
```

SQLite requires no credentials (local file).

A `.env.example` file documents all required variables. The frontend never touches credentials — all DB operations run server-side.

## Future Considerations

- **More adapters:** Redis, SurrealDB, Turso, PocketBase, DynamoDB
- **Hosted mode:** Deploy the frontend to Vercel, let users bring their own connection strings
- **Automated CI benchmarks:** Run benchmarks on every push to track regressions in adapter code
- **Charting improvements:** Flame charts for operation breakdowns, percentile overlays
