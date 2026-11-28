// Phase P: restore a backup made by scripts/backup.mjs.
//   node scripts/restore.mjs --from backups/<time>                 checks it: restores into a throwaway in-memory database
//   node scripts/restore.mjs --from backups/<time> --uri <a TEST database URI> [--drop]
// It refuses to write into the live database (MONGODB_URI) unless --into-live is given too, so the
// usual way is: restore into a spare database, check it, then switch MONGODB_URI over.
import dns from 'node:dns';
import mongoose from 'mongoose';
import { restoreFrom } from '../src/backup.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const has = (name) => process.argv.includes(`--${name}`);
const from = arg('from');
if (!from) { console.error('Use --from <backup folder>'); process.exit(2); }
const { config } = await import('../src/config.js');
if (config.dnsServers.length) dns.setServers(config.dnsServers);

let uri = arg('uri');
let memory = null;
if (!uri) {
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  memory = await MongoMemoryServer.create();
  uri = memory.getUri('lumen-restore-check');
  console.log('No --uri: checking the backup by restoring it into a throwaway in-memory database.');
} else if (uri === config.mongodb.uri && !has('into-live')) {
  console.error('That is the live database (MONGODB_URI). Restore into another database first, or add --into-live if you really mean it.');
  process.exit(2);
}
await mongoose.connect(uri);
const r = await restoreFrom(mongoose.connection.db, from.replace(/[\\/]+$/, ''), { drop: has('drop') });
await mongoose.disconnect();
await memory?.stop();
for (const [name, c] of Object.entries(r.collections)) console.log(`${c.ok ? 'ok  ' : 'BAD '} ${name}: ${c.found}/${c.expected}`);
console.log(r.ok ? 'Restore complete: every collection matches the backup.' : 'Restore finished with mismatches (see BAD lines).');
process.exit(r.ok ? 0 : 1);
