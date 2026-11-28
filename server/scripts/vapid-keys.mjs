// Adds the secrets phase A needs to server/.env if they are missing (never prints them):
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY  Web Push key pair (free, made locally, no account)
//   AI_KEY_SECRET                         encrypts people's own Gemini keys
// For Render, copy the same three values from server/.env into the dashboard.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import webpush from 'web-push';

const envFile = new URL('../.env', import.meta.url);
const current = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
const has = (name) => new RegExp(`^${name}=.+`, 'm').test(current);
const lines = [];
if (!has('VAPID_PUBLIC_KEY') || !has('VAPID_PRIVATE_KEY')) {
  const { publicKey, privateKey } = webpush.generateVAPIDKeys();
  lines.push(`VAPID_PUBLIC_KEY=${publicKey}`, `VAPID_PRIVATE_KEY=${privateKey}`);
}
if (!has('VAPID_SUBJECT')) lines.push('VAPID_SUBJECT=mailto:admin@example.com');
if (!has('AI_KEY_SECRET')) lines.push(`AI_KEY_SECRET=${crypto.randomBytes(32).toString('base64url')}`);
if (lines.length) {
  appendFileSync(envFile, `${current.endsWith('\n') || !current ? '' : '\n'}# Phase A: Web Push + own-key encryption\n${lines.join('\n')}\n`);
}
console.log(lines.length ? `Added to server/.env: ${lines.map((l) => l.split('=')[0]).join(', ')}` : 'server/.env already has every phase A secret');
