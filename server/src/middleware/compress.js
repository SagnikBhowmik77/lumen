// Phase T (low-data mode): JSON answers over 1 KB are gzipped when the browser accepts it, which
// makes chat lists and long replies several times smaller on slow mobile data. Built on Node's own
// zlib (no package). Streams, files and images are left alone: only res.json is wrapped.
import zlib from 'node:zlib';

const MIN_BYTES = 1024;

export function compressJson(req, res, next) {
  if (!/\bgzip\b/.test(req.get('accept-encoding') ?? '')) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    const text = JSON.stringify(body);
    if (text === undefined || Buffer.byteLength(text) < MIN_BYTES || res.headersSent) return json(body);
    const gz = zlib.gzipSync(text, { level: 6 });
    res.set({ 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'gzip', vary: 'Accept-Encoding' });
    return res.send(gz);
  };
  next();
}
