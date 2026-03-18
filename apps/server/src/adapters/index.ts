import type { DatabaseAdapter } from '@db-test-bench/shared';
import { SQLiteAdapter } from './sqlite.js';
import { PostgreSQLAdapter } from './postgres.js';
import { MySQLAdapter } from './mysql.js';
import { MariaDBAdapter } from './mariadb.js';
import { SupabaseRestAdapter } from './supabase-rest.js';
import { SupabaseDirectAdapter } from './supabase-direct.js';
import { SupabaseRealtimeAdapter } from './supabase-realtime.js';
import { FirebaseFirestoreAdapter } from './firebase-firestore.js';
import { FirebaseRTDBAdapter } from './firebase-rtdb.js';
import { SpacetimeDBAdapter } from './spacetimedb.js';
import { CosmosDbAdapter } from './cosmos-db.js';
import { UnavailableAdapter } from './unavailable.js';

export function getAdapters(): DatabaseAdapter[] {
  return [
    new SQLiteAdapter(),
    new PostgreSQLAdapter(),
    new MySQLAdapter(),
    new MariaDBAdapter(),
    new SupabaseRestAdapter(),
    new SupabaseDirectAdapter(),
    new SupabaseRealtimeAdapter(),
    new FirebaseFirestoreAdapter(),
    new FirebaseRTDBAdapter(),
    new SpacetimeDBAdapter(),
    new CosmosDbAdapter(),
    new UnavailableAdapter({
      id: 'oracle',
      name: 'Oracle Database',
      type: 'relational',
      deployment: 'cloud',
      description: 'Planned Oracle adapter for enterprise SQL benchmarks.',
    }),
  ];
}

export function getAdapterMap(): Map<string, DatabaseAdapter> {
  const map = new Map<string, DatabaseAdapter>();
  for (const adapter of getAdapters()) {
    map.set(adapter.id, adapter);
  }
  return map;
}

export {
  SQLiteAdapter,
  PostgreSQLAdapter,
  MySQLAdapter,
  MariaDBAdapter,
  SupabaseRestAdapter,
  SupabaseDirectAdapter,
  SupabaseRealtimeAdapter,
  FirebaseFirestoreAdapter,
  FirebaseRTDBAdapter,
  SpacetimeDBAdapter,
  CosmosDbAdapter,
  UnavailableAdapter,
};
