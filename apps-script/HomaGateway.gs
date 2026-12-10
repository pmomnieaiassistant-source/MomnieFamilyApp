/**
 * Homa 2.0 gateway (script 4.00, Dec 2026).
 *
 * Homa 2.0 runs as a Claude Managed Agent. Its tools are served by the Momnie bridge on Vercel
 * (api/homa/mcp.js), which calls this gateway with a signed request. This is the only way the new agent
 * reaches household data, and it can only read and dry-run:
 *   - Every operation except push runs with _homa2Guard on. While it is on, the Sheet write helpers
 *     (put_, del_, new tabs from sh_, the id/header housekeeping in rows_) refuse to write. Proposed changes
 *     reuse the staging and validation functions of the earlier Homa tools and are never committed.
 *   - The same privacy rules as before (homaToolPolicy_, HOMA_READ_FIELDS_): no PrivateMessages, no items
 *     one parent keeps private, no passcodes, keys or push tokens (Settings is allowlisted).
 *   - Paul only while Homa 2.0 is being tested (HOMA2_USERS_). Turn it on or off with the Settings row
 *     app|homa2.on (Paul's name, or blank). Blank sends Paul back to the earlier Homa at his next sync.
 * Shared secret: HOMA_BRIDGE_SECRET (Script property), or else one derived from ANTHROPIC_API_KEY, so the
 * bridge and this script agree when both hold the same Anthropic key. See docs/HOMA-2.md.
 */
var _homa2Guard = false;
var HOMA2_USERS_ = ['Paul'];
var HOMA2_URL_DEFAULT_ = 'https://momnie-family-beta.vercel.app';
var HOMA2_TOKEN_MS_ = 2 * 3600 * 1000;

function homa2Hex_(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function homa2Hmac_(key, msg) { return homa2Hex_(Utilities.computeHmacSha256Signature(String(msg), String(key), Utilities.Charset.UTF_8)); }
function homa2Sha_(s) { return homa2Hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function homa2Same_(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || a.length !== b.length) return false;
  var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function homa2Secret_() {
  var p = PropertiesService.getScriptProperties(), own = p.getProperty('HOMA_BRIDGE_SECRET');
  if (own) return own;
  var key = p.getProperty('ANTHROPIC_API_KEY');
  if (!key) throw Error('Homa 2.0 is not configured (no Anthropic key in Script properties).');
  return homa2Hmac_(key, 'momnie-homa2-bridge-v1');
}
function homa2B64_(s) { return Utilities.base64EncodeWebSafe(String(s), Utilities.Charset.UTF_8).replace(/=+$/, ''); }

/** Is Homa 2.0 on for this person? Paul only during testing; the switch is Settings app|homa2.on. Cached for a minute. */
function homa2On_(me) {
  if (HOMA2_USERS_.indexOf(me) < 0) return false;
  var cache = CacheService.getScriptCache(), v = cache.get('homa2|on');
  if (v === null) { v = String(setting_('app|homa2.on', '') || ''); cache.put('homa2|on', v, 60); }
  return list_(v).indexOf(me) >= 0;
}
function homa2Token_(user, scope, admin, ttl) {
  var payload = homa2B64_(JSON.stringify({ u: user, s: scope || 'main', a: admin ? 1 : 0, exp: Date.now() + (ttl || HOMA2_TOKEN_MS_) }));
  return 'h2.' + payload + '.' + homa2Hmac_(homa2Secret_(), 'tok.' + payload);
}
/** Sent with boot and sync: where the bridge is and a short-lived token. Null when Homa 2.0 is off for this person. */
function homa2ClientConfig_(me) {
  if (!homa2On_(me)) return null;
  try {
    var cache = CacheService.getScriptCache(), url = cache.get('homa2|url');
    if (url === null) { url = String(setting_('app|homa2.url', '') || HOMA2_URL_DEFAULT_); cache.put('homa2|url', url, 300); }
    return { on: true, url: url, token: homa2Token_(me, 'main', false), exp: Date.now() + HOMA2_TOKEN_MS_ };
  } catch (e) { return { on: false, error: 'Homa 2.0 is not configured on the server yet.' }; }
}
/** While Homa 2.0 is on for someone, the earlier Homa paths that act for them are paused (read-only testing). */
function homa2LegacyBlocked_(b, me) {
  if (!homa2On_(me)) return false;
  var a = String(b.action || '');
  if (['ai_answer', 'ai_after', 'homa_enqueue', 'homa_offer', 'ai_convo', 'ai_all'].indexOf(a) >= 0) return true;
  // "Fill it in" on a new to-do, activity or caretaker request saves nothing until the person taps Save, so it stays.
  if (a === 'ai_do') return ['New to-do', 'New activity', 'New caretaker request'].indexOf(String(b.source || '')) < 0;
  return false;
}

/** Eval access for Claude's test runs: a one-time code written to Settings (app|homa2.evalNonce = code|epochMs) by someone with Sheet access. */
function homa2EvalToken_(b) {
  try {
    var nonce = String(b.nonce || ''), row = String(setting_('app|homa2.evalNonce', '') || ''), parts = row.split('|');
    if (!/^[A-Za-z0-9_-]{24,80}$/.test(nonce) || parts.length !== 2 || !homa2Same_(parts[0], nonce) || !(Date.now() - Number(parts[1]) < 30 * 60000)) return { ok: false, error: 'Not authorized.' };
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try { delete _cache.Settings; if (String(setting_('app|homa2.evalNonce', '')) !== row) return { ok: false, error: 'Not authorized.' }; put_('Settings', { id: 'app|homa2.evalNonce', value: '' }); }
    finally { lock.releaseLock(); }
    return { ok: true, token: homa2Token_('Paul', 'eval', true, 4 * 3600 * 1000) };
  } catch (e) { return { ok: false, error: 'Not authorized.' }; }
}

/** Entry point for the bridge (doPost action homa_gateway). The signature covers time, nonce, operation and input. */
function homa2Gateway_(b) {
  try {
    var ts = Number(b.ts), nonce = String(b.nonce || ''), op = String(b.op || ''), input = String(b.input == null ? '{}' : b.input);
    if (!/^[a-f0-9]{16,64}$/.test(nonce) || !/^[a-z_]{2,40}$/.test(op) || !isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60000 || input.length > 200000) return { ok: false, error: 'Bad request', code: 'bad_request' };
    if (!homa2Same_(homa2Hmac_(homa2Secret_(), ['gw', ts, nonce, op, homa2Sha_(input)].join('.')), String(b.sig || ''))) return { ok: false, error: 'Signature mismatch', code: 'signature' };
    var cache = CacheService.getScriptCache();
    if (cache.get('homa2|n|' + nonce)) return { ok: false, error: 'Replay', code: 'replay' };
    cache.put('homa2|n|' + nonce, '1', 900);
    var started = Date.now(), result = homa2Op_(op, JSON.parse(input));
    return { ok: true, result: result, ms: Date.now() - started };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 600), code: 'tool_error' };
  }
}

function homa2State_(me, write) {
  // read: dry runs cannot see the reads the agent made in earlier calls, so every visible record counts as read.
  // The record itself is still fetched, checked for visibility and validated by the staging function.
  var read = typeof Proxy === 'function' ? new Proxy({}, { get: function () { return true; }, set: function () { return true; } }) : Object.create(null);
  // Gift ideas follow the app's rule: nobody sees the ideas others added for them (surprises).
  var policy = homaToolPolicy_(me), visible = function (t, x) { return t === 'gifts' && x.recipient === me && x.added_by !== me ? false : policy(t, x); };
  return { me: me, request: write ? 'Please make this change.' : '', nativeContact: false, readOnly: !write, job: null, visible: visible, read: read,
    memoryRead: Object.create(null), photos: 0, turnId: 'h2' + id_(), pending: null, triage: null, escalations: [], learned: [], homa2: true };
}

function homa2Op_(op, input) {
  var me = HOMA2_USERS_[0];
  input = input && typeof input === 'object' ? input : {};
  if (op === 'notify') return homa2Notify_(me, input);              // push to Paul's phone; no household data
  _homa2Guard = true;
  try {
    switch (op) {
      case 'ping': return { time: now_(), today: today_(), timeZone: tz_(), user: me, on: homa2On_(me), guard: _homa2Guard, shanaHidden: homaChatHidden_('Shana') };
      case 'catalog': return homaToolCatalog_(homa2State_(me));
      case 'query': return homaToolQuery_(homa2State_(me), input);
      case 'query_many': return homa2QueryMany_(input);
      case 'schedule': return homaToolSchedule_(input);
      case 'briefing': return homa2Briefing_(homa2State_(me), input);
      case 'mailing_history': return homaMailingHistory_(homa2State_(me), input);
      case 'view_photos': return homaViewPhotos_(homa2State_(me), input);
      case 'memory_search': return homaMemorySearch_(homa2State_(me), input);
      case 'propose': return homa2Propose_(me, input);
      case 'propose_new': return homa2ProposeNew_(homa2State_(me), input);
      case 'tool_schemas': return homa2ToolSchemas_(me);
      case 'memory_export': return homa2MemoryExport_(homa2State_(me));
      case 'fingerprint': return homa2Fingerprint_();
    }
    throw Error('Unknown operation.');
  } finally { _homa2Guard = false; }
}

function homa2QueryMany_(input) {
  var qs = Array.isArray(input.queries) ? input.queries : [];
  if (!qs.length || qs.length > 6) throw Error('Send one to six queries.');
  var state = homa2State_(HOMA2_USERS_[0]);
  return { results: qs.map(function (q) { try { return homaToolQuery_(state, q || {}); } catch (e) { return { table: q && q.table, error: String(e.message || e) }; } }) };
}

/** One call for "what is going on": schedule, events, dinners, tasks due, childcare, trips, school days off and birthdays. */
function homa2Briefing_(state, input) {
  var start = String(input.start || today_()), days = Math.min(14, Math.max(1, Math.floor(Number(input.days) || 3)));
  if (!isDate_(start)) throw Error('Use a YYYY-MM-DD start date.');
  var end = addDays_(start, days - 1), rows = function (t) { return homaToolRows_(state, t); };
  var pack = function (t, x, f) { return homaToolPack_(t, x, f.split(',')); };
  var overlaps = function (a, b) { a = String(a || ''); b = String(b || a); return !!a && a <= end && b >= start; };
  var recipes = Object.create(null); rows('Recipes').forEach(function (r) { recipes[r.id] = r.name; });
  var md = function (d) { var m = String(d || '').match(/(\d{2})-(\d{2})$/); return m ? m[1] + '-' + m[2] : ''; };
  var soonEnd = addDays_(start, Math.max(days, 21) - 1), soon = function (d) {
    var k = md(d); if (!k) return '';
    for (var i = 0; addDays_(start, i) <= soonEnd; i++) { var day = addDays_(start, i); if (day.slice(5) === k) return day; }
    return '';
  };
  var birthdays = [];
  rows('Birthdays').forEach(function (b) { var d = soon(b.date); if (d) birthdays.push({ name: homaCell_(b.name, 120), on: d, source: 'Birthdays' }); });
  rows('People').forEach(function (p) { var d = soon(p.birthday); if (d) birthdays.push({ name: homaCell_(p.name, 120), on: d, source: 'People' }); });
  rows('Contacts').forEach(function (c) { var d = soon(c.birthday); if (d) birthdays.push({ name: homaCell_([c.first, c.last].join(' '), 120), on: d, source: 'Contacts' }); });
  birthdays.sort(function (a, b) { return a.on.localeCompare(b.on); });
  var todos = rows('Todos').filter(function (t) { return t.status !== 'Done' && t.due && t.due <= end; })
    .sort(function (a, b) { return String(a.due).localeCompare(String(b.due)); });
  return {
    range: { start: start, end: end, today: today_(), now: now_() },
    schedule: homaToolSchedule_({ start: start, days: days }),
    events: rows('Events').filter(function (e) { return overlaps(e.date, e.endDate || e.date); }).slice(0, 80).map(function (e) { return pack('Events', e, 'id,title,date,endDate,allDay,start,end,category,people,house,location,dropoff,pickup,notes,proposal'); }),
    dinners: rows('Menus').filter(function (m) { return m.date >= start && m.date <= end; }).map(function (m) { var o = pack('Menus', m, 'id,date,day,recipeId,note,cook,skipped,away'); if (m.recipeId) o.recipe = homaCell_(recipes[m.recipeId] || '', 160); return o; }),
    tasks_due: todos.slice(0, 60).map(function (t) { var o = pack('Todos', t, 'id,title,type,amount,due,status,assignee,house,kid,repeat'); if (t.due < today_()) o.overdue = true; return o; }),
    tasks_due_total: todos.length,
    childcare: rows('Childcare').filter(function (c) { return c.date >= start && c.date <= end; }).map(function (c) { return pack('Childcare', c, 'id,date,start,end,task,place,kids,roster,notes,confirmedId'); }),
    trips: rows('Vacations').filter(function (v) { return overlaps(v.from, v.to); }).map(function (v) { return pack('Vacations', v, 'id,name,where,from,to,people,notes'); }),
    school_calendar: rows('SchoolCal').filter(function (s) { return overlaps(s.date, s.endDate || s.date); }).map(function (s) { return pack('SchoolCal', s, 'id,schoolId,date,endDate,title,kind,start,end'); }),
    camps: rows('Camps').filter(function (c) { return overlaps(c.from, c.to); }).map(function (c) { return pack('Camps', c, 'id,name,kids,from,to,days,start,end,location,status'); }),
    birthdays_soon: birthdays.slice(0, 30),
    note: 'Gift ideas are not included here and are often surprises. Tasks list open items due by the end of the range, overdue ones flagged. Query any table for more.'
  };
}

// Dry runs: the same staging functions (and so the same validation) the earlier Homa used before saving.
// Nothing here can commit: homaToolCommit_ is never called, and the write guard is on in case anything tries.
var HOMA2_PROPOSERS_ = {
  propose_checklist_edit: { legacy: 'edit_checklist', fn: function (s, i) { return homaToolListEdit_(s, i); } },
  propose_task_edit: { legacy: 'edit_task', fn: function (s, i) { return homaToolTaskEdit_(s, i); } },
  propose_task_completion: { legacy: 'complete_task', fn: function (s, i) { return homaOpsTaskStatus_(s, i); } },
  propose_event_edit: { legacy: 'edit_event', fn: function (s, i) { return homaOpsEvent_(s, i); } },
  propose_dinner_edit: { legacy: 'edit_dinner', fn: function (s, i) { return homaOpsMeal_(s, i); } },
  propose_grocery_change: { legacy: 'edit_groceries', fn: function (s, i) { return homaOpsGrocery_(s, i); } },
  propose_contacts_and_mailing: { legacy: 'save_contacts_and_mailing', fn: function (s, i) { return homaContactStage_(s, i); } }
};
function homa2ToolSchemas_(me) {
  var state = homa2State_(me, true), defs = homaToolDefinitions_(state, true), out = {};
  Object.keys(HOMA2_PROPOSERS_).forEach(function (name) {
    var d = defs.filter(function (x) { return x.name === HOMA2_PROPOSERS_[name].legacy; })[0];
    if (d) out[name] = { description: String(d.description || ''), input_schema: d.input_schema };
  });
  return { tools: out };
}
function homa2Propose_(me, input) {
  var name = String(input.tool || ''), spec = HOMA2_PROPOSERS_[name];
  if (!spec) throw Error('Unknown proposal type.');
  var state = homa2State_(me, true), args = input.input && typeof input.input === 'object' ? input.input : {};
  if (name === 'propose_contacts_and_mailing') {
    // Address provenance: the agent passes Paul's own words (address_source user_text) or says a photo is in the conversation.
    state.request = 'Please make this change. ' + String(args.user_words || '').slice(0, 4000); state.ownWords = state.request;
    state.photos = args.photo_in_conversation === true ? 1 : 0; delete args.user_words; delete args.photo_in_conversation;
  }
  var staged = spec.fn(state, args), p = state.pending;
  if (!p) throw Error('Nothing to propose.');
  var fieldsOf = function (patch) { return Object.keys(patch || {}).filter(function (k) { return k.charAt(0) !== '_'; }); };
  var pick = function (row, keys) { var o = {}; keys.forEach(function (k) { o[k] = row ? homaCell_(row[k] == null ? '' : row[k], 1500) : ''; }); return o; };
  var change = function (t, id, patch, before) { var keys = fieldsOf(patch); return { table: t, id: id, action: before ? 'update' : 'create', before: before ? pick(before, keys) : null, after: pick(patch, keys) }; };
  var changes = p.contactBatch ? p.ops.map(function (o) { return change(o.table, o.id, o.patch, o.before); }) : [change(p.table, p.id, p.patch, p.before)];
  return { dry_run: true, applied: false, proposal: name, description: String(p.description || staged.summary || ''), changes: changes,
    preview: p.preview || staged.preview || null,
    note: 'DRY RUN. Nothing was saved: Homa 2.0 is in read-only testing, and the server refuses household writes. Show Paul exactly what would change.' };
}

// New records: allowlisted tables and fields, typed values, real people, and a duplicate check.
var HOMA2_NEW_ = {
  Todos: { need: ['title'], fields: 'type,title,amount,where,due,assignee,notes,house,kid,repeat,link' },
  Events: { need: ['title', 'date'], fields: 'title,date,endDate,allDay,start,end,category,people,house,location,dropoff,pickup,notes' },
  Lists: { need: ['title'], fields: 'title,items' },
  Notepad: { need: ['title'], fields: 'title,date,body' },
  Birthdays: { need: ['name', 'date'], fields: 'name,date,notes' },
  Vacations: { need: ['name', 'from', 'to'], fields: 'name,where,from,to,people,notes' },
  Childcare: { need: ['date', 'start', 'end'], fields: 'date,start,end,task,place,kids,notes' },
  Camps: { need: ['name'], fields: 'name,kids,from,to,days,start,end,cost,costPer,location,description,link,status,notes,deposit,depositDue,balance,balanceDue' },
  HouseCards: { need: ['title', 'house'], fields: 'house,kind,title,body,link,everyMonths,nextDue' },
  Recipes: { need: ['name'], fields: 'name,description,unique,pantry,steps,tags,link' },
  Annuals: { need: ['name'], fields: 'name,from,to,when,where,link,notes' },
  Activities: { need: ['name', 'kids', 'days', 'start', 'end'], fields: 'name,kids,days,start,end,from,until,location,teacher,dropoff,pickup,house,notes' }
};
function homa2ProposeNew_(state, input) {
  var t = String(input.table || ''), spec = HOMA2_NEW_[t], f = input.fields && typeof input.fields === 'object' ? input.fields : {};
  if (!spec) throw Error('New records can be proposed for: ' + Object.keys(HOMA2_NEW_).join(', ') + '. Use propose_contacts_and_mailing for the address book and propose_grocery_change for groceries.');
  var allowed = spec.fields.split(','), row = {}, warnings = [];
  Object.keys(f).forEach(function (k) {
    if (allowed.indexOf(k) < 0) throw Error('Field ' + k + ' cannot be set on a new ' + t + ' record. Allowed: ' + spec.fields + '.');
    var v = f[k]; if (Array.isArray(v) && k === 'items') v = JSON.stringify(v.map(function (x) { return { k: id_(), t: homaOpsText_(x, 300, false), d: 0 }; }));
    if (typeof v === 'number' || typeof v === 'boolean') v = String(v === true ? '1' : v === false ? '' : v);
    if (typeof v !== 'string') throw Error('Use text values (field ' + k + ').');
    row[k] = homaCell_(v.trim(), k === 'body' || k === 'steps' || k === 'items' ? 8000 : 1500);
  });
  spec.need.forEach(function (k) { if (!row[k]) throw Error('A new ' + t + ' record needs ' + spec.need.join(', ') + '.'); });
  ['date', 'endDate', 'from', 'to', 'due', 'until', 'depositDue', 'balanceDue', 'nextDue'].forEach(function (k) {
    if (row[k] && !isDate_(row[k]) && !(t === 'Birthdays' && /^\d{2}-\d{2}$/.test(row[k]))) throw Error(k + ' must be YYYY-MM-DD.');
  });
  ['start', 'end'].forEach(function (k) { if (row[k] && !hm_(row[k])) throw Error(k + ' must be HH:MM (24-hour).'); });
  if (row.start && row.end && row.end <= row.start) throw Error('End must be after start.');
  if (row.from && row.to && row.to < row.from) throw Error('The end date is before the start date.');
  if (row.endDate && row.date && row.endDate < row.date) throw Error('endDate is before date.');
  if (row.assignee && ADULTS.indexOf(row.assignee) < 0) throw Error('Assignee must be ' + ADULTS.join(' or ') + ' (or blank).');
  ['dropoff', 'pickup'].forEach(function (k) { if (row[k] && rides_().indexOf(row[k]) < 0) throw Error(k + ' must be one of: ' + rides_().join(', ') + '.'); });
  if (row.kids || row.kid) { var kids = kidNames_(); list_(row.kids || row.kid).forEach(function (k) { if (kids.indexOf(k) < 0) throw Error('Unknown child: ' + k + '. Children: ' + kids.join(', ') + '.'); }); }
  if (row.date && row.date < today_() && t !== 'Birthdays') warnings.push('The date is in the past.');
  var title = normName_(row.title || row.name || ''), when = row.date || row.due || row.from || '';
  var dup = title && rows_(t).filter(function (x) { return state.visible(t, x) && normName_(x.title || x.name || '') === title && String(x.date || x.due || x.from || '') === when && x.status !== 'Done'; })[0];
  if (dup) throw Error('A matching ' + t + ' record already exists (id ' + dup.id + '). Propose an edit instead of a duplicate.');
  return { dry_run: true, applied: false, proposal: 'propose_new_record', description: 'New ' + t + ': ' + homaCell_(row.title || row.name || '', 160), changes: [{ table: t, id: '(new)', action: 'create', before: null, after: row }], warnings: warnings,
    note: 'DRY RUN. Nothing was saved: Homa 2.0 is in read-only testing, and the server refuses household writes.' };
}

/** Seed for the new memory store: active memories and shared assistant rules (never private ones). */
function homa2MemoryExport_(state) {
  var mem = homaMemories_().map(function (m) { return { kind: m.kind, area: m.area, subject: m.subject, text: homaCell_(m.text, 600), updated: m.updated || m.created }; });
  var rules = homaToolRows_(state, 'ai_rules').filter(function (r) { return String(r.active) !== '0' && String(r.active).toLowerCase() !== 'false'; }).map(function (r) { return { area: r.area, text: homaCell_(r.text, 600), created: r.created_at }; });
  return { memories: mem.slice(0, 300), rules: rules.slice(0, 200), exported: now_() };
}

function homa2Notify_(me, input) {
  var title = String(input.title || 'Homa').replace(/[\r\n]+/g, ' ').slice(0, 60), body = String(input.body || '').replace(/\s+/g, ' ').trim().slice(0, 180);
  if (!body) throw Error('Nothing to send.');
  var key = 'homa2|push|' + String(input.ref || '').slice(0, 80), cache = CacheService.getScriptCache();
  if (input.ref && cache.get(key)) return { sent: false, duplicate: true };
  var r = typeof pushQueue_ === 'function' ? pushQueue_(me, title, body, true) : '';
  if (input.ref) cache.put(key, '1', 21600);
  return { sent: r === 'app push', via: r || 'none' };
}

/** For Claude's test runs: a hash of every household tab, to prove nothing changed. Read only. */
function homa2Fingerprint_() {
  var skip = /^(?:Settings|homa_.*|ai_requests|NeedsReview|ideas)$/, out = {}, all = [];
  ss_().getSheets().forEach(function (sh) {
    var name = sh.getName(); if (skip.test(name)) return;
    var v = sh.getDataRange().getValues(), h = homa2Sha_(JSON.stringify(v));
    out[name] = { rows: Math.max(0, v.length - 1), hash: h.slice(0, 16) }; all.push(name + ':' + h);
  });
  return { tables: out, combined: homa2Sha_(all.sort().join('|')).slice(0, 24), at: now_() };
}
