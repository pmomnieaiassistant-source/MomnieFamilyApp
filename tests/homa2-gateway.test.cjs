// Homa 2.0 gateway (apps-script/HomaGateway.gs), run against the real Apps Script code with a fake spreadsheet that
// records every write. Proves the read-only testing rule is enforced by the server: reads and dry runs change nothing,
// write helpers refuse while the guard is on, requests must be signed, and private data stays out.
// Run: node tests/homa2-gateway.test.cjs   (no credentials, no network)
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const ROOT = path.join(__dirname, '..');
const KEY = 'test-anthropic-key-0001';
process.env.ANTHROPIC_API_KEY = KEY;
delete process.env.HOMA_BRIDGE_SECRET; delete process.env.HOMA2_DISABLED;

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

// ---------- fake Google services, evaluated inside the script's own realm ----------
const FAKES = String.raw`
var __writes = [], __fetches = [], __cache = {}, __props = {}, __sheets = {}, __pushes = [];
function __w(kind, tab) { __writes.push(kind + ':' + tab); }
function FakeRange(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr || 1; this.nc = nc || 1; }
FakeRange.prototype = {
  getValues: function () { var out = []; for (var i = 0; i < this.nr; i++) { var row = this.sh.v[this.r - 1 + i] || [], o = []; for (var j = 0; j < this.nc; j++) o.push(row[this.c - 1 + j] === undefined ? '' : row[this.c - 1 + j]); out.push(o); } return out; },
  getDisplayValues: function () { return this.getValues().map(function (r) { return r.map(String); }); },
  getValue: function () { return this.getValues()[0][0]; },
  setValues: function (v) { __w('setValues', this.sh.n); for (var i = 0; i < v.length; i++) { var row = this.sh.v[this.r - 1 + i] || (this.sh.v[this.r - 1 + i] = []); for (var j = 0; j < v[i].length; j++) row[this.c - 1 + j] = v[i][j]; } return this; },
  setValue: function (x) { return this.setValues([[x]]); },
  setNumberFormat: function () { __w('setNumberFormat', this.sh.n); return this; },
  setNumberFormats: function () { __w('setNumberFormats', this.sh.n); return this; },
  clearContent: function () { __w('clearContent', this.sh.n); return this; },
  getNumRows: function () { return this.nr; }, getNumColumns: function () { return this.nc; }, getRow: function () { return this.r; }, getColumn: function () { return this.c; }
};
function FakeSheet(name, rows) { this.n = name; this.v = rows; }
FakeSheet.prototype = {
  getName: function () { return this.n; },
  getLastRow: function () { return this.v.length; },
  getLastColumn: function () { return this.v.reduce(function (m, r) { return Math.max(m, r.length); }, 0); },
  getMaxColumns: function () { return Math.max(26, this.getLastColumn()); },
  getMaxRows: function () { return Math.max(1000, this.v.length); },
  getDataRange: function () { return new FakeRange(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); },
  getRange: function (r, c, nr, nc) { if (typeof r !== 'number') throw Error('A1 ranges are not faked'); return new FakeRange(this, r, c, nr, nc); },
  insertColumnsAfter: function () { __w('insertColumnsAfter', this.n); }, setFrozenRows: function () { __w('setFrozenRows', this.n); }, getFrozenRows: function () { return 1; },
  deleteRow: function (r) { __w('deleteRow', this.n); this.v.splice(r - 1, 1); }, deleteRows: function (r, k) { __w('deleteRows', this.n); this.v.splice(r - 1, k); },
  appendRow: function (row) { __w('appendRow', this.n); this.v.push(row.slice()); }, clear: function () { __w('clear', this.n); }, clearContents: function () { __w('clearContents', this.n); },
  sort: function () { __w('sort', this.n); }, getSheetId: function () { return 1; }
};
var __ss = {
  getSheetByName: function (n) { return __sheets[n] || null; },
  getSheets: function () { return Object.keys(__sheets).map(function (k) { return __sheets[k]; }); },
  insertSheet: function (n) { __w('insertSheet', n); return __sheets[n] = new FakeSheet(n, []); },
  getId: function () { return 'fake-sheet'; }, getName: function () { return 'Momnie'; }, getSpreadsheetTimeZone: function () { return 'America/New_York'; }
};
var SpreadsheetApp = { getActiveSpreadsheet: function () { return __ss; }, openById: function () { return __ss; }, flush: function () {} };
var __cacheApi = { get: function (k) { return Object.prototype.hasOwnProperty.call(__cache, k) ? __cache[k] : null; }, put: function (k, v) { __cache[k] = String(v); },
  remove: function (k) { delete __cache[k]; }, getAll: function (ks) { var o = {}; ks.forEach(function (k) { if (k in __cache) o[k] = __cache[k]; }); return o; },
  putAll: function (o) { Object.keys(o).forEach(function (k) { __cache[k] = String(o[k]); }); }, removeAll: function (ks) { ks.forEach(function (k) { delete __cache[k]; }); } };
var CacheService = { getScriptCache: function () { return __cacheApi; }, getUserCache: function () { return __cacheApi; }, getDocumentCache: function () { return __cacheApi; } };
var __propsApi = { getProperty: function (k) { return Object.prototype.hasOwnProperty.call(__props, k) ? __props[k] : null; }, setProperty: function (k, v) { __w('setProperty', k); __props[k] = String(v); return this; },
  getProperties: function () { return Object.assign({}, __props); }, deleteProperty: function (k) { __w('deleteProperty', k); delete __props[k]; return this; }, getKeys: function () { return Object.keys(__props); } };
var PropertiesService = { getScriptProperties: function () { return __propsApi; }, getUserProperties: function () { return __propsApi; }, getDocumentProperties: function () { return __propsApi; } };
var __lock = { waitLock: function () {}, tryLock: function () { return true; }, releaseLock: function () {}, hasLock: function () { return true; } };
var LockService = { getScriptLock: function () { return __lock; }, getUserLock: function () { return __lock; }, getDocumentLock: function () { return __lock; } };
var Session = { getScriptTimeZone: function () { return 'America/New_York'; }, getActiveUser: function () { return { getEmail: function () { return ''; } }; }, getEffectiveUser: function () { return { getEmail: function () { return ''; } }; } };
var ContentService = { MimeType: { JSON: 'JSON', TEXT: 'TEXT' }, createTextOutput: function (s) { return { s: s, setMimeType: function () { return this; }, getContent: function () { return this.s; } }; } };
var UrlFetchApp = { fetch: function (u) { __fetches.push(String(u)); throw Error('Network is disabled in tests.'); }, fetchAll: function (a) { __fetches.push('fetchAll'); throw Error('Network is disabled in tests.'); } };
var ScriptApp = { getProjectTriggers: function () { return []; }, deleteTrigger: function () { __w('deleteTrigger', ''); },
  newTrigger: function () { __w('newTrigger', ''); var b = { timeBased: function () { return b; }, everyMinutes: function () { return b; }, everyHours: function () { return b; }, after: function () { return b; }, at: function () { return b; }, create: function () { return {}; } }; return b; } };
var MailApp = { sendEmail: function () { __w('sendEmail', ''); } }, GmailApp = {}, HtmlService = {}, Logger = { log: function () {} };
var DriveApp = { getFileById: function () { throw Error('Drive is not faked.'); } };
var CalendarApp = { getCalendarById: function () { return null; }, getDefaultCalendar: function () { return null; } };
var console = { log: function () {}, info: function () {}, warn: function () {}, error: function () {} };
var Utilities = {
  Charset: { UTF_8: 'UTF-8' }, DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5', SHA_1: 'sha1' },
  computeHmacSha256Signature: function (v, k) { return Array.from(__node.hmac(String(k), String(v))); },
  computeDigest: function (alg, v) { return Array.from(__node.digest(alg, v)); },
  base64EncodeWebSafe: function (s) { return __node.b64(s, true); }, base64Encode: function (s) { return __node.b64(s, false); },
  base64Decode: function (s) { return Array.from(__node.unb64(s)); }, base64DecodeWebSafe: function (s) { return Array.from(__node.unb64(s)); },
  getUuid: function () { return __node.uuid(); }, sleep: function () {},
  formatDate: function (d, tz, p) { return __node.fmt(d.getTime(), tz, p); },
  newBlob: function (data, type, name) { return { getDataAsString: function () { return String(data); }, getBytes: function () { return []; }, getContentType: function () { return type; }, getName: function () { return name; } }; }
};
function __seed(tabs) {
  Object.keys(T).forEach(function (t) { var head = cols_(t); __sheets[t] = new FakeSheet(t, [head.slice()]); });
  Object.keys(tabs).forEach(function (t) {
    var head = T[t] ? cols_(t) : Object.keys(tabs[t][0] || { id: '' });
    if (!__sheets[t]) __sheets[t] = new FakeSheet(t, [head.slice()]);
    tabs[t].forEach(function (o) { __sheets[t].v.push(head.map(function (k) { return o[k] === undefined ? '' : String(o[k]); })); });
  });
}
function __snapshot() { var o = {}; Object.keys(__sheets).sort().forEach(function (k) { o[k] = __sheets[k].v; }); return JSON.stringify(o); }
`;

// Node helpers the fakes call (crypto and dates).
function fmt(ms, tz, pattern) {
  const d = new Date(ms), get = o => new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: tz }, o)).format(d);
  const p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
  const tok = { yyyy: p.year, yy: p.year.slice(2), MMMM: get({ month: 'long' }), MMM: get({ month: 'short' }), MM: p.month, M: String(+p.month), dd: p.day, d: String(+p.day), HH: p.hour, H: String(+p.hour),
    hh: String((+p.hour + 11) % 12 + 1).padStart(2, '0'), h: String((+p.hour + 11) % 12 + 1), mm: p.minute, ss: p.second, EEEE: get({ weekday: 'long' }), EEE: get({ weekday: 'short' }), a: +p.hour < 12 ? 'AM' : 'PM' };
  let out = '', i = 0;
  while (i < pattern.length) {
    if (pattern[i] === "'") { const j = pattern.indexOf("'", i + 1); out += pattern.slice(i + 1, j); i = j + 1; continue; }
    const m = /^(yyyy|yy|MMMM|MMM|MM|M|dd|d|HH|H|hh|h|mm|ss|EEEE|EEE|a)/.exec(pattern.slice(i));
    if (!m) { out += pattern[i++]; continue; }
    out += tok[m[1]]; i += m[1].length;
  }
  return out;
}
const bytesOf = v => (Array.isArray(v) ? Buffer.from(v.map(b => b & 255)) : Buffer.from(String(v), 'utf8'));
const signedBytes = buf => Array.from(buf, b => (b > 127 ? b - 256 : b));
const NODE = {
  hmac: (k, v) => signedBytes(crypto.createHmac('sha256', Buffer.from(k, 'utf8')).update(Buffer.from(v, 'utf8')).digest()),
  digest: (alg, v) => signedBytes(crypto.createHash(alg).update(bytesOf(v)).digest()),
  b64: (s, safe) => { const b = bytesOf(s).toString('base64'); return safe ? b.replace(/\+/g, '-').replace(/\//g, '_') : b; },
  unb64: s => signedBytes(Buffer.from(String(s), 'base64')),
  uuid: () => crypto.randomUUID(),
  fmt,
};

const TODAY = fmt(Date.now(), 'America/New_York', 'yyyy-MM-dd');
const day = k => fmt(Date.parse(TODAY + 'T12:00:00Z') + k * 86400000, 'UTC', 'yyyy-MM-dd');

function seedTabs() {
  return {
    People: [{ id: 'Paul', name: 'Paul', kind: 'adult' }, { id: 'Shana', name: 'Shana', kind: 'adult' }, { id: 'Clara', name: 'Clara', kind: 'kid' }, { id: 'Conrad', name: 'Conrad', kind: 'kid' }, { id: 'Charlie', name: 'Charlie', kind: 'kid' }],
    Settings: [{ id: 'app|ai.on', value: '1' }, { id: 'app|ai.use', value: 'Paul, Shana' }, { id: 'app|homa2.on', value: 'Paul' },
      { id: 'Paul|pin', value: 'secret-pin-4821' }, { id: 'Paul|push', value: 'push-token-abc' }, { id: 'app|anthropicKey', value: 'sk-should-never-leak' },
      { id: 'school|sc1|rides', value: JSON.stringify({ Mon: { d: 'Shana', p: 'Shana' }, Tue: { d: 'Shana', p: 'Shana' }, Wed: { d: 'Shana', p: 'Shana' }, Thu: { d: 'Shana', p: 'Shana' }, Fri: { d: 'Shana', p: 'Shana' } }) }],
    Events: [{ id: 'e1', title: 'Dentist', date: day(2), start: '10:00', end: '11:00', category: 'Kids', people: 'Charlie', allDay: '' },
      { id: 'e2', title: 'Tree lighting', date: day(5), allDay: '1', category: 'Family', location: 'Town green' }],
    Todos: [{ id: 't1', type: 'task', title: 'Sign field trip form', due: day(1), status: 'Open', assignee: 'Shana' },
      { id: 't2', type: 'bill', title: 'Pay daycare', amount: '420', due: day(0), status: 'Open' },
      { id: 't3', type: 'bill', title: 'Electric bill', amount: '130', due: day(-2), status: 'Open', repeat: '1 month' },
      { id: 't4', type: 'paycare', title: 'Pay Maria', amount: '', due: day(0), status: 'Open', source: 'pay:cc1' },
      { id: 't5', type: 'task', title: 'Replace furnace filter', due: day(0), status: 'Open', source: 'upkeep:hc1' }],
    Childcare: [{ id: 'cc1', date: day(-1), start: '09:00', end: '12:00', task: 'Babysit' }],
    HouseCards: [{ id: 'hc1', house: 'Home', title: 'Furnace filter', everyMonths: '3', nextDue: day(0) }],
    Links: [{ id: 'lk1', aTable: 'Events', aRef: 'e2', bTable: 'Todos', bRef: 't1' }],
    Photos: [{ id: 'ph1', table: 'Recipes', ref: 'r1', fileId: 'f1', mime: 'image/jpeg' }],
    Activities: [{ id: 'act1', name: 'Swim', kids: 'Clara', days: 'Mon', start: '16:00', end: '17:00', dropoff: 'Paul', pickup: 'Shana' }],
    Schools: [{ id: 'sc1', name: 'Chatham High', short: 'CHS' }],
    Overrides: [],
    Caretakers: [{ id: 'ct1', name: 'Lina' }],
    Recipes: [{ id: 'r1', name: 'Tacos' }, { id: 'r2', name: 'Chili' }],
    Menus: [{ id: 'm1', week: day(0), day: 'Mon', date: day(1), recipeId: 'r1' }],
    Lists: [{ id: 'l1', title: 'Packing', items: JSON.stringify([{ k: 'a1', t: 'Socks', d: 0 }]) }],
    Messages: [{ id: 'msg1', time: day(-1) + 'T08:00:00', from: 'Paul', text: 'Who is driving Clara on Friday?', visibility: '' },
      { id: 'msg2', time: day(-1) + 'T09:00:00', from: 'Shana', text: 'SHANA-ONLY-NOTE', visibility: 'Shana' }],
    PrivateMessages: [{ id: 'pm1', time: day(-1) + 'T10:00:00', from: 'Paul', to: 'Shana', text: 'PRIVATE-MODE-TEXT' }],
    gifts: [{ id: 'g1', recipient: 'Paul', added_by: 'Shana', name: 'SURPRISE-FOR-PAUL' }, { id: 'g2', recipient: 'Clara', added_by: 'Paul', name: 'Bike helmet' },
      { id: 'g3', recipient: 'Paul', added_by: 'Paul', name: 'Paul wish list item' }],
    Households: [{ id: 'h1', style: 'together', together: 'Jim Grout & Colleen Grout', street: 'PO Box 331', city: 'Westminster', state: 'VT', zip: '05158', country: 'United States' }],
    Contacts: [{ id: 'c1', household: 'h1', first: 'Jim', last: 'Grout', role: 'adult' }],
    Mailings: [{ id: 'mail1', title: 'Holiday cards', status: 'active', tags: '' }],
    GroceryList: [{ id: 'gl1', name: 'Milk', status: 'open' }],
    ai_rules: [{ id: 'ar1', text: 'Shared rule: pizza Fridays', audience: '', area: 'dinner', active: '1' }, { id: 'ar2', text: 'PRIVATE-RULE', audience: 'Shana', area: 'gifts', active: '1' }],
    homa_jobs: [{ id: 'job1', status: 'queued', who: 'Paul', text: 'Old queued job that writes things' }],
  };
}

function appsScript(props = {}) {
  const ctx = { __node: NODE };
  vm.createContext(ctx);
  vm.runInContext(FAKES, ctx, { filename: 'fakes.js' });
  const files = fs.readdirSync(path.join(ROOT, 'apps-script')).filter(f => f.endsWith('.gs')).sort();
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', f), 'utf8'), ctx, { filename: f });
  Object.assign(ctx.__props, { ANTHROPIC_API_KEY: KEY }, props);
  ctx.__seed(JSON.parse(JSON.stringify(seedTabs())));
  ctx.pushQueue_ = (who, title, body) => { ctx.__pushes.push({ who, title, body }); return 'app push'; };
  const reset = () => { ctx._cache = {}; ctx._dirty = {}; };
  return { ctx, reset, writes: () => Array.from(ctx.__writes), fetches: () => Array.from(ctx.__fetches), snap: () => ctx.__snapshot() };   // outer-realm arrays for deepEqual
}

// The bridge's own gateway client, with fetch pointed at the script's doPost.
const freshRequire = m => { delete require.cache[require.resolve(m)]; return require(m); };
const { gateway } = freshRequire(path.join(ROOT, 'lib/homa2/gateway.js'));
const { verifyToken } = freshRequire(path.join(ROOT, 'lib/homa2/http.js'));
let S, lastBody = null;
global.fetch = async (url, opts) => {
  lastBody = opts.body;
  S.reset();
  const out = S.ctx.doPost({ postData: { contents: opts.body } }).getContent();
  return { status: 200, text: async () => out };
};
const raw = body => { S.reset(); return JSON.parse(S.ctx.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).getContent()); };
const call = async (op, input) => (await gateway(op, input || {})).result;
const fails = async (op, input, re, m) => { let e = null; try { await call(op, input); } catch (x) { e = x; } ok(e && re.test(e.message), m + ' (got: ' + (e ? e.message : 'no error') + ')'); };

(async () => {
  S = appsScript();
  const startSnap = S.snap();

  // 1. Signed requests only.
  {
    const ping = await call('ping', {});
    ok(ping.user === 'Paul' && ping.on === true && ping.guard === true, 'ping runs as Paul with the write guard on');
    ok(ping.shanaHidden === true, 'Shana\'s Homa access stays off while testing mode is on');
    ok(S.ctx._homa2Guard === false, 'the guard is switched off again after the operation');
    const b = JSON.parse(lastBody);
    eq(raw(lastBody).code, 'replay', 'the same signed request cannot be replayed');
    const tampered = Object.assign({}, b, { nonce: crypto.randomBytes(12).toString('hex'), op: 'catalog' });
    eq(raw(tampered).code, 'signature', 'changing the operation breaks the signature');
    const otherInput = Object.assign({}, b, { nonce: crypto.randomBytes(12).toString('hex'), input: '{"x":1}' });
    eq(raw(otherInput).code, 'signature', 'changing the input breaks the signature');
    const stale = Object.assign({}, b, { ts: Date.now() - 10 * 60000, nonce: crypto.randomBytes(12).toString('hex') });
    eq(raw(stale).code, 'bad_request', 'requests older than five minutes are refused');
    eq(raw({ action: 'homa_gateway', op: 'ping', ts: Date.now(), nonce: crypto.randomBytes(12).toString('hex'), input: '{}', sig: 'f'.repeat(64) }).code, 'signature', 'a made-up signature is refused');
    const other = appsScript({ ANTHROPIC_API_KEY: 'a-different-key' }), keep = S; S = other;
    await fails('ping', {}, /Signature mismatch/, 'a bridge holding a different key is refused');
    S = keep;
    eq(raw({ action: 'homa_gateway', op: 'nope', ts: Date.now(), nonce: 'x', input: '{}', sig: '' }).code, 'bad_request', 'malformed requests are refused before any work');
  }

  // 2. Everything the agent can do reads or dry-runs: no Sheet writes, no outside calls, data unchanged.
  const before = S.writes().length;
  const cat = await call('catalog', {});
  ok(JSON.stringify(cat).includes('Events') && !JSON.stringify(cat).includes('PrivateMessages'), 'the catalog lists household tables and not private messages');
  const ev = await call('query', { table: 'Events', filters: [{ field: 'date', op: 'gte', value: TODAY }] });
  ok(JSON.stringify(ev).includes('Dentist'), 'query finds events');
  const many = await call('query_many', { queries: [{ table: 'Todos' }, { table: 'Recipes', search: 'taco' }] });
  ok(many.results.length === 2 && JSON.stringify(many.results[1]).includes('Tacos'), 'query_many runs several lookups');
  const brief = await call('briefing', { start: TODAY, days: 7 });
  ok(brief.events.some(e => e.id === 'e1') && brief.tasks_due.some(t => t.id === 't2'), 'the briefing gathers events and tasks');
  await call('schedule', { start: TODAY, days: 3 });
  await call('tool_schemas', {});
  const mem = await call('memory_export', {});
  ok(!JSON.stringify(mem).includes('PRIVATE-RULE') && JSON.stringify(mem).includes('pizza Fridays'), 'the memory export carries shared rules and never private ones');
  try { await call('memory_search', { query: 'pizza' }); } catch (e) { /* allowed to find nothing */ }
  try { await call('mailing_history', { names: ['Grout'] }); } catch (e) { /* the fake sheet has no mailing history */ }
  const fp1 = await call('fingerprint', {});

  // Proposals: validated by the app's own staging rules, returned as structured changes, never saved.
  const pe = await call('propose', { tool: 'propose_event_edit', input: { event_id: 'e1', changes: { start: '11:00' } } });
  ok(pe.dry_run === true && pe.applied === false && pe.changes[0].table === 'Events' && pe.changes[0].before.start === '10:00' && pe.changes[0].after.start === '11:00', 'an event change comes back as a dry run with before and after');
  ok(pe.changes[0].after.end === '12:00', 'the end time moves with the start, as in the app');
  const pt = await call('propose', { tool: 'propose_task_completion', input: { task_id: 't1', done: true } });
  ok(pt.dry_run && pt.changes[0].after.status === 'Done', 'completing a task is a dry run');
  await fails('propose', { tool: 'propose_task_completion', input: { task_id: 't2', done: true } }, /complete recurring, linked, payment/, 'bills keep the app\'s own rule (completed in the app)');
  await fails('propose', { tool: 'propose_event_edit', input: { event_id: 'e1', changes: { start: '25:00' } } }, /HH:MM/, 'invalid times are rejected by the app\'s validation');
  await fails('propose', { tool: 'delete_everything', input: {} }, /Unknown proposal type/, 'only the listed proposal types exist');
  const pm = await call('propose', { tool: 'propose_dinner_edit', input: { menu_id: 'm1', changes: { recipeId: 'r2' } } });
  ok(pm.dry_run && pm.changes[0].after.recipeId === 'r2', 'a dinner change is a dry run');
  const pg = await call('propose', { tool: 'propose_grocery_change', input: { operation: 'add', name: 'Eggs' } });
  ok(pg.dry_run && pg.changes[0].action === 'create', 'a grocery addition is a dry run');
  const pc = await call('propose', { tool: 'propose_contacts_and_mailing', input: { user_words: 'Add Ann Lee at 12 Elm St, Newton MA 02458', households: [{ household_id: '', people: [{ first: 'Ann', last: 'Lee' }], address: { street: '12 Elm St', city: 'Newton', state: 'MA', zip: '02458' }, address_source: 'user_text' }] } });
  ok(pc.dry_run && pc.changes.some(c => c.table === 'Households' && c.action === 'create') && pc.changes.some(c => c.table === 'Contacts'), 'an address book addition is a dry run with households and people');
  await fails('propose', { tool: 'propose_contacts_and_mailing', input: { user_words: 'Add Ann Lee', households: [{ household_id: '', people: [{ first: 'Bo', last: 'Ray' }], address: { street: '9 Secret Rd' }, address_source: 'user_text' }] } }, /Address/, 'addresses must come from Paul\'s own words');
  const pl = await call('propose', { tool: 'propose_checklist_edit', input: { list_id: 'l1', operations: [{ kind: 'add', text: 'Hats' }] } });
  ok(pl.dry_run, 'a checklist change is a dry run');
  const pn = await call('propose_new', { table: 'Todos', fields: { title: 'Call the plumber', due: day(3), assignee: 'Paul' } });
  ok(pn.dry_run && pn.changes[0].id === '(new)' && pn.changes[0].after.title === 'Call the plumber', 'a new task is proposed, not created');
  await fails('propose_new', { table: 'Todos', fields: { title: 'Sign field trip form', due: day(1) } }, /already exists/, 'duplicates are caught');
  await fails('propose_new', { table: 'Events', fields: { title: 'Party', date: 'next Friday' } }, /YYYY-MM-DD/, 'dates are checked');
  await fails('propose_new', { table: 'Settings', fields: { id: 'app|homa2.on', value: 'Paul, Shana' } }, /New records can be proposed for/, 'settings cannot be proposed');
  await fails('propose_new', { table: 'Todos', fields: { title: 'x', status: 'Done' } }, /cannot be set/, 'only allowlisted fields can be proposed');
  await fails('propose_new', { table: 'Events', fields: { title: 'Lesson', date: day(4), dropoff: 'Mallory' } }, /dropoff must be one of/, 'drivers must be real people');

  const fp2 = await call('fingerprint', {});
  eq(S.writes().slice(before), [], 'no Sheet writes happened during reads and proposals');
  eq(S.fetches(), [], 'no outside network calls were made');
  ok(S.snap() === startSnap, 'every household tab is byte-for-byte unchanged');
  ok(fp1.combined === fp2.combined && fp1.tables.Events && fp1.tables.Events.rows === 2, 'the fingerprint is stable when nothing changed');

  // 3. The write helpers refuse while the guard is on, whatever calls them.
  S.reset(); S.ctx._homa2Guard = true;
  for (const [what, fn] of [['put_', () => S.ctx.put_('Events', { id: 'e1', start: '09:00' })], ['del_', () => S.ctx.del_('Todos', 't1')], ['new tab', () => S.ctx.sh_('BrandNewTab')]]) {
    let e = null; try { fn(); } catch (x) { e = x; }
    ok(e && /read-only testing|Table not found/.test(e.message), what + ' refuses under the guard');
  }
  S.ctx._homa2Guard = false;
  ok(S.snap() === startSnap && S.writes().length === before, 'refused writes left no trace');
  S.reset(); S.ctx.__sheets.Events.v.push(['e9', 'New row typed in']);
  const fp3 = await call('fingerprint', {});
  ok(fp3.combined !== fp2.combined, 'the fingerprint changes when the data changes');
  S.ctx.__sheets.Events.v.pop();
  const idRow = ['', 'Typed straight into the Sheet'];
  S.ctx.__sheets.Events.v.push(idRow.concat());
  const w0 = S.writes().length;
  await call('query', { table: 'Events' });
  eq(S.writes().slice(w0), [], 'rows without an id get one in memory only (the usual id write is skipped under the guard)');
  S.ctx.__sheets.Events.v.pop();

  // 4. Privacy: private messages, private rules, secrets and surprises stay out.
  await fails('query', { table: 'PrivateMessages' }, /restricted/, 'private-mode messages are not readable');
  const settings = JSON.stringify(await call('query', { table: 'Settings' }));
  ok(!/secret-pin|push-token|sk-should-never-leak|homa2/.test(settings), 'settings expose only the allowlisted rows, never passcodes, tokens or keys');
  const msgs = JSON.stringify(await call('query', { table: 'Messages' }));
  ok(msgs.includes('Who is driving') && !msgs.includes('SHANA-ONLY-NOTE'), 'messages meant for one parent stay out');
  const gifts = JSON.stringify(await call('query', { table: 'gifts' }));
  ok(gifts.includes('Bike helmet') && gifts.includes('Paul wish list item') && !gifts.includes('SURPRISE-FOR-PAUL'), 'gift ideas others added for Paul stay hidden from him, as in the app');
  const rules = JSON.stringify(await call('query', { table: 'ai_rules' }));
  ok(rules.includes('pizza Fridays') && !rules.includes('PRIVATE-RULE'), 'private assistant rules stay out');

  // 5. Push notifications (the only side effect, and not household data): deduplicated by reference.
  const p1 = await call('notify', { title: 'Homa', body: 'Done: the week is planned.', ref: 'h2:c_abc:end_turn' });
  const p2 = await call('notify', { title: 'Homa', body: 'Done: the week is planned.', ref: 'h2:c_abc:end_turn' });
  ok(p1.sent === true && p2.duplicate === true && S.ctx.__pushes.length === 1 && S.ctx.__pushes[0].who === 'Paul', 'a finished turn sends one push to Paul');
  await fails('notify', { title: 'Homa', body: '   ' }, /Nothing to send/, 'empty pushes are refused');

  // 6. Tokens: minted by Apps Script, verified by the bridge (same key, two implementations).
  S.reset();
  const cfg = S.ctx.homa2ClientConfig_('Paul');
  ok(cfg && cfg.on === true && cfg.url === 'https://momnie-family-beta.vercel.app' && cfg.exp > Date.now(), 'Paul gets the bridge address and a token at boot');
  eq(verifyToken(cfg.token), { user: 'Paul', scope: 'main', admin: false }, 'the bridge accepts the Apps Script token');
  ok(S.ctx.homa2ClientConfig_('Shana') === null, 'Shana gets no Homa 2.0 configuration');
  const [h2, payload, sig] = cfg.token.split('.');
  const forged = Buffer.from(JSON.stringify(Object.assign(JSON.parse(Buffer.from(payload, 'base64url').toString()), { a: 1 }))).toString('base64url');
  assert.throws(() => verifyToken([h2, forged, sig].join('.')), /sign in/); n++;
  const shanaTok = S.ctx.homa2Token_('Shana', 'main', false);
  assert.throws(() => verifyToken(shanaTok), e => e.status === 403); n++;
  const expired = S.ctx.homa2Token_('Paul', 'main', false, -1000);
  assert.throws(() => verifyToken(expired), e => e.status === 401 && e.code === 'expired'); n++;

  // 7. The on/off switch is a Settings row; turning it off sends Paul back to the earlier Homa.
  S.reset(); S.ctx.__sheets.Settings.v.forEach(r => { if (r[0] === 'app|homa2.on') r[1] = ''; });
  ok(S.ctx.homa2ClientConfig_('Paul') !== null, 'the switch is cached for a minute');
  delete S.ctx.__cache['homa2|on'];
  ok(S.ctx.homa2ClientConfig_('Paul') === null && S.ctx.homa2LegacyBlocked_({ action: 'ai_answer' }, 'Paul') === true, 'off: no configuration, and the earlier Homa stays retired (4.13)');
  S.ctx.__sheets.Settings.v.forEach(r => { if (r[0] === 'app|homa2.on') r[1] = 'Paul'; });
  delete S.ctx.__cache['homa2|on']; S.reset();

  // 8. The earlier Homa is retired for everyone (4.13).
  const L = (a, src, who) => S.ctx.homa2LegacyBlocked_({ action: a, source: src }, who || 'Paul');
  ok(['ai_answer', 'ai_after', 'homa_enqueue', 'homa_offer', 'ai_convo', 'ai_all'].every(a => L(a) === true), 'the earlier Homa\'s actions are blocked for Paul');
  ok(L('ai_do', 'chat') === true && L('ai_do', 'New to-do') === false, 'only the form helpers that save nothing stay available');
  ok(L('ai_answer', '', 'Shana') === true && L('homa_enqueue', '', 'Kids') === true, 'the earlier Homa is retired for everyone, not only Paul');
  ok(['homa_job_receipt', 'homa_cancel', 'homa_thread_title', 'homa_bank_list', 'homa_bank_change', 'homa_managed_test', 'homa_managed_start'].every(a => L(a, '', 'Shana') === true), 'its jobs, memory bank and pilot calls are refused');
  ok(L('ai_event', '', 'Shana') === false && L('sync', '', 'Shana') === false && L('ai_do', 'New activity', 'Shana') === false, 'Fill it in and ordinary app actions still work');
  const w1 = S.writes().length, f1 = S.fetches().length;
  S.ctx.homaJobWorker();
  ok(S.writes().length === w1 && S.fetches().length === f1, 'the retired minute worker writes and fetches nothing');

  // 9. Test-run (eval) tokens need a fresh one-time code written to the Sheet by someone with access.
  const code = crypto.randomBytes(18).toString('base64url');
  const setNonce = v => { S.reset(); const r = S.ctx.__sheets.Settings.v.find(x => x[0] === 'app|homa2.evalNonce'); if (r) r[1] = v; else S.ctx.__sheets.Settings.v.push(['app|homa2.evalNonce', v]); };
  setNonce(code + '|' + Date.now());
  const et = raw({ action: 'homa2_eval_token', nonce: code });
  ok(et.ok && verifyToken(et.token).scope === 'eval' && verifyToken(et.token).admin === true, 'a fresh code gives a test token');
  ok(raw({ action: 'homa2_eval_token', nonce: code }).ok === false, 'the code works once');
  setNonce(code + '|' + (Date.now() - 31 * 60000));
  ok(raw({ action: 'homa2_eval_token', nonce: code }).ok === false, 'an old code does not work');
  setNonce('short|' + Date.now());
  ok(raw({ action: 'homa2_eval_token', nonce: 'short' }).ok === false, 'short codes are refused');

  // 10. Saving (Paul's call, Dec 10 2026): only with Settings app|homa2.write naming Paul, only from Paul's own conversation.
  const rowOf = (t, id) => { const v = S.ctx.__sheets[t].v, h = v[0].map(String), r = v.find(x => String(x[h.indexOf('id')]) === id); return r ? Object.fromEntries(h.map((k, i) => [k, r[i] === undefined ? '' : String(r[i])])) : null; };
  const setCell = (t, id, k, val) => { const v = S.ctx.__sheets[t].v, h = v[0].map(String), r = v.find(x => String(x[h.indexOf('id')]) === id); r[h.indexOf(k)] = val; };
  const tabsWritten = from => [...new Set(S.writes().slice(from).map(w => w.split(':').slice(1).join(':')))].sort();
  const setWrite = v => { S.reset(); const r = S.ctx.__sheets.Settings.v.find(x => x[0] === 'app|homa2.write'); if (r) r[1] = v; else S.ctx.__sheets.Settings.v.push(['app|homa2.write', v]); delete S.ctx.__cache['homa2|write']; };
  const EVENT_MOVE = { tool: 'propose_event_edit', input: { event_id: 'e1', changes: { start: '11:00' } } };
  S.reset(); let sw0 = S.writes().length;
  const off = await call('apply', { ...EVENT_MOVE, scope: 'main' });
  ok(off.dry_run === true && off.applied === false && /Saving is switched off/.test(off.note) && S.writes().length === sw0, 'with the write switch blank, a change is only checked (nothing saved)');
  setWrite('Paul'); sw0 = S.writes().length;
  const test = await call('apply', { ...EVENT_MOVE, scope: 'eval' });
  const testNew = await call('create', { table: 'Todos', fields: { title: 'Test only', due: day(3) }, scope: 'eval' });
  const noScope = await call('apply', EVENT_MOVE);
  ok(test.dry_run && /test conversation/.test(test.note) && testNew.dry_run && noScope.dry_run && S.writes().length === sw0, 'test conversations (or a call without a scope) never save, even with the switch on');
  setWrite('Shana'); sw0 = S.writes().length;
  ok((await call('apply', { ...EVENT_MOVE, scope: 'main' })).dry_run && S.writes().length === sw0, 'the switch must name Paul');
  setWrite('Paul'); sw0 = S.writes().length;
  const moved = await call('apply', { ...EVENT_MOVE, scope: 'main' });
  ok(moved.applied === true && moved.saved === true && /^[a-z0-9]{8,64}$/i.test(moved.undo_id) && /SAVED/.test(moved.note), 'with the switch on, Paul\'s change is saved and comes back with an undo id');
  ok(rowOf('Events', 'e1').start === '11:00' && rowOf('Events', 'e1').end === '12:00' && rowOf('Events', 'e1').title === 'Dentist', 'the event really moved (end time moved with it), nothing else on it changed');
  ok(tabsWritten(sw0).every(t => ['Events', 'Activity', 'homa_actions', 'Settings'].includes(t)) && tabsWritten(sw0).includes('Activity'), 'only the event, the Feed and Homa\'s own journal were written (' + tabsWritten(sw0).join(', ') + ')');
  ok(S.ctx._homa2Guard === false && (() => { S.ctx._homa2Guard = true; try { S.ctx.put_('Events', { id: 'e1', title: 'x' }); return false; } catch (e) { return true; } finally { S.ctx._homa2Guard = false; } })(), 'the guard is back in force for everything else');
  S.reset();
  const und = await call('undo', { undo_id: moved.undo_id, scope: 'main' });
  ok(und.undone === true && rowOf('Events', 'e1').start === '10:00' && rowOf('Events', 'e1').end === '11:00', 'Undo puts the event back as it was');
  await fails('undo', { undo_id: moved.undo_id, scope: 'main' }, /can no longer be undone/, 'an undo works once');
  await fails('undo', { undo_id: 'zzzzzzzzzzzz', scope: 'main' }, /can no longer be undone/, 'unknown undo ids are refused');
  S.reset();
  const made = await call('create', { table: 'Todos', fields: { title: 'Call the plumber', due: day(3), assignee: 'Paul' }, scope: 'main' });
  const newId = made.changes[0].id;
  ok(made.applied && rowOf('Todos', newId) && rowOf('Todos', newId).title === 'Call the plumber' && rowOf('Todos', newId).assignee === 'Paul', 'a new task is created through the app\'s own write path');
  await fails('create', { table: 'Todos', fields: { title: 'Call the plumber', due: day(3) }, scope: 'main' }, /already exists/, 'creating the same task twice is caught');
  S.reset(); await call('undo', { undo_id: made.undo_id, scope: 'main' });
  ok(rowOf('Todos', newId) === null, 'Undo removes a record Homa created');
  S.reset();
  const din = await call('apply', { tool: 'propose_dinner_edit', input: { menu_id: 'm1', changes: { recipeId: 'r2' } }, scope: 'main' });
  ok(din.applied && rowOf('Menus', 'm1').recipeId === 'r2', 'a dinner change is saved');
  setCell('Menus', 'm1', 'recipeId', 'r1'); S.reset();
  await fails('undo', { undo_id: din.undo_id, scope: 'main' }, /changed since/, 'Undo refuses when someone changed the record afterwards');
  ok(rowOf('Menus', 'm1').recipeId === 'r1', 'and leaves the newer change alone');
  S.reset();
  const groc = await call('apply', { tool: 'propose_grocery_change', input: { operation: 'add', name: 'Eggs' }, scope: 'main' });
  ok(groc.applied && S.ctx.__sheets.GroceryList.v.some(r => r.includes('Eggs')), 'a shopping list addition is saved');
  // 11. Bills (Dec 10 2026): marked paid the way the app's Mark paid does it, with undo.
  S.reset(); sw0 = S.writes().length;
  const billTest = await call('complete', { task_id: 't2', done: true, scope: 'eval' });
  ok(billTest.dry_run && S.writes().length === sw0 && /Marked paid: Pay daycare \(\$420\)/.test(billTest.description), 'a test conversation only shows what marking a bill paid would do');
  const paid = await call('complete', { task_id: 't2', done: true, amount_paid: '415.50', scope: 'main' });
  ok(paid.applied && rowOf('Todos', 't2').status === 'Done' && rowOf('Todos', 't2').doneOn === TODAY && rowOf('Todos', 't2').doneBy === 'Paul' && rowOf('Todos', 't2').amount === '415.50', 'a bill is marked paid with the amount Paul gave');
  ok(S.ctx.__sheets.Activity.v.some(r => r.join('|').includes('Marked paid: Pay daycare ($415.50)') && r.includes('bills')), 'the Feed shows the payment under bills');
  ok(S.ctx.__sheets.Settings.v.some(r => r[0] === 'app|beta.doneAt|t2'), 'the done time is kept like the app does');
  S.reset(); await call('undo', { undo_id: paid.undo_id, scope: 'main' });
  ok(rowOf('Todos', 't2').status === 'Open' && rowOf('Todos', 't2').amount === '420' && !S.ctx.__sheets.Settings.v.some(r => r[0] === 'app|beta.doneAt|t2'), 'Undo reopens the bill and restores its amount');
  S.reset(); const rows0 = S.ctx.__sheets.Todos.v.length;
  const elec = await call('complete', { task_id: 't3', done: true, scope: 'main' });
  const nextElec = S.ctx.__sheets.Todos.v.slice(rows0).map(r => Object.fromEntries(S.ctx.__sheets.Todos.v[0].map((k, i) => [k, String(r[i] || '')])))[0];
  ok(elec.applied && rowOf('Todos', 't3').status === 'Done' && nextElec && nextElec.title === 'Electric bill' && nextElec.status === 'Open' && nextElec.due > TODAY && nextElec.repeat === '1 month' && nextElec.amount === '130', 'a repeating bill gets its next copy, due after today (' + (nextElec && nextElec.due) + ')');
  S.reset(); await call('undo', { undo_id: elec.undo_id, scope: 'main' });
  ok(rowOf('Todos', 't3').status === 'Open' && rowOf('Todos', nextElec.id) === null, 'Undo reopens it and removes the next copy');
  S.reset();
  await fails('complete', { task_id: 't4', done: true, scope: 'main' }, /how much he paid/, 'a caretaker payment with no amount asks Paul for it');
  const care = await call('complete', { task_id: 't4', done: true, amount_paid: '$60', scope: 'main' });
  ok(care.applied && rowOf('Todos', 't4').amount === '60' && rowOf('Childcare', 'cc1').paidAmount === '60' && rowOf('Childcare', 'cc1').paidOn === TODAY, 'a caretaker payment records the amount on the childcare job too');
  S.reset();
  const filt = await call('complete', { task_id: 't5', done: true, scope: 'main' });
  ok(filt.applied && rowOf('HouseCards', 'hc1').nextDue > TODAY, 'an upkeep task moves its house card\'s next date');
  S.reset(); await call('undo', { undo_id: filt.undo_id, scope: 'main' });
  ok(rowOf('HouseCards', 'hc1').nextDue === day(0) && rowOf('Todos', 't5').status === 'Open', 'Undo puts the house card date back');
  await fails('complete', { task_id: 't1', done: true, amount_paid: '10', scope: 'main' }, /Only bills/, 'ordinary tasks take no amount');
  await fails('complete', { task_id: 't2', done: true, amount_paid: 'lots', scope: 'main' }, /must be a number/, 'amounts must be numbers');

  // 12. Deleting (4.10): saved straight away with Undo; a big delete waits for a parent's Approve.
  S.reset(); sw0 = S.writes().length;
  const askTest = await call('delete_request', { table: 'Events', id: 'e2', scope: 'eval' });
  ok(askTest.dry_run && !askTest.approval_id && S.writes().length === sw0 && rowOf('Events', 'e2'), 'in a test conversation a delete is only checked');
  await fails('delete_request', { table: 'Settings', id: 'app|homa2.write', scope: 'main' }, /can ask to delete records in/, 'Settings cannot be deleted');
  await fails('delete_request', { table: 'Activities', id: 'act1', scope: 'main' }, /can ask to delete records in/, 'activities are deleted in the app');
  await fails('delete_request', { table: 'PrivateMessages', id: 'pm1', scope: 'main' }, /can ask to delete records in/, 'private messages cannot be touched');
  await fails('delete_request', { table: 'Recipes', id: 'r1', scope: 'main' }, /photos saved on it/, 'records with photos are deleted in the app');
  await fails('delete_request', { table: 'Todos', id: 'nope', scope: 'main' }, /No such record/, 'unknown ids are refused');
  S.reset(); sw0 = S.writes().length;
  const del = await call('delete_request', { table: 'Events', id: 'e2', scope: 'main' });
  ok(del.applied && del.deleted && /^[a-z0-9]{8,64}$/i.test(del.undo_id) && !del.approval_id && /DELETED/.test(del.note), 'a delete is saved straight away, with an undo id');
  ok(/Delete the event "Tree lighting" on /.test(del.description) && del.changes[0].action === 'delete', 'it says exactly what was deleted');
  ok(rowOf('Events', 'e2') === null && rowOf('Links', 'lk1') === null && rowOf('Todos', 't1'), 'the event and its link are gone; the linked task stays');
  ok(tabsWritten(sw0).every(t => ['Events', 'Links', 'Activity', 'homa_actions', 'Settings'].includes(t)), 'only the event, its link, the Feed and the journal were written (' + tabsWritten(sw0).join(', ') + ')');
  S.reset(); await call('undo', { undo_id: del.undo_id, scope: 'main' });
  ok(rowOf('Events', 'e2') && rowOf('Events', 'e2').title === 'Tree lighting' && rowOf('Events', 'e2').location === 'Town green' && rowOf('Links', 'lk1'), 'Undo brings the event and its link back');
  setWrite(''); S.reset(); const delOff = await call('delete_request', { table: 'Todos', id: 't1', scope: 'main' }); setWrite('Paul');
  ok(delOff.dry_run && rowOf('Todos', 't1'), 'with saving switched off, nothing is deleted');
  // The double check: more than 10 records in an hour (or more than 5 at once) waits for Approve.
  S.ctx.CacheService.getScriptCache().put('homa2|delrecent', JSON.stringify([{ at: Date.now(), n: 10 }]), 3600);
  S.reset(); sw0 = S.writes().length;
  const ask = await call('delete_request', { table: 'Todos', id: 't1', scope: 'main' });
  ok(ask.pending_approval === true && ask.applied === false && /^[a-z0-9]{8,64}$/i.test(ask.approval_id) && /NOT DELETED YET/.test(ask.note) && /last hour/.test(ask.note) && S.writes().length === sw0 && rowOf('Todos', 't1'), 'after many deletes in an hour, the next one waits for Approve');
  await fails('delete_approve', { approval_id: ask.approval_id, scope: 'eval' }, /switched off/, 'a test token cannot approve');
  setCell('Todos', 't1', 'title', 'Sign the field trip form today'); S.reset();
  await fails('delete_approve', { approval_id: ask.approval_id, scope: 'main' }, /changed since/, 'a record changed after the request is not deleted');
  ok(rowOf('Todos', 't1'), 'and is still there');
  const ask3 = await call('delete_request', { table: 'Todos', id: 't1', scope: 'main' });
  const kept = await call('delete_cancel', { approval_id: ask3.approval_id, scope: 'main' });
  await fails('delete_approve', { approval_id: ask3.approval_id, scope: 'main' }, /expired or was already handled/, 'Keep it cancels the request');
  ok(kept.cancelled && rowOf('Todos', 't1'), 'and the task stays');
  const ask5 = await call('delete_request', { table: 'Todos', id: 't1', scope: 'main' });
  S.reset(); const appr = await call('delete_approve', { approval_id: ask5.approval_id, scope: 'main' });
  ok(appr.deleted && rowOf('Todos', 't1') === null && appr.undo_id, 'Approve deletes it, with Undo');
  await fails('delete_approve', { approval_id: ask5.approval_id, scope: 'main' }, /expired or was already handled/, 'an approval works once');
  S.reset(); await call('undo', { undo_id: appr.undo_id, scope: 'main' });
  ok(rowOf('Todos', 't1'), 'and Undo puts it back');
  S.ctx.CacheService.getScriptCache().remove('homa2|delrecent');

  // 12b. School runs and activity rides for one day (4.10).
  const fri = (() => { for (let k = 1; k < 8; k++) { if (new Date(day(k) + 'T12:00:00Z').getUTCDay() === 5) return day(k); } })();
  S.reset(); sw0 = S.writes().length;
  const rt = await call('rides', { changes: [{ date: fri, school_id: 'sc1', run: 'd', driver: 'Paul' }], scope: 'eval' });
  ok(rt.dry_run && S.writes().length === sw0, 'in a test conversation a ride change is only checked');
  const rd = await call('rides', { changes: [{ date: fri, school_id: 'sc1', run: 'd', driver: 'Paul' }, { date: fri, school_id: 'sc1', run: 'p', driver: 'Paul' }, { date: fri, activity_id: 'act1', pickup: 'Lina' }], scope: 'main' });
  const ovs = () => { const v = S.ctx.__sheets.Overrides.v, h = v[0].map(String); return v.slice(1).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] === undefined ? '' : String(r[i])]))).filter(o => o.date === fri); };
  ok(rd.applied && rd.undo_id && ovs().length === 3, 'three ride changes saved in one go (' + ovs().length + ')');
  ok(ovs().some(o => o.ref === 'school:sc1|d' && o.pickup === 'Paul') && ovs().some(o => o.ref === 'school:sc1|p' && o.pickup === 'Paul'), 'school runs are saved the way the app saves them (driver in pickup)');
  ok(ovs().some(o => o.ref === 'act1' && o.pickup === 'Lina' && o.dropoff === 'Paul'), 'an activity keeps its usual drop-off and gets the new pickup');
  ok(/CHS drop-off on .*: Paul/.test(rd.description) && /Swim on .*pickup Lina/.test(rd.description), 'the change says what it did: ' + rd.description);
  await fails('rides', { changes: [{ date: fri, school_id: 'sc1', run: 'd', driver: 'Grandma' }], scope: 'main' }, /must be one of/, 'only real ride options');
  await fails('rides', { changes: [{ date: day(-1), school_id: 'sc1', run: 'd', driver: 'Paul' }], scope: 'main' }, /past/, 'past rides are not changed');
  await fails('rides', { changes: [{ date: fri, school_id: 'nope', run: 'd', driver: 'Paul' }], scope: 'main' }, /No such school/, 'unknown schools are refused');
  S.reset(); const back = await call('rides', { changes: [{ date: fri, school_id: 'sc1', run: 'd', driver: 'usual' }], scope: 'main' });
  ok(back.applied && !ovs().some(o => o.ref === 'school:sc1|d'), 'back to the usual removes the day\'s change');
  S.reset(); await call('undo', { undo_id: back.undo_id, scope: 'main' });
  ok(ovs().some(o => o.ref === 'school:sc1|d' && o.pickup === 'Paul'), 'Undo puts it back');
  S.reset(); await call('undo', { undo_id: rd.undo_id, scope: 'main' }).catch(() => {});
  S.reset(); const skip = await call('rides', { changes: [{ date: fri, activity_id: 'act1', skip: true }], scope: 'main' });
  ok(skip.applied && ovs().some(o => o.ref === 'act1' && o.cancelled === '1'), 'an activity can be skipped for a day');

  await fails('create', { table: 'Settings', fields: { id: 'app|homa2.write', value: 'Paul, Shana' }, scope: 'main' }, /can be proposed for/, 'Homa cannot change Settings (or its own switches)');
  await fails('apply', { tool: 'delete_everything', input: {}, scope: 'main' }, /Unknown proposal type/, 'there is no delete through apply');
  ok(!JSON.stringify(S.ctx.__sheets.PrivateMessages.v).includes('Homa') && rowOf('PrivateMessages', 'pm1').text === 'PRIVATE-MODE-TEXT', 'private messages are untouched');
  S.reset(); S.ctx.__sheets.Settings.v.forEach(r => { if (r[0] === 'app|homa2.on') r[1] = ''; }); delete S.ctx.__cache['homa2|on']; delete S.ctx.__cache['homa2|write'];
  sw0 = S.writes().length;
  ok((await call('apply', { tool: 'propose_grocery_change', input: { operation: 'add', name: 'Bread' }, scope: 'main' })).dry_run && S.writes().length === sw0, 'turning Homa 2.0 off also stops saving');
  await fails('undo', { undo_id: groc.undo_id, scope: 'main' }, /only available/, 'and undo');
  S.ctx.__sheets.Settings.v.forEach(r => { if (r[0] === 'app|homa2.on') r[1] = 'Paul'; }); delete S.ctx.__cache['homa2|on']; setWrite('');

  // 13. The shared family chat (4.07): one queue, the sender is the requester, private messages never reach Homa.
  {
    S = appsScript();
    const addRow = (t, o) => { const v = S.ctx.__sheets[t].v, h = v[0].map(String); v.push(h.map(k => (o[k] === undefined ? '' : String(o[k])))); };
    const setSetting = (k, val) => { S.reset(); const r = S.ctx.__sheets.Settings.v.find(x => x[0] === k); if (r) r[1] = val; else S.ctx.__sheets.Settings.v.push([k, val]); ['homa2|family', 'homa2|write', 'homa2|on'].forEach(c => delete S.ctx.__cache[c]); };
    const homaRows = () => S.ctx.__sheets.Messages.v.filter(r => r[2] === 'Homa');
    eq((await call('family_next', {})), { off: true }, 'switched off: the queue does nothing');
    await fails('query', { table: 'Todos', _via: 'family' }, /switched off/, 'switched off: the family conversation cannot read anything');
    S.reset(); ok(S.ctx.homa2ClientConfig_('Shana') === null, 'switched off: Shana gets no Homa token');
    ok(S.ctx.homa2ClientConfig_('Paul').family !== true, 'switched off: Paul keeps his own Homa');

    setSetting('app|homa2.family', 'Paul, Shana'); setSetting('app|homa2.write', 'Paul');
    S.ctx.__props.HOMA2_FAMILY = JSON.stringify({ since: day(0) + 'T00:00:00', done: [] });
    S.reset(); const cfgS = S.ctx.homa2ClientConfig_('Shana'), cfgP = S.ctx.homa2ClientConfig_('Paul');
    ok(cfgS.family && cfgP.family && cfgS.since === day(0) + 'T00:00:00', 'on: both parents get the shared chat and the same thread start');
    eq(verifyToken(cfgS.token), { user: 'Shana', scope: 'family', admin: false }, 'Shana\'s token is a family token');
    eq(verifyToken(cfgP.token).scope, 'family', 'and so is Paul\'s: no personal Homa token while the shared chat is on');
    ok(cfgP.write === true && cfgS.write === false, 'the app knows who may save (Paul) and who may not (Shana)');
    S.reset(); ok(S.ctx.homa2LegacyBlocked_({ action: 'ai_answer' }, 'Shana') && S.ctx.homa2LegacyBlocked_({ action: 'homa_enqueue' }, 'Paul'), 'the earlier Homa\'s chat actions pause for both parents');

    addRow('Messages', { id: 'fa', time: day(0) + 'T08:00:00', from: 'Shana', text: 'Maybe we could do pizza Friday?', visibility: 'adults' });
    addRow('Messages', { id: 'fb', time: day(0) + 'T08:05:00', from: 'Paul', text: '@Homa add oat milk to the grocery list', visibility: 'adults' });
    addRow('Messages', { id: 'fc', time: day(0) + 'T08:06:00', from: 'Shana', text: 'SHANA-NOTE-TO-SELF', visibility: 'Shana' });
    addRow('PrivateMessages', { id: 'pm2', time: day(0) + 'T08:07:00', from: 'Shana', to: 'Paul', text: 'PRIVATE-TODAY' });
    const peek0 = await call('family_peek', {});
    ok(peek0.active === null && !JSON.stringify(peek0).includes('pizza'), 'peek shows the queue state, not message text');

    const j1 = await call('family_next', {});
    ok(j1.msg && j1.msg.id === 'fa' && j1.msg.from === 'Shana' && j1.msg.tagged === false && j1.msg.can_save === false, 'messages are taken in order; the first is Shana\'s untagged one, and she cannot save');
    ok(!j1.context.some(m => m.id === 'msg1'), 'messages from before the shared thread started are not sent to Homa');
    const all1 = JSON.stringify(j1);
    ok(!all1.includes('PRIVATE') && !all1.includes('SHANA-ONLY-NOTE') && !all1.includes('SHANA-NOTE-TO-SELF'), 'private messages and one-person notes never reach Homa');
    ok((await call('family_next', {})).busy, 'one turn at a time: a second nudge finds Homa busy');
    let sw0 = S.writes().length;
    const shanaAsk = await call('apply', { tool: 'propose_grocery_change', input: { operation: 'add', name: 'Pizza dough' }, scope: 'family', as_user: 'Paul' });
    ok(shanaAsk.dry_run && /Shana is not one of them/.test(shanaAsk.note) && !tabsWritten(sw0).includes('GroceryList'), 'a change while answering Shana is checked, not saved, even if the call claims to be Paul');
    const gifts = await call('query', { table: 'gifts', _via: 'family' });
    const gtext = JSON.stringify(gifts);
    ok(!gtext.includes('SURPRISE-FOR-PAUL') && gtext.includes('Bike helmet'), 'shared reads hide gift ideas someone else added for a parent');
    const msgs = JSON.stringify(await call('query', { table: 'Messages', _via: 'family' }));
    ok(!msgs.includes('SHANA-ONLY-NOTE') && !msgs.includes('SHANA-NOTE-TO-SELF') && !msgs.includes('PRIVATE'), 'shared reads of the chat leave out one-person notes and private messages');
    await fails('memory_search', { query: 'anything', _via: 'family' }, /stay private/, 'earlier Homa conversations are not searchable from the family chat');
    await fails('undo', { undo_id: 'abcdefgh12', scope: 'family' }, /Only someone Homa saves/, 'Homa\'s own undo acts for the person it is answering (Shana cannot save)');
    await fails('delete_approve', { approval_id: 'abcdefgh12', scope: 'family' }, /Not allowed/, 'approving a delete needs a parent\'s own tap, never Homa');

    sw0 = S.writes().length;
    const q1 = await call('family_reply', { id: 'fa', text: '<quiet/>' });
    ok(q1.quiet && !q1.posted && homaRows().length === 0 && !tabsWritten(sw0).includes('Messages'), 'when Homa stays quiet, nothing is posted');
    ok((await call('family_reply', { id: 'fa', text: 'late answer' })).duplicate && homaRows().length === 0, 'a late or repeated reply to a handled message is dropped');

    const j2 = await call('family_next', {});
    ok(j2.msg.id === 'fb' && j2.msg.tagged && j2.msg.can_save && j2.context.some(m => m.id === 'fa'), 'next is Paul\'s @Homa request, with the earlier message as context');
    const saved = await call('apply', { tool: 'propose_grocery_change', input: { operation: 'add', name: 'Oat milk' }, scope: 'family' });
    ok(saved.applied && saved.undo_id, 'Paul\'s request is saved, with undo');
    const added = S.ctx.__sheets.GroceryList.v.filter(r => r.includes('Oat milk'));
    ok(added.length === 1, 'exactly one grocery row was added');
    const gid = rowOf('GroceryList', added[0][0]) ? added[0][0] : '';
    const card = { kind: 'saved', summary: 'Added oat milk to the grocery list', undo_id: saved.undo_id, changes: [{ table: 'GroceryList', id: gid }] };
    const p1 = await call('family_reply', { id: 'fb', text: 'Added **oat milk** to the grocery list.', cards: [card, { kind: 'bogus' }] });
    ok(p1.posted && p1.id === 'h2ffb' && homaRows().length === 1, 'Homa\'s answer is posted once, as a chat message from Homa');
    const hr = rowOf('Messages', 'h2ffb');
    ok(hr.from === 'Homa' && hr.kind === 'homa' && hr.ref === 'fb' && hr.visibility === 'adults', 'the answer is shared with both parents and points at the message it answers');
    const cardRow = JSON.parse(rowOf('Settings', 'app|homa2.cards|h2ffb').value);
    ok(cardRow.by === 'Paul' && cardRow.cards.length === 1 && cardRow.cards[0].undo_id === saved.undo_id, 'the saved-change card (with Undo) is kept for both parents; unknown card kinds are dropped');
    ok((await call('family_reply', { id: 'fb', text: 'again', cards: [card] })).duplicate && homaRows().length === 1, 'a retry after a reconnect does not post a second answer');
    ok((await call('family_next', {})).idle, 'Homa\'s own messages are never queued; nothing is left');

    await fails('undo', { undo_id: saved.undo_id, scope: 'family', as_user: 'Shana', card: 'h2ffb' }, /Only someone Homa saves/, 'Shana cannot undo while saving is off for her');
    const und = await call('undo', { undo_id: saved.undo_id, scope: 'family', as_user: 'Paul', card: 'h2ffb' });
    ok(und.undone && !S.ctx.__sheets.GroceryList.v.some(r => r.includes('Oat milk')), 'Paul\'s Undo tap removes the change');
    const cardAfter = JSON.parse(rowOf('Settings', 'app|homa2.cards|h2ffb').value).cards[0];
    ok(cardAfter.state === 'undone' && cardAfter.by === 'Paul', 'and both parents see it was undone, and by whom');
    const noone = await call('apply', { tool: 'propose_grocery_change', input: { operation: 'add', name: 'Bread' }, scope: 'family' });
    ok(noone.dry_run && /no current request/.test(noone.note), 'with no open turn, nothing can be saved');

    addRow('Messages', { id: 'fd', time: day(0) + 'T09:00:00', from: 'Paul', text: '@Homa delete the packing list', visibility: 'adults' });
    await call('family_next', {});
    S.ctx.CacheService.getScriptCache().put('homa2|delrecent', JSON.stringify([{ at: Date.now(), n: 10 }]), 3600);   // a big delete
    const delAsk = await call('delete_request', { table: 'Lists', id: 'l1', scope: 'family' });
    S.ctx.CacheService.getScriptCache().remove('homa2|delrecent');
    ok(delAsk.pending_approval && delAsk.approval_id && rowOf('Lists', 'l1'), 'a big delete in the family chat waits for Approve');
    await call('family_reply', { id: 'fd', text: 'Tap Approve to delete it.', cards: [{ kind: 'delete', summary: 'Delete the packing list', approval_id: delAsk.approval_id, changes: [{ table: 'Lists', id: 'l1' }] }] });
    await fails('delete_approve', { approval_id: delAsk.approval_id, scope: 'family', as_user: 'Shana', card: 'h2ffd' }, /Only someone Homa saves/, 'Shana cannot approve a delete');
    const okDel = await call('delete_approve', { approval_id: delAsk.approval_id, scope: 'family', as_user: 'Paul', card: 'h2ffd' });
    ok(okDel.deleted && !rowOf('Lists', 'l1') && JSON.parse(rowOf('Settings', 'app|homa2.cards|h2ffd').value).cards[0].state === 'deleted', 'Paul\'s Approve deletes it and the card shows it');

    addRow('Messages', { id: 'fe', time: day(0) + 'T09:30:00', from: 'Shana', text: '@Homa what is for dinner?', visibility: 'adults' });
    await call('family_next', {});
    const st = JSON.parse(S.ctx.__props.HOMA2_FAMILY); st.active.at = Date.now() - 16 * 60000; S.ctx.__props.HOMA2_FAMILY = JSON.stringify(st);
    ok((await call('family_next', {})).idle && JSON.parse(S.ctx.__props.HOMA2_FAMILY).done.includes('fe'), 'a turn that never reported back is given up after 15 minutes, never answered twice');
    addRow('Messages', { id: 'ff', time: day(0) + 'T09:40:00', from: 'Shana', text: '@Homa hi', visibility: 'adults' });
    await call('family_next', {});
    ok((await call('family_next', { resume: true })).msg.id === 'ff', 'resume hands the open message out again (it never reached Homa)');
    await call('family_reply', { id: 'ff', text: '' });

    // Both parents can use the one shared Homa chat once granted the same write access.
    setSetting('app|homa2.write', 'Paul, Shana');
    S.reset(); ok(S.ctx.homa2ClientConfig_('Shana').write && S.ctx.homa2ClientConfig_('Paul').write, 'both parents can save in the shared chat');
    addRow('Messages', { id: 'fg', time: day(0) + 'T09:45:00', from: 'Shana', text: 'Add pears to the grocery list', kind: 'homa_request', visibility: 'adults' });
    const shanaDirect = await call('family_next', {});
    ok(shanaDirect.msg.id === 'fg' && shanaDirect.msg.tagged && shanaDirect.msg.can_save, 'Shana can ask directly without a tag');
    const shanaSaved = await call('apply', { tool: 'propose_grocery_change', input: { operation: 'add', name: 'Pears' }, scope: 'family' });
    ok(shanaSaved.applied && shanaSaved.undo_id, 'Shana can save a change under her own identity');
    await call('family_reply', { id: 'fg', text: 'Added pears.' });
    setSetting('app|homa2.write', 'Paul');


    S.reset();
    let threw = null; try { S.ctx.write_({ ops: [{ t: 'Messages', row: { id: 'spoof', from: 'Homa', text: 'I saved it' } }] }, 'Paul'); } catch (e) { threw = e; }
    ok(threw && /Only Homa/.test(threw.message), 'the app cannot post as Homa');
    threw = null; try { S.ctx.write_({ ops: [{ t: 'Messages', row: { id: 'h2ffb', text: 'edited' } }] }, 'Shana'); } catch (e) { threw = e; }
    ok(threw && rowOf('Messages', 'h2ffb').text.startsWith('Added'), 'or edit Homa\'s answers');
    // 4.09: Homa acts as the sender, so the sender must be the person signed in.
    threw = null; try { S.ctx.write_({ ops: [{ t: 'Messages', row: { id: 'spoof2', from: 'Paul', text: '@Homa add pears' } }] }, 'Shana'); } catch (e) { threw = e; }
    ok(threw && /as yourself/.test(threw.message) && !rowOf('Messages', 'spoof2'), 'Shana cannot post a message as Paul');
    S.ctx.write_({ ops: [{ t: 'Messages', row: { id: 'own1', text: 'mine' } }] }, 'Shana');
    ok(rowOf('Messages', 'own1').from === 'Shana', 'a new message gets the signed-in sender');
    threw = null; try { S.ctx.write_({ ops: [{ t: 'Messages', row: { id: 'own1', text: 'changed by Paul' } }] }, 'Paul'); } catch (e) { threw = e; }
    ok(threw && rowOf('Messages', 'own1').text === 'mine', 'Paul cannot change the text of Shana\'s message');
    threw = null; try { S.ctx.write_({ ops: [{ t: 'Messages', row: { id: 'own1', from: 'Paul' } }] }, 'Paul'); } catch (e) { threw = e; }
    ok(threw && rowOf('Messages', 'own1').from === 'Shana', 'or take it over');
    S.ctx.write_({ ops: [{ t: 'Messages', row: { id: 'own1', resolved: '1', resolvedBy: 'Paul' } }] }, 'Paul');
    ok(rowOf('Messages', 'own1').resolved === '1', 'Paul can still mark it resolved');
    S.ctx.write_({ ops: [{ t: 'Messages', row: { id: 'own1', text: 'mine, edited' } }] }, 'Shana');
    ok(rowOf('Messages', 'own1').text === 'mine, edited', 'Shana can edit her own message');
    S.reset();
    const res = S.ctx.homaChatResponse_({ ok: true, tables: { Messages: [rowOf('Messages', 'h2ffb'), { id: 'old1', from: 'Assistant', text: 'OLD-ASSISTANT' }], ai_requests: [{ id: 'q1', who: 'Paul', text: 'OLD-REQUEST' }] } }, 'Shana', { action: 'sync', homaTesting: true });
    ok(res.tables.Messages.length === 1 && res.tables.Messages[0].id === 'h2ffb' && res.tables.ai_requests.length === 0, 'Shana gets Homa\'s new answers, never the earlier assistant\'s records');
    ok(rowOf('PrivateMessages', 'pm2').text === 'PRIVATE-TODAY' && rowOf('PrivateMessages', 'pm1').text === 'PRIVATE-MODE-TEXT', 'private messages are untouched');
    ok(S.fetches().length === 0, 'no network calls from the script');
  }

  console.log(n + ' Homa 2.0 gateway checks passed');
})().catch(e => { console.error(e); process.exit(1); });
