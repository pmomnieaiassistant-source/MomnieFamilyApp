'use strict';
// One continuing conversation per person (and separate, named ones for Claude's test runs). A session is replaced
// only when the agent's instructions or tools change; the new one gets a short hand-off and the same memory store.
const { anthropic } = require('./anthropic');
const { resources, familyResources } = require('./agent');
const { gateway } = require('./gateway');
const { HttpError, TIME_ZONE, TURN_CAP_CENTS, FIRST_BUDGET_CENTS } = require('./config');
const { stripContext, textOf } = require('./events');
const { MEMORY_INSTRUCTIONS, FAMILY_MEMORY_READ_INSTRUCTIONS } = require('./prompt');

const sessionCache = new Map();   // scopeKey -> { id, at }
const recentRefs = new Map();     // ref -> { sid, at }
const SESSION_TTL_MS = 60 * 1000;

function scopeKey(who, conv) {
  // A family token (the shared chat) never opens a personal or test conversation: history, stream, send and status refuse it.
  if (who.scope === 'family') throw new HttpError(403, 'Not available from the family chat.', 'forbidden');
  if (who.scope !== 'eval') return 'main';
  const c = String(conv || 'default');
  if (!/^[a-z0-9][a-z0-9_-]{0,40}$/i.test(c)) throw new HttpError(400, 'Bad test conversation name.');
  return 'eval:' + c;
}

function cents(amount) { const n = Number(amount && amount.amount); return Number.isFinite(n) ? n : null; }
function money(n) { return { type: 'limit', max_list_cost: { amount: String(Math.max(1, Math.round(n))), currency: 'USD' } }; }

async function findSession(c, agentId, user, key) {
  let n = 0;
  for await (const s of c.beta.sessions.list({ agent_id: agentId, order: 'desc', limit: 50 })) {
    if (++n > 300) break;
    const m = s.metadata || {};
    if (m.homa_user === user && m.homa_scope === key && s.status !== 'terminated' && !s.archived_at) return s;
  }
  return null;
}

/** The person's current session (or null). Uses a one-minute cache. */
async function current(who, conv, { fresh = false } = {}) {
  const c = anthropic(), key = scopeKey(who, conv), cached = sessionCache.get(who.user + '|' + key);
  if (!fresh && cached && Date.now() - cached.at < SESSION_TTL_MS) {
    try {
      const s = await c.beta.sessions.retrieve(cached.id);
      if (s && s.status !== 'terminated' && !s.archived_at) return s;
    } catch (_) { /* fall through to a fresh lookup */ }
    sessionCache.delete(who.user + '|' + key);
  }
  const ids = await resources();
  const s = await findSession(c, ids.agent, who.user, key);
  if (s) sessionCache.set(who.user + '|' + key, { id: s.id, at: Date.now() });
  return s;
}

/** The current session, replaced by a new one when the agent changed (and it is not mid-task), or created. */
async function ensure(who, conv) {
  const c = anthropic(), ids = await resources(), key = scopeKey(who, conv);
  let s = await current(who, conv);
  let handoff = '';
  if (s && s.agent && s.agent.version < ids.agentVersion && s.status === 'idle') {
    handoff = await handoffText(c, s.id);
    const prev = s; s = null;
    s = await create(c, ids, who, key, prev.id);
    return { session: s, handoff, rolledFrom: prev.id };
  }
  if (!s) { s = await create(c, ids, who, key, ''); handoff = ''; }
  return { session: s, handoff, rolledFrom: '' };
}

async function create(c, ids, who, key, prevId) {
  const evalScope = key !== 'main';
  const metadata = { homa_user: who.user, homa_scope: key, homa: '2' };
  if (prevId) metadata.prev = prevId;
  const s = await c.beta.sessions.create({
    agent: ids.agent,
    environment_id: ids.environment,
    title: evalScope ? 'Homa test ' + key.slice(5) : 'Homa with ' + who.user,
    metadata,
    vault_ids: [evalScope ? ids.evalVault : ids.vault],   // test conversations get the tool token that can never save
    resources: [{ type: 'memory_store', memory_store_id: evalScope ? ids.evalMemory : ids.memory, access: 'read_write', instructions: MEMORY_INSTRUCTIONS }].concat(await familyMount()),
    budget: money(FIRST_BUDGET_CENTS),
  });
  sessionCache.set(who.user + '|' + key, { id: s.id, at: Date.now() });
  return s;
}

/**
 * The shared family chat's memory, mounted READ-ONLY (Paul's call, Dec 16 2026): facts Paul or Shana told Homa in the
 * shared chat are known to Paul's own Homa too. Nothing flows back: this session cannot write to that store, and the family
 * agent never mounts Paul's memory. Skipped (nothing mounted) when the family chat is not set up.
 */
async function familyMount() {
  try { const f = await familyResources(); return f.memory ? [{ type: 'memory_store', memory_store_id: f.memory, access: 'read_only', instructions: FAMILY_MEMORY_READ_INSTRUCTIONS }] : []; }
  catch (e) { return []; }
}

/** The last few messages of the previous session, so a new one can pick up the thread. */
async function handoffText(c, sid) {
  const msgs = [];
  for await (const ev of c.beta.sessions.events.list(sid, { order: 'desc', limit: 50, types: ['user.message', 'agent.message'] })) {
    const t = ev.type === 'user.message' ? stripContext(textOf(ev.content)).text : textOf(ev.content);
    if (t) msgs.push((ev.type === 'user.message' ? 'Paul: ' : 'Homa: ') + t.replace(/\s+/g, ' ').slice(0, 700));
    if (msgs.length >= 10) break;
  }
  if (!msgs.length) return '';
  return 'Homa was updated, so this is a new session. The conversation continues: here are the last messages before the update (oldest first). Check journal.md and open-items.md in memory for anything older.\n\n' + msgs.reverse().join('\n');
}

/** The line the bridge puts before each message: when it was sent, by whom, and its reference for duplicate checks. */
function contextLine(who, ref, now = new Date()) {
  const when = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(now);
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return '<momnie sent="' + when + '" date="' + iso + '" tz="' + TIME_ZONE + '" from="' + who.user + '" ref="' + ref + '"/>';
}

const REF_TTL_MS = 15 * 60 * 1000;

/** Was a message with this reference already sent to the session? (Checks the conversation itself, so it survives restarts.) */
async function isDuplicate(c, sid, ref) {
  let n = 0;
  for await (const ev of c.beta.sessions.events.list(sid, { order: 'desc', limit: 30, types: ['user.message'] })) {
    if (stripContext(textOf(ev.content)).ref === ref) return true;
    if (++n >= 30) break;
  }
  return false;
}

/**
 * The runaway guard. Before each message the session's ceiling is set to what it has spent so far plus one turn's cap,
 * so a single request can never spend more than about TURN_CAP_CENTS before Homa pauses and asks.
 */
function budgetOf(s) {
  const spent = cents(s.usage && s.usage.list_cost), max = cents(s.budget && s.budget.max_list_cost);
  return { spent, max, paused: spent !== null && max !== null && spent >= max - 1 };
}
async function capNextTurn(c, s) {
  const { spent, max } = budgetOf(s);
  if (spent === null) return { spent: null, max };
  const target = spent + TURN_CAP_CENTS;
  if (max !== null && Math.abs(max - target) < 25) return { spent, max };
  await c.beta.sessions.update(s.id, { budget: money(target) });
  return { spent, max: target, raised: true };
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

function validate(body) {
  const text = String(body.text || '').trim();
  const ref = String(body.ref || '');
  if (!/^c_[A-Za-z0-9_-]{6,48}$/.test(ref)) throw new HttpError(400, 'Missing message reference.');
  const photos = Array.isArray(body.photos) ? body.photos : [];
  if (photos.length > 4) throw new HttpError(400, 'Up to four photos at a time.');
  const images = photos.map(p => {
    const type = String(p && p.type || ''), data = String(p && p.data || '');
    if (!IMAGE_TYPES.includes(type) || !/^[A-Za-z0-9+/=]+$/.test(data) || data.length < 100) throw new HttpError(400, 'One of the photos could not be read.');
    return { type: 'image', source: { type: 'base64', media_type: type, data } };
  });
  if (!text && !images.length) throw new HttpError(400, 'Nothing to send.');
  if (text.length > 12000) throw new HttpError(400, 'That message is too long.');
  return { text, ref, images };
}

/** Sends one message. Returns quickly; the work continues in Anthropic's cloud whether or not the app stays open. */
async function sendMessage(who, body) {
  const c = anthropic(), { text, ref, images } = validate(body);
  const key = who.user + '|' + ref, prior = recentRefs.get(key);
  if (prior && Date.now() - prior.at < REF_TTL_MS) return { ok: true, duplicate: true, session: prior.sid };
  // Claimed before the first await, so a retry that arrives while this request is still working is a duplicate too.
  const claim = { sid: '', at: Date.now() };
  recentRefs.set(key, claim);
  if (recentRefs.size > 500) recentRefs.delete(recentRefs.keys().next().value);
  try {
    const { session, handoff } = await ensure(who, body.conv);
    claim.sid = session.id;
    if (await isDuplicate(c, session.id, ref)) return { ok: true, duplicate: true, session: session.id };
    if (budgetOf(session).paused && session.status === 'idle') {
      // Paused at the spending cap. Raising the cap would resume the paused task, so stop it first: the new message comes first.
      try { await c.beta.sessions.events.send(session.id, { events: [{ type: 'user.interrupt' }] }); } catch (_) { /* nothing running */ }
    }
    await capNextTurn(c, session);
    const line = contextLine(who, ref);
    const content = [{ type: 'text', text: line + '\n' + (handoff ? handoff + '\n\nNew message:\n' : '') + (text || '(photo)') }, ...images];
    const sentAt = new Date().toISOString();
    await c.beta.sessions.events.send(session.id, { events: [{ type: 'user.message', content }] });
    return { ok: true, session: session.id, sentAt, status: session.status, rolled: !!handoff };
  } catch (e) {
    if (recentRefs.get(key) === claim) recentRefs.delete(key);   // not sent: a retry may try again
    throw e;
  }
}

/** Last stop reason of a session (end_turn, budget_reached, requires_action, retries_exhausted, refusal) or ''. */
async function lastStop(c, sid) {
  for await (const ev of c.beta.sessions.events.list(sid, { order: 'desc', limit: 1, types: ['session.status_idle', 'session.status_terminated'] })) {
    return ev.type === 'session.status_terminated' ? 'terminated' : ((ev.stop_reason && ev.stop_reason.type) || 'end_turn');
  }
  return '';
}

async function control(who, body) {
  const c = anthropic(), op = String(body.op || '');
  if (who.scope === 'family') return familyControl(who, op, body);
  const s = await current(who, body.conv);
  if (op === 'status') {
    if (!s) return { ok: true, session: null, status: 'none' };
    const stop = s.status === 'idle' ? await lastStop(c, s.id) : '';
    return { ok: true, session: s.id, status: s.status, stop, seen_at: (s.metadata || {}).seen_at || '', spent_cents: cents(s.usage && s.usage.list_cost) };
  }
  if (!s) throw new HttpError(404, 'There is no Homa conversation yet.', 'none');
  if (op === 'stop') {
    await c.beta.sessions.events.send(s.id, { events: [{ type: 'user.interrupt' }] });
    return { ok: true };
  }
  if (op === 'continue') {
    // Let a task that hit the per-message spending cap carry on for one more cap's worth.
    const spent = cents(s.usage && s.usage.list_cost) || 0, max = cents(s.budget && s.budget.max_list_cost) || 0;
    await c.beta.sessions.update(s.id, { budget: money(Math.max(spent, max) + TURN_CAP_CENTS) });
    return { ok: true };
  }
  if (op === 'seen') {
    const at = String(body.at || new Date().toISOString()).slice(0, 40);
    await c.beta.sessions.update(s.id, { metadata: { seen_at: at } });
    return { ok: true };
  }
  if (op === 'undo') {
    // The Undo button on a saved change card. The gateway puts back what Homa's change replaced, if nothing changed since.
    const { result } = await gateway('undo', { undo_id: String(body.undo_id || '').slice(0, 64), scope: who.scope === 'main' ? 'main' : 'eval' });
    return { ok: true, ...result };
  }
  if (op === 'approve_delete' || op === 'cancel_delete') {
    // Paul's Approve / Keep it on a delete card. Only this endpoint (his app token) reaches delete_approve; the agent's tools cannot.
    const id = String(body.approval_id || '').slice(0, 64), sc = who.scope === 'main' ? 'main' : 'eval';
    const { result } = await gateway(op === 'approve_delete' ? 'delete_approve' : 'delete_cancel', { approval_id: id, scope: sc });
    return { ok: true, ...result };
  }
  if (op === 'new' && who.scope === 'eval') {
    // Test runs only: end a test conversation so the next message starts a fresh one.
    await c.beta.sessions.archive(s.id);
    sessionCache.delete(who.user + '|' + scopeKey(who, body.conv));
    return { ok: true };
  }
  throw new HttpError(400, 'Unknown action.');
}

/**
 * Undo / Approve / Keep it on a card in the shared family chat. The gateway acts as the parent whose token this is
 * (as_user) and checks that person may save (Settings app|homa2.write); the card id lets both parents see the result.
 */
async function familyControl(who, op, body) {
  const map = { undo: 'undo', approve_delete: 'delete_approve', cancel_delete: 'delete_cancel' };
  if (!map[op]) throw new HttpError(403, 'Not available from the family chat.', 'forbidden');
  const card = /^h2f[A-Za-z0-9]{1,40}$/.test(String(body.card || '')) ? String(body.card) : '';
  const input = { scope: 'family', as_user: who.user, card };
  if (op === 'undo') input.undo_id = String(body.undo_id || '').slice(0, 64); else input.approval_id = String(body.approval_id || '').slice(0, 64);
  const { result } = await gateway(map[op], input);
  return { ok: true, ...result };
}

module.exports = { familyControl, current, ensure, sendMessage, control, lastStop, contextLine, scopeKey, capNextTurn, budgetOf, validate, handoffText, _test: { recentRefs, sessionCache } };
