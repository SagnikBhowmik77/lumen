'use client';
// Run code from a reply in the browser, never on the server. Each run happens in a Web Worker (its
// own thread, no access to the page or your login) that is stopped after a time limit, so an endless
// loop can't freeze Lumen. Python uses Pyodide (CPython compiled to WebAssembly), loaded from its
// official CDN the first time (about 10 MB, then cached by the browser).
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.27.8/full/';

const JS_WORKER = `
const out = [];
const fmt = (v) => typeof v === 'string' ? v : (() => { try { return JSON.stringify(v, null, 2); } catch { return String(v); } })();
for (const k of ['log', 'info', 'warn', 'error']) console[k] = (...a) => out.push((k === 'error' || k === 'warn' ? k.toUpperCase() + ': ' : '') + a.map(fmt).join(' '));
onmessage = async (e) => {
  try {
    const result = await (0, eval)('(async () => {\\n' + e.data + '\\n})()');
    if (result !== undefined) out.push('→ ' + fmt(result));
    postMessage({ ok: true, output: out.join('\\n') });
  } catch (err) {
    postMessage({ ok: false, output: out.join('\\n'), error: String(err && err.stack || err) });
  }
};`;

const PY_WORKER = `
importScripts('${PYODIDE}pyodide.js');
let py;
onmessage = async (e) => {
  const out = [];
  try {
    py ??= await loadPyodide({ indexURL: '${PYODIDE}' });
    py.setStdout({ batched: (s) => out.push(s) });
    py.setStderr({ batched: (s) => out.push(s) });
    await py.loadPackagesFromImports(e.data);
    const result = await py.runPythonAsync(e.data);
    if (result !== undefined && result !== null) out.push(String(result));
    postMessage({ ok: true, output: out.join('\\n') });
  } catch (err) {
    postMessage({ ok: false, output: out.join('\\n'), error: String(err && err.message || err) });
  }
};`;

const workerFrom = (source) => new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));

// One Python worker is kept between runs (Pyodide takes seconds to start); a timeout replaces it.
let pyWorker = null;

function run(worker, code, ms, onTimeout) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { worker.terminate(); onTimeout?.(); resolve({ ok: false, output: '', error: `Stopped after ${ms / 1000} seconds (an endless loop, or too slow).` }); }, ms);
    worker.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
    worker.onerror = (e) => { clearTimeout(timer); resolve({ ok: false, output: '', error: e.message || 'The code could not run' }); };
    worker.postMessage(code);
  });
}

export const RUNNABLE = { js: 'javascript', javascript: 'javascript', mjs: 'javascript', python: 'python', py: 'python', python3: 'python' };

export async function runCode(lang, code) {
  if (RUNNABLE[lang] === 'javascript') {
    const w = workerFrom(JS_WORKER);
    const r = await run(w, code, 5000);
    w.terminate();
    return r;
  }
  pyWorker ??= workerFrom(PY_WORKER);
  // The first run includes downloading Python, so it gets longer.
  return run(pyWorker, code, 60_000, () => { pyWorker = null; });
}
