// Phase P: database backup and restore (used by scripts/backup.mjs and scripts/restore.mjs).
// Every collection is written as gzipped Extended JSON lines (dates, ObjectIds and binary data keep
// their types), plus a manifest with the document counts that a restore checks against.
import { createReadStream, createWriteStream, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createGzip, createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;

export async function backupTo(db, dir) {
  mkdirSync(dir, { recursive: true });
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();
  const counts = {};
  for (const name of names) {
    let n = 0;
    const cursor = db.collection(name).find({});
    async function* lines() {
      for await (const doc of cursor) { n++; yield `${EJSON.stringify(doc, { relaxed: false })}\n`; }
    }
    await pipeline(Readable.from(lines()), createGzip(), createWriteStream(`${dir}/${name}.ndjson.gz`));
    counts[name] = n;
  }
  const manifest = { at: new Date().toISOString(), database: db.databaseName, collections: counts };
  writeFileSync(`${dir}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

// Restores into `db`. With drop: true each collection is emptied first. Returns the counts found
// after the restore and whether they match the manifest.
export async function restoreFrom(db, dir, { drop = false } = {}) {
  if (!existsSync(`${dir}/manifest.json`)) throw new Error(`No manifest.json in ${dir}`);
  const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'));
  const result = {};
  for (const [name, expected] of Object.entries(manifest.collections)) {
    const col = db.collection(name);
    if (drop) await col.deleteMany({});
    const rl = createInterface({ input: createReadStream(`${dir}/${name}.ndjson.gz`).pipe(createGunzip()), crlfDelay: Infinity });
    let batch = [];
    for await (const line of rl) {
      if (!line.trim()) continue;
      batch.push(EJSON.parse(line, { relaxed: false }));
      if (batch.length === 500) { await col.insertMany(batch, { ordered: false }); batch = []; }
    }
    if (batch.length) await col.insertMany(batch, { ordered: false });
    const found = await col.countDocuments();
    result[name] = { expected, found, ok: found === expected };
  }
  return { manifest, collections: result, ok: Object.values(result).every((r) => r.ok) };
}
