// Canvas: open a reply (or its code) as an editable document beside the chat; edit it by hand, or
// select a part and tell the AI what to change there. Only the chosen part is rewritten.
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { Canvas, Message } from '../models/index.js';
import { loadChat } from './chat.service.js';

const HISTORY = 20;
const serialize = (c) => ({
  id: String(c._id), chatId: String(c.conversation), title: c.title, kind: c.kind, language: c.language,
  content: c.content, versions: c.history?.length ?? 0, updatedAt: c.updatedAt,
});

// A reply that is mostly one code block opens as code; anything else as text.
export function canvasFromMessage(content) {
  const blocks = [...content.matchAll(/```([\w+#.-]*)\n([\s\S]*?)```/g)];
  const code = blocks.sort((a, b) => b[2].length - a[2].length)[0];
  if (code && code[2].length >= content.length * 0.5) return { kind: 'code', language: code[1] || '', content: code[2].replace(/\n$/, '') };
  return { kind: 'text', language: '', content: content.trim() };
}

async function own(user, id) {
  const c = await Canvas.findOne({ _id: id, owner: user._id });
  if (!c) throw new HttpError(404, 'canvas_not_found', 'That canvas does not exist');
  return c;
}

export async function createCanvas(user, chatId, { messageId, title, content = '', kind = 'text', language = '' }) {
  const chat = await loadChat(user, chatId);
  let fields = { content, kind, language };
  if (messageId) {
    const m = await Message.findOne({ _id: messageId, conversation: chat._id }, { content: 1 }).lean();
    if (!m?.content?.trim()) throw new HttpError(404, 'message_not_found', 'That message has no text to open');
    fields = canvasFromMessage(m.content);
  }
  if (await Canvas.countDocuments({ owner: user._id, conversation: chat._id }) >= 20) {
    throw new HttpError(400, 'too_many_canvases', 'A chat can have at most 20 canvases');
  }
  const firstLine = fields.content.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').trim() ?? '';
  const c = await Canvas.create({
    owner: user._id, conversation: chat._id, ...fields,
    title: (title || firstLine || (fields.kind === 'code' ? `Code${fields.language ? ` (${fields.language})` : ''}` : 'Untitled')).slice(0, 120),
  });
  return serialize(c);
}

export async function listCanvases(user, chatId) {
  const chat = await loadChat(user, chatId);
  const rows = await Canvas.find({ owner: user._id, conversation: chat._id }).sort({ updatedAt: -1 }).lean();
  return { canvases: rows.map(serialize) };
}

export const getCanvas = async (user, id) => serialize(await own(user, id));

function remember(c, note) {
  c.history.push({ content: c.content, note });
  if (c.history.length > HISTORY) c.history.splice(0, c.history.length - HISTORY);
}

export async function updateCanvas(user, id, { content, title }) {
  const c = await own(user, id);
  if (content !== undefined && content !== c.content) { remember(c, 'Edited by hand'); c.content = content; }
  if (title !== undefined) c.title = title;
  await c.save();
  return serialize(c);
}

export async function undoCanvas(user, id) {
  const c = await own(user, id);
  const last = c.history.pop();
  if (!last) throw new HttpError(400, 'nothing_to_undo', 'There is nothing to undo');
  c.content = last.content;
  await c.save();
  return serialize(c);
}

export async function deleteCanvas(user, id) {
  const c = await own(user, id);
  await c.deleteOne();
}

// The AI's answer without a code fence around it.
const unfence = (text) => text.replace(/^\s*```[\w+#.-]*\n/, '').replace(/\n?```\s*$/, '');

// Ask the AI to change the selected part [start, end) (or the whole document if nothing is selected).
export async function aiEditCanvas(user, id, { instruction, start, end }) {
  const c = await own(user, id);
  const whole = start === undefined || end === undefined || start === end;
  if (!whole && (start < 0 || end > c.content.length || start > end)) throw new HttpError(400, 'bad_selection', 'The selection is outside the document');
  const what = c.kind === 'code' ? `${c.language || 'source'} code` : 'document';
  const prompt = whole
    ? `Here is a ${what}:\n<<<DOCUMENT\n${c.content}\nDOCUMENT>>>\n\nChange it as asked: ${instruction}\n`
      + `Reply with the complete new ${what} only, no explanations${c.kind === 'code' ? ' and no code fences' : ''}.`
    : `Here is a ${what}. The part to change is marked with <<<SELECTED and SELECTED>>>:\n<<<DOCUMENT\n`
      + `${c.content.slice(0, start)}<<<SELECTED${c.content.slice(start, end)}SELECTED>>>${c.content.slice(end)}\nDOCUMENT>>>\n\n`
      + `Change only the selected part, as asked: ${instruction}\nReply with the new text for the selected part only (it replaces it exactly), `
      + `with no markers, explanations${c.kind === 'code' ? ' or code fences' : ''}. Keep the language and style of the rest.`;
  const result = await getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 8000,
    system: 'You are a careful editor. You change exactly what is asked and nothing else.',
    turns: [{ role: 'user', text: prompt.slice(0, 120_000) }],
  });
  if (result.truncated) throw new HttpError(422, 'edit_too_long', 'The change was too long to finish; select a smaller part');
  const replacement = c.kind === 'code' ? unfence(result.text) : result.text.trim();
  remember(c, instruction.slice(0, 200));
  c.content = whole ? replacement : c.content.slice(0, start) + replacement + c.content.slice(end);
  await c.save();
  return { canvas: serialize(c), changed: whole ? { start: 0, end: c.content.length } : { start, end: start + replacement.length } };
}
