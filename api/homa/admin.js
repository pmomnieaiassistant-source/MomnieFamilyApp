'use strict';
// POST /api/homa/admin { action, ... }  Setup and test tools for Claude's test runs. Needs an admin (test) token,
// which Apps Script issues only against a one-time code written to the Sheet's Settings tab.
//   setup        create or update the environment, memory stores, vault and agent
//   health       key, Apps Script gateway, resources and agent version
//   baseline     direct Messages API latency with the same model, for comparison
//   sessions     Homa sessions with status and spend
//   events       what happened in a test conversation (tool calls and results, trimmed)
//   tool         run one household tool directly (reads and dry runs only)
//   fingerprint  hash of every household tab, to prove nothing changed
const { handler, readJson, send } = require('../../lib/homa2/http');
const { HttpError, MODEL } = require('../../lib/homa2/config');
const { anthropic } = require('../../lib/homa2/anthropic');
const { gateway } = require('../../lib/homa2/gateway');
const agent = require('../../lib/homa2/agent');
const session = require('../../lib/homa2/session');
const tools = require('../../lib/homa2/tools');
const { textOf } = require('../../lib/homa2/events');

const trim = (s, n) => { s = typeof s === 'string' ? s : JSON.stringify(s); return s && s.length > n ? s.slice(0, n) + '…(' + s.length + ' chars)' : s; };

const actions = {
  async setup() { return agent.setup(); },

  async health() {
    const out = { key: true };
    try { const g = await gateway('ping', {}); out.gateway = { ok: true, ms: g.ms, scriptMs: g.scriptMs, result: g.result }; } catch (e) { out.gateway = { ok: false, error: e.message }; }
    try {
      const ids = await agent.resources({ fresh: true });
      out.resources = ids;
      out.agentCurrent = ids.agentHash === agent.agentConfig().hash;
    } catch (e) { out.resources = { error: e.message }; }
    out.tools = tools.list().map(t => t.name);
    return out;
  },

  async baseline(b) {
    const c = anthropic(), runs = Math.max(1, Math.min(5, Number(b.runs) || 3)), out = [];
    const prompt = String(b.prompt || 'In two sentences, what is a good way to keep a family calendar organized?').slice(0, 2000);
    for (let i = 0; i < runs; i++) {
      const t0 = Date.now(); let first = 0;
      const stream = c.messages.stream({ model: MODEL.id, max_tokens: 4000, output_config: { effort: MODEL.effort }, messages: [{ role: 'user', content: prompt }] });
      for await (const ev of stream) if (!first && ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') first = Date.now() - t0;
      const msg = await stream.finalMessage();
      out.push({ ttft_ms: first, total_ms: Date.now() - t0, output_tokens: msg.usage && msg.usage.output_tokens });
    }
    return { model: MODEL.id, effort: MODEL.effort, runs: out };
  },

  async sessions() {
    const c = anthropic(), ids = await agent.resources(), out = [];
    for await (const s of c.beta.sessions.list({ agent_id: ids.agent, include_archived: true, limit: 50 })) {
      out.push({ id: s.id, scope: (s.metadata || {}).homa_scope, status: s.status, archived: !!s.archived_at, created: s.created_at, agentVersion: s.agent && s.agent.version,
        spent_cents: s.usage && s.usage.list_cost ? Number(s.usage.list_cost.amount) : null, cap_cents: s.budget ? Number(s.budget.max_list_cost.amount) : null,
        active_seconds: s.usage && s.usage.active_seconds, input_tokens: s.usage && s.usage.input_tokens, output_tokens: s.usage && s.usage.output_tokens, cache_read: s.usage && s.usage.cache_read_input_tokens });
      if (out.length >= 200) break;
    }
    return { sessions: out };
  },

  async events(b, who) {
    if (who.scope !== 'eval') throw new HttpError(403, 'Test conversations only.');
    const c = anthropic(), s = await session.current(who, b.conv, { fresh: true });
    if (!s) return { events: [] };
    const params = { order: 'desc', limit: 100 };
    if (b.since) params['created_at[gt]'] = String(b.since);
    const raw = [];
    for await (const ev of c.beta.sessions.events.list(s.id, params)) { raw.push(ev); if (raw.length >= (Number(b.limit) || 300)) break; }
    raw.reverse();
    const n = Number(b.chars) || 1500;
    return {
      session: s.id, status: s.status, usage: s.usage, budget: s.budget,
      events: raw.filter(e => !/^span\.|^event_/.test(e.type)).map(e => {
        const o = { type: e.type, id: e.id, at: e.processed_at };
        if (e.mcp_tool_use_id || e.tool_use_id) o.for = e.mcp_tool_use_id || e.tool_use_id;
        if (e.name) o.name = e.name;
        if (e.input) o.input = trim(e.input, n);
        if (e.content) o.text = trim(textOf(e.content) || e.content.map(x => x.type).join(','), e.type === 'agent.message' ? 20000 : n);
        if (e.is_error) o.error = true;
        if (e.stop_reason) o.stop = e.stop_reason.type;
        if (e.error) o.err = e.error;
        return o;
      }),
    };
  },

  async tool(b) { return tools.call(String(b.name || ''), b.args || {}); },

  async fingerprint() { return (await gateway('fingerprint', {}, { timeoutMs: 120000 })).result; },
};

module.exports = handler(async (req, res, who) => {
  const b = await readJson(req);
  const fn = actions[String(b.action || '')];
  if (!fn) throw new HttpError(400, 'Unknown action.');
  const t0 = Date.now();
  const result = await fn(b, who);
  send(res, 200, { ok: true, ms: Date.now() - t0, result });
}, { methods: ['POST'], admin: true });
