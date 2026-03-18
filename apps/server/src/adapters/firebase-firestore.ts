import admin from 'firebase-admin';
import type { DatabaseAdapter, BenchmarkRecord, QueryFilter } from '@db-test-bench/shared';

/**
 * Firebase Firestore adapter — uses firebase-admin SDK.
 *
 * Requires environment variables:
 *   - FIREBASE_PROJECT_ID
 *   - GOOGLE_APPLICATION_CREDENTIALS (path to service account JSON)
 */
export class FirebaseFirestoreAdapter implements DatabaseAdapter {
  readonly id = 'firebase-firestore';
  readonly name = 'Firebase Firestore';
  readonly type = 'document' as const;
  readonly deployment = 'cloud' as const;
  readonly status = 'ready' as const;
  readonly description = 'Cloud Firestore via firebase-admin. Requires FIREBASE_PROJECT_ID and GOOGLE_APPLICATION_CREDENTIALS.';
  readonly supportsSubscriptions = false;

  private db: admin.firestore.Firestore | null = null;
  private app: admin.app.App | null = null;
  private connected = false;
  private readonly COLLECTION = 'benchmark_records';

  connect(): Promise<void> {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;

    if (!projectId) {
      throw new Error('Firebase Firestore adapter requires FIREBASE_PROJECT_ID environment variable.');
    }
    if (!credentialsPath) {
      throw new Error('Firebase Firestore adapter requires GOOGLE_APPLICATION_CREDENTIALS environment variable.');
    }

    // Use a unique app name to avoid conflicts with RTDB adapter
    const appName = `firestore-${Date.now()}`;
    this.app = admin.initializeApp(
      {
        credential: admin.credential.applicationDefault(),
        projectId,
      },
      appName
    );
    this.db = this.app.firestore();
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
    // Firestore collections are created automatically on first write.
  }

  async teardown(): Promise<void> {
    this.assertConnected();
    const snapshot = await this.db!.collection(this.COLLECTION).get();
    const batch = this.db!.batch();
    snapshot.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }

  async insert(record: BenchmarkRecord): Promise<void> {
    this.assertConnected();
    await this.db!.collection(this.COLLECTION).doc(record.id).set(record);
  }

  async bulkInsert(records: BenchmarkRecord[]): Promise<void> {
    this.assertConnected();
    // Firestore batch limit is 500
    const batchSize = 500;
    for (let i = 0; i < records.length; i += batchSize) {
      const batch = this.db!.batch();
      const chunk = records.slice(i, i + batchSize);
      for (const record of chunk) {
        const ref = this.db!.collection(this.COLLECTION).doc(record.id);
        batch.set(ref, record);
      }
      await batch.commit();
    }
  }

  async findById(id: string): Promise<BenchmarkRecord | null> {
    this.assertConnected();
    const doc = await this.db!.collection(this.COLLECTION).doc(id).get();
    return doc.exists ? (doc.data() as BenchmarkRecord) : null;
  }

  async findByFilter(filter: QueryFilter): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const field = filter.field as string;
    let query: admin.firestore.Query = this.db!.collection(this.COLLECTION);

    switch (filter.operator) {
      case 'eq':
        query = query.where(field, '==', filter.value);
        break;
      case 'gt':
        query = query.where(field, '>', filter.value);
        break;
      case 'gte':
        query = query.where(field, '>=', filter.value);
        break;
      case 'lt':
        query = query.where(field, '<', filter.value);
        break;
      case 'lte':
        query = query.where(field, '<=', filter.value);
        break;
      case 'in':
        query = query.where(field, 'in', filter.value);
        break;
      case 'contains':
        query = query.where(field, '>=', filter.value).where(field, '<=', filter.value + '\uf8ff');
        break;
    }

    const snapshot = await query.get();
    return snapshot.docs.map((doc) => doc.data() as BenchmarkRecord);
  }

  async findAll(): Promise<BenchmarkRecord[]> {
    this.assertConnected();
    const snapshot = await this.db!.collection(this.COLLECTION).get();
    return snapshot.docs.map((doc) => doc.data() as BenchmarkRecord);
  }

  async update(id: string, changes: Partial<BenchmarkRecord>): Promise<void> {
    this.assertConnected();
    const { id: _, ...data } = changes;
    await this.db!.collection(this.COLLECTION).doc(id).update(data);
  }

  async delete(id: string): Promise<void> {
    this.assertConnected();
    await this.db!.collection(this.COLLECTION).doc(id).delete();
  }

  private assertConnected(): void {
    if (!this.connected || !this.db) {
      throw new Error('Firebase Firestore adapter is not connected. Call connect() first.');
    }
  }
}
