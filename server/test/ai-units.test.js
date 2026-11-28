import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSse } from '../src/ai/sse.js';
import { dayIn, nextMidnight } from '../src/dates.js';
import { buildSystemPrompt, windowHistory } from '../src/services/prompt.service.js';
import { normalizeQuestion } from '../src/services/cache.service.js';

const streamOf = (text, chunkSize) => {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += chunkSize) c.enqueue(bytes.slice(i, i + chunkSize));
      c.close();
    },
  });
};

const collect = async (stream) => {
  const out = [];
  for await (const ev of readSse(stream)) out.push(ev);
  return out;
};

test('SSE: events survive any chunk size, CRLF line ends, comments and multi-line data', async () => {
  const raw = ': keep-alive\r\n\r\nevent: step.delta\r\ndata: {"t":"নমস্কার 👋"}\r\n\r\ndata: line one\ndata: line two\n\nevent: done\ndata: [DONE]';
  for (const size of [1, 2, 3, 5, 64]) {
    const events = await collect(streamOf(raw, size));
    assert.deepEqual(events, [
      { event: 'step.delta', data: '{"t":"নমস্কার 👋"}' },
      { event: '', data: 'line one\nline two' },
      { event: 'done', data: '[DONE]' },
    ], `chunk size ${size}`);
  }
});

test('days are counted in IST, and the limit resets at IST midnight', () => {
  // 19:00 UTC on the 23rd is 00:30 IST on the 24th.
  assert.equal(dayIn(new Date('2026-11-23T19:00:00Z'), 'Asia/Kolkata'), '2026-11-24');
  assert.equal(dayIn(new Date('2026-11-23T18:29:59Z'), 'Asia/Kolkata'), '2026-11-23');
  assert.equal(nextMidnight(new Date('2026-11-23T10:00:00Z'), 'Asia/Kolkata').toISOString(), '2026-11-23T18:30:00.000Z');
  assert.equal(nextMidnight(new Date('2026-11-23T18:30:00Z'), 'Asia/Kolkata').toISOString(), '2026-11-24T18:30:00.000Z');
  assert.equal(nextMidnight(new Date('2026-12-31T20:00:00Z'), 'UTC').toISOString(), '2027-01-01T00:00:00.000Z');
});

test('the system prompt carries bot, person, date, persona, language and memories', () => {
  const prompt = buildSystemPrompt({
    botName: 'Mira',
    userName: 'Asha',
    persona: { name: 'Coach', description: 'Exam help', tone: 'concise', instructions: 'Use bullet points.' },
    memories: [{ text: 'Studies at KIIT' }, { text: 'Vegetarian' }],
    language: 'bn',
    now: new Date('2026-11-23T10:00:00Z'),
  });
  assert.match(prompt, /^You are Mira, a helpful AI assistant/);
  assert.match(prompt, /talking with Asha/);
  assert.match(prompt, /Today is Monday, 23 November 2026/);
  assert.match(prompt, /persona "Coach": Exam help/);
  assert.match(prompt, /Be brief/);
  assert.match(prompt, /Use bullet points\./);
  assert.match(prompt, /Always reply in Bengali/);
  assert.match(prompt, /- Studies at KIIT\n- Vegetarian/);

  const plain = buildSystemPrompt({ userName: 'Asha' });
  assert.match(plain, /You are Lumen/);
  assert.doesNotMatch(plain, /persona/);
  assert.doesNotMatch(plain, /remember/);
  assert.match(plain, /same language and script/);
});

test('a detected language is always spelled out, English included', async () => {
  const { languageRule } = await import('../src/services/prompt.service.js');
  assert.match(languageRule('auto', 'en'), /latest message is in English: reply in that language/);
  assert.match(languageRule('auto', 'bn'), /latest message is in Bengali/);
  assert.doesNotMatch(languageRule('auto', null), /latest message/);
  assert.match(languageRule('hi', 'en'), /^Always reply in Hindi/);
});

test('history keeps the newest turns that fit, always the last one, starting with the user', () => {
  const turns = [
    { role: 'user', text: 'a'.repeat(10) },
    { role: 'assistant', text: 'b'.repeat(10) },
    { role: 'user', text: 'c'.repeat(10) },
    { role: 'assistant', text: 'd'.repeat(10) },
    { role: 'user', text: 'e'.repeat(10) },
  ];
  assert.deepEqual(windowHistory(turns, 1000).map((t) => t.text[0]), ['a', 'b', 'c', 'd', 'e']);
  // 25 chars fit "d" and "e" only; "d" is the AI's, so the window starts at "e".
  assert.deepEqual(windowHistory(turns, 25).map((t) => t.text[0]), ['e']);
  assert.deepEqual(windowHistory(turns, 30).map((t) => t.text[0]), ['c', 'd', 'e']);
  // A huge last message still goes alone.
  assert.deepEqual(windowHistory([{ role: 'user', text: 'x'.repeat(500) }], 10).length, 1);
});

test('questions are normalised before caching', () => {
  assert.equal(normalizeQuestion('  What is  a HEAP?? '), 'what is a heap');
  assert.equal(normalizeQuestion('হিপ কী?'), 'হিপ কী');
  assert.equal(normalizeQuestion('এটা কী।'), 'এটা কী');
});
