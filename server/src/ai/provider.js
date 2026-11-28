import { config } from '../config.js';
import { gemini } from './gemini.js';

// Every provider has the same shape: { name, configured(), models(), streamChat(options) }.
// Only Gemini today; a second one (e.g. Groq) is added here without touching the services.
const PROVIDERS = { gemini };

export function getProvider() {
  return PROVIDERS[config.ai.provider] ?? gemini;
}
