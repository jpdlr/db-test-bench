# DB Test Bench

A visual benchmarking tool that runs standardized performance tests across multiple database engines and access patterns.

## Databases Under Test

| Adapter | Type | Access Pattern |
|---|---|---|
| SQLite | Embedded relational | Direct in-process |
| Supabase (pg direct) | Managed PostgreSQL | TCP connection |
| Supabase (REST) | Managed PostgreSQL | PostgREST HTTP API |
| Supabase (Realtime) | PostgreSQL CDC | WebSocket subscription |
| Firebase Firestore | Document DB | SDK (gRPC/HTTP) |
| Firebase RTDB | JSON tree | WebSocket |
| SpacetimeDB | Relational + WASM reducers | WebSocket + reducers |

## Benchmarks

- Single CRUD operations (insert, read, update, delete)
- Bulk inserts (1k–100k rows)
- Filtered queries and full table scans
- Concurrent writes
- Subscription latency (realtime adapters only)

## Tech Stack

- **Frontend:** React + Vite + TypeScript
- **Server:** Node.js + Fastify
- **Monorepo:** pnpm workspaces
- **Testing:** Vitest + React Testing Library

## Setup

> Coming soon — project is in design phase.

## License

MIT
