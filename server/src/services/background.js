// Background jobs that run after a reply (titles, chips, memories). Tracked so tests and a
// graceful shutdown can wait for them to finish.
const pending = new Set();

export function track(promise, label) {
  const job = promise
    .catch((err) => console.warn(`${label} failed: ${err.code ?? ''} ${err.message}`))
    .finally(() => pending.delete(job));
  pending.add(job);
  return job;
}

export const flushBackground = () => Promise.allSettled([...pending]);
