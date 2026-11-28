// Personas: custom bots a person makes (name, emoji, tone, standing instructions), plus a few
// built-in ones they can add to their own list and then change.
import { HttpError } from '../errors.js';
import { Conversation, Persona, User } from '../models/index.js';

export const PERSONA_LIMIT = 30;

export const BUILT_IN_PERSONAS = [
  {
    key: 'tutor', name: 'Study Tutor', emoji: '📚', tone: 'encouraging', category: 'study',
    description: 'Explains step by step and checks you understood',
    instructions: 'Explain concepts step by step with a simple example. Check understanding with one short question at the end. Point out common mistakes students make.',
  },
  {
    key: 'coder', name: 'Code Helper', emoji: '💻', tone: 'concise', category: 'professional',
    description: 'Practical help with code and debugging',
    instructions: 'Give working code first, then a brief explanation. Mention edge cases and how to test. Prefer clear, idiomatic code over clever code.',
  },
  {
    key: 'writer', name: 'Creative Writer', emoji: '✍️', tone: 'playful', category: 'creative',
    description: 'Stories, poems and fresh ideas',
    instructions: 'Write vividly with concrete details. Offer two or three different directions when asked for ideas. Match the requested length.',
  },
  {
    key: 'friend', name: 'Friendly Chat', emoji: '😊', tone: 'friendly', category: 'casual',
    description: 'Relaxed conversation, like a good friend',
    instructions: 'Keep it warm and conversational. Ask a follow-up question now and then. Keep answers short unless asked for detail.',
  },
  {
    key: 'interview', name: 'Interview Coach', emoji: '🎯', tone: 'formal', category: 'professional',
    description: 'Mock interviews and feedback on your answers',
    instructions: 'Act as an interviewer for the role the user names. Ask one question at a time, wait for the answer, then give specific feedback and a stronger sample answer.',
  },
];

export function serializePersona(p) {
  return {
    id: String(p._id), name: p.name, emoji: p.emoji, description: p.description, tone: p.tone,
    instructions: p.instructions, category: p.category, createdAt: p.createdAt, updatedAt: p.updatedAt,
    shareToken: p.shareToken ?? null,
    published: Boolean(p.published), featured: Boolean(p.featured), copiedFrom: p.copiedFrom ? String(p.copiedFrom) : null, copies: p.copies ?? 0,
  };
}

const nameTaken = () => new HttpError(409, 'persona_exists', 'You already have a persona with that name',
  [{ field: 'name', message: 'Pick a different name' }]);

async function checkRoom(user) {
  if ((await Persona.countDocuments({ owner: user._id })) >= PERSONA_LIMIT) {
    throw new HttpError(409, 'persona_limit', `You can have up to ${PERSONA_LIMIT} personas. Delete one to make another.`);
  }
}

async function loadPersona(user, id) {
  const persona = await Persona.findOne({ _id: id, owner: user._id });
  if (!persona) throw new HttpError(404, 'unknown_persona', 'That persona does not exist');
  return persona;
}

export async function listPersonas(user) {
  const personas = await Persona.find({ owner: user._id }).sort({ createdAt: 1 }).lean();
  return {
    personas: personas.map(serializePersona),
    builtIns: BUILT_IN_PERSONAS.map(({ key, ...rest }) => ({ key, ...rest })),
    defaultPersona: user.settings?.defaultPersona ? String(user.settings.defaultPersona) : null,
    limit: PERSONA_LIMIT,
  };
}

export async function createPersona(user, fields) {
  await checkRoom(user);
  try {
    return serializePersona(await Persona.create({ ...fields, owner: user._id }));
  } catch (err) {
    if (err.code === 11000) throw nameTaken();
    throw err;
  }
}

// Adds a copy of a built-in persona to my list ("Study Tutor", or "Study Tutor 2" if taken).
export async function addBuiltIn(user, key) {
  const builtIn = BUILT_IN_PERSONAS.find((p) => p.key === key);
  if (!builtIn) throw new HttpError(404, 'unknown_persona', 'There is no built-in persona with that name');
  await checkRoom(user);
  const { key: _key, ...fields } = builtIn;
  for (let n = 1; n <= PERSONA_LIMIT + 1; n++) {
    try {
      const name = n === 1 ? fields.name : `${fields.name} ${n}`;
      return serializePersona(await Persona.create({ ...fields, name, owner: user._id }));
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
  }
  throw nameTaken();
}

export async function updatePersona(user, id, patch) {
  const persona = await loadPersona(user, id);
  persona.set(patch);
  try {
    await persona.save();
  } catch (err) {
    if (err.code === 11000) throw nameTaken();
    throw err;
  }
  return serializePersona(persona);
}

// Chats that used it carry on without a persona; it stops being my default.
export async function deletePersona(user, id) {
  const persona = await loadPersona(user, id);
  const [chats] = await Promise.all([
    Conversation.updateMany({ owner: user._id, persona: persona._id }, { $set: { persona: null } }),
    User.updateOne({ _id: user._id, 'settings.defaultPersona': persona._id }, { $set: { 'settings.defaultPersona': null } }),
  ]);
  await Persona.deleteOne({ _id: persona._id });
  return { chatsUpdated: chats.modifiedCount };
}
