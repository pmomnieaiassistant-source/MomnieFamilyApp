'use strict';
// Homa 2.0 bridge settings. Secrets come only from Vercel environment variables, never from the repo.
//   ANTHROPIC_API_KEY        required: the same key Momnie's Apps Script uses (Script property ANTHROPIC_API_KEY)
//   HOMA_BRIDGE_SECRET       optional: shared secret with Apps Script; otherwise derived from the Anthropic key
//   ANTHROPIC_WEBHOOK_SECRET optional: whsec_ signing secret, if a Console webhook is registered (push without the watcher)
//   HOMA_PUBLIC_BASE         optional: this deployment's public address (default below)
//   HOMA_APPS_SCRIPT_URL     optional: the Apps Script web app (default: the one in index.html)
//   HOMA2_DISABLED=1         optional: emergency stop; every Homa 2.0 endpoint refuses
const crypto = require('node:crypto');

const PUBLIC_BASE = (process.env.HOMA_PUBLIC_BASE || 'https://momnie-family-beta.vercel.app').replace(/\/+$/, '');
const APPS_SCRIPT_URL = process.env.HOMA_APPS_SCRIPT_URL || 'https://script.google.com/macros/s/AKfycbzMv2Qje7i1dCWJcV6phZTGX_uzjeY3f9ZNtnvxdopkypJdpE2hVhQl_3S-4ln9lyy2lw/exec';
const MCP_URL = PUBLIC_BASE + '/api/homa/mcp';
const NAMES = {
  agent: 'Momnie Homa 2',
  environment: 'Momnie Homa 2 cloud',
  memory: 'homa-memory',
  evalMemory: 'homa-memory-eval',
  vault: 'Momnie Homa 2 tools',
  evalVault: 'Momnie Homa 2 tools (tests)',
  // The shared family chat (Paul, Shana & Homa): its own agent, memory and tool token. Nothing from Paul's own Homa.
  familyAgent: 'Momnie Homa family chat',
  familyMemory: 'homa-family-memory',
  familyVault: 'Momnie Homa family tools',
};
const MODEL = { id: 'claude-opus-5-5', effort: 'high' };
// Decides whether an untagged family message needs Homa at all (most chatter does not), before the main model is woken.
const TRIAGE_MODEL = 'claude-haiku-5-5';
const TIME_ZONE = 'America/New_York';
const TURN_CAP_CENTS = 1000;         // a runaway guard: one turn may spend at most about $10 before Homa pauses and asks
const FIRST_BUDGET_CENTS = 1500;
const USERS = ['Paul'];              // Homa 2.0 is Paul-only while it is being tested
const FAMILY_USERS = ['Paul', 'Shana'];   // family tokens (the shared chat): Undo / Approve / nudge only, never anyone's own conversation
const ORIGINS = ['https://pmomnieaiassistant-source.github.io', 'https://momnie-family-beta.vercel.app'];

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code || ''; }
}
function disabled() { return process.env.HOMA2_DISABLED === '1'; }
function apiKey() {
  const k = process.env.ANTHROPIC_API_KEY;
  if (!k) throw new HttpError(503, 'Homa 2.0 is not set up on the server yet (the Anthropic key is missing in Vercel).', 'no_key');
  return k;
}
function hmacHex(key, msg) { return crypto.createHmac('sha256', String(key)).update(String(msg), 'utf8').digest('hex'); }
function sha256Hex(s) { return crypto.createHash('sha256').update(String(s), 'utf8').digest('hex'); }
function bridgeSecret() { return process.env.HOMA_BRIDGE_SECRET || hmacHex(apiKey(), 'momnie-homa2-bridge-v1'); }
// Paul's conversation and test conversations get different tool tokens, so the tool server knows which one is calling:
// only the main token can save household changes (and even then only when Settings app|homa2.write names Paul).
function mcpToken(scope) { return hmacHex(apiKey(), scope === 'eval' ? 'momnie-homa2-mcp-eval-v1' : scope === 'family' ? 'momnie-homa2-mcp-family-v1' : 'momnie-homa2-mcp-v1'); }
function watchSecret() { return hmacHex(bridgeSecret(), 'momnie-homa2-watch-v1'); }
function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = {
  PUBLIC_BASE, APPS_SCRIPT_URL, MCP_URL, NAMES, MODEL, TRIAGE_MODEL, TIME_ZONE, TURN_CAP_CENTS, FIRST_BUDGET_CENTS, USERS, FAMILY_USERS, ORIGINS,
  HttpError, disabled, apiKey, hmacHex, sha256Hex, bridgeSecret, mcpToken, watchSecret, safeEqual,
};
