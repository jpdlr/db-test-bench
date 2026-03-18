import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, '../../..');
dotenv.config({ path: resolve(projectRoot, '.env') });

// Resolve GOOGLE_APPLICATION_CREDENTIALS relative to project root
if (process.env.GOOGLE_APPLICATION_CREDENTIALS && !process.env.GOOGLE_APPLICATION_CREDENTIALS.startsWith('/')) {
  process.env.GOOGLE_APPLICATION_CREDENTIALS = resolve(projectRoot, process.env.GOOGLE_APPLICATION_CREDENTIALS);
}
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { getAdapterMap } from './adapters/index.js';
import { registerAdapterRoutes } from './routes/adapters.js';
import { registerBenchmarkRoutes } from './routes/benchmarks.js';

const PORT = parseInt(process.env.PORT ?? '3001', 10);
const HOST = process.env.HOST ?? '0.0.0.0';

async function main() {
  const app = Fastify({ logger: true });

  await app.register(cors, {
    origin: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  });

  const adapterMap = getAdapterMap();

  registerAdapterRoutes(app, adapterMap);
  registerBenchmarkRoutes(app, adapterMap);

  // Health check
  app.get('/api/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  try {
    await app.listen({ port: PORT, host: HOST });
    console.log(`Server running at http://${HOST}:${PORT}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

main();
