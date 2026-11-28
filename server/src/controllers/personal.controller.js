// Personas and memories: the person's own settings for how Lumen talks to them.
import * as personas from '../services/persona.service.js';
import * as memories from '../services/memory.service.js';

export async function listPersonas(req, res) {
  res.json(await personas.listPersonas(req.user));
}

export async function createPersona(req, res) {
  res.status(201).json({ persona: await personas.createPersona(req.user, req.valid.body) });
}

export async function addBuiltIn(req, res) {
  res.status(201).json({ persona: await personas.addBuiltIn(req.user, req.valid.params.key) });
}

export async function updatePersona(req, res) {
  res.json({ persona: await personas.updatePersona(req.user, req.valid.params.id, req.valid.body) });
}

export async function deletePersona(req, res) {
  res.json(await personas.deletePersona(req.user, req.valid.params.id));
}

export async function listMemories(req, res) {
  res.json(await memories.listMemories(req.user));
}

export async function addMemory(req, res) {
  res.status(201).json({ memory: await memories.addMemory(req.user, req.valid.body) });
}

export async function updateMemory(req, res) {
  res.json({ memory: await memories.updateMemory(req.user, req.valid.params.id, req.valid.body) });
}

export async function deleteMemory(req, res) {
  await memories.deleteMemory(req.user, req.valid.params.id);
  res.status(204).end();
}

export async function clearMemories(req, res) {
  res.json(await memories.clearMemories(req.user));
}
