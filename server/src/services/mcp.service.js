// Phase R: MCP (Model Context Protocol) for power users. People add their own remote MCP servers
// (the "Streamable HTTP" transport: JSON-RPC over HTTPS POST, answered with JSON or an SSE
// stream). Lumen lists their tools and the agent can call them. A server's token is stored
// encrypted; addresses on this machine or a private network are refused (as for saved links).
import { HttpError } from '../errors.js';
import { McpServer } from '../models/index.js';
import { decryptKey, encryptKey } from './aiKey.service.js';
import { checkPublicUrl } from './brain.service.js';

const PROTOCOL = '2025-06-18';
const MAX_SERVERS = 5;
const clip = (t, n) => { const s = String(t ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

let fetcher = (...a) => fetch(...a);
let urlCheck = checkPublicUrl;
// Tests: a fake server, and (for a local fake) no private-network check.
export function __setMcpFetch(fn, check) { fetcher = fn ?? ((...a) => fetch(...a)); urlCheck = check ?? checkPublicUrl; }

// One MCP session: initialize, then requests with the session id the server gave.
class Session {
  constructor(url, token) { this.url = url; this.token = token; this.sessionId = null; this.nextId = 1; }

  async post(message, { expectReply = true } = {}) {
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': PROTOCOL };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId;
    const res = await fetcher(this.url, { method: 'POST', headers, body: JSON.stringify(message), redirect: 'error', signal: AbortSignal.timeout(20_000) });
    if (res.headers.get('mcp-session-id')) this.sessionId = res.headers.get('mcp-session-id');
    if (res.status === 401 || res.status === 403) throw new HttpError(502, 'mcp_unauthorized', 'The MCP server refused the token');
    if (!res.ok && res.status !== 202) throw new HttpError(502, 'mcp_error', `The MCP server answered ${res.status}`);
    if (!expectReply) { await res.text().catch(() => ''); return null; }
    const type = res.headers.get('content-type') ?? '';
    const text = (await res.text()).slice(0, 2_000_000);
    let reply;
    if (type.includes('text/event-stream')) {
      // SSE: find the "data:" message answering this request's id.
      for (const block of text.split(/\r?\n\r?\n/)) {
        const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        if (!data) continue;
        try { const msg = JSON.parse(data); if (msg.id === message.id) { reply = msg; break; } } catch { /* not JSON */ }
      }
    } else {
      try { reply = JSON.parse(text); } catch { reply = null; }
      if (Array.isArray(reply)) reply = reply.find((m) => m.id === message.id);
    }
    if (!reply) throw new HttpError(502, 'mcp_error', 'The MCP server gave no answer Lumen could read');
    if (reply.error) throw new HttpError(502, 'mcp_error', `MCP error: ${clip(reply.error.message ?? reply.error.code, 200)}`);
    return reply.result;
  }

  request(method, params = {}) { return this.post({ jsonrpc: '2.0', id: this.nextId++, method, params }); }

  async open() {
    const r = await this.request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'Lumen', version: '1.0' } });
    await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { expectReply: false });
    return r;
  }

  async tools() {
    const all = [];
    let cursor;
    for (let i = 0; i < 5; i++) {
      const r = await this.request('tools/list', cursor ? { cursor } : {});
      all.push(...(r.tools ?? []));
      if (!r.nextCursor) break;
      cursor = r.nextCursor;
    }
    return all.slice(0, 50).map((t) => ({ name: clip(t.name, 100), description: clip(t.description ?? '', 500), inputSchema: t.inputSchema ?? { type: 'object' } }));
  }
}

async function connect(url, token) {
  await urlCheck(url);
  const s = new Session(url, token);
  const info = await s.open();
  return { session: s, info };
}

const serialize = (m) => ({
  id: String(m._id), name: m.name, url: m.url, hasToken: Boolean(m.tokenCipher), enabled: m.enabled,
  tools: (m.tools ?? []).map((t) => ({ name: t.name, description: t.description })), lastCheckedAt: m.lastCheckedAt, lastStatus: m.lastStatus,
});

export async function listServers(user) {
  return (await McpServer.find({ user: user._id }).sort({ createdAt: 1 }).lean()).map(serialize);
}

export async function addServer(user, { name = '', url, token = '' }) {
  if (await McpServer.countDocuments({ user: user._id }) >= MAX_SERVERS) throw new HttpError(409, 'too_many', `Up to ${MAX_SERVERS} MCP servers`);
  const { session, info } = await connect(url, token);
  const tools = await session.tools();
  const row = await McpServer.create({
    user: user._id, name: clip(name || info?.serverInfo?.name || new URL(url).host, 60), url, tokenCipher: token ? encryptKey(token) : '',
    tools, lastCheckedAt: new Date(), lastStatus: `ok: ${tools.length} tool(s)`,
  });
  return serialize(row);
}

export async function refreshServer(user, id) {
  const row = await McpServer.findOne({ _id: id, user: user._id });
  if (!row) throw new HttpError(404, 'server_not_found', 'That MCP server does not exist');
  try {
    const { session } = await connect(row.url, decryptKey(row.tokenCipher) ?? '');
    row.tools = await session.tools();
    row.lastStatus = `ok: ${row.tools.length} tool(s)`;
  } catch (err) { row.lastStatus = clip(err.message, 200); }
  row.lastCheckedAt = new Date();
  await row.save();
  return serialize(row);
}

export async function setServerEnabled(user, id, enabled) {
  const row = await McpServer.findOneAndUpdate({ _id: id, user: user._id }, { $set: { enabled } }, { returnDocument: 'after' });
  if (!row) throw new HttpError(404, 'server_not_found', 'That MCP server does not exist');
  return serialize(row);
}

export async function removeServer(user, id) {
  const r = await McpServer.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'server_not_found', 'That MCP server does not exist');
}

// The person's enabled MCP tools, named "mcp.<server id>.<tool>" for the agent.
export async function agentTools(user) {
  const rows = await McpServer.find({ user: user._id, enabled: true }).lean();
  return rows.flatMap((s) => (s.tools ?? []).map((t) => ({ id: `mcp.${s._id}.${t.name}`, server: s.name, name: t.name, description: t.description, inputSchema: t.inputSchema })));
}

// Calls one tool; returns its text (images and other content are named, not shown).
export async function callTool(user, serverId, tool, args = {}) {
  const row = await McpServer.findOne({ _id: serverId, user: user._id, enabled: true }).lean();
  if (!row) throw new HttpError(404, 'server_not_found', 'That MCP server is not connected');
  if (!(row.tools ?? []).some((t) => t.name === tool)) throw new HttpError(400, 'unknown_tool', `The server has no tool "${tool}"`);
  const { session } = await connect(row.url, decryptKey(row.tokenCipher) ?? '');
  const r = await session.request('tools/call', { name: tool, arguments: args && typeof args === 'object' ? args : {} });
  const text = (r.content ?? []).map((c) => (c.type === 'text' ? c.text : c.type === 'resource' ? (c.resource?.text ?? `[resource ${c.resource?.uri ?? ''}]`) : `[${c.type}]`)).join('\n');
  return { text: clip(text || JSON.stringify(r.structuredContent ?? {}), 6000), isError: Boolean(r.isError) };
}

export async function removeMcpData(userId) {
  await McpServer.deleteMany({ user: userId });
}

// "Test" before saving: connects and lists the tools without storing anything.
export async function probeServer(url, token = '') {
  const { session, info } = await connect(url, token);
  return { name: info?.serverInfo?.name ?? '', version: info?.serverInfo?.version ?? '', protocol: info?.protocolVersion ?? '', tools: (await session.tools()).map((t) => ({ name: t.name, description: t.description })) };
}
// A one-off call without a saved server (used by probe tests and the live check).
export async function probeCall(url, tool, args, token = '') {
  const { session } = await connect(url, token);
  const r = await session.request('tools/call', { name: tool, arguments: args });
  return (r.content ?? []).map((c) => c.text ?? `[${c.type}]`).join('\n');
}
