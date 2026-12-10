'use strict';
// Request helpers for the Homa 2.0 endpoints: CORS for the app's origins, the person's token, JSON replies.
const { HttpError, ORIGINS, USERS, FAMILY_USERS, bridgeSecret, hmacHex, safeEqual, disabled } = require('./config');

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

/** Tokens are minted by Apps Script (homa2Token_): h2.<base64url payload>.<hex HMAC>. */
function verifyToken(raw) {
  const m = /^h2\.([A-Za-z0-9_-]{10,600})\.([a-f0-9]{64})$/.exec(String(raw || ''));
  if (!m) throw new HttpError(401, 'Please reopen the app to sign in to Homa again.', 'auth');
  if (!safeEqual(hmacHex(bridgeSecret(), 'tok.' + m[1]), m[2])) throw new HttpError(401, 'Please reopen the app to sign in to Homa again.', 'auth');
  let p;
  try { p = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch (_) { throw new HttpError(401, 'Bad sign-in.', 'auth'); }
  if (!p || typeof p.exp !== 'number' || Date.now() > p.exp) throw new HttpError(401, 'Your Homa sign-in expired. Reopen the app.', 'expired');
  // Family tokens (the shared chat) are for either parent; personal and test tokens are Paul's only.
  const scope = p.s === 'eval' ? 'eval' : p.s === 'family' ? 'family' : 'main';
  if (!(scope === 'family' ? FAMILY_USERS : USERS).includes(p.u)) throw new HttpError(403, 'Homa 2.0 is not turned on for this account.', 'forbidden');
  return { user: p.u, scope, admin: p.a === 1 };
}

function bearer(req) {
  const h = String(req.headers.authorization || '');
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body || '{}'); } catch (_) { throw new HttpError(400, 'Bad JSON.'); } }
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 4_400_000) throw new HttpError(413, 'That is too large to send. Try fewer or smaller photos.'); chunks.push(c); }
  const text = Buffer.concat(chunks).toString('utf8');
  try { return text ? JSON.parse(text) : {}; } catch (_) { throw new HttpError(400, 'Bad JSON.'); }
}

function send(res, status, obj) {
  if (res.headersSent) { if (!res.writableEnded) res.end(); return; }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}

/** Wraps a handler: CORS, the emergency switch, the person's token, and errors as JSON (no stack traces or secrets). */
function handler(fn, opts = {}) {
  return async (req, res) => {
    cors(req, res);
    if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
    try {
      if (disabled()) throw new HttpError(503, 'Homa 2.0 is switched off on the server.', 'disabled');
      if (opts.methods && !opts.methods.includes(req.method)) throw new HttpError(405, 'Method not allowed.');
      const who = opts.public ? null : verifyToken(bearer(req) || (req.query && req.query.token));
      if (opts.admin && !(who && who.admin)) throw new HttpError(403, 'Not allowed.', 'forbidden');
      await fn(req, res, who);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : (e && e.status >= 400 && e.status < 600 ? 502 : 500);
      if (!(e instanceof HttpError)) console.error('homa2', req.url && req.url.split('?')[0], e && (e.stack || e.message || e));
      send(res, status, { ok: false, error: e instanceof HttpError ? e.message : 'Homa had a problem on the server. Please try again.', code: e.code || '' });
    }
  };
}

module.exports = { cors, verifyToken, bearer, readJson, send, handler };
