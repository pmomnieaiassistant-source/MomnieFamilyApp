'use strict';
// GET /api/homa/stream?since=<time>&wait=1&ref=<message ref>&conv=  Server-sent events: Homa's words as they are
// written, tool progress, proposed changes and status. Opens the live stream first, then catches up from `since`, so
// nothing is missed or shown twice. Ends when Homa stops (or after about 4.5 minutes with a "reconnect" item).
// wait=1 (right after sending): keep listening until the turn that handles message `ref` ends, even if the session is
// idle now or an earlier turn is still finishing. Without a ref: until Homa starts and then stops.
const { handler } = require('../../lib/homa2/http');
const { anthropic } = require('../../lib/homa2/anthropic');
const session = require('../../lib/homa2/session');
const { display, stripContext, textOf } = require('../../lib/homa2/events');

const LIFETIME_MS = 270_000;

module.exports = handler(async (req, res, who) => {
  const q = req.query || {};
  const c = anthropic();
  const s = await session.current(who, q.conv);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  if (res.flushHeaders) res.flushHeaders();
  const write = o => { if (!res.writableEnded) res.write('data: ' + JSON.stringify(o) + '\n\n'); };
  if (!s) { write({ kind: 'end', state: 'none' }); return res.end(); }

  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ac.abort(); }, LIFETIME_MS);
  const ping = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15000);
  req.on('close', () => ac.abort());

  const ctx = { uses: new Map() }, sent = new Set();
  const wait = q.wait === '1', mine = /^c_[A-Za-z0-9_-]{6,48}$/.test(String(q.ref || '')) ? String(q.ref) : '';
  const opened = Date.now();
  let sawRunning = false, sawMine = false, endState = '';
  const emit = ev => {
    if (ev.id) { if (sent.has(ev.id)) return; sent.add(ev.id); }
    const out = display(ev, ctx);
    if (!out) return;
    for (const item of Array.isArray(out) ? out : [out]) write(item);
  };
  // Before the message is taken, an idle belongs to an earlier turn, unless the message was already handled (and we
  // missed it) or is not in the conversation at all (dropped by a stop, so nothing more will come for it).
  const mineDone = async idleAt => {
    try {
      for await (const ev of c.beta.sessions.events.list(s.id, { order: 'desc', limit: 20, types: ['user.message'] })) {
        if (stripContext(textOf(ev.content)).ref !== mine) continue;
        return !!ev.processed_at && !!idleAt && Date.parse(ev.processed_at) <= Date.parse(idleAt);
      }
    } catch (_) { return false; }
    return Date.now() - opened > 30000;
  };
  // An idle (or ended) session means the turn is over, unless we are waiting for a turn that has not started yet.
  const ends = async ev => {
    if (ev.type === 'user.message') { if (mine && stripContext(textOf(ev.content)).ref === mine) sawMine = true; return false; }
    if (ev.type === 'session.status_running') { sawRunning = true; return false; }
    if (ev.type === 'session.status_terminated') { endState = 'ended'; return true; }
    if (ev.type !== 'session.status_idle') return false;
    const r = (ev.stop_reason && ev.stop_reason.type) || 'end_turn';
    if (r === 'requires_action') return false;
    if (wait && mine && !sawMine && !(await mineDone(ev.processed_at))) return false;
    if (wait && !mine && !sawRunning) return false;
    endState = r === 'budget_reached' ? 'paused' : 'idle';
    return true;
  };

  try {
    const stream = await c.beta.sessions.events.stream(s.id, { event_deltas: ['agent.message', 'agent.thinking'] }, { signal: ac.signal });
    write({ kind: 'hello', session: s.id, status: s.status });
    let over = false;
    const since = String(q.since || '');
    if (since && !Number.isNaN(Date.parse(since))) {
      let n = 0;
      for await (const ev of c.beta.sessions.events.list(s.id, { 'created_at[gt]': since, order: 'asc', limit: 100 })) {
        emit(ev);
        if (await ends(ev)) over = true;      // keep reading: later events may show it started again
        else if (ev.type === 'session.status_running') over = false;
        if (++n >= 600) break;
      }
    }
    if (!over && !wait && s.status === 'idle') { over = true; endState = endState || 'idle'; }
    if (!over) {
      for await (const ev of stream) {
        emit(ev);
        if (await ends(ev)) break;
      }
    }
    write(timedOut ? { kind: 'reconnect' } : { kind: 'end', state: endState || 'idle' });
  } catch (e) {
    if (timedOut) write({ kind: 'reconnect' });
    else if (!ac.signal.aborted) { console.error('homa2 stream', e && (e.message || e)); write({ kind: 'reconnect', error: true }); }
  } finally {
    clearInterval(ping); clearTimeout(timer);
    ac.abort();
    if (!res.writableEnded) res.end();
  }
}, { methods: ['GET'] });
