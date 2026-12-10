'use strict';
// GET /api/homa/history?before=<time>&sid=<session>&limit=40&conv=  The conversation, newest page first.
// Pages run back through earlier sessions (each session records the one before it), so the conversation reads as one.
const { handler, send } = require('../../lib/homa2/http');
const { HttpError } = require('../../lib/homa2/config');
const { anthropic } = require('../../lib/homa2/anthropic');
const session = require('../../lib/homa2/session');
const { display, lasting } = require('../../lib/homa2/events');

const TYPES = ['user.message', 'agent.message', 'agent.mcp_tool_use', 'agent.mcp_tool_result', 'agent.thread_context_compacted', 'session.error'];

module.exports = handler(async (req, res, who) => {
  const q = req.query || {}, c = anthropic();
  const limit = Math.max(5, Math.min(80, Number(q.limit) || 40));
  const cur = await session.current(who, q.conv);
  let s = cur;
  if (q.sid && (!cur || q.sid !== cur.id)) {
    // An earlier session (paging back): it must belong to this person and this conversation.
    try { s = await c.beta.sessions.retrieve(String(q.sid)); } catch (_) { throw new HttpError(404, 'That part of the conversation was not found.', 'not_found'); }
    const m = s.metadata || {};
    if (m.homa_user !== who.user || m.homa_scope !== session.scopeKey(who, q.conv)) throw new HttpError(403, 'Not allowed.', 'forbidden');
  }
  if (!s) return send(res, 200, { ok: true, items: [], status: 'none', cursor: null });
  const params = { order: 'desc', limit: 100, types: TYPES };
  if (q.before && !Number.isNaN(Date.parse(q.before))) params['created_at[lt]'] = String(q.before);
  const raw = [];
  let kept = 0, exhausted = true;
  for await (const ev of c.beta.sessions.events.list(s.id, params)) {
    raw.push(ev);
    if (ev.type === 'user.message' || ev.type === 'agent.message') kept++;
    if (kept >= limit || raw.length >= 400) { exhausted = false; break; }
  }
  raw.reverse();
  const ctx = { uses: new Map() }, items = [];
  for (const ev of raw) {
    const out = display(ev, ctx);
    for (const it of Array.isArray(out) ? out : (out ? [out] : [])) if (lasting(it)) items.push(it);
  }
  const prev = (s.metadata || {}).prev || '';
  const cursor = !exhausted && raw.length ? { sid: s.id, before: raw[0].processed_at } : (prev ? { sid: prev, before: '' } : null);
  send(res, 200, { ok: true, session: cur ? cur.id : s.id, status: cur ? cur.status : 'none', items, cursor });
}, { methods: ['GET'] });
