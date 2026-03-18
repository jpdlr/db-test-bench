import type { FastifyInstance } from 'fastify';
import type { AdapterInfo, DatabaseAdapter } from '@db-test-bench/shared';

export function registerAdapterRoutes(
  app: FastifyInstance,
  adapterMap: Map<string, DatabaseAdapter>
) {
  // GET /api/adapters — list all adapters with connection status
  app.get('/api/adapters', async () => {
    const adapters: AdapterInfo[] = [];
    for (const adapter of adapterMap.values()) {
      adapters.push({
        id: adapter.id,
        name: adapter.name,
        type: adapter.type,
        deployment: adapter.deployment,
        status: adapter.status,
        description: adapter.description,
        connected: adapter.isConnected(),
        supportsSubscriptions: adapter.supportsSubscriptions,
      });
    }
    return adapters;
  });

  // POST /api/adapters/:id/connect — connect an adapter
  app.post<{ Params: { id: string } }>('/api/adapters/:id/connect', async (request, reply) => {
    const adapter = adapterMap.get(request.params.id);
    if (!adapter) {
      return reply.status(404).send({ error: `Adapter '${request.params.id}' not found` });
    }

    if (adapter.isConnected()) {
      return reply.status(200).send({ message: 'Already connected', id: adapter.id });
    }

    try {
      await adapter.connect();
      return { message: 'Connected', id: adapter.id };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(500).send({ error: message });
    }
  });

  // POST /api/adapters/:id/disconnect — disconnect an adapter
  app.post<{ Params: { id: string } }>('/api/adapters/:id/disconnect', async (request, reply) => {
    const adapter = adapterMap.get(request.params.id);
    if (!adapter) {
      return reply.status(404).send({ error: `Adapter '${request.params.id}' not found` });
    }

    if (!adapter.isConnected()) {
      return reply.status(200).send({ message: 'Already disconnected', id: adapter.id });
    }

    try {
      await adapter.disconnect();
      return { message: 'Disconnected', id: adapter.id };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(500).send({ error: message });
    }
  });
}
