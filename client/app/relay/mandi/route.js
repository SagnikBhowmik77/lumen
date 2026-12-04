// Mandi-price relay. data.gov.in refuses connections from outside India (checked 2026-12-04), and
// the Lumen API runs in Oregon, so the API asks for prices here and Vercel runs this in Mumbai.
// It only ever calls the one Agmarknet dataset, with a fixed set of query fields, so it is not an
// open proxy. The caller sends its own data.gov.in key in a header (nothing works without one),
// so the key is never part of a logged address. Nothing is stored here.
export const preferredRegion = 'bom1';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

const MANDI = 'https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070';
const FIELDS = ['format', 'limit', 'offset', 'filters[state.keyword]', 'filters[district]', 'filters[commodity]'];
const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function GET(request) {
  const key = request.headers.get('x-data-gov-key')?.trim();
  if (!key || key.length > 200) return json(400, { error: 'A data.gov.in key is needed (x-data-gov-key header).' });
  const asked = new URL(request.url).searchParams;
  const params = new URLSearchParams({ 'api-key': key });
  for (const name of FIELDS) {
    const value = asked.get(name);
    if (value) params.set(name, value.slice(0, 120));
  }
  let res;
  try {
    res = await fetch(`${MANDI}?${params}`, { cache: 'no-store', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
  } catch {
    return json(504, { error: 'data.gov.in did not answer the relay.' });
  }
  return new Response(await res.text(), {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store', 'x-relay-region': process.env.VERCEL_REGION ?? 'local' },
  });
}
