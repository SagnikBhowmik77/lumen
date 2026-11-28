// Phase R: scheduled prompts, workflows, agent mode, MCP servers, Google / Notion connections.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, embeddingResponse, extrasResponse, fakeGemini, isEmbedCall, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { config } from '../src/config.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import {
  AgentRun, Integration, Job, KnowledgeItem, McpServer, Message, Notification, ScheduledPrompt, Usage, User, Workflow, WorkflowRun,
} from '../src/models/index.js';
import { __resetNews, __setNewsFetch } from '../src/services/news.service.js';
import { __setMcpFetch } from '../src/services/mcp.service.js';
import { __setIntegrationFetch } from '../src/services/integrations.service.js';
import { nextRunAt, runSchedule } from '../src/services/automation.service.js';
import { calculate } from '../src/services/agent.service.js';

let t;
let f;
const googleBefore = { ...config.oauth.google };
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  await flushBackground();
  __setGeminiFetch(null, null); __setNewsFetch(null); __resetNews(); __setMcpFetch(null); __setIntegrationFetch(null);
  Object.assign(config.oauth.google, googleBefore);
});

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pr${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const textOf = (c) => c.body.input?.at(-1)?.content?.find((x) => x.type === 'text')?.text ?? '';
// Fake Gemini: reply(text, call) for chat / task requests; embeddings and extras handled.
function ai(reply = (text) => `Answer about: ${text.slice(0, 40)}`) {
  f = fakeGemini((c) => {
    if (isEmbedCall(c)) return embeddingResponse(c);
    if (backgroundKind(c)) return extrasResponse();
    return sseResponse(replyEvents(reply(textOf(c), c)));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title>Monsoon reaches Kolkata early - The Telegraph</title><link>https://news.example/1</link><pubDate>Tue, 24 Nov 2026 06:00:00 GMT</pubDate><source url="https://x">The Telegraph</source></item>
<item><title><![CDATA[Metro line opens & fares cut - Anandabazar]]></title><link>https://news.example/2</link><pubDate>Tue, 24 Nov 2026 05:00:00 GMT</pubDate><source url="https://y">Anandabazar</source></item>
</channel></rss>`;

test('repeat rules: daily, weekdays and chosen days, in Indian time', () => {
  // 2026-11-25 is a Wednesday. 10:00 IST = 04:30 UTC.
  const now = new Date('2026-11-25T04:30:00Z');
  assert.equal(nextRunAt({ every: 'day', hour: 8, minute: 0 }, now).toISOString(), '2026-11-26T02:30:00.000Z');
  assert.equal(nextRunAt({ every: 'day', hour: 21, minute: 15 }, now).toISOString(), '2026-11-25T15:45:00.000Z');
  // Friday evening → the next weekday is Monday.
  assert.equal(nextRunAt({ every: 'weekdays', hour: 8, minute: 0 }, new Date('2026-11-27T15:00:00Z')).toISOString(), '2026-11-30T02:30:00.000Z');
  // Sundays only.
  assert.equal(nextRunAt({ every: 'week', days: [0], hour: 9, minute: 30 }, now).toISOString(), '2026-11-29T04:00:00.000Z');
});

test('a scheduled news prompt books a job, runs with real headlines in its own chat, and notifies', async () => {
  const me = await signUp();
  ai((text) => `Summary: ${text.includes('Monsoon reaches Kolkata early') ? 'has headlines' : 'no headlines'}`);
  const urls = [];
  __setNewsFetch(async (url) => { urls.push(url); return new Response(RSS, { status: 200 }); });

  // A weekly rule needs days.
  assert.equal((await t.api('POST', '/api/automations/schedules', { token: me.token, body: { title: 'x', prompt: 'plan my week', repeat: { every: 'week', hour: 9 } } })).status, 400);
  const made = await t.api('POST', '/api/automations/schedules', { token: me.token, body: {
    title: 'Morning news', prompt: 'Summarise today\'s news in Bengali, 5 points', repeat: { every: 'day', hour: 8 }, news: { language: 'bn', topic: '' },
  } });
  assert.equal(made.status, 201);
  const s = made.body.schedule;
  assert.ok(new Date(s.nextRunAt) > new Date());
  const job = await Job.findOne({ uniqueKey: `sched:${s.id}`, status: 'pending' });
  assert.equal(job.kind, 'scheduled-prompt');
  assert.equal(job.runAt.toISOString(), new Date(s.nextRunAt).toISOString());

  // The timed job: runs, then books tomorrow's run.
  const ran = await runSchedule(s.id);
  assert.equal(ran.lastStatus, 'ok');
  assert.ok(urls[0].includes('hl=bn') && urls[0].includes('ceid=IN%3Abn'), 'the Bengali edition');
  const question = await Message.findOne({ conversation: ran.chatId, role: 'user' });
  assert.match(question.content, /Today's headlines \(Google News\):\n1\. Monsoon reaches Kolkata early \(The Telegraph\)/);
  assert.match(question.content, /2\. Metro line opens & fares cut \(Anandabazar\)/);
  const answer = await Message.findOne({ conversation: ran.chatId, role: 'assistant' });
  assert.equal(answer.content, 'Summary: has headlines');
  const note = await Notification.findOne({ user: me.id, kind: 'automation' });
  assert.equal(note.title, '⏰ Morning news');
  assert.equal(note.url, `/?chat=${ran.chatId}`);
  assert.equal(await Job.countDocuments({ uniqueKey: `sched:${s.id}`, status: 'pending' }), 1, 'the next run is booked once');

  // "Run now" uses the same chat; it counts against the daily limit like any message.
  const again = (await t.api('POST', `/api/automations/schedules/${s.id}/run`, { token: me.token })).body.schedule;
  assert.equal(again.chatId, ran.chatId);
  assert.equal((await Usage.findOne({ user: me.id })).messages, 2);

  // Switched off: the job is cancelled. Someone else cannot touch it. Deleting cancels too.
  const off = (await t.api('PATCH', `/api/automations/schedules/${s.id}`, { token: me.token, body: { enabled: false } })).body.schedule;
  assert.equal(off.nextRunAt, null);
  assert.equal(await Job.countDocuments({ uniqueKey: `sched:${s.id}`, status: 'pending' }), 0);
  assert.equal(await runSchedule(s.id), null, 'a switched-off schedule does not run');
  const other = await signUp('Ravi');
  assert.equal((await t.api('POST', `/api/automations/schedules/${s.id}/run`, { token: other.token })).status, 404);
  assert.equal((await t.api('DELETE', `/api/automations/schedules/${s.id}`, { token: other.token })).status, 404);
  assert.equal((await t.api('DELETE', `/api/automations/schedules/${s.id}`, { token: me.token })).status, 204);
  assert.equal(await ScheduledPrompt.countDocuments({ user: me.id }), 0);
});

test('workflows: steps run in order with results; a failed step skips the rest', async () => {
  const me = await signUp();
  ai((text, c) => (c.body.system_instruction?.startsWith('You summarise') ? '- point one\n- point two' : `Rewritten: ${text.slice(0, 20)}`));

  const bad = await t.api('POST', '/api/automations/workflows', { token: me.token, body: { name: 'x', steps: [{ type: 'summarize' }, { type: 'notify' }] } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error.message, /starts with one "Start from/);
  assert.equal((await t.api('POST', '/api/automations/workflows', { token: me.token, body: { name: 'x', steps: [{ type: 'from_text', config: { text: 'a' } }, { type: 'from_text', config: { text: 'b' } }] } })).status, 400);

  const w = (await t.api('POST', '/api/automations/workflows', { token: me.token, body: {
    name: 'Lecture notes', steps: [
      { type: 'from_text', config: { text: 'Photosynthesis turns light into chemical energy in chloroplasts.' } },
      { type: 'summarize', config: { points: 4 } },
      { type: 'save_to_knowledge', config: { title: 'Biology summary' } },
      { type: 'notify' },
    ],
  } })).body.workflow;
  assert.equal(w.steps.length, 4);
  assert.equal(w.nextRunAt, null);

  const started = await t.api('POST', `/api/automations/workflows/${w.id}/run`, { token: me.token });
  assert.equal(started.status, 202);
  await flushBackground();
  const run = (await t.api('GET', `/api/automations/runs/${started.body.run.id}`, { token: me.token })).body.run;
  assert.equal(run.status, 'done');
  assert.deepEqual(run.steps.map((s) => s.status), ['done', 'done', 'done', 'done']);
  assert.equal(run.steps[1].output, '- point one\n- point two');
  assert.equal(run.steps[2].link, '/brain?tab=knowledge');
  const item = await KnowledgeItem.findOne({ user: me.id });
  assert.equal(item.title, 'Biology summary');
  assert.equal(item.text, '- point one\n- point two');
  assert.deepEqual(item.tags, ['workflow']);
  assert.ok(await Notification.exists({ user: me.id, title: '⚙️ Lecture notes is done' }));

  // A webhook that is not theirs fails the step; the steps after it are skipped.
  const broken = (await t.api('POST', '/api/automations/workflows', { token: me.token, body: {
    name: 'Post it', steps: [{ type: 'from_text', config: { text: 'hello' } }, { type: 'send_webhook', config: { webhookId: '0123456789abcdef01234567' } }, { type: 'notify' }],
  } })).body.workflow;
  const r2 = (await t.api('POST', `/api/automations/workflows/${broken.id}/run`, { token: me.token })).body.run;
  await flushBackground();
  const done2 = (await t.api('GET', `/api/automations/runs/${r2.id}`, { token: me.token })).body.run;
  assert.equal(done2.status, 'failed');
  assert.deepEqual(done2.steps.map((s) => s.status), ['done', 'failed', 'skipped']);
  assert.match(done2.steps[1].error, /webhook does not exist/);

  // A repeating workflow books a job; runs are listed per workflow; others see nothing.
  const daily = (await t.api('PUT', `/api/automations/workflows/${w.id}`, { token: me.token, body: { name: 'Lecture notes', steps: w.steps, repeat: { every: 'weekdays', hour: 7 } } })).body.workflow;
  assert.ok(daily.nextRunAt);
  assert.equal((await Job.findOne({ uniqueKey: `wf:${w.id}`, status: 'pending' })).kind, 'workflow-run');
  assert.equal((await t.api('GET', `/api/automations/runs?workflowId=${w.id}`, { token: me.token })).body.runs.length, 1);
  const other = await signUp('Ravi');
  assert.equal((await t.api('GET', `/api/automations/runs/${run.id}`, { token: other.token })).status, 404);
  assert.equal((await t.api('POST', `/api/automations/workflows/${w.id}/run`, { token: other.token })).status, 404);
  assert.equal((await t.api('DELETE', `/api/automations/workflows/${w.id}`, { token: me.token })).status, 204);
  assert.equal(await Job.countDocuments({ uniqueKey: `wf:${w.id}`, status: 'pending' }), 0);
});

test('the calculator is a parser, not eval', () => {
  assert.equal(calculate('(1250*12)*1.18'), 17700);
  assert.equal(calculate('2^3^2'), 512);
  assert.equal(calculate('-2^2 + sqrt(16) % 3'), -3);
  assert.equal(calculate('1,00,000 × 7 ÷ 100'), 7000);
  assert.equal(calculate('round(pi*100)'), 314);
  for (const bad of ['process.exit()', '1+', '(2', 'foo(1)', 'constructor', '1/0']) assert.throws(() => calculate(bad));
});

// A fake remote MCP server (Streamable HTTP): JSON for initialize and calls, SSE for the tool list.
function fakeMcp() {
  const seen = [];
  const fn = async (url, init) => {
    const msg = JSON.parse(init.body);
    seen.push({ url, method: msg.method, session: init.headers['mcp-session-id'], auth: init.headers.authorization });
    if (msg.method === 'initialize') return jsonResponse(200, { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'Fake Wiki', version: '1.0' }, capabilities: { tools: {} } } }, { 'mcp-session-id': 'sess-1' });
    if (msg.method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (msg.method === 'tools/list') {
      const result = { tools: [{ name: 'ask_wiki_question', description: 'Ask about a GitHub repo', inputSchema: { type: 'object', properties: { repoName: { type: 'string' }, question: { type: 'string' } } } }] };
      return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    if (msg.method === 'tools/call') return jsonResponse(200, { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `Wiki: ${msg.params.arguments.repoName} uses Express` }] } });
    return jsonResponse(200, { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'no such method' } });
  };
  return { fn, seen };
}

test('MCP servers: tested, added with an encrypted token, private addresses refused', async () => {
  const me = await signUp();
  // The real address check: this machine and private networks are refused.
  for (const url of ['http://127.0.0.1:9/mcp', 'http://localhost/mcp', 'http://192.168.1.5/mcp']) {
    assert.equal((await t.api('POST', '/api/mcp/probe', { token: me.token, body: { url } })).body.error.code, 'private_url');
  }
  const m = fakeMcp();
  __setMcpFetch(m.fn, async () => {});
  const probe = (await t.api('POST', '/api/mcp/probe', { token: me.token, body: { url: 'https://mcp.example.com/mcp' } })).body;
  assert.equal(probe.name, 'Fake Wiki');
  assert.deepEqual(probe.tools.map((x) => x.name), ['ask_wiki_question']);
  assert.equal(await McpServer.countDocuments({ user: me.id }), 0, 'testing stores nothing');

  const added = await t.api('POST', '/api/mcp', { token: me.token, body: { url: 'https://mcp.example.com/mcp', token: 'secret-token-123' } });
  assert.equal(added.status, 201);
  assert.equal(added.body.server.name, 'Fake Wiki');
  assert.equal(added.body.server.hasToken, true);
  assert.ok(!JSON.stringify(added.body).includes('secret-token-123'));
  const row = await McpServer.findOne({ user: me.id }).lean();
  assert.ok(row.tokenCipher && !row.tokenCipher.includes('secret-token-123'), 'stored encrypted');
  // The token and the session id went with the requests.
  assert.equal(m.seen.at(-1).auth, 'Bearer secret-token-123');
  assert.equal(m.seen.at(-1).session, 'sess-1');

  const tools = (await t.api('GET', '/api/agent/tools', { token: me.token })).body.tools;
  assert.ok(tools.some((x) => x.id === `mcp.${row._id}.ask_wiki_question` && x.kind === 'mcp'));
  await t.api('PATCH', `/api/mcp/${row._id}`, { token: me.token, body: { enabled: false } });
  assert.ok(!(await t.api('GET', '/api/agent/tools', { token: me.token })).body.tools.some((x) => x.kind === 'mcp'), 'switched off: not offered');
  const other = await signUp('Ravi');
  assert.equal((await t.api('DELETE', `/api/mcp/${row._id}`, { token: other.token })).status, 404);
  assert.equal((await t.api('DELETE', `/api/mcp/${row._id}`, { token: me.token })).status, 204);
});

test('agent mode: plans, runs tools (built-in and MCP), answers with citations, one message used', async () => {
  const me = await signUp();
  const m = fakeMcp();
  __setMcpFetch(m.fn, async () => {});
  const server = (await t.api('POST', '/api/mcp', { token: me.token, body: { url: 'https://mcp.example.com/mcp' } })).body.server;
  const seen = {};
  ai((text, c) => {
    if (c.body.system_instruction?.startsWith('You plan')) {
      seen.plan = text;
      return JSON.stringify({ steps: [
        { title: 'Work out the yearly cost', tool: 'calculate', input: { expression: '(1250*12)*1.18' } },
        { title: 'Ask the repo wiki', tool: `mcp.${server.id}.ask_wiki_question`, input: { repoName: 'lumen/app', question: 'framework?' } },
        { title: 'Made-up tool', tool: 'rm_rf', input: {} },
        { title: 'Bad maths', tool: 'calculate', input: { expression: 'process.exit()' } },
      ] });
    }
    seen.final = text;
    return 'It costs ₹17,700 a year [1] and runs on Express [2].';
  });
  const started = await t.api('POST', '/api/agent/runs', { token: me.token, body: { goal: 'What does a ₹1250/month plan cost a year with GST, and what does lumen/app use?' } });
  assert.equal(started.status, 202);
  assert.equal(started.body.run.status, 'planning');
  await flushBackground();
  const run = (await t.api('GET', `/api/agent/runs/${started.body.run.id}`, { token: me.token })).body.run;
  assert.equal(run.status, 'done', run.error);
  assert.ok(seen.plan.includes(`mcp.${server.id}.ask_wiki_question`), 'the plan request lists the MCP tool');
  assert.match(seen.final, /\[1\] Work out the yearly cost \(calculate\)\n\(1250\*12\)\*1\.18 = 17700/);
  assert.match(seen.final, /\[2\] Ask the repo wiki .*\nWiki: lumen\/app uses Express/);
  assert.match(seen.final, /\[3\] Bad maths \(calculate\)\nfailed: /);
  assert.deepEqual(run.steps.map((s) => [s.tool.startsWith('mcp.') ? 'mcp' : s.tool, s.status]), [['calculate', 'done'], ['mcp', 'done'], ['calculate', 'failed']], 'unknown tools are dropped from the plan');
  assert.equal(run.answer, 'It costs ₹17,700 a year [1] and runs on Express [2].');
  assert.equal((await Usage.findOne({ user: me.id })).messages, 1, 'one message for the whole task');

  // Saved as a chat once; only finished tasks; Stop only while running.
  const saved = (await t.api('POST', `/api/agent/runs/${run.id}/save`, { token: me.token })).body;
  assert.equal((await t.api('POST', `/api/agent/runs/${run.id}/save`, { token: me.token })).body.chatId, saved.chatId);
  const reply = await Message.findOne({ conversation: saved.chatId, role: 'assistant' });
  assert.match(reply.content, /\*\*Agent steps\*\*\n1\. Work out the yearly cost — done/);
  assert.equal((await t.api('POST', `/api/agent/runs/${run.id}/stop`, { token: me.token })).status, 409);
  const other = await signUp('Ravi');
  assert.equal((await t.api('GET', `/api/agent/runs/${run.id}`, { token: other.token })).status, 404);
});

test('agent mode: Stop during planning runs nothing and gives the message back; one task at a time', async () => {
  const me = await signUp();
  let release;
  const gate = new Promise((r) => { release = r; });
  ai(() => JSON.stringify({ steps: [{ title: 'Add', tool: 'calculate', input: { expression: '1+1' } }] }));
  const plain = f.fn;
  __setGeminiFetch(async (...a) => { await gate; return plain(...a); }, async () => {});
  const run = (await t.api('POST', '/api/agent/runs', { token: me.token, body: { goal: 'add one and one' } })).body.run;
  assert.equal((await t.api('POST', '/api/agent/runs', { token: me.token, body: { goal: 'another task' } })).body.error.code, 'agent_busy');
  assert.equal((await t.api('POST', `/api/agent/runs/${run.id}/stop`, { token: me.token })).body.run.status, 'stopped');
  release();
  await flushBackground();
  const done = await AgentRun.findById(run.id).lean();
  assert.equal(done.status, 'stopped');
  assert.equal(done.steps[0].status, 'waiting', 'nothing ran');
  assert.equal((await Usage.findOne({ user: me.id })).messages, 0, 'the message was given back');
});

test('Google: off until keys are set; connecting is tied to the signed-in person; drafts never send', async () => {
  const me = await signUp();
  const status = (await t.api('GET', '/api/integrations', { token: me.token })).body;
  assert.deepEqual(status.google, { configured: false, connected: false, account: '' });
  assert.equal((await t.api('GET', '/api/integrations/google/start', { token: me.token })).body.error.code, 'not_configured');

  Object.assign(config.oauth.google, { clientId: 'test-client.apps.googleusercontent.com', clientSecret: 'test-secret' });
  const url = new URL((await t.api('GET', '/api/integrations/google/start', { token: me.token })).body.url);
  assert.equal(url.host, 'accounts.google.com');
  assert.match(url.searchParams.get('scope'), /calendar\.events .*gmail\.compose .*drive\.readonly/);
  assert.equal(url.searchParams.get('redirect_uri'), `${config.apiUrl}/api/integrations/google/callback`);
  const state = url.searchParams.get('state');

  // The callback stores nothing: it hands the code to the app page.
  const cb = await fetch(`${t.base}/api/integrations/google/callback?code=abc123&state=${encodeURIComponent(state)}`, { redirect: 'manual' });
  assert.equal(cb.status, 302);
  const back = new URL(cb.headers.get('location'));
  assert.equal(back.pathname, '/automations');
  assert.equal(back.searchParams.get('code'), 'abc123');
  assert.equal(await Integration.countDocuments({ user: me.id }), 0);

  const google = [];
  __setIntegrationFetch(async (u, init = {}) => {
    google.push({ u: String(u), init });
    if (String(u).startsWith('https://oauth2.googleapis.com/token')) return jsonResponse(200, { access_token: 'ya29.access', refresh_token: '1//refresh', expires_in: 3600, scope: 'openid email' });
    if (String(u).includes('userinfo')) return jsonResponse(200, { email: 'asha@gmail.example' });
    if (String(u).includes('/gmail/v1/users/me/drafts')) return jsonResponse(200, { id: 'r-1' });
    if (String(u).includes('/revoke')) return new Response('', { status: 200 });
    return jsonResponse(404, {});
  });
  // Someone else finishing with my state is refused, before any code is spent.
  const other = await signUp('Ravi');
  assert.equal((await t.api('POST', '/api/integrations/google/finish', { token: other.token, body: { code: 'abc123', state } })).body.error.code, 'bad_state');
  assert.equal(google.length, 0, 'no code was spent');
  const done = (await t.api('POST', '/api/integrations/google/finish', { token: me.token, body: { code: 'abc123', state } })).body;
  assert.deepEqual(done, { provider: 'google', account: 'asha@gmail.example' });
  const row = await Integration.findOne({ user: me.id }).lean();
  assert.ok(!JSON.stringify(row).includes('ya29.access'), 'tokens stored encrypted');

  // A reply saved as a Gmail draft (the drafts endpoint only; nothing is sent).
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  ai(() => 'Dear team,\nThe meeting moves to Friday.');
  const reply = (await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'write an email moving the meeting' } })).body.reply;
  const draft = await t.api('POST', '/api/integrations/google/gmail-draft', { token: me.token, body: { chatId: chat.id, messageId: reply.id, to: 'team@example.com' } });
  assert.equal(draft.status, 200);
  const call = google.find((g) => g.u.includes('/drafts'));
  assert.equal(call.init.headers.authorization, 'Bearer ya29.access');
  const raw = Buffer.from(JSON.parse(call.init.body).message.raw, 'base64url').toString();
  assert.match(raw, /^To: team@example\.com\r\n/);
  assert.equal(Buffer.from(raw.split('\r\n\r\n')[1], 'base64').toString(), 'Dear team,\nThe meeting moves to Friday.');
  assert.ok(!google.some((g) => g.u.includes('/send')));
  assert.equal((await t.api('POST', '/api/integrations/google/gmail-draft', { token: me.token, body: { to: 'not an email', body: 'x' } })).body.error.code, 'bad_email');

  // Disconnecting hands the access back to Google and forgets the tokens.
  assert.equal((await t.api('DELETE', '/api/integrations/google', { token: me.token })).status, 204);
  assert.ok(google.some((g) => g.u.includes('/revoke')));
  assert.equal(await Integration.countDocuments({ user: me.id }), 0);
  assert.equal((await t.api('POST', '/api/integrations/google/gmail-draft', { token: me.token, body: { body: 'x' } })).body.error.code, 'not_connected');
});

test('deleting the account removes schedules, workflows, runs, agent tasks, MCP servers and connections', async () => {
  const me = await signUp();
  ai(() => JSON.stringify({ steps: [] }));
  const m = fakeMcp();
  __setMcpFetch(m.fn, async () => {});
  const s = (await t.api('POST', '/api/automations/schedules', { token: me.token, body: { title: 'Plan', prompt: 'plan my week', repeat: { every: 'week', days: [0], hour: 9 } } })).body.schedule;
  const w = (await t.api('POST', '/api/automations/workflows', { token: me.token, body: { name: 'W', steps: [{ type: 'from_text', config: { text: 'x' } }, { type: 'notify' }], repeat: { every: 'day', hour: 6 } } })).body.workflow;
  await t.api('POST', `/api/automations/workflows/${w.id}/run`, { token: me.token });
  await t.api('POST', '/api/agent/runs', { token: me.token, body: { goal: 'nothing much here' } });
  await t.api('POST', '/api/mcp', { token: me.token, body: { url: 'https://mcp.example.com/mcp' } });
  await Integration.create({ user: me.id, provider: 'notion', account: 'WS', accessCipher: 'x' });
  await flushBackground();

  assert.equal((await t.api('DELETE', '/api/me', { token: me.token, body: { password: 'correct horse 1', mode: 'now' } })).status, 200);
  for (const M of [ScheduledPrompt, Workflow, WorkflowRun, AgentRun, McpServer, Integration]) assert.equal(await M.countDocuments({ user: me.id }), 0, M.modelName);
  assert.equal(await Job.countDocuments({ uniqueKey: { $in: [`sched:${s.id}`, `wf:${w.id}`] }, status: 'pending' }), 0);
});
