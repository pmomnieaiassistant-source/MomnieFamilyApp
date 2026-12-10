'use strict';
// The Managed Agents resources Homa 2.0 runs on: a cloud environment, two memory stores (Paul's and the test one),
// two vaults holding the household tools' bearer tokens (Paul's, and a test one that can never save), and the agent itself. Everything is found by name, so setup
// can run again safely; the agent is only updated when its configuration changed.
const { anthropic } = require('./anthropic');
const { NAMES, MODEL, MCP_URL, TIME_ZONE, mcpToken, sha256Hex } = require('./config');
const { SYSTEM, MEMORY_SEED_README, FAMILY_SYSTEM, FAMILY_MEMORY_SEED_README } = require('./prompt');
const { gateway } = require('./gateway');

const ids = {};            // cached per function instance
let idsAt = 0;
const IDS_TTL_MS = 10 * 60 * 1000;

async function first(page, test) { for await (const x of page) if (test(x)) return x; return null; }

function agentTools() {
  const allow = { type: 'always_allow' };
  return [
    {
      type: 'agent_toolset_20260401',
      // Memory files (read, write, edit, glob, grep) and the web. No shell: Homa has no reason to run programs.
      default_config: { enabled: true, permission_policy: allow },
      configs: [
        { name: 'bash', enabled: false },
        { name: 'web_search', enabled: true, permission_policy: allow,
          user_location: { type: 'approximate', city: 'Boston', region: 'Massachusetts', country: 'US', timezone: TIME_ZONE } },
        { name: 'web_fetch', enabled: true, permission_policy: allow, max_content_tokens: 30000 },
      ],
    },
    // The household tools. MCP toolsets default to asking first, which would stall every turn. Saving is decided by the server
    // (Settings app|homa2.write, Paul's conversation only), not by an approval prompt nobody would see.
    { type: 'mcp_toolset', mcp_server_name: 'momnie', default_config: { enabled: true, permission_policy: allow } },
  ];
}

function agentConfig(kind) {
  const family = kind === 'family';
  const cfg = {
    name: family ? NAMES.familyAgent : NAMES.agent,
    description: family ? 'Homa in the shared Paul, Shana & Homa family chat.' : 'Homa, the Momnie household assistant (Homa 2.0).',
    model: { id: MODEL.id, effort: MODEL.effort },
    system: family ? FAMILY_SYSTEM : SYSTEM,
    tools: agentTools(),
    mcp_servers: [{ type: 'url', name: 'momnie', url: MCP_URL }],
  };
  return { cfg, hash: sha256Hex(JSON.stringify(cfg)).slice(0, 32) };
}

async function findEnvironment(c) { return first(c.beta.environments.list(), e => e.name === NAMES.environment && !e.archived_at); }
async function findStore(c, name) { return first(c.beta.memoryStores.list(), s => s.name === name && !s.archived_at); }
async function findVault(c, name = NAMES.vault) { return first(c.beta.vaults.list(), v => v.display_name === name && !v.archived_at); }
async function findAgent(c, name = NAMES.agent) { return first(c.beta.agents.list(), a => a.name === name && !a.archived_at); }

/** Ids for sessions. Throws a clear error when setup has not been run. */
async function resources({ fresh = false } = {}) {
  if (!fresh && ids.agent && Date.now() - idsAt < IDS_TTL_MS) return ids;
  const c = anthropic();
  const [env, mem, evalMem, vault, evalVault, agent] = await Promise.all([findEnvironment(c), findStore(c, NAMES.memory), findStore(c, NAMES.evalMemory), findVault(c), findVault(c, NAMES.evalVault), findAgent(c)]);
  if (!env || !mem || !evalMem || !vault || !evalVault || !agent) {
    const e = new Error('Homa 2.0 has not been set up yet (run setup).'); e.code = 'not_setup'; e.status = 503; throw e;
  }
  Object.assign(ids, { environment: env.id, memory: mem.id, evalMemory: evalMem.id, vault: vault.id, evalVault: evalVault.id, agent: agent.id, agentVersion: agent.version, agentHash: (agent.metadata || {}).cfg || '' });
  idsAt = Date.now();
  return ids;
}

/** Ids for the shared family chat: its own agent, memory and tool token. Throws when its setup has not been run. */
const famIds = {};
let famAt = 0;
async function familyResources({ fresh = false } = {}) {
  if (!fresh && famIds.agent && Date.now() - famAt < IDS_TTL_MS) return famIds;
  const c = anthropic();
  const [env, mem, vault, agent] = await Promise.all([findEnvironment(c), findStore(c, NAMES.familyMemory), findVault(c, NAMES.familyVault), findAgent(c, NAMES.familyAgent)]);
  if (!env || !mem || !vault || !agent) { const e = new Error('The family chat has not been set up yet (run setup).'); e.code = 'not_setup'; e.status = 503; throw e; }
  Object.assign(famIds, { environment: env.id, memory: mem.id, vault: vault.id, agent: agent.id, agentVersion: agent.version, agentHash: (agent.metadata || {}).cfg || '' });
  famAt = Date.now();
  return famIds;
}

/** Creates or updates everything. Safe to run again. Returns what it did. */
async function setup() {
  const c = anthropic(), done = [];

  let env = await findEnvironment(c);
  if (!env) {
    // Unrestricted networking: web search and fetch are limited by an environment's allowed hosts, and Homa's research
    // needs the open web. The sandbox itself has no shell, so nothing in it can use the network.
    env = await c.beta.environments.create({ name: NAMES.environment, description: 'Homa 2.0 for the Momnie family app', config: { type: 'cloud', networking: { type: 'unrestricted' } } });
    done.push('created environment');
  }

  const stores = {};
  for (const [key, name, desc] of [['memory', NAMES.memory, 'Homa\'s long-term memory for the Momnie household.'], ['evalMemory', NAMES.evalMemory, 'Homa\'s memory for test conversations (kept apart from the real one).']]) {
    let s = await findStore(c, name);
    if (!s) { s = await c.beta.memoryStores.create({ name, description: desc, metadata: { app: 'momnie', homa: '2' } }); done.push('created memory store ' + name); }
    stores[key] = s;
    done.push(...await seedStore(c, s.id));
  }

  const vaults = {};
  for (const [key, name, scope] of [['vault', NAMES.vault, 'main'], ['evalVault', NAMES.evalVault, 'eval'], ['familyVault', NAMES.familyVault, 'family']]) {
    let vault = await findVault(c, name);
    if (!vault) { vault = await c.beta.vaults.create({ display_name: name, metadata: { app: 'momnie' } }); done.push('created vault ' + name); }
    const cred = await first(c.beta.vaults.credentials.list(vault.id), x => x.auth && x.auth.mcp_server_url === MCP_URL && !x.archived_at);
    if (!cred) {
      await c.beta.vaults.credentials.create(vault.id, { display_name: 'Momnie household tools', auth: { type: 'static_bearer', mcp_server_url: MCP_URL, token: mcpToken(scope) } });
      done.push('created tool credential (' + scope + ')');
    } else {
      // The token is derived from the Anthropic key, so it changes when the key is replaced. Values are write-only; always refresh.
      await c.beta.vaults.credentials.update(cred.id, { vault_id: vault.id, auth: { type: 'static_bearer', token: mcpToken(scope) } });
      done.push('refreshed tool credential (' + scope + ')');
    }
    vaults[key] = vault;
  }

  const { cfg, hash } = agentConfig();
  let agent = await findAgent(c);
  if (!agent) {
    agent = await c.beta.agents.create({ ...cfg, metadata: { app: 'momnie', cfg: hash } });
    done.push('created agent v' + agent.version);
  } else if ((agent.metadata || {}).cfg !== hash) {
    agent = await c.beta.agents.update(agent.id, { ...cfg, metadata: { app: 'momnie', cfg: hash }, version: agent.version });
    done.push('updated agent to v' + agent.version);
  } else done.push('agent unchanged (v' + agent.version + ')');

  // The shared family chat: a fresh memory store (README only, nothing imported) and its own agent.
  let fmem = await findStore(c, NAMES.familyMemory);
  if (!fmem) { fmem = await c.beta.memoryStores.create({ name: NAMES.familyMemory, description: 'Homa\'s memory for the shared Paul, Shana & Homa chat.', metadata: { app: 'momnie', homa: '2', family: '1' } }); done.push('created memory store ' + NAMES.familyMemory); }
  { const have = new Set(); for await (const m of c.beta.memoryStores.memories.list(fmem.id)) have.add(m.path);
    if (!have.has('/README.md')) { await c.beta.memoryStores.memories.create(fmem.id, { path: '/README.md', content: FAMILY_MEMORY_SEED_README }); done.push('seeded family README.md'); } }
  const fam = agentConfig('family');
  let fagent = await findAgent(c, NAMES.familyAgent);
  if (!fagent) { fagent = await c.beta.agents.create({ ...fam.cfg, metadata: { app: 'momnie', cfg: fam.hash, family: '1' } }); done.push('created family agent v' + fagent.version); }
  else if ((fagent.metadata || {}).cfg !== fam.hash) { fagent = await c.beta.agents.update(fagent.id, { ...fam.cfg, metadata: { app: 'momnie', cfg: fam.hash, family: '1' }, version: fagent.version }); done.push('updated family agent to v' + fagent.version); }
  else done.push('family agent unchanged (v' + fagent.version + ')');
  Object.assign(famIds, { environment: env.id, memory: fmem.id, vault: vaults.familyVault.id, agent: fagent.id, agentVersion: fagent.version, agentHash: fam.hash }); famAt = Date.now();

  Object.assign(ids, { environment: env.id, memory: stores.memory.id, evalMemory: stores.evalMemory.id, vault: vaults.vault.id, evalVault: vaults.evalVault.id, agent: agent.id, agentVersion: agent.version, agentHash: hash });
  idsAt = Date.now();
  return { done, ids: { ...ids } };
}

/** First-time memory files: the README and what the earlier Homa knew. Never overwrites a file Homa already has. */
async function seedStore(c, storeId) {
  const out = [];
  const have = new Set();
  for await (const m of c.beta.memoryStores.memories.list(storeId)) have.add(m.path);
  if (!have.has('/README.md')) { await c.beta.memoryStores.memories.create(storeId, { path: '/README.md', content: MEMORY_SEED_README }); out.push('seeded README.md'); }
  if (!have.has('/earlier-homa.md')) {
    const { result } = await gateway('memory_export', {});
    await c.beta.memoryStores.memories.create(storeId, { path: '/earlier-homa.md', content: earlierHoma(result) });
    out.push('seeded earlier-homa.md (' + ((result.memories || []).length) + ' notes, ' + ((result.rules || []).length) + ' rules)');
  }
  return out;
}

function earlierHoma(x) {
  const lines = ['# What the earlier Homa knew', '', 'Imported ' + String(x.exported || '').slice(0, 16) + ' from the earlier version of Homa. Background only: check the app\'s records before relying on any of it, and prefer anything Paul says now.', ''];
  const mem = (x.memories || []).filter(m => m && m.text);
  if (mem.length) {
    lines.push('## Remembered', '');
    for (const m of mem) lines.push('- ' + [m.updated ? String(m.updated).slice(0, 10) : '', m.kind, m.area, m.subject].filter(Boolean).join(' · ') + ': ' + oneLine(m.text));
    lines.push('');
  }
  const rules = (x.rules || []).filter(r => r && r.text);
  if (rules.length) {
    lines.push('## Household rules and preferences people taught it', '');
    for (const r of rules) lines.push('- ' + (r.area ? r.area + ': ' : '') + oneLine(r.text));
    lines.push('');
  }
  let text = lines.join('\n');
  if (Buffer.byteLength(text, 'utf8') > 95000) text = text.slice(0, 90000) + '\n\n(Trimmed: older notes are still in the earlier Homa\'s memory, which memory_search can read.)\n';
  return text;
}
function oneLine(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 600); }

module.exports = { setup, resources, familyResources, agentConfig, agentTools, earlierHoma };
