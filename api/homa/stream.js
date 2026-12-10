'use strict';
// GET /api/homa/stream?since=<time>&wait=1&conv=  Server-sent events: Homa's words as they are written, tool
// progress, proposed changes and status. Opens the live stream first, then catches up from `since`, so nothing is
// missed or shown twice. Ends when Homa stops (or after about 4.5 minutes with a "reconnect" item).
// wait=1 (right after sending): keep listening until Homa starts and then stops, even if the session is idle now.
const { handler } = require('../../lib/homa2/http');
const { anthropic } = require('../../lib/homa2/anthropic');
const session = require('../../lib/homa2/session');
const { display } = require('../../lib/homa2/events');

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
  const wait = q.wait === '1';
  let sawRunning = false, endState = '';
  const emit = ev => {
    if (ev.id) { if (sent.has(ev.id)) return; sent.add(ev.id); }
    const out = display(ev, ctx);
    if (!out) return;
    for (const item of Array.isArray(out) ? out : [out]) write(item);
  };
  // An idle (or ended) session means the turn is over, unless we are waiting for a turn that has not started yet.
  const ends = ev => {
    if (ev.type === 'session.status_running') { sawRunning = true; return false; }
    if (ev.type === 'session.status_terminated') { endState = 'ended'; return true; }
    if (ev.type !== 'session.status_idle') return false;
    const r = (ev.stop_reason && ev.stop_reason.type) || 'end_turn';
    if (r === 'requires_action') return false;
    if (wait && !sawRunning) return false;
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
        if (ends(ev)) over = true;            // keep reading: later events may show it started again
        else if (ev.type === 'session.status_running') over = false;
        if (++n >= 600) break;
      }
    }
    if (!over && !wait && s.status === 'idle') { over = true; endState = endState || 'idle'; }
    if (!over) {
      for await (const ev of stream) {
        emit(ev);
        if (ends(ev)) break;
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
