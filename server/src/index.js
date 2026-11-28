import dns from 'node:dns';
import http from 'node:http';
import { config } from './config.js';
import { createApp } from './app.js';
import { connectDb, markNotConfigured } from './db.js';
// Registers every model so connectDb() builds their indexes on Atlas.
import './models/index.js';
import { attachRealtime } from './realtime.js';
import { recoverInterrupted } from './services/reply.service.js';
import { startJobs } from './services/jobs.service.js';
import './services/jobKinds.js';
import { ensureCleanupScheduled } from './services/chatTools.service.js';

const RETRY_MS = 15_000;

// Some networks hand Node a DNS server that refuses the SRV lookup mongodb+srv:// needs.
if (config.dnsServers.length) dns.setServers(config.dnsServers);

async function connectWithRetry(uri) {
  try {
    await connectDb(uri);
    console.log('Connected to MongoDB');
    // Replies cut off by a restart can never finish: mark them so they can be regenerated.
    const interrupted = await recoverInterrupted();
    if (interrupted) console.log(`Marked ${interrupted} interrupted repl${interrupted === 1 ? 'y' : 'ies'}`);
    startJobs();
    // Phase Z2: admin settings that change without a redeploy (refreshed every minute).
    const { loadRuntime } = await import('./services/runtime.service.js');
    await loadRuntime().catch((err) => console.warn(`Runtime settings not loaded: ${err.message}`));
    setInterval(() => loadRuntime().catch(() => {}), 60_000).unref();
    ensureCleanupScheduled().catch((err) => console.warn(`Could not book the temporary-chat clean-up: ${err.message}`));
    import('./services/monitoring.service.js').then((m) => m.ensureStatusSampling()).catch((err) => console.warn(`Could not book status samples: ${err.message}`));
    import('./services/adminTools.service.js').then((m) => m.ensureAbuseScanScheduled()).catch((err) => console.warn(`Could not book the abuse scan: ${err.message}`));
    import('./services/india.service.js').then((m) => m.ensureSchemeLinkCheck()).catch((err) => console.warn(`Could not book the scheme link check: ${err.message}`));
  } catch (err) {
    console.error(`MongoDB connection failed: ${err.message}. Retrying in ${RETRY_MS / 1000} s`);
    setTimeout(() => connectWithRetry(uri), RETRY_MS);
  }
}

// One HTTP server for the REST API and the Socket.IO live connection.
const server = http.createServer(createApp());
attachRealtime(server);
server.listen(config.port, () => {
  console.log(`Lumen API listening on http://localhost:${config.port}`);
});

if (config.mongodb.uri) {
  connectWithRetry(config.mongodb.uri);
} else {
  markNotConfigured(config.mongodb.problem);
  console.warn(`Database not configured: ${config.mongodb.problem}`);
}
