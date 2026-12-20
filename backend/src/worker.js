import dotenv from 'dotenv';
import { assertRuntimeConfig } from './lib/runtimeConfig.js';
import { startWorkerLoop } from './lib/workerEngine.js';

dotenv.config();
assertRuntimeConfig();

const workerId = process.env.WORKER_ID || `worker-${process.pid}`;
const intervalMs = Number(process.env.WORKER_INTERVAL_MS || 15000);

const loop = await startWorkerLoop({ workerId, intervalMs });
console.log(`[worker] supervision démarré (${workerId}), intervalle ${intervalMs} ms`);

function shutdown() {
  loop.stop();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
