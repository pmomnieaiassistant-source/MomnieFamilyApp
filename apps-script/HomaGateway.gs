/**
 * Homa 2.0 gateway (script 4.00, Dec 2026).
 *
 * Homa 2.0 runs as a Claude Managed Agent. Its tools are served by the Momnie bridge on Vercel
 * (api/homa/mcp.js), which calls this gateway with a signed request. This is the only way the new agent
 * reaches household data:
 *   - Every operation except push runs with _homa2Guard on. While it is on, the Sheet write helpers
 *     (put_, del_, new tabs from sh_, the id/header housekeeping in rows_) refuse to write. Changes are staged
 *     and validated with the staging functions of the earlier Homa tools while the guard is on.
 *   - Saving (4.02, Paul's call Dec 10 2026): apply, create and undo commit a validated change, and only when
 *     the Settings row app|homa2.write names the person and the call comes from Paul's own conversation
 *     (scope main; test conversations always dry-run). The guard is lifted for that one commit, under the
 *     script lock, through the same commit functions and app write path as before, with a Feed entry and an
 *     undo copy (6 hours).
 *   - Bills (4.03): complete marks any to-do done the way the app's Mark paid / Mark done does (paid amount,
 *     the next copy of a repeating to-do, upkeep dates, childcare pay), with undo.
 *   - Deletes (4.03, Paul's call Dec 10 2026: deleting needs his approval): delete_request only checks the
 *     record and holds the deletion for 24 hours. Nothing is deleted until Paul taps Approve in the app, which
 *     reaches delete_approve through the bridge's control endpoint with his app token; the agent has no tool
 *     for that operation. An approved delete can be undone for 6 hours.
 *   - The same privacy rules as before (homaToolPolicy_, HOMA_READ_FIELDS_): no PrivateMessages, no items
 *     one parent keeps private, no passcodes, keys or push tokens (Settings is allowlisted).
 *   - Paul only while Homa 2.0 is being tested (HOMA2_USERS_). Turn it on or off with the Settings row
 *     app|homa2.on (Paul's name, or blank). Blank sends Paul back to the earlier Homa at his next sync.
 * Shared secret: HOMA_BRIDGE_SECRET (Script property), or else one derived from ANTHROPIC_API_KEY, so the
 * bridge and this script agree when both hold the same Anthropic key. See docs/HOMA-2.md.
 */
var _homa2Guard = false;
var _homa2Fam = false;   // set while an operation runs for the shared family chat (4.07)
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
  var fam = homa2FamilyOn_(me);
  if (!fam && !homa2On_(me)) return null;
  try {
    var cache = CacheService.getScriptCache(), url = cache.get('homa2|url');
    if (url === null) { url = String(setting_('app|homa2.url', '') || HOMA2_URL_DEFAULT_); cache.put('homa2|url', url, 300); }
    // The shared family chat (4.07): a family token instead of the personal one. It cannot open anyone's own Homa conversation.
    if (fam) return { on: true, family: true, url: url, token: homa2Token_(me, 'family', false), exp: Date.now() + HOMA2_TOKEN_MS_, since: homa2FamilySince_(), write: homa2WriteOn_(me) };
    return { on: true, url: url, token: homa2Token_(me, 'main', false), exp: Date.now() + HOMA2_TOKEN_MS_ };
  } catch (e) { return { on: false, error: 'Homa 2.0 is not configured on the server yet.' }; }
}
/** The earlier Homa (before 2.0) is retired for everyone (Paul's call, Dec 16 2026, script 4.13). Its chat, questions,
 *  research jobs, memory bank and pilot calls are refused; Homa 2.0 does this work through the gateway.
 *  Kept: "Fill it in" on new forms (saves nothing until Save), the Feed notes, Today cards, tradition questions and public dates. */
var HOMA_LEGACY_ACTIONS_ = ['ai_answer', 'ai_after', 'homa_enqueue', 'homa_offer', 'ai_convo', 'ai_all', 'homa_job_receipt', 'homa_cancel',
  'homa_thread_title', 'homa_bank_list', 'homa_bank_change', 'homa_managed_test', 'homa_managed_status', 'homa_managed_start', 'homa_managed_toggle'];
function homa2LegacyBlocked_(b, me) {
  var a = String(b.action || '');
  if (HOMA_LEGACY_ACTIONS_.indexOf(a) >= 0) return true;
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
    // 4.07: the same one-time code can also give family-chat tokens for Paul and Shana, so the bridge's family boundaries
    // (no personal history, stream or send; Undo / Approve as that parent) can be checked live. They expire in an hour.
    var fam = b.family === true ? { Paul: homa2Token_('Paul', 'family', false, 3600 * 1000), Shana: homa2Token_('Shana', 'family', false, 3600 * 1000) } : undefined;
    return { ok: true, token: homa2Token_('Paul', 'eval', true, 4 * 3600 * 1000), family: fam };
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
  if (_homa2Fam) {
    // The shared family chat: both parents read Homa's answers, so Homa sees only what both of them may see. No gift ideas
    // someone else added for a parent (surprises), and no one-person Homa conversations (solo threads), whoever asks.
    var pols = ADULTS.map(function (p) { return homaToolPolicy_(p); });
    visible = function (t, x) {
      if (t === 'gifts' && ADULTS.indexOf(x.recipient) >= 0 && x.added_by !== x.recipient) return false;
      if (t === 'ai_requests' && homaSoloThread_(x.id)) return false;
      return pols.every(function (f) { return f(t, x); });
    };
    me = me || ADULTS[0];
  }
  return { me: me, request: write ? 'Please make this change.' : '', nativeContact: false, readOnly: !write, job: null, visible: visible, read: read,
    memoryRead: Object.create(null), photos: 0, turnId: 'h2' + id_(), pending: null, triage: null, escalations: [], learned: [], homa2: true };
}

function homa2Op_(op, input) {
  var me = HOMA2_USERS_[0];
  input = input && typeof input === 'object' ? input : {};
  if (op === 'notify') return homa2Notify_(me, input);              // push to Paul's phone; no household data
  // The shared family chat (4.07): calls from the family conversation (tools) or from a parent's family token (control).
  var via = String(input._via || ''), asUser = String(input.as_user || '');
  delete input._via; delete input.as_user;
  var fam = via === 'family' || input.scope === 'family';
  if (fam) {
    if (!homa2FamilyOn_()) throw Error('The shared family chat with Homa is switched off.');
    if (['apply', 'create', 'complete', 'rides', 'undo', 'delete_request', 'delete_approve', 'delete_cancel'].indexOf(op) >= 0) input.scope = 'family';
    // Who is asking: a parent's own app token for Undo / Approve / Keep it (as_user, set by the bridge from the token),
    // otherwise the sender of the message Homa is answering right now. Never anyone the agent names.
    me = HOMA2_FAMILY_CONTROL_OPS_.indexOf(op) >= 0 && asUser ? (homa2FamilyOn_(asUser) ? asUser : '') : homa2FamilyRequester_();
    // Approve / Keep it only ever come from a parent's tap (their own token); Homa's tools have no way to approve.
    if ((HOMA2_FAMILY_CONTROL_OPS_.indexOf(op) >= 0 && !me) || ((op === 'delete_approve' || op === 'delete_cancel') && !asUser)) throw Error('Not allowed.');
  }
  if (op === 'family_next' || op === 'family_reply' || op === 'family_peek') return homa2FamilyOp_(op, input);
  _homa2Guard = true;
  try {
    _homa2Fam = fam;
    // The family chat starts fresh: no earlier Homa conversations or notes (they may hold one parent's own requests).
    if (fam && ['memory_search', 'memory_export', 'notify'].indexOf(op) >= 0) throw Error('Not available in the shared family chat. Earlier Homa conversations stay private.');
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
      case 'apply': return homa2Apply_(me, input);
      case 'create': return homa2Create_(me, input);
      case 'undo': return homa2Undo_(me, input);
      case 'complete': return homa2Complete_(me, input);
      case 'rides': return homa2Rides_(me, input);
      case 'delete_request': return homa2DeleteRequest_(me, input);
      case 'delete_approve': return homa2DeleteApprove_(me, input);
      case 'delete_cancel': return homa2DeleteCancel_(me, input);
      case 'tool_schemas': return homa2ToolSchemas_(me);
      case 'memory_export': return homa2MemoryExport_(homa2State_(me));
      case 'fingerprint': return homa2Fingerprint_();
    }
    throw Error('Unknown operation.');
  } finally { _homa2Guard = false; _homa2Fam = false; }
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
  birthdayRecords_().forEach(function (b) { var d=soon(b.date); if(d&&state.visible('Birthdays',b))birthdays.push({name:homaCell_(b.name,120),on:d,source:'Birthdays',id:b.id}); });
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

// Changes: the same staging functions (and so the same validation) the earlier Homa used before saving.
// Only homa2Apply_ commits (homaToolCommit_), and only when saving is on for a main-scope call.
var HOMA2_PROPOSERS_ = {
  propose_checklist_edit: { legacy: 'edit_checklist', fn: function (s, i) { return homaToolListEdit_(s, i); } },
  propose_task_edit: { legacy: 'edit_task', fn: function (s, i) { return homaToolTaskEdit_(s, i); } },
  propose_task_completion: { legacy: 'complete_task', fn: function (s, i) { return homaOpsTaskStatus_(s, i); } },
  propose_birthday_edit: { legacy: 'edit_birthday', fn: function (s, i) { return homaToolBirthdayEdit_(s, i); } },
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
function homa2Stage_(me, input) {
  var name = String(input.tool || ''), spec = HOMA2_PROPOSERS_[name];
  if (!spec) throw Error('Unknown proposal type.');
  var state = homa2State_(me, true), args = input.input && typeof input.input === 'object' ? input.input : {};
  if (name === 'propose_contacts_and_mailing') {
    // Address provenance: the agent passes Paul's own words (address_source user_text) or says a photo is in the conversation.
    state.request = 'Please make this change. ' + String(args.user_words || '').slice(0, 4000); state.ownWords = state.request;
    state.photos = args.photo_in_conversation === true ? 1 : 0; delete args.user_words; delete args.photo_in_conversation;
  }
  var staged = spec.fn(state, args), p = state.pending;
  if (!p) throw Error('Nothing to change.');
  var fieldsOf = function (patch) { return Object.keys(patch || {}).filter(function (k) { return k.charAt(0) !== '_'; }); };
  var pick = function (row, keys) { var o = {}; keys.forEach(function (k) { o[k] = row ? homaCell_(row[k] == null ? '' : row[k], 1500) : ''; }); return o; };
  var change = function (t, id, patch, before) { var keys = fieldsOf(patch); return { table: t, id: id, action: before ? 'update' : 'create', before: before ? pick(before, keys) : null, after: pick(patch, keys) }; };
  var list = p.contactBatch ? p.ops.map(function (o) { return { table: o.table, id: o.id, patch: o.patch, before: o.before }; }) : [{ table: p.table, id: p.id, patch: p.patch, before: p.before }];
  // Undo copy: for each record, the fields this change sets, as they were and as they will be (null before = new record).
  var undo = list.map(function (o) { var keys = fieldsOf(o.patch); return { t: o.table, id: o.id, before: o.before ? homa2Raw_(o.before, keys) : null, after: homa2Raw_(o.patch, keys) }; });
  return { name: name, state: state, staged: staged, undo: undo, result: { proposal: name, description: String(p.description || staged.summary || ''), changes: list.map(function (o) { return change(o.table, o.id, o.patch, o.before); }), preview: p.preview || staged.preview || null } };
}
function homa2Raw_(row, keys) { var o = {}; keys.forEach(function (k) { o[k] = row[k] == null ? '' : String(row[k]); }); return o; }
function homa2DryRun_(r, why) { return Object.assign({ dry_run: true, applied: false }, r, { note: why }); }
var HOMA2_NOT_SAVED_TEST_ = 'DRY RUN (test conversation). Nothing was saved: test conversations never change household records. Show what would change.';
var HOMA2_NOT_SAVED_OFF_ = 'NOT SAVED. Saving is switched off for Homa right now (Settings app|homa2.write), so this was only checked. Tell Paul what would change and that he can make it in the app.';
function homa2Propose_(me, input) { return homa2DryRun_(homa2Stage_(me, input).result, 'DRY RUN. Nothing was saved. Show Paul exactly what would change.'); }
/** Saving: on for the people named in Settings app|homa2.write (and only while Homa 2.0 is on for them). */
function homa2WriteOn_(me) {
  if (!homa2On_(me) && !homa2FamilyOn_(me)) return false;
  var cache = CacheService.getScriptCache(), v = cache.get('homa2|write');
  if (v === null) { v = String(setting_('app|homa2.write', '') || ''); cache.put('homa2|write', v, 60); }
  return list_(v).indexOf(me) >= 0;
}
function homa2NotSaved_(me, input) {
  if (input.scope === 'family') return !me ? HOMA2_NOT_SAVED_NOBODY_ : !homa2WriteOn_(me) ? HOMA2_NOT_SAVED_PERSON_.replace(/\{who\}/g, me) : '';
  return input.scope !== 'main' ? HOMA2_NOT_SAVED_TEST_ : !homa2WriteOn_(me) ? HOMA2_NOT_SAVED_OFF_ : '';
}
var HOMA2_NOT_SAVED_NOBODY_ = 'NOT SAVED. There is no current request from Paul or Shana, so nothing can be saved. Say what would change.';
var HOMA2_NOT_SAVED_PERSON_ = 'NOT SAVED. Homa saves changes only for the people named in Settings (app|homa2.write), and {who} is not one of them. Nothing was changed. Tell {who} what would change and that they can make it in the app (or ask Paul).';
var HOMA2_UNDO_S_ = 6 * 3600;
/** Runs one commit with the guard lifted, under the script lock, then tells the apps to refresh and keeps an undo copy. */
function homa2Commit_(me, fn, undo, summary) {
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  var r;
  _homa2Guard = false;
  try { r = fn(); bumpVer_(); } finally { _homa2Guard = true; lock.releaseLock(); }
  var uid = (id_() + id_()).replace(/[^a-z0-9]/gi, '');
  try { CacheService.getScriptCache().put('homa2|undo|' + uid, JSON.stringify({ me: me, at: now_(), summary: String(summary || '').slice(0, 300), ops: undo }), HOMA2_UNDO_S_); } catch (e) { uid = ''; }
  return { r: r || {}, undo_id: uid };
}
function homa2Apply_(me, input) {
  var s = homa2Stage_(me, input), why = homa2NotSaved_(me, input);
  if (why) return homa2DryRun_(s.result, why);
  var c = homa2Commit_(me, function () { return homaToolCommit_(s.state); }, s.undo, s.result.description);
  return Object.assign({ applied: true, saved: true }, s.result, { summary: String(c.r.summary || s.result.description || ''), question: c.r.question || '', undo_id: c.undo_id,
    note: 'SAVED. The change is in the app now. Tell Paul in one short line what you changed; he can tap Undo on the change card (or ask you to undo it) for the next 6 hours.' });
}
function homa2Create_(me, input) {
  var state = homa2State_(me), r = homa2ProposeNew_(state, input), why = homa2NotSaved_(me, input);
  delete r.dry_run; delete r.applied; delete r.note;
  if (why) return homa2DryRun_(r, why);
  var t = String(input.table), row = Object.assign({}, r.changes[0].after, { id: id_() }), keys = Object.keys(r.changes[0].after);
  var c = homa2Commit_(me, function () {
    write_({ ops: [{ t: t, row: row }] }, me);
    var saved = get_(t, row.id); if (!saved) throw Error('The new record could not be verified. Check the app before retrying.');
    try { homaOpsAudit_(state, { table: t, id: row.id, patch: row }, r.description); log_('Assistant', { type: 'homa_edit', text: r.description, cat: 'convo', table: t, ref: row.id }); } catch (e) {}
    return { summary: r.description };
  }, [{ t: t, id: row.id, before: null, after: homa2Raw_(row, keys) }], r.description);
  r.changes[0].id = row.id;
  return Object.assign({ applied: true, saved: true }, r, { summary: r.description, undo_id: c.undo_id,
    note: 'SAVED. The new record is in the app now. Tell Paul in one short line what you added; he can tap Undo on the change card (or ask you to undo it) for the next 6 hours.' });
}
/** Puts back what one saved change replaced (or removes a record Homa created), if nobody has changed it since. */
function homa2Undo_(me, input) {
  if (input.scope === 'family' ? !homa2WriteOn_(me) : (input.scope !== 'main' || !homa2On_(me))) throw Error(input.scope === 'family' ? 'Only someone Homa saves changes for can undo them.' : 'Undo is only available in Paul\'s own Homa conversation.');
  var uid = String(input.undo_id || ''), cache = CacheService.getScriptCache(), raw = /^[a-z0-9]{8,64}$/i.test(uid) ? cache.get('homa2|undo|' + uid) : null;
  if (!raw) throw Error('This change can no longer be undone from Homa (undo lasts 6 hours, once). Change it in the app instead.');
  var u = JSON.parse(raw);
  u.ops.forEach(function (o) {
    var cur = get_(o.t, o.id);
    if (o.deleted) { if (cur) throw Error('That record is back already, so nothing was undone.'); return; }
    if (!cur) throw Error('That record is no longer there, so nothing was undone.');
    Object.keys(o.after).forEach(function (k) { if (k !== 'id' && String(cur[k] == null ? '' : cur[k]) !== String(o.after[k])) throw Error('That record has changed since Homa saved it, so nothing was undone. Check it in the app.'); });
  });
  homa2Commit_(me, function () {
    u.ops.slice().reverse().forEach(function (o) {
      if (o.deleted) {
        // A deleted record comes back as it was. Its calendar copy was removed, so an event gets a new one.
        var back = Object.assign({}, o.before, { id: o.id }); if (o.t === 'Events') back.gcalId = '';
        write_({ ops: [{ t: o.t, row: back }] }, me);
      } else if (o.before) {
        write_({ ops: [{ t: o.t, row: Object.assign({}, o.before, { id: o.id }) }] }, me);
        if (o.t === 'Todos' && o.before.status !== undefined && o.before.status !== 'Done' && get_('Settings', 'app|beta.doneAt|' + o.id)) del_('Settings', 'app|beta.doneAt|' + o.id);
      } else write_({ ops: [{ t: o.t, del: o.id }] }, me);
    });
    try { log_('Assistant', { type: 'homa_edit', text: 'Undid: ' + u.summary, cat: 'convo', table: u.ops[0].t, ref: u.ops[0].id }); } catch (e) {}
  }, [], '');
  cache.remove('homa2|undo|' + uid);
  if (input.scope === 'family') homa2FamilyCardMark_(input.card, 'undo_id', uid, { state: 'undone', by: me });
  return { undone: true, summary: 'Undid: ' + u.summary };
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
  if (!spec) throw Error('New records can be proposed for: ' + Object.keys(HOMA2_NEW_).join(', ') + '. Use change_address_book for the address book and change_groceries for groceries.');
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
  if(t==='Birthdays'){birthdayDate_(row.date);var existing=rows_(t).filter(function(b){return state.visible(t,b)&&birthdayKey_(b.name)===birthdayKey_(row.name);});if(existing.length)throw Error('A birthday with this name already exists. Query Birthdays and change its existing record instead of adding another.');}
  var title = normName_(row.title || row.name || ''), when = row.date || row.due || row.from || '';
  var dup = title && rows_(t).filter(function (x) { return state.visible(t, x) && normName_(x.title || x.name || '') === title && String(x.date || x.due || x.from || '') === when && x.status !== 'Done'; })[0];
  if (dup) throw Error('A matching ' + t + ' record already exists (id ' + dup.id + '). Propose an edit instead of a duplicate.');
  return { dry_run: true, applied: false, proposal: 'propose_new_record', description: 'New ' + t + ': ' + homaCell_(row.title || row.name || '', 160), changes: [{ table: t, id: '(new)', action: 'create', before: null, after: row }], warnings: warnings,
    note: 'DRY RUN. Nothing was saved. Show Paul exactly what would change.' };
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

// ---------- Completing any to-do, bills included (4.03) ----------
// The same steps as the app's Mark paid / Mark done (index.html A.todoDone): paid amount, the next copy of a
// repeating to-do, the next date of an upkeep card, and the amount paid on a childcare job.
function homa2AddMonths_(d, n) {
  var p = String(d).split('-').map(Number), x = new Date(Date.UTC(p[0], p[1] - 1 + n, p[2]));
  return x.toISOString().slice(0, 10);
}
function homa2RepNext_(d, r) {
  var old = { daily: '1 day', weekly: '1 week', monthly: '1 month', yearly: '1 year' };
  var m = String(old[r] || r || '').trim().toLowerCase().match(/^(\d+)\s*(day|week|month|year)s?$/);
  if (!m || !(+m[1] > 0)) return '';
  var n = +m[1];
  return m[2] === 'day' ? addDays_(d, n) : m[2] === 'week' ? addDays_(d, 7 * n) : homa2AddMonths_(d, m[2] === 'month' ? n : 12 * n);
}
function homa2Complete_(me, input) {
  var state = homa2State_(me, true), id = String(input.task_id || ''), r = homaToolTarget_(state, 'Todos', id, 'task_status');
  if (r.type === 'question') throw Error('Questions are answered in the app.');
  if (typeof input.done !== 'boolean') throw Error('Specify done: true or false.');
  var done = input.done, pay = r.type === 'bill' || r.type === 'paycare', t = today_();
  if ((r.status === 'Done') === done) throw Error('Already set that way.');
  var patch = { status: done ? 'Done' : 'Open', doneOn: done ? t : '', doneBy: done ? me : '' }, ops = [], extra = [];
  if (done && input.amount_paid != null && input.amount_paid !== '') {
    var a = String(input.amount_paid).replace(/[$,\s]/g, '');
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(a)) throw Error('amount_paid must be a number such as 125.40.');
    if (!pay) throw Error('Only bills and payments take an amount.');
    patch.amount = a;
  }
  if (done && r.type === 'paycare') {
    if (patch.amount == null) { if (!r.amount) throw Error('Ask Paul how much he paid, then pass amount_paid.'); patch.amount = String(r.amount); }
    var cid = String(r.source || '').split(':')[1], cc = cid && get_('Childcare', cid);
    if (cc) extra.push({ t: 'Childcare', before: cc, patch: { paidAmount: patch.amount, paidOn: t } });
  }
  var next = null;
  if (done && r.repeat) {
    var due = homa2RepNext_(r.due || t, r.repeat), guard = 0;
    while (due && due <= t && guard++ < 1000) due = homa2RepNext_(due, r.repeat);
    if (due) {
      next = {}; Object.keys(r).forEach(function (k) { if (k.charAt(0) !== '_') next[k] = r[k] == null ? '' : String(r[k]); });
      Object.assign(next, { id: id_(), due: due, status: 'Open', doneOn: '', doneBy: '', created: '' });
    }
  }
  if (done && String(r.source || '').indexOf('upkeep:') === 0) {
    var h = get_('HouseCards', String(r.source).slice(7));
    if (h && +h.everyMonths) extra.push({ t: 'HouseCards', before: h, patch: { nextDue: homa2AddMonths_(h.nextDue && h.nextDue > t ? h.nextDue : t, +h.everyMonths) } });
  }
  var amt = patch.amount != null ? patch.amount : r.amount;
  var desc = (done ? (pay ? 'Marked paid: ' : 'Completed: ') : 'Reopened: ') + homaCell_(r.title, 120) + (done && pay && amt ? ' ($' + amt + ')' : '') +
    (next ? '. Next one due ' + next.due : '') + '.';
  var keys = Object.keys(patch), pick = function (row, ks) { var o = {}; ks.forEach(function (k) { o[k] = row ? homaCell_(row[k] == null ? '' : row[k], 300) : ''; }); return o; };
  var changes = [{ table: 'Todos', id: r.id, action: 'update', before: pick(r, keys), after: pick(patch, keys) }];
  extra.forEach(function (x) { var ks = Object.keys(x.patch); changes.push({ table: x.t, id: x.before.id, action: 'update', before: pick(x.before, ks), after: pick(x.patch, ks) }); });
  if (next) changes.push({ table: 'Todos', id: next.id, action: 'create', before: null, after: pick(next, ['title', 'due', 'amount', 'repeat']) });
  var result = { proposal: 'complete_task', description: desc, changes: changes }, why = homa2NotSaved_(me, input);
  if (why) return homa2DryRun_(result, why);
  var undo = [{ t: 'Todos', id: r.id, before: homa2Raw_(r, keys), after: homa2Raw_(patch, keys) }];
  extra.forEach(function (x) { var ks = Object.keys(x.patch); undo.push({ t: x.t, id: x.before.id, before: homa2Raw_(x.before, ks), after: homa2Raw_(x.patch, ks) }); });
  if (next) undo.push({ t: 'Todos', id: next.id, before: null, after: homa2Raw_(next, ['title', 'due', 'status']) });
  var c = homa2Commit_(me, function () {
    var cur = get_('Todos', r.id);
    if (!cur || String(cur.status || '') !== String(r.status || '')) throw Error('That task changed while I was working. Nothing was saved; ask again.');
    var w = [{ t: 'Todos', row: Object.assign({ id: r.id }, patch) }];
    extra.forEach(function (x) { w.push({ t: x.t, row: Object.assign({ id: x.before.id }, x.patch) }); });
    if (next) w.push({ t: 'Todos', row: next });
    write_({ ops: w }, me);
    if (done) put_('Settings', { id: 'app|beta.doneAt|' + r.id, value: String(Date.now()) });
    else if (get_('Settings', 'app|beta.doneAt|' + r.id)) del_('Settings', 'app|beta.doneAt|' + r.id);
    try { homaOpsAudit_(state, { table: 'Todos', id: r.id, patch: patch }, desc); log_('Assistant', { type: 'homa_edit', text: desc, cat: pay ? 'bills' : 'convo', amount: done && pay ? amt || '' : '', table: 'Todos', ref: r.id }); } catch (e) {}
    return { summary: desc };
  }, undo, desc);
  return Object.assign({ applied: true, saved: true }, result, { summary: desc, undo_id: c.undo_id,
    note: 'SAVED. Tell Paul in one short line what you marked; he can tap Undo on the change card (or ask you to undo it) for the next 6 hours.' });
}

// ---------- Deleting, only with Paul's approval (4.03) ----------
// Homa asks; the app shows the record with Approve and Keep it. Only the app's Approve (control endpoint, Paul's
// app token) reaches delete_approve. Linked rows go too, as in the app (Links, open to-dos made for childcare or
// a camp). Records with photos, activities, the address book, mailings, gift ideas and Settings are not deletable here.
var HOMA2_DELETABLE_ = ['Todos', 'Events', 'Lists', 'Notepad', 'Birthdays', 'Vacations', 'Childcare', 'Camps', 'HouseCards', 'Recipes', 'Annuals'];
var HOMA2_DEL_S_ = 24 * 3600;
function homa2Whole_(row) { var o = {}; Object.keys(row || {}).forEach(function (k) { if (k.charAt(0) !== '_') o[k] = row[k] == null ? '' : String(row[k]); }); return o; }
function homa2DeletePlan_(me, input) {
  var t = String(input.table || ''), id = String(input.id || '');
  if (HOMA2_DELETABLE_.indexOf(t) < 0) throw Error('Homa can ask to delete records in: ' + HOMA2_DELETABLE_.join(', ') + '. Anything else is deleted in the app.');
  var state = homa2State_(me), r = get_(t, id);
  if (!r || !state.visible(t, r)) throw Error('No such record. Query it first and use its id.');
  if (t === 'Todos' && r.type === 'question') throw Error('Questions are handled in the app.');
  if (t === 'Events' && (r.proposal === 'pending' || r.counter)) throw Error('Pending event proposals are handled in Planner.');
  if (t === 'Events' && r.gcalId) { var e = gcalEvent_(r.gcalId); if (e && e.isRecurringEvent()) throw Error('This event is linked to a repeating calendar series. Delete it in Planner.'); }
  if (rows_('Photos').some(function (p) { return p.table === t && p.ref === id; })) throw Error('This record has photos saved on it. Delete it in the app so the photos are handled too.');
  var go = [{ t: t, row: r }];
  if (t === 'Childcare') rows_('Todos').forEach(function (x) { if (x.source === 'findcare:' + id && x.status !== 'Done') go.push({ t: 'Todos', row: x }); });
  if (t === 'Camps') rows_('Todos').forEach(function (x) { if (String(x.source || '').indexOf('camp:' + id + ':') === 0 && x.status !== 'Done') go.push({ t: 'Todos', row: x }); });
  rows_('Links').forEach(function (l) { if ((l.aTable === t && l.aRef === id) || (l.bTable === t && l.bRef === id)) go.push({ t: 'Links', row: l }); });
  var title = homaCell_(r.title || r.name || r.date || id, 120);
  var when = t === 'Events' ? ' on ' + r.date + (r.start ? ' at ' + r.start : '') : t === 'Todos' && r.due ? ' (due ' + r.due + ')' : '';
  var kind = { Todos: r.type === 'bill' ? 'bill' : 'to-do', Events: 'event', Lists: 'list', Notepad: 'note', Birthdays: 'birthday', Vacations: 'trip', Childcare: 'childcare request', Camps: 'camp', HouseCards: 'house card', Recipes: 'recipe', Annuals: 'tradition' }[t];
  var others = go.length - 1 - go.filter(function (g) { return g.t === 'Links'; }).length;
  var desc = 'Delete the ' + kind + ' "' + title + '"' + when + (others ? ', and ' + others + ' open to-do' + (others > 1 ? 's' : '') + ' made for it' : '') + '.';
  var show = {}; ['title', 'name', 'type', 'amount', 'date', 'start', 'end', 'due', 'from', 'to', 'location', 'assignee', 'notes'].forEach(function (k) { if (r[k]) show[k] = homaCell_(r[k], 300); });
  return { t: t, id: id, go: go, desc: desc, result: { proposal: 'delete_record', description: desc, changes: [{ table: t, id: id, action: 'delete', before: show, after: null }] } };
}
// Deletes (4.10, Paul's call Dec 10 2026: "as long as there's an undo", with a double check against losing a lot of data):
// a delete is saved straight away with Undo, like any other change. A big one needs a parent's Approve tap: more than
// HOMA2_DEL_BULK_ records at once (linked to-dos count), or more than HOMA2_DEL_HOUR_ records deleted by Homa in an hour.
var HOMA2_DEL_BULK_ = 5, HOMA2_DEL_HOUR_ = 10;
function homa2DelRecent_(add) {
  var cache = CacheService.getScriptCache(), now = Date.now(), list = [];
  try { list = JSON.parse(cache.get('homa2|delrecent') || '[]').filter(function (x) { return now - x.at < 3600e3; }); } catch (e) { list = []; }
  if (add) { list.push({ at: now, n: add }); cache.put('homa2|delrecent', JSON.stringify(list), 3600); }
  return list.reduce(function (a, x) { return a + (+x.n || 0); }, 0);
}
function homa2DeleteRequest_(me, input) {
  var p = homa2DeletePlan_(me, input), why = homa2NotSaved_(me, input);
  if (why) return homa2DryRun_(p.result, why.replace('Nothing was saved', 'Nothing was deleted'));
  var d = { me: me, t: p.t, id: p.id, desc: p.desc, rows: p.go.map(function (g) { return { t: g.t, row: homa2Whole_(g.row) }; }) };
  var n = d.rows.filter(function (g) { return g.t !== 'Links'; }).length, recent = homa2DelRecent_(0);
  if (n <= HOMA2_DEL_BULK_ && recent + n <= HOMA2_DEL_HOUR_) {
    var done = homa2DeleteRun_(me, d, input);
    return Object.assign({ applied: true, saved: true, deleted: true }, p.result, { summary: done.summary, undo_id: done.undo_id,
      note: 'DELETED. Tell them in one short line what you deleted; they can tap Undo on the change card (or ask you to undo it) for the next 6 hours.' });
  }
  var aid = (id_() + id_()).replace(/[^a-z0-9]/gi, '');
  CacheService.getScriptCache().put('homa2|del|' + aid, JSON.stringify(d), HOMA2_DEL_S_);
  var big = n > HOMA2_DEL_BULK_ ? 'This removes ' + n + ' records at once' : 'Homa has already deleted ' + recent + ' records in the last hour';
  return Object.assign({ pending_approval: true, applied: false }, p.result, { approval_id: aid,
    note: 'NOT DELETED YET: ' + big + ', so a parent must tap Approve on the card in the app (within 24 hours). Tell them in one short line what will be deleted and why it needs their tap. You cannot approve it yourself.' });
}
/** Deletes the planned rows (after checking nothing changed) as one change with Undo. */
function homa2DeleteRun_(me, d, input) {
  d.rows.forEach(function (g) {
    var cur = get_(g.t, g.row.id);
    if (!cur) throw Error('That record is already gone.');
    var now = homa2Whole_(cur);
    if (Object.keys(g.row).some(function (k) { return String(now[k] == null ? '' : now[k]) !== g.row[k]; })) throw Error('That record has changed since Homa looked. Nothing was deleted; ask Homa again.');
  });
  var c = homa2Commit_(me, function () {
    write_({ ops: d.rows.map(function (g) { return { t: g.t, del: g.row.id }; }) }, me);
    if (d.t === 'Todos' && get_('Settings', 'app|beta.doneAt|' + d.id)) del_('Settings', 'app|beta.doneAt|' + d.id);
    try { homaOpsAudit_(homa2State_(me), { table: d.t, id: d.id, patch: { deleted: '1' } }, d.desc); log_('Assistant', { type: 'homa_edit', text: 'Deleted: ' + d.desc.replace(/^Delete /, ''), cat: 'convo', table: d.t, ref: d.id }); } catch (e) {}
  }, d.rows.map(function (g) { return { t: g.t, id: g.row.id, before: g.row, after: {}, deleted: true }; }), 'Deleted: ' + d.desc.replace(/^Delete /, ''));
  homa2DelRecent_(d.rows.filter(function (g) { return g.t !== 'Links'; }).length);
  return { undo_id: c.undo_id, summary: 'Deleted ' + d.desc.replace(/^Delete /, '') };
}
function homa2DeleteApprove_(me, input) {
  if ((input.scope !== 'main' && input.scope !== 'family') || !homa2WriteOn_(me)) throw Error(input.scope === 'family' ? 'Only someone Homa saves changes for can approve a delete.' : 'Deleting is switched off for Homa right now.');
  var aid = String(input.approval_id || ''), cache = CacheService.getScriptCache(), raw = /^[a-z0-9]{8,64}$/i.test(aid) ? cache.get('homa2|del|' + aid) : null;
  if (!raw) throw Error('This request has expired or was already handled. Nothing was deleted.');
  var d = JSON.parse(raw), done = homa2DeleteRun_(me, d, input);
  cache.remove('homa2|del|' + aid);
  if (input.scope === 'family') homa2FamilyCardMark_(input.card, 'approval_id', aid, { state: 'deleted', by: me, undo_id: done.undo_id });
  return { deleted: true, approval_id: aid, undo_id: done.undo_id, summary: done.summary };
}

function homa2DeleteCancel_(me, input) {
  var aid = String(input.approval_id || '');
  if (/^[a-z0-9]{8,64}$/i.test(aid)) CacheService.getScriptCache().remove('homa2|del|' + aid);
  if (input.scope === 'family') homa2FamilyCardMark_(input.card, 'approval_id', aid, { state: 'kept', by: me });
  return { cancelled: true, approval_id: aid, summary: 'Kept it. Nothing was deleted.' };
}

// ---------- The shared family chat (4.07, Paul's call Dec 10 2026) ----------
// Homa is the third person in one Paul, Shana & Homa chat. Messages stay in the Messages tab as before; the bridge takes
// them one at a time (family_next), Homa answers in a separate family conversation, and its reply is posted back as a
// Messages row from "Homa" (family_reply). Private mode (PrivateMessages) is never read here.
//   - Switch: Settings app|homa2.family names the parents in the shared chat (blank = off, the earlier screens return).
//   - One turn at a time. The sender of the message being answered is the requester for every tool call in that turn:
//     saving still needs app|homa2.write to name that person (so Shana's requests are checked, not saved, until Paul
//     says otherwise), deletes still wait for an Approve tap, and Undo / Approve come from the tapping parent's own token.
//   - Each message is answered at most once: handled ids are kept, Homa's reply id is derived from the message id.
var HOMA2_FAMILY_ACTIVE_MS_ = 15 * 60000;      // a turn that has not reported back by then is given up
var HOMA2_FAMILY_CONTROL_OPS_ = ['undo', 'delete_approve', 'delete_cancel'];
var HOMA2_FAMILY_KEY_ = 'HOMA2_FAMILY';

function homa2FamilyList_() {
  var cache = CacheService.getScriptCache(), v = cache.get('homa2|family');
  if (v === null) { v = String(setting_('app|homa2.family', '') || ''); cache.put('homa2|family', v, 60); }
  return list_(v).filter(function (n) { return ADULTS.indexOf(n) >= 0; });
}
/** Is the shared chat on (for this person, or at all)? */
function homa2FamilyOn_(me) { var l = homa2FamilyList_(); return me ? l.indexOf(me) >= 0 : l.length > 0; }
function homa2FamilyLoad_() {
  var st; try { st = JSON.parse(PropertiesService.getScriptProperties().getProperty(HOMA2_FAMILY_KEY_) || '{}'); } catch (e) { st = {}; }
  if (!Array.isArray(st.done)) st.done = [];
  return st;
}
function homa2FamilySave_(st) { st.done = st.done.slice(-300); PropertiesService.getScriptProperties().setProperty(HOMA2_FAMILY_KEY_, JSON.stringify(st)); }
/** When the shared thread started: messages before it are never sent to Homa. Set the first time anyone needs it. */
function homa2FamilySince_() {
  var st = homa2FamilyLoad_();
  if (!st.since && homa2FamilyOn_()) { st.since = now_(); homa2FamilySave_(st); }
  return st.since || '';
}
/** The parent whose message Homa is answering now, or '' when no turn is running. */
function homa2FamilyRequester_() {
  var a = homa2FamilyLoad_().active;
  return a && Date.now() - Number(a.at) < HOMA2_FAMILY_ACTIVE_MS_ && homa2FamilyOn_(a.from) ? a.from : '';
}
function homa2FamilyTagged_(text) { return /(^|[^\w@])@homa\b/i.test(String(text || '')) || /^\s*homa\s*[,:]/i.test(String(text || '')); }
function homa2FamilyOp_(op, input) {
  if (!homa2FamilyOn_()) return { off: true };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  _homa2Guard = true; _homa2Fam = true;
  try {
    var st = homa2FamilyLoad_();
    if (!st.since) st.since = now_();
    if (op === 'family_peek') return { since: st.since, active: st.active || null, done: st.done.length };
    if (op === 'family_next') return homa2FamilyNext_(st, input);
    return homa2FamilyReply_(st, input);
  } finally { _homa2Guard = false; _homa2Fam = false; lock.releaseLock(); }
}
function homa2FamilyShared_(m, state) { return !!m && !!m.text && String(m.time || '') >= state.since && state.visible('Messages', m); }
function homa2FamilyNext_(st, input) {
  var now = Date.now(), names = homa2FamilyList_(), state = homa2State_(''), all = rows_('Messages'), done = {};
  state.since = st.since;
  var order = function (a, b) { return String(a.time || '').localeCompare(String(b.time || '')) || String(a.id).localeCompare(String(b.id)); };
  var thread = all.filter(function (m) { return (names.indexOf(m.from) >= 0 || m.from === 'Homa') && homa2FamilyShared_(m, state); }).sort(order);
  var next = null;
  if (st.active) {
    var age = now - Number(st.active.at);
    if (age < HOMA2_FAMILY_ACTIVE_MS_) {
      // Busy. With resume (the bridge found the open turn never reached Homa), the same message is handed out again.
      next = input.resume ? thread.filter(function (m) { return String(m.id) === st.active.id; })[0] : null;
      if (!next) { if (input.resume) { st.done.push(st.active.id); st.active = null; homa2FamilySave_(st); return { idle: true, dropped: true }; }
        homa2FamilySave_(st); return { busy: true, active: st.active, age_ms: age }; }
    } else { st.done.push(st.active.id); st.active = null; }       // given up: never answered twice
  }
  if (!next) {
    st.done.forEach(function (id) { done[id] = 1; });
    next = thread.filter(function (m) { return names.indexOf(m.from) >= 0 && !done[m.id] && m.kind !== 'homa'; })[0];
    if (!next) { homa2FamilySave_(st); return { idle: true }; }
    st.active = { id: String(next.id), from: next.from, at: now };
    homa2FamilySave_(st);
  }
  var photos = rows_('Photos').filter(function (p) { return p.table === 'Messages' && p.ref === next.id; }).length;
  var at = thread.indexOf(next), before = thread.slice(Math.max(0, at - 20), at);
  var cell = function (m) { return { id: String(m.id), from: m.from, time: m.time, text: homaCell_(m.text, 1200) }; };
  var lv = function (k, d, max) { var n = parseInt(setting_('app|homa.' + k, ''), 10); return isNaN(n) ? d : Math.max(0, Math.min(max, n)); };
  var email = next.ref === 'email' && /^mail[0-9a-f]{12}$/.test(String(next.id)) ? homaInboxForHoma_(String(next.id)) : null;   // Email to Homa (4.12)
  return { msg: Object.assign(cell(next), { photos: photos, tagged: next.kind === 'homa_request' || homa2FamilyTagged_(next.text), can_save: homa2WriteOn_(next.from) }, email ? { email: email } : {}),
    context: before.map(cell), people: names, jump_in: lv('jumpIn', 1, 3), initiative: lv('initiative', 0, 2), since: st.since };
}
/** Posts Homa's answer (or nothing, when Homa stays quiet) and closes the turn. Safe to repeat. */
function homa2FamilyReply_(st, input) {
  var id = String(input.id || ''), active = st.active && st.active.id === id ? st.active : null;
  if (!active) return { duplicate: st.done.indexOf(id) >= 0, posted: false, note: 'No open turn for that message.' };
  var text = String(input.text || '').replace(/<quiet\s*\/?>/gi, '').trim().slice(0, 6000), rowId = 'h2f' + id.replace(/[^A-Za-z0-9]/g, '').slice(0, 40), posted = false;
  var cards = (Array.isArray(input.cards) ? input.cards : []).slice(0, 12).map(homa2FamilyCard_).filter(Boolean);
  if ((text || cards.length) && !get_('Messages', rowId)) {
    _homa2Guard = false;
    try {
      put_('Messages', { id: rowId, time: now_(), from: 'Homa', text: text || 'Done.', visibility: 'adults', kind: 'homa', ref: id });
      if (cards.length) put_('Settings', { id: 'app|homa2.cards|' + rowId, value: JSON.stringify({ msg: rowId, for: id, by: active.from, cards: cards }) });
      bumpVer_();
    } finally { _homa2Guard = true; }
    posted = true;
    homa2FamilyNotify_(active.from, text || cards.map(function (c) { return c.summary; }).join(' '), Number(input.elapsed_ms) || 0);
  }
  st.done.push(id); st.active = null; homa2FamilySave_(st);
  return { posted: posted, id: posted ? rowId : '', quiet: !posted };
}
function homa2FamilyCard_(c) {
  if (!c || typeof c !== 'object') return null;
  var idOk = function (v) { return /^[a-z0-9]{8,64}$/i.test(String(v || '')) ? String(v) : ''; };
  var kind = ['saved', 'not_saved', 'delete', 'undone'].indexOf(String(c.kind)) >= 0 ? String(c.kind) : '';
  if (!kind) return null;
  var changes = (Array.isArray(c.changes) ? c.changes : []).slice(0, 8).map(function (x) { return { table: String(x && x.table || '').slice(0, 40), id: String(x && x.id || '').slice(0, 60) }; }).filter(function (x) { return T[x.table] && x.id; });
  return { kind: kind, summary: homaCell_(String(c.summary || ''), 400), undo_id: kind === 'saved' ? idOk(c.undo_id) : '', approval_id: kind === 'delete' ? idOk(c.approval_id) : '', changes: changes, state: '' };
}
/** Marks a card done (Undone / Deleted / Kept) so both parents see it. card = the Homa message id the card belongs to. */
function homa2FamilyCardMark_(msgId, key, value, patch) {
  try {
    var sid = 'app|homa2.cards|' + String(msgId || ''), row = /^h2f[A-Za-z0-9]{1,40}$/.test(String(msgId || '')) && get_('Settings', sid);
    if (!row) return;
    var o = JSON.parse(row.value || '{}'), hit = false;
    (o.cards || []).forEach(function (c) { if (c[key] === value) { Object.assign(c, patch, { at: now_() }); hit = true; } });
    if (!hit) return;
    var g = _homa2Guard; _homa2Guard = false;
    try { put_('Settings', { id: sid, value: JSON.stringify(o) }); bumpVer_(); } finally { _homa2Guard = g; }
  } catch (e) { console.error(e); }
}
/** Homa's answer reaches the person who asked when the answer took a while (they may have left the app), under the
 *  usual rules (quiet hours, tag-only); anyone else only when Homa tagged them. */
function homa2FamilyNotify_(asker, text, elapsed) {
  var body = String(text || '').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 170);
  if (!body) return;
  ADULTS.forEach(function (p) {
    var tagged = new RegExp('(^|[^\\w])@' + p + '\\b', 'i').test(text);
    if (!tagged && !(p === asker && elapsed > 45000)) return;
    _tagPush = tagged;
    try { notify_(p, 'Homa', body, false); } finally { _tagPush = false; }
  });
}

// ---------- School runs and activity rides for one day (4.10, Paul's call Dec 10 2026) ----------
// The same Overrides rows the app writes when someone taps a run or a ride: school runs are ref school:<id>|<d/p/x>
// with the driver in pickup; an activity's day is ref <activity id> with dropoff / pickup (or cancelled for a skipped
// day). Saved with Undo, like every Homa change.
function homa2Rides_(me, input) {
  var list = Array.isArray(input.changes) ? input.changes : [];
  if (!list.length || list.length > 12) throw Error('Send one to twelve ride changes.');
  var t = today_(), riders = rides_(), ovs = rows_('Overrides'), ops = [], undo = [], changes = [], words = [], seen = {};
  var who = function (v, what) { v = String(v == null ? '' : v).trim(); if (v && riders.indexOf(v) < 0) throw Error(what + ' must be one of: ' + riders.join(', ') + ', or empty for no one.'); return v; };
  list.forEach(function (c) {
    var date = String(c.date || '');
    if (!isDate_(date)) throw Error('Each change needs a date as YYYY-MM-DD.');
    if (date < t) throw Error('Rides in the past are not changed.');
    var ref, patch, label;
    if (c.school_id) {
      var sch = get_('Schools', String(c.school_id)), k = String(c.run || '');
      if (!sch) throw Error('No such school. Query Schools for its id.');
      if (['d', 'p', 'x'].indexOf(k) < 0) throw Error('run must be d (drop-off), p (pickup) or x (extended-day pickup).');
      ref = 'school:' + sch.id + '|' + k;
      var usual = ''; try { usual = ((JSON.parse(String(setting_('school|' + sch.id + '|rides', '') || '{}')) || {})[DAYS[dow_(date)]] || {})[k] || ''; } catch (e) {}
      var driver = c.driver === 'usual' ? usual : who(c.driver, 'driver');
      patch = driver === usual ? null : { pickup: driver, dropoff: '', cancelled: '' };
      label = (sch.short || sch.name) + ' ' + { d: 'drop-off', p: 'pickup', x: 'extended-day pickup' }[k] + ' on ' + date + ': ' + (driver || 'no one') + (driver === usual ? ' (the usual)' : '');
    } else if (c.activity_id) {
      var a = get_('Activities', String(c.activity_id));
      if (!a) throw Error('No such activity. Query Activities for its id.');
      ref = a.id;
      var prev = ovs.filter(function (o) { return o.ref === ref && o.date === date; })[0] || {};
      patch = { dropoff: c.dropoff === undefined ? String(prev.dropoff || a.dropoff || '') : who(c.dropoff, 'dropoff'), pickup: c.pickup === undefined ? String(prev.pickup || a.pickup || '') : who(c.pickup, 'pickup'),
        cancelled: c.skip === true ? '1' : c.skip === false ? '' : String(prev.cancelled || '') };
      label = homaCell_(a.name || a.title || 'Activity', 80) + ' on ' + date + ': ' + (patch.cancelled ? 'skipped' : 'drop-off ' + (patch.dropoff || 'no one') + ', pickup ' + (patch.pickup || 'no one'));
    } else throw Error('Each change needs school_id (with run and driver) or activity_id.');
    if (seen[ref + '|' + date]) throw Error('Two changes for the same ride on ' + date + '.');
    seen[ref + '|' + date] = 1;
    var o = ovs.filter(function (x) { return x.ref === ref && x.date === date; })[0];
    var keys = ['ref', 'date', 'dropoff', 'pickup', 'cancelled'];
    if (!patch) {
      if (!o) return;                                   // already the usual: nothing to change
      ops.push({ t: 'Overrides', del: o.id }); undo.push({ t: 'Overrides', id: o.id, before: homa2Raw_(o, keys), after: {}, deleted: true });
      changes.push({ table: 'Overrides', id: o.id, action: 'delete', before: homa2Raw_(o, keys), after: null });
    } else {
      var row = Object.assign({ id: o ? o.id : id_(), ref: ref, date: date }, patch);
      ops.push({ t: 'Overrides', row: row });
      undo.push(o ? { t: 'Overrides', id: o.id, before: homa2Raw_(o, keys), after: homa2Raw_(row, keys) } : { t: 'Overrides', id: row.id, before: null, after: homa2Raw_(row, keys) });
      changes.push({ table: 'Overrides', id: row.id, action: o ? 'update' : 'create', before: o ? homa2Raw_(o, keys) : null, after: homa2Raw_(row, keys) });
    }
    words.push(label);
  });
  if (!ops.length) return { applied: false, unchanged: true, note: 'Those rides are already set that way. Nothing to change.' };
  var desc = 'Rides: ' + words.join('; ') + '.', result = { proposal: 'change_rides', description: desc, changes: changes }, why = homa2NotSaved_(me, input);
  if (why) return homa2DryRun_(result, why);
  var c = homa2Commit_(me, function () {
    write_({ ops: ops }, me);
    try { log_('Assistant', { type: 'homa_edit', text: desc, cat: 'planner', table: 'Overrides', ref: changes[0].id }); } catch (e) {}
  }, undo, desc);
  return Object.assign({ applied: true, saved: true }, result, { summary: desc, undo_id: c.undo_id,
    note: 'SAVED. Tell them in one short line what you changed; they can tap Undo on the change card for the next 6 hours.' });
}
