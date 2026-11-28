// Text out of the files people can chat with: what kind a file really is (from its first bytes,
// not its name), Word .docx (a zip of XML, read here without a library), plain text / Markdown /
// CSV, and splitting long text into numbered parts so answers can cite "part 3".
import zlib from 'node:zlib';

const MAX_UNZIPPED = 20 * 1024 * 1024; // a zip bomb stops here

export const IMAGE_TYPES = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

export function imageType(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString('latin1') === 'PNG') return IMAGE_TYPES.png;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return IMAGE_TYPES.jpeg;
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return IMAGE_TYPES.webp;
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return IMAGE_TYPES.gif;
  return null;
}

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|log|xml|html?|srt|vtt)$/i;

// 'pdf' | 'docx' | 'text' | 'image' | null (not supported).
export function detectKind(buf, name = '') {
  if (buf.length < 4) return null;
  if (buf.subarray(0, 5).equals(Buffer.from('%PDF-'))) return 'pdf';
  if (imageType(buf)) return 'image';
  if (buf.readUInt32LE(0) === 0x04034b50) return readZipEntry(buf, 'word/document.xml') ? 'docx' : null;
  if (TEXT_EXT.test(name) && isText(buf)) return 'text';
  return null;
}

// UTF-8 text without NUL bytes (binary files nearly always have them).
function isText(buf) {
  const head = buf.subarray(0, 8192);
  if (head.includes(0)) return false;
  // A cut in the middle of a multi-byte letter is fine; anything else that is not UTF-8 is not.
  const sample = head.length < buf.length ? head.subarray(0, head.length - 4) : head;
  try { new TextDecoder('utf-8', { fatal: true }).decode(sample); return true; } catch { return false; }
}

// One file out of a zip archive (stored or deflated), or null. Reads the central directory.
export function readZipEntry(buf, wanted) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    if (name === wanted) {
      if (size > MAX_UNZIPPED || local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) return null;
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + compSize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED });
      return null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENTITIES[e] ?? m;
});

// Word document -> plain text, one line per paragraph (tables: cells separated by " | ").
export function docxToText(buf) {
  const xml = readZipEntry(buf, 'word/document.xml')?.toString('utf8');
  if (!xml) throw new Error('not a Word document');
  const body = xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<\/w:tc>/g, ' | ');
  const paragraphs = body.split(/<\/w:p>/).map((p) => decodeXml([...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')));
  return paragraphs.map((p) => p.replace(/\s*\|\s*$/, '').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Long text -> parts of about `size` characters, broken between paragraphs where possible.
export function textToPages(text, size = 3000) {
  const pages = [];
  let current = '';
  for (const para of text.split(/\n/)) {
    if (current && current.length + para.length + 1 > size) { pages.push(current); current = ''; }
    if (para.length > size) {
      for (let i = 0; i < para.length; i += size) pages.push(para.slice(i, i + size));
      continue;
    }
    current = current ? `${current}\n${para}` : para;
  }
  if (current.trim()) pages.push(current);
  return pages.filter((p) => p.trim());
}
