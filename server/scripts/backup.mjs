// Phase P: back up the database.
//   node scripts/backup.mjs                  → backups/<time>/ from MONGODB_URI (server/.env)
//   node scripts/backup.mjs --out D:/lumen-backups
// Free-tier Atlas has no automatic backups, so run this regularly (e.g. weekly) and keep the
// folder somewhere safe. Restore with scripts/restore.mjs.
import dns from 'node:dns';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { backupTo } from '../src/backup.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const { config } = await import('../src/config.js');
if (!config.mongodb.uri) { console.error(config.mongodb.problem); process.exit(2); }
if (config.dnsServers.length) dns.setServers(config.dnsServers);
const out = arg('out', fileURLToPath(new URL('../backups/', import.meta.url))).replace(/[\\/]+$/, '');
const dir = `${out}/${new Date().toISOString().replace(/[:.]/g, '-')}`;
await mongoose.connect(config.mongodb.uri);
const manifest = await backupTo(mongoose.connection.db, dir);
await mongoose.disconnect();
const total = Object.values(manifest.collections).reduce((s, n) => s + n, 0);
console.log(`Backed up ${Object.keys(manifest.collections).length} collections, ${total} documents, to ${dir}`);
