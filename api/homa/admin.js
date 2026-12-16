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
//   family_eval  one family-chat message through the triage and the family agent, in a test conversation (dry runs only)
//   family_state the family chat queue (on/off, thread start, open turn); reads only
//   memory_files which files are in Homa's memory (store: 'family' or 'main'), with lines matching `grep`; reads only
const { handler, readJson, send } = require('../../lib/homa2/http');
const { HttpError, MODEL } = require('../../lib/homa2/config');
const { anthropic } = require('../../lib/homa2/anthropic');
const { gateway } = require('../../lib/homa2/gateway');
const agent = require('../../lib/homa2/agent');
const session = require('../../lib/homa2/session');
const tools = require('../../lib/homa2/tools');
const { textOf } = require('../../lib/homa2/events');
const family = require('../../lib/homa2/family');
const watcher = require('../../lib/homa2/watch');
const { FAMILY_MEMORY_INSTRUCTIONS } = require('../../lib/homa2/prompt');

const trim = (s, n) => { s = typeof s === 'string' ? s : JSON.stringify(s); return s && s.length > n ? s.slice(0, n) + '…(' + s.length + ' chars)' : s; };

async function memoryFiles(b) {
  const c = anthropic(), ids = b.store === 'main' ? await agent.resources() : await agent.familyResources(), out = [];
  const term = String(b.grep || '').trim().toLowerCase().slice(0, 80);
  for await (const m of c.beta.memoryStores.memories.list(ids.memory)) {
    if (m.type !== 'memory') continue;
    const f = { path: m.path, bytes: m.content_size_bytes, updated: m.updated_at };
    if (term) {
      const full = await c.beta.memoryStores.memories.retrieve(m.id, { memory_store_id: ids.memory, view: 'full' });
      f.matches = String(full.content || '').split('\n').filter(l => l.toLowerCase().includes(term)).slice(0, 10).map(l => trim(l, 300));
    }
    out.push(f);
  }
  return { store: b.store === 'main' ? 'main' : 'family', files: out };
}

const actions = {
  async setup() { return agent.setup(); },

  async memory_files(b) {
    try { return await memoryFiles(b); } catch (e) { return { error: trim(String(e && e.message || e), 400) }; }
  },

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

  async family_state() { return (await gateway('family_peek', {})).result; },

  // A test of the family agent's judgement: the same triage and message format as the real chat, but in a test
  // conversation whose tools can never save (the test tool token) and with the test memory. The Sheet's chat is not touched.
  async family_eval(b, who) {
    if (who.scope !== 'eval') throw new HttpError(403, 'Test conversations only.');
    const c = anthropic(), fam = await agent.familyResources(), base = await agent.resources();
    const conv = /^[a-z0-9][a-z0-9_-]{0,40}$/i.test(String(b.conv || '')) ? String(b.conv) : 'default';
    const text = String(b.text || '').slice(0, 4000), from = b.from === 'Shana' ? 'Shana' : 'Paul';
    const job = { msg: { id: 'ev' + Date.now().toString(36), from, text, photos: 0, tagged: /(^|[^\w@])@homa\b/i.test(text) || /^\s*homa\s*[,:]/i.test(text), can_save: false },
      context: (Array.isArray(b.context) ? b.context : []).slice(-20).map(m => ({ from: String(m.from || 'Paul'), time: String(m.time || ''), text: String(m.text || '').slice(0, 1200) })),
      jump_in: b.jump_in == null ? 1 : Number(b.jump_in), initiative: b.initiative == null ? 0 : Number(b.initiative) };
    const tri = await family.triage(c, job);
    if (!tri.speak && !b.force) return { triage: tri, reply: null };
    let s = null;
    for await (const x of c.beta.sessions.list({ agent_id: fam.agent, order: 'desc', limit: 50 })) {
      const m = x.metadata || {};
      if (m.homa_user === 'family-eval' && m.homa_scope === 'eval:' + conv && x.status !== 'terminated' && !x.archived_at) { s = x; break; }
    }
    if (s && b.fresh) { await c.beta.sessions.archive(s.id); s = null; }
    if (!s) s = await c.beta.sessions.create({ agent: fam.agent, environment_id: fam.environment, title: 'Homa family test ' + conv, metadata: { homa_user: 'family-eval', homa_scope: 'eval:' + conv, homa: '2' },
      vault_ids: [base.evalVault], resources: [{ type: 'memory_store', memory_store_id: base.evalMemory, access: 'read_write', instructions: FAMILY_MEMORY_INSTRUCTIONS }], budget: { type: 'limit', max_list_cost: { amount: '1500', currency: 'USD' } } });
    const ref = family.refOf(job.msg.id), sentAt = new Date().toISOString(), t0 = Date.now();
    await c.beta.sessions.events.send(s.id, { events: [{ type: 'user.message', content: [{ type: 'text', text: family.messageText(job, ref) }] }] });
    let st = { done: false };
    while (Date.now() - t0 < 270000) {
      await new Promise(r => setTimeout(r, 3000));
      st = await watcher.turnState(c, s.id, ref, sentAt);
      if (st.done) break;
    }
    const out = await family.collectTurn(c, s.id, ref);
    return { triage: tri, done: !!st.done, stop: st.stop || '', ms: Date.now() - t0, quiet: !out.text && !out.cards.length, reply: out.text, cards: out.cards, session: s.id };
  },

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
