import admin from 'firebase-admin';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

/**
 * Firebase Realtime Database adapter — uses firebase-admin SDK.
 *
 * Requires environment variables:
 *   - FIREBASE_PROJECT_ID
 *   - GOOGLE_APPLICATION_CREDENTIALS (path to service account JSON)
 *   - FIREBASE_DATABASE_URL (e.g., https://your-project.firebaseio.com)
 */
export class FirebaseRTDBAdapter implements DatabaseAdapter {
  readonly id = 'firebase-rtdb';
  readonly name = 'Firebase Realtime Database';
  readonly type = 'realtime' as const;
  readonly deployment = 'cloud' as const;
  readonly status = 'ready' as const;
  readonly description = 'Firebase RTDB via firebase-admin. Requires FIREBASE_PROJECT_ID, GOOGLE_APPLICATION_CREDENTIALS, and FIREBASE_DATABASE_URL.';
  readonly supportsSubscriptions = true;

  private db: admin.database.Database | null = null;
  private app: admin.app.App | null = null;
  private connected = false;
  private readonly PATH = 'benchmark_records';

  connect(): Promise<void> {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const databaseURL = process.env.FIREBASE_DATABASE_URL;

    if (!projectId) {
      throw new Error('Firebase RTDB adapter requires FIREBASE_PROJECT_ID environment variable.');
    }
    if (!databaseURL) {
      throw new Error('Firebase RTDB adapter requires FIREBASE_DATABASE_URL environment variable.');
    }
    if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      throw new Error('Firebase RTDB adapter requires GOOGLE_APPLICATION_CREDENTIALS environment variable.');
    }

    const appName = `rtdb-${Date.now()}`;
    this.app = admin.initializeApp(
      {
        credential: admin.credential.applicationDefault(),
        projectId,
        databaseURL,
      },
      appName
    );
    this.db = this.app.database();
    this.connected = true;
    return Promise.resolve();
  }

  async disconnect(): Promise<void> {
    await this.app?.delete();
    this.app = null;
    this.db = null;
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async setup(): Promise<void> {
    // RTDB paths are created automatically on first write.
  }

  async teardown(): Promise<void> {
    this.assertConnected();
    await this.db!.ref(this.PATH).remove();
  }

  async insert(record: BenchmarkRecord): Promise<void> {
    this.assertConnected();
    await this.db!.ref(`${this.PATH}/${record.id}`).set(record);
  }

  async bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    this.assertConnected();
    const updates: Record<string, BenchmarkRecord> = {};
    for (const record of records) {
      updates[`${this.PATH}/${record.id}`] = record;
    }
    await this.db!.ref().update(updates);
  }

  async findById(id: string): Promise<BenchmarkRecord | null> {
    this.assertConnected();
    const snapshot = await this.db!.ref(`${this.PATH}/${id}`).once('value');
    return snapshot.exists() ? (snapshot.val() as BenchmarkRecord) : null;
  }

  async findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const field = filter.field as string;
    let ref: admin.database.Query = this.db!.ref(this.PATH);

    // RTDB has limited query capabilities
    switch (filter.operator) {
      case 'eq':
        ref = ref.orderByChild(field).equalTo(filter.value as string | number | boolean);
        break;
      case 'gt':
      case 'gte':
        ref = ref.orderByChild(field).startAt(filter.value as string | number);
        break;
      case 'lt':
      case 'lte':
        ref = ref.orderByChild(field).endAt(filter.value as string | number);
        break;
      default:
        // For 'in' and 'contains', fetch all and filter in memory
        return this.findAllAndFilter(filter);
    }

    const snapshot = await ref.once('value');
    const results: BenchmarkRecord[] = [];
    snapshot.forEach((child) => {
      results.push(child.val() as BenchmarkRecord);
      return false;
    });
    return results;
  }

  async findAll(): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const snapshot = await this.db!.ref(this.PATH).once('value');
    const results: BenchmarkRecord[] = [];
    snapshot.forEach((child) => {
      results.push(child.val() as BenchmarkRecord);
      return false;
    });
    return results;
  }

  async update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    this.assertConnected();
    const { id: _, ...data } = changes;
    await this.db!.ref(`${this.PATH}/${id}`).update(data);
  }

  async delete(id: string): Promise<void> {
    this.assertConnected();
    await this.db!.ref(`${this.PATH}/${id}`).remove();
  }

  async subscribe(callback: (record: BenchmarkRecord) => void): Promise<() => void> {
    this.assertConnected();

    const ref = this.db!.ref(this.PATH);
    const handler = (snapshot: admin.database.DataSnapshot) => {
      if (snapshot.exists()) {
        callback(snapshot.val() as BenchmarkRecord);
      }
    };

    ref.on('child_added', handler);

    return async () => {
      ref.off('child_added', handler);
    };
  }

  private async findAllAndFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    const all = await this.findAll();
    const field = filter.field as keyof BenchmarkRecord;

    return all.filter((record) => {
      const value = record[field];
      switch (filter.operator) {
        case 'in':
          return (filter.value as unknown[]).includes(value);
        case 'contains':
          return typeof value === 'string' && value.includes(filter.value as string);
        default:
          return false;
      }
    });
  }

  private assertConnected(): void {
    if (!this.connected || !this.db) {
      throw new Error('Firebase RTDB adapter is not connected. Call connect() first.');
    }
  }
}
