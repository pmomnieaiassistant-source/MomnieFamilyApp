'use strict';
// Follows one message to the end of Homa's turn and sends a push notification when Homa finishes and Paul has not
// already seen the answer in the app. The agent keeps working in Anthropic's cloud on its own; this only reports.
// One invocation follows a turn for about 4.5 minutes, then hands over to a fresh invocation (up to about an hour).
const { anthropic } = require('./anthropic');
const { gateway } = require('./gateway');
const { PUBLIC_BASE, watchSecret, hmacHex, safeEqual } = require('./config');
const { stripContext, textOf } = require('./events');

const HOP_MS = 265_000, MAX_HOPS = 12, SEEN_GRACE_MS = Number(process.env.HOMA2_SEEN_GRACE_MS) || 5000;   // the env override is for tests
const TYPES = ['user.message', 'agent.message', 'session.status_running', 'session.status_idle', 'session.status_terminated', 'session.status_rescheduled'];

function payloadSig(p) { return hmacHex(watchSecret(), 'watch.' + JSON.stringify([p.sid, p.ref, p.hop, p.exp, p.sentAt, p.push ? 1 : 0].concat(p.fam ? [String(p.fam), Number(p.started) || 0] : []))); }
function signed(p) { return { ...p, sig: payloadSig(p) }; }
function verify(p) {
  return !!(p && typeof p.sid === 'string' && typeof p.ref === 'string' && Number.isInteger(p.hop) && p.hop <= MAX_HOPS &&
    typeof p.exp === 'number' && Date.now() < p.exp && safeEqual(payloadSig(p), p.sig));
}
const ms = s => { const t = Date.parse(s || ''); return Number.isFinite(t) ? t : 0; };

/**
 * Where the turn for message `ref` stands. Walks back from the newest events to that message.
 * done: Homa stopped after it (stop: end_turn, budget_reached, ...). superseded: a later message took over.
 */
async function turnState(c, sid, ref, sentAt) {
  let status = '', stop = '', lastText = '', lastAt = '', n = 0;
  for await (const ev of c.beta.sessions.events.list(sid, { order: 'desc', limit: 100, types: TYPES })) {
    if (++n > 400) break;
    if (ev.type === 'user.message') {
      if (stripContext(textOf(ev.content)).ref === ref) return { found: true, done: status === 'idle' || status === 'terminated', status, stop, lastText, lastAt };
      if (ms(ev.processed_at) > ms(sentAt)) return { found: false, superseded: true };
      return { found: false, done: false, status };    // only older messages so far: ours has not been picked up yet
    }
    if (!status) {
      if (ev.type === 'session.status_running' || ev.type === 'session.status_rescheduled') status = 'running';
      else if (ev.type === 'session.status_terminated') { status = 'terminated'; stop = 'terminated'; }
      else if (ev.type === 'session.status_idle') {
        const r = (ev.stop_reason && ev.stop_reason.type) || 'end_turn';
        if (r !== 'requires_action') { status = 'idle'; stop = r; }
      }
    }
    if (!lastText && ev.type === 'agent.message') { lastText = textOf(ev.content); lastAt = ev.processed_at || ''; }
  }
  return { found: false, done: false, status };
}

function pushBody(st) {
  if (st.stop === 'budget_reached') return 'Homa paused because this request reached its spending limit. Open Homa to continue or stop it.';
  if (st.stop === 'retries_exhausted' || st.stop === 'terminated') return 'Homa ran into a problem and stopped. Open Homa to try again.';
  if (st.stop === 'refusal') return 'Homa could not help with that request.';
  const t = String(st.lastText || '').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim();
  return t ? (t.length > 170 ? t.slice(0, 167).replace(/\s+\S*$/, '') + '…' : t) : 'Homa finished.';
}

async function finish(c, p, st) {
  // The shared family chat: Homa's answer is posted to the chat (once) and the next message is taken.
  if (p.fam) return require('./family').finishTurn(c, p, st);
  if (!p.push || st.superseded) return { pushed: false, why: st.superseded ? 'superseded' : 'no push' };
  await new Promise(r => setTimeout(r, SEEN_GRACE_MS));        // the app reports "seen" right after it shows the answer
  const s = await c.beta.sessions.retrieve(p.sid);
  const seenAt = ms((s.metadata || {}).seen_at), answerAt = ms(st.lastAt);
  if (seenAt && answerAt && seenAt >= answerAt && st.stop === 'end_turn') return { pushed: false, why: 'seen' };
  const r = await gateway('notify', { title: 'Homa', body: pushBody(st), ref: 'h2:' + p.ref + ':' + (st.stop || 'end') });
  return { pushed: !!(r.result && r.result.sent), via: r.result && r.result.via };
}

/** Follows the turn. Returns what happened; hands over to the next hop when time runs out. */
async function watch(p, { hopper = nextHop } = {}) {
  const c = anthropic(), ac = new AbortController(), timer = setTimeout(() => ac.abort(), HOP_MS);
  try {
    const stream = await c.beta.sessions.events.stream(p.sid, {}, { signal: ac.signal });
    let st = await turnState(c, p.sid, p.ref, p.sentAt);
    if (st.done || st.superseded) return await finish(c, p, st);
    for await (const ev of stream) {
      const idle = (ev.type === 'session.status_idle' && !(ev.stop_reason && ev.stop_reason.type === 'requires_action')) || ev.type === 'session.status_terminated';
      if (!idle) continue;
      st = await turnState(c, p.sid, p.ref, p.sentAt);
      if (st.done || st.superseded) return await finish(c, p, st);
    }
    // The stream closed on its own: look once more, then keep following.
    st = await turnState(c, p.sid, p.ref, p.sentAt);
    if (st.done || st.superseded) return await finish(c, p, st);
    return await hopper(p);
  } catch (e) {
    if (ac.signal.aborted) return await hopper(p);
    console.error('homa2 watch', e && (e.message || e));
    return { error: String((e && e.message) || e).slice(0, 200) };
  } finally { clearTimeout(timer); }
}

async function nextHop(p) {
  if (p.hop >= MAX_HOPS) return { gaveUp: true };
  const next = signed(Object.assign({ sid: p.sid, ref: p.ref, hop: p.hop + 1, exp: Date.now() + 10 * 60 * 1000, sentAt: p.sentAt, push: !!p.push }, p.fam ? { fam: String(p.fam), started: Number(p.started) || 0 } : {}));
  const r = await fetch(PUBLIC_BASE + '/api/homa/watch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next), signal: AbortSignal.timeout(20000) });
  return { handedOver: r.status === 202, hop: next.hop };
}

function start(sid, ref, sentAt, push, fam) { return Object.assign({ sid, ref, hop: 0, sentAt, push: !!push }, fam ? { fam: String(fam.id), started: Number(fam.started) || Date.now() } : {}); }

module.exports = { watch, turnState, verify, signed, start, pushBody, MAX_HOPS };
