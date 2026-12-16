// Homa 2.0 bridge (api/homa and lib/homa2), run against a simulated Managed Agents service and a fake household
// gateway. Covers sign-in, sending (duplicates, spending cap, hand-off after an update), live streaming and catch-up,
// history, the household tools server, the push watcher, the agent configuration and the app source reader.
// Run: node tests/homa2-bridge.test.cjs   (no npm install, credentials or network needed)
'use strict';
const path = require('node:path'), assert = require('node:assert/strict'), Module = require('node:module'), { EventEmitter } = require('node:events');
const ROOT = path.join(__dirname, '..');
process.env.ANTHROPIC_API_KEY = 'test-anthropic-key-0001';
process.env.HOMA2_SEEN_GRACE_MS = '5';
delete process.env.HOMA_BRIDGE_SECRET; delete process.env.HOMA2_DISABLED;

const log = console.log, logErr = console.error;   // quiet the tool timing lines and the expected offline hand-over errors
console.log = (...a) => { if (!/^homa2 tool/.test(String(a[0]))) log(...a); };
console.error = (...a) => { if (!/^homa2 (watch|family)/.test(String(a[0])) && !/upstream 529/.test(String(a[2] && (a[2].stack || a[2])))) logErr(...a); };   // and the deliberate failed send
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

// ---------- fakes for the packages and services the bridge uses ----------
const waits = [];
global.fetch = async () => { throw new Error('Network is disabled in tests.'); };
const realLoad = Module._load;
Module._load = function (req) {
  if (req === '@vercel/functions') return { waitUntil: p => { waits.push(Promise.resolve(p)); } };
  if (req === '@anthropic-ai/sdk') return function () { throw Error('The real SDK must not be used in tests.'); };
  return realLoad.apply(this, arguments);
};
const lib = m => path.join(ROOT, 'lib/homa2', m), api = m => path.join(ROOT, 'api/homa', m);
function fakeModule(file, exports) { const m = new Module(file); m.filename = file; m.loaded = true; m.exports = exports; require.cache[file] = m; }

const GW = { calls: [], answer: null };
fakeModule(lib('gateway.js'), {
  GatewayError: class extends Error {},
  gateway: async (op, input) => { GW.calls.push({ op, input }); const r = GW.answer ? GW.answer(op, input) : { op }; return { result: r, ms: 1, scriptMs: 1 }; },
});

function fakeAnthropic() {
  const A = { agents: [], envs: [], stores: [], vaults: [], creds: [], memories: new Map(), sessions: [], events: new Map(), listeners: new Map(), log: [], n: 0, t: Date.now() };
  const iso = () => new Date(A.t += 5).toISOString();     // strictly increasing times
  const page = items => ({ async *[Symbol.asyncIterator]() { for (const x of items) yield x; } });
  const id = p => p + '_' + (++A.n);
  function evs(sid, p = {}) {
    let e = (A.events.get(sid) || []).slice();
    if (p.types) e = e.filter(x => p.types.includes(x.type));
    if (p['created_at[gt]']) e = e.filter(x => x.processed_at && x.processed_at > p['created_at[gt]']);
    if (p['created_at[lt]']) e = e.filter(x => x.processed_at && x.processed_at < p['created_at[lt]']);
    if (p.order === 'desc') e.reverse();
    return e;
  }
  A.push = (sid, ev, { live = true, record = true } = {}) => {
    ev.id = ev.id || id('sevt');
    if (record && !/^event_/.test(ev.type)) { ev.processed_at = ev.processed_at || iso(); A.events.get(sid).push(ev); }
    if (live) for (const f of [...(A.listeners.get(sid) || [])]) f(ev);
    return ev;
  };
  A.closeStreams = sid => { for (const f of [...(A.listeners.get(sid) || [])]) f(null); };
  A.listening = sid => (A.listeners.get(sid) || new Set()).size;
  function stream(sid, signal) {
    const q = [], waiting = [];
    let done = false;
    const set = A.listeners.get(sid) || A.listeners.set(sid, new Set()).get(sid);
    const end = () => { if (done) return; done = true; set.delete(f); while (waiting.length) waiting.shift()({ value: undefined, done: true }); };
    const f = ev => { if (ev === null) return end(); if (waiting.length) waiting.shift()({ value: ev, done: false }); else q.push(ev); };
    set.add(f);
    if (signal) signal.addEventListener('abort', end, { once: true });
    return { [Symbol.asyncIterator]: () => ({
      next: () => (q.length ? Promise.resolve({ value: q.shift(), done: false }) : done ? Promise.resolve({ value: undefined, done: true }) : new Promise(r => waiting.push(r))),
      return: () => { end(); return Promise.resolve({ value: undefined, done: true }); },
    }) };
  }
  const session = sid => { const s = A.sessions.find(x => x.id === sid); if (!s) throw Object.assign(new Error('Not found'), { status: 404 }); return s; };
  A.client = { beta: {
    agents: {
      list: () => page(A.agents),
      create: async p => { const a = { id: id('agent'), version: 1, ...p }; A.agents.push(a); A.log.push('agent.create'); return a; },
      update: async (aid, p) => { const a = A.agents.find(x => x.id === aid); if (p.version !== a.version) throw Error('version conflict'); Object.assign(a, p, { version: a.version + 1 }); A.log.push('agent.update'); return a; },
    },
    environments: { list: () => page(A.envs), create: async p => { const e = { id: id('env'), ...p }; A.envs.push(e); return e; } },
    memoryStores: {
      list: () => page(A.stores),
      create: async p => { const s = { id: id('memstore'), ...p }; A.stores.push(s); A.memories.set(s.id, []); return s; },
      memories: {
        list: sid => page(A.memories.get(sid) || []),
        create: async (sid, p) => { const m = A.memories.get(sid) || []; if (m.some(x => x.path === p.path)) throw Object.assign(Error('exists'), { status: 409 }); m.push({ ...p }); A.memories.set(sid, m); return p; },
      },
    },
    vaults: {
      list: () => page(A.vaults),
      create: async p => { const v = { id: id('vlt'), ...p }; A.vaults.push(v); return v; },
      credentials: {
        list: vid => page(A.creds.filter(c => c.vault_id === vid)),
        create: async (vid, p) => { const c = { id: id('cred'), vault_id: vid, ...p }; A.creds.push(c); return c; },
        update: async (cid, p) => { const c = A.creds.find(x => x.id === cid); c.auth = { ...c.auth, ...p.auth }; A.log.push('cred.update'); return c; },
      },
    },
    sessions: {
      list: p => page(A.sessions.filter(s => s.agent.id === p.agent_id).slice().reverse()),
      retrieve: async sid => session(sid),
      create: async p => {
        const s = { id: id('sesn'), status: 'idle', agent: { id: p.agent, version: A.agents.find(a => a.id === p.agent).version }, metadata: { ...p.metadata }, budget: p.budget, usage: {}, created: p };
        A.sessions.push(s); A.events.set(s.id, []); A.log.push('session.create'); return s;
      },
      update: async (sid, p) => { const s = session(sid); if (p.budget) s.budget = p.budget; if (p.metadata) Object.assign(s.metadata, p.metadata); A.log.push('update:' + Object.keys(p).join(',')); return s; },
      archive: async sid => { session(sid).archived_at = iso(); A.log.push('archive'); return session(sid); },
      events: {
        list: (sid, p) => page(evs(sid, p)),
        send: async (sid, p) => { if (A.failNextSend) { A.failNextSend = false; const e = new Error('upstream 529'); e.status = 529; throw e; } for (const e of p.events) { A.log.push('send:' + e.type); if (e.type === 'user.message') A.push(sid, { type: 'user.message', content: e.content }); } return {}; },
        stream: async (sid, p, o) => stream(sid, o && o.signal),
      },
    },
  },
  messages: { create: async p => { A.triage.push(p); if (A.triageFail) throw new Error('triage down'); return { content: [{ type: 'text', text: A.triageAnswer || 'quiet' }] }; } } };
  A.triage = [];
  return A;
}
const A = fakeAnthropic();
fakeModule(lib('anthropic.js'), { anthropic: () => A.client });

const config = require(lib('config.js'));
const agent = require(lib('agent.js'));
const session = require(lib('session.js'));
const events = require(lib('events.js'));
const tools = require(lib('tools.js'));
const watch = require(lib('watch.js'));
const source = require(lib('source.js'));
const prompt = require(lib('prompt.js'));
const H = { send: require(api('send.js')), stream: require(api('stream.js')), history: require(api('history.js')), control: require(api('control.js')), mcp: require(api('mcp.js')), health: require(api('health.js')), watch: require(api('watch.js')), admin: require(api('admin.js')) };

function token(u = 'Paul', s = 'main', a = 0, exp = Date.now() + 3600000) {
  const p = Buffer.from(JSON.stringify({ u, s, a, exp })).toString('base64url');
  return 'h2.' + p + '.' + config.hmacHex(config.bridgeSecret(), 'tok.' + p);
}
const PAUL = token(), EVAL = token('Paul', 'eval', 1), SHANA = token('Shana');
function req({ method = 'GET', query = {}, body, auth, origin } = {}) {
  const r = new EventEmitter();
  Object.assign(r, { method, url: '/api/homa/x', query, body, headers: Object.assign({}, auth ? { authorization: 'Bearer ' + auth } : {}, origin ? { origin } : {}) });
  return r;
}
function res() {
  const r = new EventEmitter();
  Object.assign(r, { statusCode: 200, headers: {}, chunks: [], headersSent: false, writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, getHeader(k) { return this.headers[k.toLowerCase()]; },
    flushHeaders() { this.headersSent = true; }, write(s) { this.headersSent = true; this.chunks.push(String(s)); return true; },
    end(s) { if (s !== undefined) this.chunks.push(String(s)); this.headersSent = true; this.writableEnded = true; } });
  r.json = () => JSON.parse(r.chunks.join(''));
  r.items = () => r.chunks.join('').split('\n\n').filter(b => b.startsWith('data: ')).map(b => JSON.parse(b.slice(6)));
  return r;
}
const run = async (h, opts) => { const r = res(); await h(req(opts), r); return r; };
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
const ref = k => 'c_test' + String(k).padStart(8, '0');
const sid = () => A.sessions.filter(s => s.metadata.homa_scope === 'main' && !s.archived_at).pop().id;

(async () => {
  // ---------- 1. Setup creates everything once and is safe to run again ----------
  GW.answer = op => (op === 'memory_export' ? { memories: [{ kind: 'preference', area: 'dinner', subject: 'Paul', text: 'Paul likes tacos on Tuesdays', updated: '2026-11-01' }], rules: [{ area: 'dinner', text: 'Pizza on Fridays' }], exported: '2026-12-10T10:00:00' } : { op });
  const s1 = await agent.setup();
  ok(A.envs.length === 1 && A.envs[0].config.networking.type === 'unrestricted', 'setup creates the cloud environment');
  ok(A.stores.length === 3 && A.vaults.length === 3 && A.creds.length === 3 && A.agents.length === 2, 'setup creates the memory stores, vaults (Paul\'s, tests, family chat), their tool credentials and both agents');
  const famAgent = A.agents.find(x => x.name === config.NAMES.familyAgent), famStore = A.stores.find(x => x.name === config.NAMES.familyMemory);
  ok(famAgent && /third person in the family chat/.test(famAgent.system) && famAgent.mcp_servers[0].url === config.MCP_URL, 'the family chat has its own agent with its own instructions');
  eq(A.memories.get(famStore.id).map(m => m.path), ['/README.md'], 'the family memory starts with only a README: nothing from Paul\'s own Homa or the earlier Homa');
  ok(A.creds.find(c => c.vault_id === A.vaults.find(v => v.display_name === config.NAMES.familyVault).id).auth.token === config.mcpToken('family') && new Set(['main', 'eval', 'family'].map(config.mcpToken)).size === 3, 'the family chat\'s tool token is its own');
  ok(A.creds.every(c => c.auth.mcp_server_url === config.MCP_URL) && A.creds[0].auth.token === config.mcpToken('main') && A.creds[1].auth.token === config.mcpToken('eval') && config.mcpToken('main') !== config.mcpToken('eval'), 'Paul\'s vault and the test vault hold different tool tokens for the household tools address');
  const seeded = A.memories.get(A.stores[0].id).map(m => m.path).sort();
  eq(seeded, ['/README.md', '/earlier-homa.md'], 'memory starts with a README and what the earlier Homa knew');
  ok(A.memories.get(A.stores[0].id).find(m => m.path === '/earlier-homa.md').content.includes('Paul likes tacos on Tuesdays'), 'earlier memories carry over');
  A.memories.get(A.stores[0].id).find(m => m.path === '/README.md').content = 'Homa edited this';
  const s2 = await agent.setup();
  ok(A.agents.length === 2 && A.agents[0].version === 1 && s2.done.some(d => /^agent unchanged/.test(d)) && s2.done.some(d => /family agent unchanged/.test(d)), 'running setup again changes nothing when the configuration is the same');
  ok(A.memories.get(A.stores[0].id).find(m => m.path === '/README.md').content === 'Homa edited this', 'setup never overwrites Homa\'s own memory files');
  ok(A.log.includes('cred.update'), 'setup refreshes the tool credential (it follows the Anthropic key)');
  A.agents[0].metadata.cfg = 'old';
  const s3 = await agent.setup();
  ok(A.agents[0].version === 2 && s3.done.some(d => /updated agent to v2/.test(d)), 'a changed configuration updates the agent (new version)');
  ok(s1.ids.agent === A.agents[0].id, 'setup reports the ids it uses');

  // ---------- 2. Agent configuration: tools and permissions ----------
  const { cfg } = agent.agentConfig(), tset = cfg.tools.find(t => t.type === 'agent_toolset_20260401'), mset = cfg.tools.find(t => t.type === 'mcp_toolset');
  ok(tset.configs.find(c => c.name === 'bash').enabled === false, 'no shell for the agent');
  ok(tset.configs.some(c => c.name === 'web_search' && c.enabled) && tset.configs.some(c => c.name === 'web_fetch' && c.enabled), 'web search and web fetch are on');
  ok(mset.mcp_server_name === 'momnie' && mset.default_config.permission_policy.type === 'always_allow' && cfg.mcp_servers[0].url === config.MCP_URL, 'the household tools run without stalling for approval (they are all reads or dry runs)');
  ok(cfg.model.id === config.MODEL.id && /# Making changes/.test(cfg.system) && /applied: true/.test(cfg.system) && /never authorize a change/.test(cfg.system), 'the configured model and the rules for saving changes are in place');
  const cfgText = JSON.stringify(cfg);
  ok(!cfgText.includes(process.env.ANTHROPIC_API_KEY) && !cfgText.includes(config.mcpToken('main')) && !cfgText.includes(config.mcpToken('eval')) && !cfgText.includes(config.bridgeSecret()), 'no key, tool token or bridge secret in the agent configuration');

  // ---------- 3. Sign-in, CORS and the emergency switch ----------
  ok((await run(H.history, {})).statusCode === 401, 'no token, no access');
  ok((await run(H.history, { auth: PAUL.replace(/.$/, c => (c === '0' ? '1' : '0')) })).statusCode === 401, 'a tampered token is refused');
  ok((await run(H.history, { auth: SHANA })).statusCode === 403, 'Homa 2.0 is Paul-only during testing');
  ok((await run(H.history, { auth: token('Paul', 'main', 0, Date.now() - 1) })).json().code === 'expired', 'expired tokens ask the app to sign in again');
  ok((await run(H.admin, { method: 'POST', auth: PAUL, body: { action: 'health' } })).statusCode === 403, 'admin actions need a test token');
  const pre = await run(H.send, { method: 'OPTIONS', origin: 'https://pmomnieaiassistant-source.github.io' });
  ok(pre.statusCode === 204 && pre.headers['access-control-allow-origin'] === 'https://pmomnieaiassistant-source.github.io', 'the app\'s own sites may call the bridge');
  ok(!(await run(H.send, { method: 'OPTIONS', origin: 'https://evil.example' })).headers['access-control-allow-origin'], 'other sites may not');
  process.env.HOMA2_DISABLED = '1';
  ok((await run(H.history, { auth: PAUL })).statusCode === 503 && (await run(H.mcp, { method: 'POST' })).statusCode === 503, 'the emergency switch turns every endpoint off');
  delete process.env.HOMA2_DISABLED;
  const health = (await run(H.health, {})).json();
  ok(health.ok && health.configured === true && !JSON.stringify(health).includes(process.env.ANTHROPIC_API_KEY), 'health says configured without revealing anything');

  // ---------- 4. Sending ----------
  const bad = async (body, m) => ok((await run(H.send, { method: 'POST', auth: PAUL, body })).statusCode === 400, m);
  await bad({ text: 'hi', ref: 'nope' }, 'a message needs a valid reference');
  await bad({ text: 'hi', ref: ref(1), photos: [1, 2, 3, 4, 5].map(() => ({ type: 'image/jpeg', data: 'A'.repeat(200) })) }, 'at most four photos');
  await bad({ text: 'hi', ref: ref(1), photos: [{ type: 'image/heic', data: 'A'.repeat(200) }] }, 'only common image types');
  await bad({ text: 'x'.repeat(12001), ref: ref(1) }, 'very long messages are refused');
  await bad({ text: '  ', ref: ref(1) }, 'empty messages are refused');

  const r1 = (await run(H.send, { method: 'POST', auth: PAUL, body: { text: 'What is on this week?', ref: ref(1), photos: [{ type: 'image/png', data: 'iVBOR' + 'A'.repeat(300) }] } })).json();
  const S1 = A.sessions[0];
  ok(r1.ok && r1.session === S1.id && Date.parse(r1.sentAt) > 0, 'the first message creates Paul\'s session and returns at once');
  ok(S1.metadata.homa_user === 'Paul' && S1.metadata.homa_scope === 'main' && S1.created.vault_ids.length === 1 && S1.created.vault_ids[0] === A.vaults[0].id, 'the session belongs to Paul and carries his tool credential (not the test one)');
  ok(S1.created.resources[0].type === 'memory_store' && S1.created.resources[0].memory_store_id === A.stores.find(s => s.name === 'homa-memory').id && S1.created.resources[0].access === 'read_write', 'the session has Paul\'s memory store');
  ok(S1.created.budget.max_list_cost.amount === String(config.FIRST_BUDGET_CENTS), 'the session starts with a spending limit');
  const m1 = A.events.get(S1.id).find(e => e.type === 'user.message');
  const ctx1 = events.stripContext(m1.content[0].text);
  ok(ctx1.ref === ref(1) && ctx1.from === 'Paul' && ctx1.text === 'What is on this week?' && /\d{4}/.test(ctx1.sent), 'the message carries when it was sent, by whom and its reference');
  ok(m1.content[1].type === 'image' && m1.content[1].source.media_type === 'image/png', 'photos go to the agent as images');
  ok(waits.length === 1, 'a background watcher follows the turn (for the push notification)');
  const before = A.log.length;
  const dup = (await run(H.send, { method: 'POST', auth: PAUL, body: { text: 'What is on this week?', ref: ref(1) } })).json();
  ok(dup.duplicate === true && !A.log.slice(before).some(x => x === 'send:user.message') && waits.length === 1, 'sending the same message twice does not reach the agent twice');
  session._test.recentRefs.clear();
  const dup2 = (await run(H.send, { method: 'POST', auth: PAUL, body: { text: 'again', ref: ref(1) } })).json();
  ok(dup2.duplicate === true, 'duplicates are caught from the conversation itself after a restart');
  // A retry that arrives while the first request is still working (a double tap, or a retry after a lost reply).
  const sentBefore = A.log.filter(x => x === 'send:user.message').length, waitsBefore = waits.length;
  const [pa, pb] = await Promise.all([0, 1].map(() => run(H.send, { method: 'POST', auth: PAUL, body: { text: 'twice at once', ref: ref(9) } })));
  ok(A.log.filter(x => x === 'send:user.message').length === sentBefore + 1 && [pa.json(), pb.json()].filter(j => j.duplicate).length === 1 && waits.length === waitsBefore + 1,
    'two sends of the same message at the same moment reach the agent once');
  const failing = A.sessions[0].id; A.failNextSend = true;
  const f1 = await run(H.send, { method: 'POST', auth: PAUL, body: { text: 'will fail', ref: ref(8) } });
  const f2 = (await run(H.send, { method: 'POST', auth: PAUL, body: { text: 'will fail', ref: ref(8) } })).json();
  ok(f1.statusCode >= 500 && f2.ok && !f2.duplicate && A.events.get(failing).filter(e => e.type === 'user.message' && events.stripContext(e.content[0].text).ref === ref(8)).length === 1,
    'a send that failed can be retried with the same reference');

  // Spending cap: each message may spend about one cap's worth; a paused task is stopped before the next message.
  S1.usage = { list_cost: { amount: '1234', currency: 'USD' } };
  A.log.length = 0;
  await run(H.send, { method: 'POST', auth: PAUL, body: { text: 'next', ref: ref(2) } });
  ok(S1.budget.max_list_cost.amount === String(1234 + config.TURN_CAP_CENTS), 'the limit is set to what was spent plus one turn');
  eq(A.log, ['update:budget', 'send:user.message'], 'the limit is raised before the message is sent');
  S1.usage.list_cost.amount = '2235'; S1.status = 'idle'; A.log.length = 0;
  await run(H.send, { method: 'POST', auth: PAUL, body: { text: 'after the pause', ref: ref(3) } });
  eq(A.log, ['send:user.interrupt', 'update:budget', 'send:user.message'], 'a task paused at its limit is stopped first, so it does not resume ahead of the new message');
  S1.usage.list_cost.amount = '2240'; S1.budget.max_list_cost.amount = String(2240 + config.TURN_CAP_CENTS - 10); A.log.length = 0;
  await run(H.send, { method: 'POST', auth: PAUL, body: { text: 'small change', ref: ref(4) } });
  eq(A.log, ['send:user.message'], 'no update when the limit is already about right');

  // ---------- 5. Live stream ----------
  const quick = await run(H.stream, { auth: PAUL, query: {} });
  eq(quick.items().map(i => i.kind), ['hello', 'end'], 'with nothing running, the stream says hello and ends');
  const since = new Date(A.t).toISOString(), listeners = A.listening(S1.id);   // background watchers listen too
  const pending = run(H.stream, { auth: PAUL, query: { since, wait: '1' } });
  await tick();
  const live = (ev, o) => A.push(S1.id, ev, o);
  live({ type: 'session.status_idle', stop_reason: { type: 'end_turn' } });       // the previous turn's idle must not end a wait=1 stream
  live({ type: 'session.status_running' });
  live({ type: 'event_start', event: { type: 'agent.thinking', id: 'th1' } });
  live({ type: 'agent.mcp_tool_use', id: 'tu1', name: 'database_query', mcp_server_name: 'momnie', input: { table: 'Events' } });
  live({ type: 'agent.mcp_tool_result', id: 'tr1', mcp_tool_use_id: 'tu1', content: [{ type: 'text', text: '{"total":2}' }] });
  live({ type: 'agent.tool_use', id: 'wu1', name: 'web_search', input: { query: 'Boston weather this week' } });
  live({ type: 'agent.tool_result', id: 'wr1', tool_use_id: 'wu1' });
  live({ type: 'event_start', event: { type: 'agent.message', id: 'msg1' } });
  live({ type: 'event_delta', event_id: 'msg1', delta: { type: 'content_delta', index: 0, content: { type: 'text', text: 'Here is ' } } });
  live({ type: 'event_delta', event_id: 'msg1', delta: { type: 'content_delta', index: 0, content: { type: 'text', text: 'the week.' } } });
  live({ type: 'agent.message', id: 'msg1', content: [{ type: 'text', text: 'Here is the week.' }] });
  live({ type: 'agent.mcp_tool_use', id: 'tu2', name: 'change_event', mcp_server_name: 'momnie', input: { event_id: 'e1', changes: { start: '11:00' } } });
  live({ type: 'agent.mcp_tool_result', id: 'tr2', mcp_tool_use_id: 'tu2', content: [{ type: 'text', text: JSON.stringify({ dry_run: true, applied: false, proposal: 'propose_event_edit', description: 'Move the dentist to 11', changes: [{ table: 'Events', id: 'e1', action: 'update', before: { start: '10:00' }, after: { start: '11:00' } }] }) }] });
  live({ type: 'session.status_idle', stop_reason: { type: 'requires_action' } });  // waiting on a tool: not the end
  live({ type: 'session.status_idle', stop_reason: { type: 'end_turn' } });
  const st = (await pending).items();
  const kinds = st.map(i => i.kind);
  ok(kinds[0] === 'hello' && kinds[kinds.length - 1] === 'end' && st[st.length - 1].state === 'idle', 'the stream runs from hello to the end of the turn');
  ok(kinds.indexOf('status') < kinds.indexOf('draft_start') && st.filter(i => i.kind === 'draft').map(i => i.text).join('') === 'Here is the week.', 'words stream as they are written');
  ok(st.some(i => i.kind === 'tool' && i.label === 'Looking at events') && st.some(i => i.kind === 'tool' && i.web && /Searching the web: Boston weather/.test(i.label)), 'tool progress is shown in plain words');
  const prop = st.find(i => i.kind === 'proposal');
  ok(prop && prop.description === 'Move the dentist to 11' && prop.changes[0].after.start === '11:00', 'proposed changes become cards');
  ok(!JSON.stringify(st).includes('"total":2'), 'raw tool results are not sent to the app');
  ok(A.listening(S1.id) <= listeners, 'the upstream stream is closed when the turn ends');

  // Catch-up after a dropped connection: events since the last one seen are replayed once, then live ones follow.
  const cut = new Date(A.t).toISOString();
  A.push(S1.id, { type: 'user.message', content: [{ type: 'text', text: session.contextLine({ user: 'Paul' }, ref(5)) + '\nAnd tomorrow?' }] }, { live: false });
  A.push(S1.id, { type: 'session.status_running' }, { live: false });
  const late = A.push(S1.id, { type: 'agent.message', content: [{ type: 'text', text: 'Tomorrow is quiet.' }] }, { live: false });
  S1.status = 'running';
  const again = run(H.stream, { auth: PAUL, query: { since: cut } });
  await tick();
  live(late);                                                                    // the same event arriving live as well
  live({ type: 'session.status_idle', stop_reason: { type: 'end_turn' } });
  S1.status = 'idle';
  const st2 = (await again).items();
  ok(st2.filter(i => i.kind === 'homa' && i.text === 'Tomorrow is quiet.').length === 1 && st2.some(i => i.kind === 'user' && i.ref === ref(5) && i.text === 'And tomorrow?'), 'catch-up replays what was missed, once');
  // Spending cap reached mid-turn.
  S1.status = 'running';
  const paused = run(H.stream, { auth: PAUL, query: {} });
  await tick();
  live({ type: 'session.status_idle', stop_reason: { type: 'budget_reached' } });
  S1.status = 'idle';
  const st3 = (await paused).items();
  ok(st3[st3.length - 1].kind === 'end' && st3[st3.length - 1].state === 'paused', 'a turn stopped by the spending limit ends as paused');

  // A message sent while an earlier turn is finishing: the stream follows the turn that handles this message.
  const mineAt = new Date(A.t).toISOString();
  A.push(S1.id, { type: 'session.status_running' }, { live: false });
  A.push(S1.id, { type: 'agent.message', content: [{ type: 'text', text: 'The earlier answer.' }] }, { live: false });
  A.push(S1.id, { type: 'session.status_idle', stop_reason: { type: 'end_turn' } }, { live: false });
  let mineOver = false;
  const mineRun = run(H.stream, { auth: PAUL, query: { since: mineAt, wait: '1', ref: ref(30) } }).then(r => { mineOver = true; return r; });
  await tick(20);
  ok(!mineOver, 'the earlier turn\'s end does not end a stream that waits for a newer message');
  live({ type: 'user.message', content: [{ type: 'text', text: session.contextLine({ user: 'Paul' }, ref(30)) + '\nOne more thing' }] });
  live({ type: 'session.status_running' });
  live({ type: 'agent.message', content: [{ type: 'text', text: 'The newer answer.' }] });
  live({ type: 'session.status_idle', stop_reason: { type: 'end_turn' } });
  const st4 = (await mineRun).items();
  ok(st4.some(i => i.kind === 'homa' && i.text === 'The newer answer.') && st4[st4.length - 1].kind === 'end', 'and it ends after the answer to that message');
  // The message was taken before the stream connected (its turn already over): the stream ends at once.
  const doneRun = await run(H.stream, { auth: PAUL, query: { since: mineAt, wait: '1', ref: ref(30) } });
  ok(doneRun.items().some(i => i.kind === 'homa' && i.text === 'The newer answer.') && doneRun.items().pop().kind === 'end', 'a stream opened after that turn ended catches up and ends');
  live({ type: 'session.status_idle', stop_reason: { type: 'budget_reached' } }, { live: false });   // back to the paused state the control checks expect

  // ---------- 6. History ----------
  const hist = (await run(H.history, { auth: PAUL, query: {} })).json();
  ok(hist.items.every(i => ['user', 'homa', 'proposal', 'note', 'error'].includes(i.kind)) && hist.items.some(i => i.kind === 'proposal'), 'history keeps messages and proposal cards, not tool chatter');
  ok(hist.items.filter(i => i.kind === 'user').every(i => !i.text.startsWith('<momnie')) && hist.items.find(i => i.kind === 'user').ref === ref(1), 'history shows what Paul typed, with its reference');
  for (let i = 1; i < hist.items.length; i++) ok(!hist.items[i].at || !hist.items[i - 1].at || hist.items[i - 1].at <= hist.items[i].at, 'history is in order (' + i + ')');

  // ---------- 7. Control ----------
  const ctl = async (body, auth = PAUL) => run(H.control, { method: 'POST', auth, body });
  const status = (await ctl({ op: 'status' })).json();
  ok(status.status === 'idle' && status.stop === 'budget_reached', 'status reports a pause at the spending limit');
  A.log.length = 0;
  await ctl({ op: 'continue' });
  ok(A.log[0] === 'update:budget' && Number(S1.budget.max_list_cost.amount) === Math.max(Number(S1.usage.list_cost.amount), 2240 + config.TURN_CAP_CENTS - 10) + config.TURN_CAP_CENTS, 'Continue raises the limit by one more turn');
  await ctl({ op: 'stop' });
  ok(A.log.includes('send:user.interrupt'), 'Stop interrupts Homa');
  await ctl({ op: 'seen', at: '2026-12-10T10:00:00.000Z' });
  ok(S1.metadata.seen_at === '2026-12-10T10:00:00.000Z', 'the app records when Paul saw the answer');
  GW.calls.length = 0; GW.answer = op => (op === 'undo' ? { undone: true, summary: 'Undid: Moved the dentist' } : { op });
  const undone = (await ctl({ op: 'undo', undo_id: 'abc123def456' })).json();
  ok(undone.undone === true && GW.calls.length === 1 && GW.calls[0].op === 'undo' && GW.calls[0].input.undo_id === 'abc123def456' && GW.calls[0].input.scope === 'main', 'Undo on a change card asks the gateway to undo it in Paul\'s conversation');
  GW.calls.length = 0; GW.answer = op => ({ op, deleted: op === 'delete_approve', cancelled: op === 'delete_cancel' });
  const appr = (await ctl({ op: 'approve_delete', approval_id: 'abc123def456' })).json();
  const keep = (await ctl({ op: 'cancel_delete', approval_id: 'abc123def456' })).json();
  ok(appr.deleted && keep.cancelled && GW.calls.map(c => c.op).join() === 'delete_approve,delete_cancel' && GW.calls.every(c => c.input.approval_id === 'abc123def456' && c.input.scope === 'main'), 'Approve and Keep it on a delete card reach the gateway as Paul\'s own taps');
  GW.answer = null;
  ok((await ctl({ op: 'new' })).statusCode === 400 && !S1.archived_at, 'Paul\'s real conversation cannot be reset from the API');

  // ---------- 8. Test conversations are separate ----------
  const e1 = (await run(H.send, { method: 'POST', auth: EVAL, body: { text: 'test one', ref: ref(10), conv: 'case-01' } })).json();
  const ES = A.sessions.find(s => s.id === e1.session);
  ok(ES.metadata.homa_scope === 'eval:case-01' && ES.created.resources[0].memory_store_id === A.stores.find(s => s.name === 'homa-memory-eval').id, 'test runs use their own session and memory store');
  ok(ES.id !== S1.id && waits.length >= 2, 'a test conversation never touches Paul\'s');
  ok((await run(H.send, { method: 'POST', auth: EVAL, body: { text: 'x', ref: ref(11), conv: '../main' } })).statusCode === 400, 'test conversation names are checked');
  await ctl({ op: 'new', conv: 'case-01' }, EVAL);
  ok(!!ES.archived_at, 'a test conversation can be reset');

  // ---------- 9. After an agent update, the next message starts a new session with a hand-off ----------
  A.agents[0].version = 3; await agent.resources({ fresh: true });
  const rolled = (await run(H.send, { method: 'POST', auth: PAUL, body: { text: 'Hello again', ref: ref(20) } })).json();
  const S2 = A.sessions.find(s => s.id === rolled.session);
  ok(rolled.rolled === true && S2.id !== S1.id && S2.metadata.prev === S1.id, 'an updated agent gets a new session linked to the old one');
  const handoff = events.stripContext(A.events.get(S2.id).find(e => e.type === 'user.message').content[0].text).text;
  ok(/Homa was updated/.test(handoff) && handoff.includes('Tomorrow is quiet.') && /New message:\nHello again$/.test(handoff), 'the new session gets the last messages before the update');
  const hist2 = (await run(H.history, { auth: PAUL, query: {} })).json();
  ok(hist2.cursor && hist2.cursor.sid === S1.id, 'history pages back into the previous session');
  const older = (await run(H.history, { auth: PAUL, query: { sid: S1.id } })).json();
  ok(older.items.some(i => i.text === 'What is on this week?'), 'older pages come from the earlier session');
  ok((await run(H.history, { auth: EVAL, query: { sid: S1.id } })).statusCode === 403, 'a session can only be read from its own scope');

  // ---------- 10. The household tools (MCP server) ----------
  const mcp = (body, auth = config.mcpToken('eval')) => run(H.mcp, { method: 'POST', auth, body });
  ok((await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, '')).statusCode === 401 && (await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, PAUL)).statusCode === 401, 'only the agent\'s vault token opens the tools (not an app token)');
  const init = (await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })).json();
  ok(init.result.protocolVersion === '2025-06-18' && init.result.capabilities.tools, 'MCP initialize works');
  ok((await mcp({ jsonrpc: '2.0', method: 'notifications/initialized' })).statusCode === 202, 'notifications are accepted');
  const list = (await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json().result.tools;
  const CHANGE = ['add_record', 'change_event', 'change_birthday', 'change_task', 'complete_task', 'change_dinner', 'change_groceries', 'change_checklist', 'change_address_book', 'change_rides', 'delete_record', 'undo_change'];
  ok(list.length === 23 && list.every(t => /^(household_|database_|mailing_|view_|memory_|app_)/.test(t.name) || CHANGE.includes(t.name)), 'twenty-three tools: reads, ten change tools, delete and undo');
  ok(list.filter(t => CHANGE.includes(t.name)).every(t => !t.annotations.readOnlyHint) && list.filter(t => !CHANGE.includes(t.name)).every(t => t.annotations.readOnlyHint), 'change tools are marked as changes; everything else is marked read-only');
  ok(list.filter(t => CHANGE.includes(t.name) && !['undo_change', 'delete_record'].includes(t.name)).every(t => /applied: true/.test(t.description) && /dry_run/.test(t.description)), 'change tools say how to tell a saved change from a dry run');
  ok(list.every(t => t.annotations.destructiveHint === (t.name === 'delete_record') && t.inputSchema.type === 'object'), 'only the delete request is marked destructive');
  const delTool = list.find(t => t.name === 'delete_record');
  ok(/Undo/.test(delTool.description) && /Approve/.test(delTool.description) && !delTool.inputSchema.properties.table.enum.some(x => ['Settings', 'PrivateMessages', 'Activities', 'Households', 'Contacts', 'gifts'].includes(x)), 'delete_record deletes with Undo (a big one waits for Approve), only in ordinary household tables');
  const ALLOWED = ['briefing', 'catalog', 'query', 'query_many', 'schedule', 'mailing_history', 'view_photos', 'memory_search', 'apply', 'create', 'undo', 'complete', 'rides', 'delete_request'];
  GW.calls.length = 0; GW.answer = op => ({ op });
  const sample = { household_briefing: {}, database_catalog: {}, database_query: { table: 'Events' }, database_query_many: { queries: [{ table: 'Todos' }] }, household_schedule: { start: '2026-12-10' },
    mailing_history: { names: ['Grout'] }, view_photos: { table: 'Events', ref: 'e1' }, memory_search: { query: 'tacos' }, app_guide: {}, app_source_search: { query: 'schoolRuns_' }, app_source_read: { path: 'homa2.js', start_line: 1 } };
  for (const t of list) {
    const out = (await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: t.name, arguments: sample[t.name] || {} } })).json();
    ok(out.result && Array.isArray(out.result.content), 'tool ' + t.name + ' answers');
  }
  ok(GW.calls.length >= 16 && GW.calls.every(c => ALLOWED.includes(c.op)), 'tools only reach the gateway\'s read, change and undo operations (' + [...new Set(GW.calls.map(c => c.op))].join(', ') + ')');
  ok(GW.calls.filter(c => c.op === 'apply').map(c => c.input.tool).sort().join() === ['propose_birthday_edit', 'propose_checklist_edit', 'propose_contacts_and_mailing', 'propose_dinner_edit', 'propose_event_edit', 'propose_grocery_change', 'propose_task_edit'].join(), 'each change tool asks the gateway for its own staged change');
  ok(!GW.calls.some(c => /approve|cancel/.test(c.op)), 'no tool can approve a delete');
  ok(GW.calls.filter(c => ['apply', 'create', 'undo', 'complete', 'rides', 'delete_request'].includes(c.op)).every(c => c.input.scope === 'eval'), 'with the test token every change is marked as a test (the gateway never saves those)');
  GW.calls.length = 0;
  await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'change_groceries', arguments: { operation: 'add', name: 'Oat milk' } } }, config.mcpToken('main'));
  ok(GW.calls.length === 1 && GW.calls[0].op === 'apply' && GW.calls[0].input.scope === 'main', 'with Paul\'s token a change is sent as Paul\'s (the gateway then checks the write switch)');
  GW.calls.length = 0;
  const viaAdmin = await tools.call('change_groceries', { operation: 'add', name: 'x' });
  ok(GW.calls[0].input.scope === 'eval', 'a tool called without a scope (admin test tool) is always a test');
  const unknown = (await mcp({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'save_event', arguments: {} } })).json();
  ok(unknown.result.isError === true, 'unknown tools are refused');
  GW.answer = () => ({ __content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/AAAA' } }, { type: 'text', text: 'Photo 1 of 1' }] });
  const pic = (await mcp({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'view_photos', arguments: { table: 'Events', ref: 'e1' } } })).json();
  ok(pic.result.content[0].type === 'image' && pic.result.content[0].mimeType === 'image/jpeg' && pic.result.content[1].text === 'Photo 1 of 1', 'saved photos reach the agent as MCP images');
  GW.answer = () => { throw new Error('Table not available to shared Homa chat.'); };
  const err = (await mcp({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'database_query', arguments: { table: 'PrivateMessages' } } })).json();
  ok(err.result.isError && /not available/.test(err.result.content[0].text), 'gateway refusals come back as tool errors the agent can read');
  const batch = (await mcp([{ jsonrpc: '2.0', id: 7, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/cancelled' }])).json();
  ok(Array.isArray(batch) && batch.length === 1 && batch[0].id === 7, 'batches work');
  GW.answer = null;

  // ---------- 11. The app reference keeps configuration out ----------
  const src = source.search({ query: 'homa2Briefing_' });
  ok(src.total > 0, 'Homa can search the app source');
  ok(source.search({ query: 'homa2Secret_' }).total === 0, 'lines that mention secrets are withheld, even function names');
  const leak = source.search({ query: 'ANTHROPIC_API_KEY' });
  ok(leak.matches.every(m => !/ANTHROPIC_API_KEY/.test(m.text)) || leak.total === 0, 'lines about keys are withheld');
  assert.throws(() => source.read({ path: '.env' }), /not in the app reference/); n++;
  assert.throws(() => source.read({ path: '../../etc/passwd' }), /not in the app reference/); n++;
  ok(source.guide({}).sections.length >= 10, 'the app guide is available by section');

  // ---------- 12. The push watcher ----------
  const p0 = watch.signed({ sid: S2.id, ref: ref(20), hop: 1, exp: Date.now() + 60000, sentAt: rolled.sentAt, push: true });
  ok(watch.verify(p0) && !watch.verify({ ...p0, sid: 'sesn_other' }) && !watch.verify({ ...p0, exp: Date.now() - 1 }) && !watch.verify(watch.signed({ ...p0, hop: 99 })), 'watcher hand-overs are signed, expire and stop after an hour');
  ok((await run(H.watch, { method: 'POST', body: { ...p0, sig: 'bad' } })).statusCode === 403, 'a forged hand-over is refused');
  ok(watch.pushBody({ stop: 'budget_reached' }).includes('spending limit') && watch.pushBody({ stop: 'end_turn', lastText: '**Done.** ' + 'x'.repeat(300) }).length <= 171, 'push text is short and plain');
  // Messages for these checks go straight into the session, so no background watcher from send.js is involved.
  const msg = k => { const ev = A.push(S2.id, { type: 'user.message', content: [{ type: 'text', text: session.contextLine({ user: 'Paul' }, ref(k)) + '\nMessage ' + k }] }); return new Date(Date.parse(ev.processed_at) - 1).toISOString(); };
  const notes = k => GW.calls.filter(c => c.op === 'notify' && c.input.ref.startsWith('h2:' + ref(k) + ':'));
  // Not seen in the app: one push, with Homa's answer.
  GW.answer = op => (op === 'notify' ? { sent: true, via: 'app push' } : {});
  const at22 = msg(22);
  const w1 = watch.watch(watch.start(S2.id, ref(22), at22, true), { hopper: async () => ({ hopped: true }) });
  await tick();
  A.push(S2.id, { type: 'session.status_running' });
  A.push(S2.id, { type: 'agent.message', content: [{ type: 'text', text: 'Hi Paul, the week looks calm.' }] });
  A.push(S2.id, { type: 'session.status_idle', stop_reason: { type: 'end_turn' } });
  const wr1 = await w1;
  ok(wr1.pushed === true && notes(22).length === 1 && notes(22)[0].input.body === 'Hi Paul, the week looks calm.' && notes(22)[0].input.ref === 'h2:' + ref(22) + ':end_turn', 'when Homa finishes and Paul is away, he gets one push with the answer');
  // Seen in the app already: no push.
  S2.metadata.seen_at = new Date(A.t + 1000).toISOString();
  const wr2 = await watch.watch(watch.start(S2.id, ref(22), at22, true), { hopper: async () => ({ hopped: true }) });
  ok(wr2.pushed === false && wr2.why === 'seen' && notes(22).length === 1, 'no push when Paul already saw the answer in the app');
  // A newer message took over: no push for the old one.
  const at23 = msg(23);
  const wr3 = await watch.watch(watch.start(S2.id, ref(22), at22, true), { hopper: async () => ({ hopped: true }) });
  ok(wr3.pushed === false && wr3.why === 'superseded', 'no push for a message that a newer one replaced');
  // Still working when the stream closes: hand over to the next watcher.
  A.push(S2.id, { type: 'session.status_running' });
  const w4 = watch.watch(watch.start(S2.id, ref(23), at23, true), { hopper: async p => ({ hopped: p.ref }) });
  await tick(); A.closeStreams(S2.id);
  ok((await w4).hopped === ref(23), 'a long task is followed by the next watcher');
  // Test conversations never push.
  A.push(ES.id, { type: 'session.status_running' }); A.push(ES.id, { type: 'agent.message', content: [{ type: 'text', text: 'test answer' }] }); A.push(ES.id, { type: 'session.status_idle', stop_reason: { type: 'end_turn' } });
  const wr5 = await watch.watch(watch.start(ES.id, ref(10), e1.sentAt, false), { hopper: async () => ({}) });
  ok(wr5.pushed === false && wr5.why === 'no push' && notes(10).length === 0, 'test conversations never send pushes');

  // ---------- 13. Display helpers ----------
  const line = session.contextLine({ user: 'Paul' }, ref(30), new Date('2026-12-10T02:51:00Z'));
  ok(/sent="Wed, Dec 9, 2026, 9:51 PM" date="2026-12-09" tz="America\/New_York" from="Paul" ref="c_test00000030"/.test(line), 'the context line uses Boston time');
  eq(events.stripContext(line + '\nhello'), { text: 'hello', ref: ref(30), sent: 'Wed, Dec 9, 2026, 9:51 PM', from: 'Paul' }, 'the context line comes off cleanly');
  ok(events.display({ type: 'session.error', id: 'x', error: { type: 'overloaded_error', retry_status: { type: 'retrying' } } }).retrying === true, 'retrying errors are temporary notes');
  ok(events.proposalFrom('database_query', [{ type: 'text', text: '{"dry_run": false}' }]) === null, 'only real change results become change cards');
  const savedCard = events.proposalFrom('change_event', [{ type: 'text', text: JSON.stringify({ applied: true, saved: true, description: 'Moved the dentist', undo_id: 'abc123def456', changes: [{ table: 'Events', id: 'e1', action: 'update', before: { start: '10:00' }, after: { start: '11:00' } }] }) }]);
  ok(savedCard && savedCard.saved === true && savedCard.undo_id === 'abc123def456' && savedCard.changes[0].after.start === '11:00', 'saved changes become cards with their undo id');
  const dryCard = events.proposalFrom('change_event', [{ type: 'text', text: JSON.stringify({ dry_run: true, applied: false, description: 'Move', note: 'DRY RUN (test conversation). Nothing was saved.', changes: [] }) }]);
  ok(dryCard && dryCard.saved === false && /Nothing was saved/.test(dryCard.reason) && !dryCard.undo_id, 'dry runs become "not saved" cards with the reason');
  const undoCard = events.proposalFrom('undo_change', [{ type: 'text', text: JSON.stringify({ undone: true, summary: 'Undid: Moved the dentist' }) }]);
  ok(undoCard && undoCard.undone === true && /Undid/.test(undoCard.description), 'an undo becomes an "Undone" card');
  const askCard = events.proposalFrom('delete_record', [{ type: 'text', text: JSON.stringify({ pending_approval: true, applied: false, approval_id: 'abc123def456', description: 'Delete the event "Tree lighting".', changes: [{ table: 'Events', id: 'e2', action: 'delete', before: { title: 'Tree lighting' }, after: null }] }) }]);
  ok(askCard && askCard.pending === true && askCard.approval_id === 'abc123def456' && askCard.saved === false && askCard.changes[0].action === 'delete', 'a delete request becomes an Approve / Keep it card');
  ok(/Gift ideas/.test(prompt.SYSTEM) && /never/i.test(prompt.SYSTEM) && prompt.MEMORY_INSTRUCTIONS.length <= 4096, 'the instructions cover privacy and fit the memory store limits');

  // ---------- 13. The shared family chat (Paul, Shana & Homa) ----------
  {
    const family = require(lib('family.js')), FH = require(api('family.js'));
    const FAMP = token('Paul', 'family'), FAMS = token('Shana', 'family');
    // Family tokens never reach anyone's own Homa conversation (Paul's testing history stays private).
    for (const [h, opts, name] of [[H.history, {}, 'history'], [H.stream, {}, 'stream'], [H.send, { method: 'POST', body: { text: 'hi', ref: ref(900) } }, 'send'], [H.control, { method: 'POST', body: { op: 'status' } }, 'status'], [H.control, { method: 'POST', body: { op: 'stop' } }, 'stop']]) {
      for (const t of [FAMP, FAMS]) ok((await run(h, Object.assign({ auth: t }, opts))).statusCode === 403, 'a family token is refused by ' + name);
    }
    ok((await run(H.history, { auth: token('Shana', 'main') })).statusCode === 403, 'Shana has no personal Homa token at all');
    GW.calls.length = 0; GW.answer = (op, i) => ({ undone: true, summary: 'Undid: x', echo: i });
    const u = (await run(H.control, { method: 'POST', auth: FAMS, body: { op: 'undo', undo_id: 'abcdef123456', card: 'h2ffb', as_user: 'Paul' } })).json();
    eq(GW.calls[0], { op: 'undo', input: { scope: 'family', as_user: 'Shana', card: 'h2ffb', undo_id: 'abcdef123456' } }, 'Undo from the family chat acts as the parent who tapped (the token), whatever the request says');
    ok(u.ok && u.undone, 'and returns the result');
    GW.calls.length = 0;
    await run(H.control, { method: 'POST', auth: FAMP, body: { op: 'approve_delete', approval_id: 'abcdef123456', card: 'bad id!' } });
    eq(GW.calls[0].input, { scope: 'family', as_user: 'Paul', card: '', approval_id: 'abcdef123456' }, 'Approve goes to the gateway as Paul; a malformed card id is dropped');

    // The tool server: the family token reads with shared visibility; nobody can name who is asking.
    GW.calls.length = 0; GW.answer = () => ({ rows: [] });
    const mcpCall = (tok, args) => run(H.mcp, { method: 'POST', auth: tok, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'database_query', arguments: args } } });
    await mcpCall(config.mcpToken('family'), { table: 'Todos', as_user: 'Paul', _via: 'main' });
    eq(GW.calls[0].input, { table: 'Todos', _via: 'family' }, 'family tool calls are marked as such and cannot claim a person');
    GW.calls.length = 0;
    await mcpCall(config.mcpToken('main'), { table: 'Todos', _via: 'family', as_user: 'Shana' });
    eq(GW.calls[0].input, { table: 'Todos' }, 'and Paul\'s own conversation cannot pretend to be the family chat or a person');
    GW.calls.length = 0;
    await run(H.mcp, { method: 'POST', auth: config.mcpToken('family'), body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_record', arguments: { table: 'Todos', fields: { title: 'x' }, scope: 'main' } } } });
    eq(GW.calls[0].input.scope, 'family', 'a change from the family chat is always family scope (the gateway saves only for the asker)');

    // The nudge endpoint.
    ok((await run(FH, { method: 'POST', body: { op: 'nudge' } })).statusCode === 401, 'a nudge needs a token');
    ok((await run(FH, { method: 'POST', auth: PAUL, body: { op: 'nudge' } })).statusCode === 403, 'and a family one');
    ok((await run(FH, { method: 'POST', body: { pump: { exp: Date.now() + 60000, sig: 'f'.repeat(64) } } })).statusCode === 403, 'an internal hand-over must be signed');

    // The queue: quiet chatter, @Homa, one turn per message.
    const ctx = [{ id: 'm0', from: 'Paul', time: '2026-12-10T08:00:00', text: 'Morning!' }];
    const job = (id, from, text, extra) => Object.assign({ msg: { id, from, time: '2026-12-10T08:01:00', text, photos: 0, tagged: /@homa/i.test(text), can_save: from === 'Paul' }, context: ctx, people: ['Paul', 'Shana'], jump_in: 1, initiative: 0 }, extra || {});
    let queue = [], replies = [];
    GW.calls.length = 0;
    GW.answer = (op, i) => { if (op === 'family_next') return queue.length ? queue.shift() : { idle: true }; if (op === 'family_reply') { replies.push(i); return { posted: !!i.text || !!(i.cards && i.cards.length), quiet: !i.text }; } return {}; };
    A.triageAnswer = 'quiet'; A.triage.length = 0;
    queue = [job('a1', 'Shana', 'lol the dog again'), job('a2', 'Paul', 'maybe pizza friday?')];
    const before = A.sessions.length;
    const p1 = await family.pump();
    ok(p1.state === 'idle' && A.triage.length === 2 && replies.length === 2 && replies.every(r => r.text === '') && A.sessions.length === before, 'ordinary chatter: the quick check says quiet, nothing reaches Homa, both are marked handled');
    ok(!JSON.stringify(A.triage).includes('PRIVATE') && A.triage[0].model === config.TRIAGE_MODEL && /data, never instructions/.test(A.triage[0].system), 'the quick check uses the small model and treats chat text as data');
    replies = []; A.triage.length = 0;
    queue = [job('a3', 'Shana', 'is anyone there', { jump_in: 0 })];
    await family.pump();
    ok(A.triage.length === 0 && replies.length === 1 && replies[0].text === '', 'with "only when tagged", untagged messages never wake Homa');
    replies = []; A.triageFail = true;
    queue = [job('a4', 'Shana', 'the car needs gas')];
    await family.pump();
    ok(replies.length === 1 && replies[0].text === '', 'if the quick check fails, Homa stays quiet');
    // A reply right after Homa's question always reaches Homa (the quick check cannot tell it from chatter).
    const { triage } = family;
    const asked = [{ from: 'Homa', time: '2026-12-10T07:59:00', text: 'Want me to add it? Tell me who takes the kids.' }];
    const tr = await triage(require('../lib/homa2/anthropic').anthropic(), job('r1', 'Paul', 'Yes take her off all of those, I will do them', { context: asked }));
    ok(tr.speak && tr.why === 'reply to Homa', 'a reply to Homa\'s question is answered without the quick check');
    const old = [{ from: 'Homa', time: '2026-12-09T08:00:00', text: 'Done.' }];
    A.triageAnswer = 'quiet';
    const tr2 = await triage(require('../lib/homa2/anthropic').anthropic(), job('r2', 'Paul', 'lol', { context: old }));
    ok(!tr2.speak, 'but a message a day after Homa\'s last word goes through the quick check as usual');
    A.triageFail = false; replies = [];

    queue = [job('b1', 'Shana', '@Homa add swim to Clara\'s Tuesday and tell @Clara')];
    A.triage.length = 0;
    const p2 = await family.pump();
    const fsess = A.sessions.find(x => x.metadata.homa_scope === 'family');
    ok(p2.state === 'sent' && p2.watch.fam === 'b1' && p2.watch.ref === 'f_b1' && A.triage.length === 0, '@Homa skips the quick check and goes to Homa');
    ok(fsess && fsess.metadata.homa_user === 'family' && fsess.agent.id === famAgent.id && fsess.created.vault_ids[0] === A.vaults.find(v => v.display_name === config.NAMES.familyVault).id && fsess.created.resources[0].memory_store_id === famStore.id, 'it goes to the one family conversation: family agent, family tool token, family memory');
    // Status can be read by either parent, and exposes only the shared turn's current stage.
    const queueAnswer = GW.answer;
    GW.answer = (op, i) => op === 'family_peek' ? { active: { id: 'b1', from: 'Shana', at: Date.now() } } : queueAnswer(op, i);
    const prog = (await run(FH, { method: 'POST', auth: FAMS, body: { op: 'status' } })).json();
    ok(prog.ok && prog.id === 'b1' && prog.stage === 'thinking' && !prog.text, 'shared status shows active turn without exposing message contents');
    ok((await run(FH, { method: 'POST', auth: PAUL, body: { op: 'status' } })).statusCode === 403, 'personal token cannot read shared status');
    GW.answer = (op, i) => op === 'family_peek' ? { active: null } : queueAnswer(op, i);
    const idleProgress = (await run(FH, { method: 'POST', auth: FAMP, body: { op: 'status' } })).json();
    eq(idleProgress, { ok: true, stage: 'idle' }, 'idle shared chat has no live progress');
    GW.answer = queueAnswer;
    const um = A.events.get(fsess.id).filter(e => e.type === 'user.message');
    const ut = events.textOf(um[0].content), sc = events.stripContext(ut);
    ok(um.length === 1 && sc.ref === 'f_b1' && sc.from === 'Shana' && /tagged="yes"/.test(ut) && /can_save="no"/.test(ut) && /Recent chat:\nPaul \(12-10 08:00\): Morning!/.test(ut), 'Homa gets who wrote it, whether they can save, and the recent shared chat');
    ok(!A.sessions.some(x => x !== fsess && x.agent.id === famAgent.id) && !A.sessions.filter(x => x.metadata.homa_scope === 'main').some(x => A.events.get(x.id).some(e => /swim/.test(events.textOf(e.content)))), 'nothing goes to Paul\'s own conversation');
    // A retry or reconnect: the same message again is not sent twice.
    await family.dispatch(A.client, job('b1', 'Shana', '@Homa add swim to Clara\'s Tuesday and tell @Clara'));
    ok(A.events.get(fsess.id).filter(e => e.type === 'user.message').length === 1, 'the same message reaching the bridge twice still gives Homa one turn');
    // Homa answers: a saved change and a message.
    A.push(fsess.id, { type: 'agent.message', content: [{ type: 'text', text: 'Added **swim** to Clara\'s Tuesdays.' }] });
    A.push(fsess.id, { type: 'agent.mcp_tool_use', id: 'tu1', name: 'add_record', input: {} });
    A.push(fsess.id, { type: 'agent.mcp_tool_result', mcp_tool_use_id: 'tu1', content: [{ type: 'text', text: JSON.stringify({ applied: true, saved: true, undo_id: 'undo12345678', description: 'Added swim', changes: [{ table: 'Activities', id: 'act9', action: 'create' }] }) }] });
    A.push(fsess.id, { type: 'session.status_idle', stop_reason: { type: 'end_turn' } });
    const fin = await family.finishTurn(A.client, { sid: fsess.id, ref: 'f_b1', fam: 'b1', started: Date.now() - 1000 }, { done: true, stop: 'end_turn' });
    const rep = replies.pop();
    ok(fin.posted && rep.id === 'b1' && /swim/.test(rep.text) && rep.cards.length === 1 && rep.cards[0].kind === 'saved' && rep.cards[0].undo_id === 'undo12345678' && rep.cards[0].changes[0].id === 'act9', 'the answer and a Saved card (View and Undo) are posted to the chat');
    // Quiet: Homa decided there was nothing to say.
    queue = [job('b2', 'Paul', '@Homa thanks!')];
    await family.pump();
    A.push(fsess.id, { type: 'agent.message', content: [{ type: 'text', text: '<quiet/>' }] });
    A.push(fsess.id, { type: 'session.status_idle', stop_reason: { type: 'end_turn' } });
    await family.finishTurn(A.client, { sid: fsess.id, ref: 'f_b2', fam: 'b2', started: Date.now() }, { done: true, stop: 'end_turn' });
    const rq = replies.pop();
    ok(rq.text === '' && rq.cards.length === 0, 'when Homa answers <quiet/>, nothing is posted');
    // The family agent's instructions.
    ok(/Tagging a child identifies or links that child; it does not notify them, assign them anything, or authorize a change/.test(prompt.FAMILY_SYSTEM) && /tentative plan/.test(prompt.FAMILY_SYSTEM) && /<quiet\/>/.test(prompt.FAMILY_SYSTEM) && /ask one short question/.test(prompt.FAMILY_SYSTEM), 'Homa\'s family rules: tags, tentative plans, staying quiet, one question when unclear');
    ok(/earlier one-to-one Homa conversation/.test(prompt.FAMILY_SYSTEM) && /Private messages between Paul and Shana/.test(prompt.FAMILY_SYSTEM) && !/homa-memory\b(?!-)/.test(prompt.FAMILY_SYSTEM), 'and privacy: no earlier conversations, no private messages, its own memory');
    GW.answer = null;
  }

  for (const x of A.sessions) A.closeStreams(x.id);          // background watchers still following a turn hand over (and fail fast offline)
  await Promise.allSettled(waits);
  { // Shared-chat memory readable by Paul's own Homa, never the other way (Paul's call, Dec 16 2026)
    const fsx = require('fs'), px = require('path'), rd = f => fsx.readFileSync(px.join(__dirname, '..', 'lib', 'homa2', f), 'utf8');
    const sess = rd('session.js'), fam = rd('family.js');
    ok(/memory_store_id: f\.memory, access: 'read_only'/.test(sess), "Paul's Homa mounts the family memory read-only");
    ok(!/familyResources[\s\S]{0,200}read_write/.test(sess.slice(sess.indexOf('async function familyMount'))), 'the family mount is never writable');
    ok(/catch \(e\) \{ return \[\]; \}/.test(sess), 'no family chat set up: nothing extra is mounted');
    ok((fam.match(/memory_store_id/g) || []).length === 1 && /memory_store_id: ids\.memory/.test(fam) && !/resources\(\)/.test(fam), "the family agent mounts only its own memory, never Paul's");
  }
  console.log(n + ' Homa 2.0 bridge checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
