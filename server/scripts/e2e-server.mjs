// A Lumen API for automated end-to-end runs (Playwright browser tests, the Postman collection via
// newman): the real app on a throwaway in-memory MongoDB, with a fake Gemini that answers
// instantly and predictably. Never reads server/.env, never touches Atlas or the real AI quota.
//   node scripts/e2e-server.mjs            (port 8761, or E2E_PORT)
// The fake AI: chat replies echo the question ("**Test reply** to: ..."), translations prefix
// "[<language>]", a reply mentioning "December" yields a calendar event, everything else is null.
import http from 'node:http';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'e2e-secret-e2e-secret-e2e-secret-0123456789';
process.env.BCRYPT_ROUNDS = '4';
process.env.FREE_IMAGES_URL = 'off'; // no outside picture service in tests; the needs-a-key path is what they check
process.env.ADMIN_EMAILS = 'e2e-admin@example.com';
process.env.LOGIN_RATE_LIMIT = '1000';
process.env.REGISTER_RATE_LIMIT = '1000';
process.env.AI_RATE_LIMIT = '1000';
process.env.DAILY_MESSAGE_LIMIT = '50';
// Phase Z3: emails are captured (GET /__e2e/outbox), never sent; consent is checked in the UI tests.
process.env.BREVO_API_KEY = 'e2e-fake-brevo';
process.env.EMAIL_FROM = 'lumen@example.com';
process.env.REQUIRE_CONSENT = 'false';
process.env.GEMINI_API_KEY = 'e2e-fake-key';
// Phase X: Razorpay in test mode with made-up keys (orders are faked below; nothing reaches Razorpay).
process.env.RAZORPAY_KEY_ID = 'rzp_test_e2e';
process.env.RAZORPAY_KEY_SECRET = 'e2e_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'e2e_webhook_secret';
process.env.CLIENT_ORIGIN = process.env.E2E_CLIENT_ORIGIN || 'http://localhost:5231';
process.env.APP_URL = process.env.CLIENT_ORIGIN;
// Phase X: the widget snippet names this API's own address.
process.env.API_URL = `http://localhost:${Number(process.env.E2E_PORT) || 8761}`;

const { MongoMemoryServer } = await import('mongodb-memory-server');
const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db.js');
const { attachRealtime, closeRealtime } = await import('../src/realtime.js');
const { __setGeminiFetch } = await import('../src/ai/gemini.js');
await import('../src/models/index.js');
const fake = await import('../test/fakeGemini.js');

const { __setWebFetch } = await import('../src/services/webSearch.service.js');
// A fake Wikipedia: one article for any search.
__setWebFetch(async (url) => fake.jsonResponse(200, url.includes('list=search')
  ? { query: { search: [{ pageid: 1, title: 'Kolkata' }] } }
  : { query: { pages: { 1: { pageid: 1, title: 'Kolkata', fullurl: 'https://en.wikipedia.org/wiki/Kolkata', extract: 'Kolkata is the capital of West Bengal.' } } } }));

// Phase D: a reply using every rich block, and fake live-data services.
const RICH_REPLY = [
  'The area of a circle is $A = \\pi r^2$, and $$E = mc^2$$',
  '```mermaid\nflowchart TD\n  A[Study] --> B[Revise] --> C[Exam]\n```',
  '```chart\n{"type":"bar","title":"Marks","labels":["Maths","Physics"],"series":[{"name":"Term 1","data":[78,85]}]}\n```',
  '| Subject | Marks |\n|---|---|\n| Maths | 78 |\n| Physics | 85 |',
  '```javascript\nconsole.log(6 * 7)\n```',
  '```widget\n{"type":"poll","question":"Best subject?","options":["Maths","Physics"]}\n```',
  '```widget\n{"type":"emi","principal":100000,"ratePercent":12,"years":1}\n```',
  '```widget\n{"type":"unit-converter","category":"length"}\n```',
  '```widget\n{"type":"checklist","title":"Packing","items":["Pen","Admit card"]}\n```',
  '```widget\n{"type":"weather","city":"Kolkata"}\n```',
  '```widget\n{"type":"currency","from":"USD","to":"INR","amount":10}\n```',
].join('\n\n');
// Phase N: Discord/Slack webhooks are accepted without leaving the machine.
const { __setWebhookFetch } = await import('../src/services/developer.service.js');
__setWebhookFetch(async () => new Response(null, { status: 204 }));
const { __setToolsFetch } = await import('../src/services/tools.service.js');
__setToolsFetch(async (url) => {
  if (url.includes('geocoding')) return fake.jsonResponse(200, { results: [{ name: 'Kolkata', admin1: 'West Bengal', country: 'India', latitude: 22.56, longitude: 88.36 }] });
  if (url.includes('open-meteo')) {
    return fake.jsonResponse(200, {
      current: { time: '2026-11-24T18:15', temperature_2m: 24.1, apparent_temperature: 26.9, relative_humidity_2m: 74, wind_speed_10m: 4.7, weather_code: 0 },
      daily: { time: ['2026-11-24', '2026-11-25', '2026-11-26'], weather_code: [0, 2, 63], temperature_2m_max: [29, 28, 27], temperature_2m_min: [18, 18, 19], precipitation_probability_max: [0, 10, 70] },
    });
  }
  return fake.jsonResponse(200, { base: 'USD', date: '2026-11-23', rates: { INR: 92.92 } });
});

// Phase R: Google News headlines and a remote MCP server (one tool), both fake.
const { __setNewsFetch } = await import('../src/services/news.service.js');
__setNewsFetch(async () => new Response(`<rss><channel><item><title>Metro line opens in Kolkata - The Telegraph</title><link>https://news.example/1</link><pubDate>Thu, 26 Nov 2026 06:00:00 GMT</pubDate><source url="https://x">The Telegraph</source></item></channel></rss>`, { status: 200 }));
const { __setMcpFetch } = await import('../src/services/mcp.service.js');
__setMcpFetch(async (url, init) => {
  const msg = JSON.parse(init.body);
  const reply = (result) => fake.jsonResponse(200, { jsonrpc: '2.0', id: msg.id, result }, { 'mcp-session-id': 'e2e' });
  if (msg.method === 'initialize') return reply({ protocolVersion: '2025-06-18', serverInfo: { name: 'Test Wiki', version: '1' }, capabilities: { tools: {} } });
  if (msg.method === 'notifications/initialized') return new Response(null, { status: 202 });
  if (msg.method === 'tools/list') return reply({ tools: [{ name: 'ask_wiki_question', description: 'Ask about a repo', inputSchema: { type: 'object', properties: { question: { type: 'string' } } } }] });
  return reply({ content: [{ type: 'text', text: 'Wiki answer' }] });
}, async () => {});

// Phase S: Google's media endpoints (transcription, speech, video, Live tokens), fake.
const { __setMediaFetch, wavFrom } = await import('../src/ai/geminiMedia.js');
__setMediaFetch(async (url, init = {}) => {
  const u = String(url);
  const ok = (...parts) => fake.jsonResponse(200, { candidates: [{ content: { parts } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5 } });
  if (u.endsWith('/v1alpha/auth_tokens')) return fake.jsonResponse(200, { name: 'auth_tokens/e2e-one-use' });
  if (/tts:generateContent/.test(u)) return ok({ inlineData: { mimeType: 'audio/wav', data: wavFrom(Buffer.alloc(24000, 0)).toString('base64') } });
  if (/transcribe|lite:generateContent/.test(u) && /audio/.test(String(init.body))) return ok({ text: '[00:02] Speaker 1: Read chapter 4 by Monday.' });
  if (/:generateContent/.test(u)) return ok({ text: JSON.stringify({ title: 'Test video', summary: '- What the video covers', chapters: [{ at: '0:00', title: 'Start' }, { at: '1:30', title: 'Main idea', note: 'the key point' }] }) });
  return fake.jsonResponse(404, { error: { message: 'not faked' } });
});

// Phase T: the India holiday calendar and Open-Meteo for farmer mode, fake.
const { __setIndiaFetch } = await import('../src/services/india.service.js');
__setIndiaFetch(async (url) => {
  const u = String(url);
  const soon = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
  if (u.includes('calendar.google.com')) {
    return new Response(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', `DTSTART;VALUE=DATE:${soon(20)}`, 'SUMMARY:Test Festival', 'DESCRIPTION:Public holiday', 'END:VEVENT',
      'BEGIN:VEVENT', `DTSTART;VALUE=DATE:${soon(40)}`, 'SUMMARY:Another Observance', 'DESCRIPTION:Observance', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'), { status: 200 });
  }
  if (u.includes('geocoding')) return fake.jsonResponse(200, { results: [{ name: 'Bardhaman', admin2: 'Purba Bardhaman', admin1: 'West Bengal', latitude: 23.2, longitude: 87.9 }] });
  if (u.includes('api.open-meteo.com')) return fake.jsonResponse(200, { daily: { time: ['2026-11-27', '2026-11-28'], temperature_2m_max: [29, 30], temperature_2m_min: [16, 17], precipitation_sum: [9, 0], precipitation_probability_max: [85, 5], wind_speed_10m_max: [8, 9], relative_humidity_2m_mean: [80, 50] } });
  return new Response('ok', { status: 200 });
});

// Phase U: Open-Meteo for the trip planner's forecast, fake.
const { __setLifeFetch } = await import('../src/services/life.service.js');
__setLifeFetch(async (url) => {
  const u = String(url);
  if (u.includes('geocoding')) return fake.jsonResponse(200, { results: [{ name: 'Darjeeling', admin1: 'West Bengal', country: 'India', latitude: 27.04, longitude: 88.26 }] });
  const q = new URL(u).searchParams;
  return fake.jsonResponse(200, { daily: { time: [q.get('start_date')], temperature_2m_max: [14], temperature_2m_min: [6], precipitation_probability_max: [20] } });
});

// Phase V: the free dictionary for word chain (words with "qq" are not words), fake.
const { __setGamesFetch } = await import('../src/services/games.service.js');
__setGamesFetch(async (url) => new Response('[]', { status: decodeURIComponent(String(url)).includes('qq') ? 404 : 200 }));

// Phase X: Razorpay's Orders API, fake.
const { __setBillingFetch } = await import('../src/services/business.service.js');
let e2eOrders = 0;
__setBillingFetch(async (_url, init) => fake.jsonResponse(200, { id: `order_E2E${++e2eOrders}${Date.now()}`, amount: JSON.parse(init.body).amount, currency: 'INR', status: 'created' }));

const promptOf = (call) => call.body.input?.at(-1)?.content?.find((c) => c.type === 'text')?.text ?? '';
const ev = (delta) => ['step.delta', { index: 0, delta, event_type: 'step.delta' }];
__setGeminiFetch(fake.fakeGemini((call) => {
  if (fake.isEmbedCall(call)) return fake.embeddingResponse(call);
  const prompt = promptOf(call);
  const tools = call.body.tools ?? [];
  // Like the free tier: Google Search grounding is refused, so Lumen falls back to Wikipedia.
  if (tools.some((x) => x.type === 'google_search')) return fake.jsonResponse(429, { error: { message: 'You exceeded your current quota' } });
  if (/RICHDEMO/.test(prompt)) return fake.sseResponse(fake.replyEvents(RICH_REPLY, { pieces: 2 }));
  if (/PYDEMO/.test(prompt)) return fake.sseResponse(fake.replyEvents('```python\nimport statistics\nprint(sum(range(10)), statistics.mean([2, 4, 9]))\n```'));
  if (/^Write out all the text in this image/.test(prompt)) return fake.sseResponse(fake.replyEvents('Exam notice: the physics exam is on Monday at 10 am in Hall 2.'));
  // Phase E: a fact checker that disagrees on one point and flags a phrase; script and parents.
  if (/^Check the ANSWER/.test(prompt)) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({
      verdict: 'disagree', confidence: 'medium', summary: 'One point needs a correction.',
      issues: [{ claim: 'the year', correction: 'It opened in 1943.' }], flags: [{ quote: 'Test reply', reason: 'a test phrase' }],
    })));
  }
  // Phase J: room tools.
  if (/missed these \d+ messages/.test(prompt)) return fake.sseResponse(fake.replyEvents('- The trip is on Saturday\n- **For you:** book the cab'));
  if (/^The group needs to decide|^Find the main open decision/.test(prompt)) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ question: 'Where to eat', options: [{ text: 'Arsalan', pros: 'biryani', cons: 'crowded' }, { text: 'Peter Cat', pros: 'kebabs', cons: 'queue' }], note: 'Both are on Park Street.' })));
  }
  if (/^Write today's recap/.test(prompt)) return fake.sseResponse(fake.replyEvents('- Picked Arsalan\n- Ravi books the table'));
  if (/^Read this bill/.test(prompt)) return fake.sseResponse(fake.replyEvents(JSON.stringify({ items: [{ name: 'Biryani', amount: 600 }, { name: 'Kebab', amount: 400 }], tax: 100, discount: 0, total: 1100 })));
  // Phase I: memory conflicts (a new city clashes with the saved one) and reminder times.
  if (/^NEW FACT:/.test(prompt)) {
    const saved = prompt.split('SAVED FACTS:')[1] ?? '';
    const n = saved.split('\n').filter(Boolean).findIndex((l) => /live in/i.test(l)) + 1;
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ conflicts: /live in/i.test(prompt.split('\n')[0]) && n > 0 ? [{ n, reason: 'a different city' }] : [] })));
  }
  if (/^Now is .*The person wrote:/s.test(prompt)) {
    const when = new Date(Date.now() + 2 * 86_400_000);
    when.setUTCHours(12, 30, 0, 0);
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ when: when.toISOString(), text: 'revise physics' })));
  }
  // Phase H: notes, flashcards, quiz, vocabulary and solution checks.
  const learnJson = (o) => fake.sseResponse(fake.replyEvents(JSON.stringify(o)));
  if (/^Make revision notes/.test(prompt)) return learnJson({ title: 'Water cycle notes', notes: '## Water cycle\n- **Evaporation** turns water into vapour\n- **Condensation** forms clouds', todos: ['Draw the water cycle diagram', 'Revise chapter 4'] });
  if (/^Make \d+ flashcards/.test(prompt)) return learnJson({ title: 'Water cycle cards', cards: [{ front: 'What is evaporation?', back: 'Water turning into vapour.' }, { front: 'What forms clouds?', back: 'Condensation.' }] });
  if (/multiple-choice questions on the material/.test(prompt)) {
    return learnJson({ title: 'Water cycle quiz', questions: [
      { q: 'What forms clouds?', options: ['Condensation', 'Evaporation', 'Runoff', 'Melting'], answer: 0, explain: 'Vapour cools and condenses.' },
      { q: 'What does the sun drive?', options: ['Tides', 'Evaporation', 'Earthquakes', 'Magnetism'], answer: 1, explain: 'Heat turns water to vapour.' },
    ] });
  }
  if (/^Explain the word or phrase/.test(prompt)) {
    const w = prompt.match(/phrase "([^"]+)"/)?.[1] ?? 'word';
    return learnJson({ word: w.toLowerCase(), partOfSpeech: 'noun', meaning: `The meaning of ${w.toLowerCase()}.`, example: `An example with ${w.toLowerCase()}.`, translation: 'বাংলা অর্থ' });
  }
  if (/Read the student's working/.test(prompt)) {
    return learnJson({ problem: 'Solve 2x + 3 = 11', steps: [{ text: '2x + 3 = 11', ok: true }, { text: '2x = 14', ok: false, note: 'Subtract 3: 2x = 8.' }, { text: 'x = 7', ok: false, note: 'Follows from the slip.' }], correctAnswer: 'x = 4', summary: 'One sign slip.', tip: 'Check signs when moving terms.' });
  }
  // Phase G: replies shaped by the chat mode, the coach's score, the duel.
  const system = call.body.system_instruction ?? '';
  if (!fake.backgroundKind(call)) {
    if (/^This was a practice session/.test(prompt)) {
      return fake.sseResponse(fake.replyEvents('{"score": 7.5, "summary": "Clear and polite, but answers were short.", "strengths": ["Greeted well"], "improve": ["Give one example from a project"]}'));
    }
    if (/STORY BUILDER MODE/.test(system)) {
      return fake.sseResponse(fake.replyEvents(`The lantern flickered as Mitu reached the old door. (${prompt.slice(0, 40)})\n\n\`\`\`choices\n["Open the door", "Run back home", "Call out to the shadow"]\n\`\`\``));
    }
    if (/WRITING FEEDBACK MODE/.test(system)) {
      const quote = prompt.split(/\s+/).slice(0, 3).join(' ');
      return fake.sseResponse(fake.replyEvents(`\`\`\`feedback\n${JSON.stringify({ score: 6, summary: 'Good idea, a few grammar slips.', comments: [{ quote, comment: 'Use "I went".' }] })}\n\`\`\`\n\nBetter: I went to the market yesterday.`));
    }
    if (/RECIPE MODE/.test(system)) {
      return fake.sseResponse(fake.replyEvents('Try khichdi.\n\n```widget\n{"type":"recipe","title":"Moong dal khichdi","servings":2,"minutes":30,"ingredients":[{"item":"rice","qty":200,"unit":"g"},{"item":"moong dal","qty":100,"unit":"g"},{"item":"salt","qty":0,"unit":""}],"steps":["Wash rice and dal","Pressure cook with water for 3 whistles"]}\n```'));
    }
    if (/Explain concepts step by step/.test(system)) return fake.sseResponse(fake.replyEvents('Tutor: let us break it into steps.'));
  }
  if (/in Bengali script/.test(prompt)) return fake.sseResponse(fake.replyEvents('বাংলা লিপিতে উত্তর'));
  if (/in Devanagari script/.test(prompt)) return fake.sseResponse(fake.replyEvents('देवनागरी में जवाब'));
  if (/to my parents/.test(prompt)) return fake.sseResponse(fake.replyEvents('মা, *এটা খুব সহজ*। চিন্তা কোরো না।'));
  if (/Change only the selected part/.test(prompt)) return fake.sseResponse(fake.replyEvents('CHANGED PART'));
  if (/Change it as asked:/.test(prompt)) return fake.sseResponse(fake.replyEvents('CHANGED WHOLE'));
  if (tools.some((x) => x.type === 'url_context')) {
    const url = prompt.match(/https?:\/\/\S+/)?.[0] ?? 'https://example.com/';
    const events = fake.replyEvents(`**Test reply** about the page: ${prompt.slice(0, 120)}`);
    events.splice(events.length - 2, 0, ev({ type: 'url_context_result', result: [{ url, status: 'success' }] }),
      ev({ type: 'text_annotation_delta', annotations: [{ type: 'url_citation', url, title: 'Example page' }] }));
    return fake.sseResponse(events);
  }
  if (fake.backgroundKind(call)) {
    const question = prompt.match(/User: ([^\n]*)/)?.[1] ?? 'Chat';
    return fake.extrasResponse({ title: `About ${question.split(/\s+/).slice(0, 4).join(' ')}`.slice(0, 60), suggestions: ['Tell me more', 'Give an example', 'Summarise that'] });
  }
  // Phase T: form helper, crop doctor, letters, scheme explanations.
  const sys = call.body.system_instruction ?? '';
  if (sys.startsWith('You help people in India understand official forms')) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ title: 'Income certificate application', purpose: 'To get an income certificate', fields: [{ label: 'Name of applicant', meaning: 'Your full name', howToFill: 'BLOCK LETTERS', example: 'RINA DAS', required: true }, { label: 'Annual income', meaning: 'Family income for a year', howToFill: 'In rupees, numbers only', example: '96000', required: true }], documents: ['Ration card copy'], tips: ['Sign in blue ink'], submitTo: 'BDO office' })));
  }
  if (sys.startsWith('You are an agricultural extension officer')) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ crop: 'Paddy', problem: 'Leaf blast', confidence: 'medium', signs: ['Spindle-shaped spots'], doNow: ['Remove badly hit leaves'], organic: ['Neem oil spray'], chemical: [{ name: 'Tricyclazole', dose: 'As on the label', caution: 'Wear gloves' }], prevent: ['Balanced fertiliser'], seeExpert: 'If it spreads' })));
  }
  if (sys.startsWith('You draft formal letters')) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ title: 'RTI: road repair', body: 'To,\\nThe Public Information Officer\\n\\nSubject: Application under Section 6(1) of the RTI Act, 2005\\n\\n1. The status of the road repair.' })));
  }
  if (sys.startsWith('You explain Indian government schemes')) return fake.sseResponse(fake.replyEvents('**PM-KISAN**: বছরে ৬০০০ টাকা।'));
  // Phase S: recording notes and a podcast script.
  if (call.body.system_instruction?.startsWith('You write clear notes')) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ summary: '- Chapter 4 is due on Monday', actionItems: [{ text: 'Read chapter 4', who: '', when: 'Monday' }] })));
  }
  if (call.body.system_instruction?.startsWith('You write lively')) {
    const lines = Array.from({ length: 6 }, (_, i) => ({ speaker: i % 2 ? 'Arjun' : 'Riya', text: i % 2 ? 'Plants make food from light.' : 'How do plants eat?' }));
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ title: 'Plants and light', lines })));
  }
  // Phase X: the website widget.
  if (sys.includes('You are a chat assistant on a website')) return fake.sseResponse(fake.replyEvents('We deliver across Kolkata in 2 days.'));
  // Phase W: bedtime stories and exam revision sheets.
  if (sys.startsWith('You write gentle bedtime stories')) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ title: 'Haathi and the Night Lamp', story: 'Little Haathi the elephant did not like the dark.\n\nHis grandmother lit a small clay lamp. Good night, Haathi.' })));
  }
  if (sys.startsWith('You make one-page last-minute revision sheets')) {
    return fake.sseResponse(fake.replyEvents('## Key points\n- Snell\'s law: n1 sin i = n2 sin r\n\n## Common mistakes\n- Mixing up the critical angle'));
  }
  // Phase V: games and the daily challenge.
  const json = (o) => fake.sseResponse(fake.replyEvents(JSON.stringify(o)));
  if (sys.startsWith('You write fair, accurate')) {
    return json({ questions: [
      { q: 'Who led India to the 1983 World Cup?', options: ['Kapil Dev', 'Sunil Gavaskar', 'Ravi Shastri', 'Mohinder Amarnath'], answer: 0, explain: 'Kapil Dev was the captain.' },
      { q: 'Where is Eden Gardens?', options: ['Mumbai', 'Kolkata', 'Delhi', 'Chennai'], answer: 1, explain: 'It is in Kolkata.' },
      { q: 'How many players are in a cricket team?', options: ['9', '10', '11', '12'], answer: 2, explain: 'Eleven.' },
    ] });
  }
  if (sys.startsWith('You write clever, fair riddles')) return json({ riddles: [{ riddle: 'I get shorter the longer I burn.', answer: 'candle', accept: [], hint: 'Made of wax' }, { riddle: 'I answer without a mouth.', answer: 'echo', accept: [], hint: 'Mountains' }] });
  if (sys.startsWith('You are the host of a game of 20 Questions')) return json({ secret: 'mango' });
  if (sys.startsWith('You host 20 Questions')) return json(/mango/i.test(prompt.split('New question:')[1] ?? '') ? { answer: 'yes', guessed: true } : { answer: 'no', guessed: false });
  if (sys.startsWith('You are the Dungeon Master')) {
    return json(/Start a group adventure/.test(prompt) ? { title: 'The Haveli', scene: 'Thunder rolls. A carved door creaks open.', choices: ['Enter', 'Run', 'Shout'] } : { scene: 'The lamp flares; a hidden key glints on the floor.', choices: ['Take the key', 'Climb the stairs', 'Wait'], ending: false });
  }
  if (sys.startsWith('You play word chain')) return fake.sseResponse(fake.replyEvents(`${prompt.match(/starts with "(\w)"/)?.[1] ?? 'a'}ombat`));
  if (sys.startsWith('You set one fair daily puzzle')) {
    return json({ answer: 1,
      en: { question: 'A bat and a ball cost ₹110 together. The bat costs ₹100 more than the ball. How much is the ball?', options: ['₹10', '₹5', '₹15', '₹1'], explanation: 'Ball ₹5 + bat ₹105 = ₹110.' },
      bn: { question: 'একটি ব্যাট আর একটি বলের দাম মোট ১১০ টাকা। ব্যাটের দাম বলের থেকে ১০০ টাকা বেশি। বলের দাম কত?', options: ['১০ টাকা', '৫ টাকা', '১৫ টাকা', '১ টাকা'], explanation: 'বল ৫ + ব্যাট ১০৫ = ১১০' },
      hi: { question: 'एक बल्ला और गेंद मिलकर ₹110 के हैं। बल्ला गेंद से ₹100 महँगा है। गेंद कितने की है?', options: ['₹10', '₹5', '₹15', '₹1'], explanation: 'गेंद ₹5 + बल्ला ₹105 = ₹110' } });
  }
  if (sys.startsWith('You solve multiple-choice puzzles')) return json({ answer: 1 });
  // Phase U: money chat fallback, trip plan, gift ideas.
  if (sys.startsWith('You turn short notes about money')) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ kind: 'expense', items: [{ amount: 120, category: 'travel', note: 'metro card top-up', date: '' }] })));
  }
  if (sys.startsWith('You plan practical trips')) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ title: 'Darjeeling on a budget', summary: 'Tea gardens and the toy train.', days: [{ day: 1, title: 'Arrive and Mall Road', items: [{ time: 'Evening', what: 'Walk on Mall Road', cost: 300 }] }, { day: 2, title: 'Tiger Hill', items: [{ time: 'Morning', what: 'Sunrise at Tiger Hill', cost: 800 }] }], budget: { travel: 6000, stay: 6000, food: 3000, activities: 1500, other: 500 }, tips: ['Carry a warm jacket'], packing: ['Woollens'] })));
  }
  if (sys.startsWith('You suggest thoughtful')) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ ideas: [{ name: 'Large-print Bengali novel', why: 'She loves reading', priceMin: 400, priceMax: 700, where: 'College Street bookshops', diy: false }, { name: 'Gold-plated necklace', why: 'Too costly', priceMin: 9000, priceMax: 15000, where: 'Jewellers', diy: false }, { name: 'A photo album of the family', why: 'Personal', priceMin: 300, priceMax: 600, where: 'Make it at home', diy: true }] })));
  }
  // Phase R: the agent's plan (one calculator step).
  if (call.body.system_instruction?.startsWith('You plan')) {
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ steps: [{ title: 'Work out the yearly cost', tool: 'calculate', input: { expression: '(1250*12)*1.18' } }] })));
  }
  const translate = prompt.match(/^Translate the text below into ([A-Za-z]+)[\s\S]*?\n\n([\s\S]*)$/);
  if (translate) return fake.sseResponse(fake.replyEvents(`[${translate[1]}] ${translate[2]}`));
  if (/^Today is .*If the text below describes one clear event/s.test(prompt)) {
    const event = /December/.test(prompt)
      ? { title: 'Physics revision', start: '2026-12-03T16:00:00+05:30', end: '2026-12-03T18:00:00+05:30', allDay: false, location: 'College library', details: '' }
      : null;
    return fake.sseResponse(fake.replyEvents(JSON.stringify({ event })));
  }
  return fake.slowSseResponse(fake.replyEvents(`**Test reply** to: ${prompt.slice(0, 200)}`, { pieces: 8 }), call.signal, 40);
}).fn, async () => {});

const mongo = await MongoMemoryServer.create();
await connectDb(mongo.getUri('lumen-e2e'));
const { __setEmailFetch } = await import('../src/services/email.service.js');
const outbox = [];
__setEmailFetch(async (_url, init) => { const b = JSON.parse(init.body); outbox.push({ to: b.to[0].email, subject: b.subject, text: b.textContent, kind: b.tags[0], at: Date.now() }); return new Response('{"messageId":"e2e"}', { status: 201 }); });
const app = createApp();
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/__e2e/outbox')) {
    const to = new URL(req.url, 'http://x').searchParams.get('to');
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify(outbox.filter((m) => !to || m.to === to)));
    return;
  }
  app(req, res);
});
attachRealtime(server);
const port = Number(process.env.E2E_PORT) || 8761;
server.listen(port, () => console.log(`Lumen e2e API on http://localhost:${port} (in-memory MongoDB, fake Gemini)`));

const stop = async () => {
  await closeRealtime();
  await disconnectDb();
  await mongo.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
