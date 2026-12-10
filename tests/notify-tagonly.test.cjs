// Tag-only notifications (Paul's call, Dec 10 2026): people in Settings app|notify.tagOnly (Shana) get a
// notification only when tagged in a message or comment, or sent a private message. Run: node tests/notify-tagonly.test.cjs
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const ctx = { console, Date, JSON, Math, RegExp, Object, Array, String, Number, Error, isFinite, parseInt };
vm.createContext(ctx);
const props = {}, cache = {};
ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; }, getProperties: () => Object.assign({}, props) }) };
ctx.CacheService = { getScriptCache: () => ({ get: k => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) };
ctx.LockService = { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) };
for (const f of ['Code.gs', 'Push.gs']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', f), 'utf8'), ctx, { filename: f });
const settings = { 'app|notify.tagOnly': 'Shana' }, sent = [], queued = [];
Object.assign(ctx, {
  setting_: (k, d) => (k in settings ? settings[k] : d), put_: (t, r) => { if (t === 'Settings') settings[r.id] = r.value; },
  pref_: () => true, quiet_: () => false, homaChatHidden_: () => false,
  pushTokens_: () => ['tok'], pushBundleMin_: () => 0, pushSendAll_: (n, t, b) => { sent.push([n, t]); return 1; },
});
const run = (me, logs, mode) => { sent.length = 0; ctx._logs = logs; ctx.sendLogs_(me, mode); return sent.slice(); };
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok ' + m); };
const L = (type, text, cat, extra) => Object.assign({ type, text, cat }, extra || {});

ok(run('Paul', [L('message', 'posted a message: Dinner at 7?', 'convo')], 'on').length === 0, 'an untagged chat message does not notify Shana');
ok(run('Paul', [L('message', 'tagged Shana in a message: can you get milk?', 'convo')], 'on').some(x => x[0] === 'Shana' && /tagged Shana/.test(x[1])), 'a message tagging Shana notifies her');
ok(run('Paul', [L('message', 'tagged Paul and Shana in a message: hi', 'convo')], 'on').length === 1, 'tagged with someone else still notifies her');
ok(run('Paul', [L('comment', 'tagged Shana in a comment on “Dentist”: can you take him?', 'convo')], 'on').length === 1, 'a comment tagging her notifies her');
ok(run('Paul', [L('message', 'sent you a private message', 'convo', { table: 'PrivateMessages' })], 'on').length === 1, 'a private message to her notifies her');
ok(run('Paul', [L('todo_add', 'added a bill: Electric', 'bills')], 'on').length === 0, 'a household change does not notify her, even when the sender asks');
ok(run('Paul', [L('message', 'posted a message: URGENT leaving now', 'convo')], 'urgent').length === 0, 'an untagged urgent message does not notify her either');
ok(run('Paul', [L('message', 'tagged Shanaya in a message: hi', 'convo')], 'on').length === 0, 'a similar name is not her');
ok(run('Shana', [L('todo_add', 'added a bill: Water', 'bills')], 'on').some(x => x[0] === 'Paul'), 'Paul still gets his usual notifications');
sent.length = 0; ctx.notify_('Shana', 'Today, Thu', 'School runs'); ctx.notify_('Shana', 'Homa', 'Dinner idea'); ctx.send_('Shana', 'House upkeep due', 'Filter');
ok(sent.length === 0, 'daily notes, Homa and reminders do not reach her');
ctx.notify_('Paul', 'Today, Thu', 'School runs');
ok(sent.length === 1 && sent[0][0] === 'Paul', 'they still reach Paul');
// Quiet hours: a tagged message waits and goes out later; anything else queued for her is dropped.
ctx.quiet_ = () => true; settings['queue|Shana'] = '[]';
run('Paul', [L('message', 'tagged Shana in a message: call me', 'convo')], 'on');
ctx._tagPush = false; ctx.notify_('Shana', 'Today, Thu', 'School runs');
ok(JSON.parse(settings['queue|Shana']).length === 1 && JSON.parse(settings['queue|Shana'])[0][2] === 1, 'during quiet hours only the tagged message is queued for her');
settings['queue|Shana'] = JSON.stringify([['Paul tagged Shana in a message: call me', '', 1], ['Old reminder', 'x']]);
ctx.quiet_ = () => false; sent.length = 0; ctx.flushQueues_();
ok(sent.length === 1 && /tagged Shana/.test(sent[0][1]), 'after quiet hours she gets the tagged message only');
// Bundled push: untagged items held for her are dropped at send time.
settings['app|notify.tagOnly'] = ''; delete cache['notify|tagOnly'];
ctx.pushBundleMin_ = () => 5; ctx.pushQueue_('Shana', 'Paul added a bill', '');
settings['app|notify.tagOnly'] = 'Shana'; delete cache['notify|tagOnly'];
const q = JSON.parse(props.PUSHQ_SHANA); q.first = 0; props.PUSHQ_SHANA = JSON.stringify(q); sent.length = 0; ctx.pushFlush();
ok(sent.length === 0, 'a bundle waiting for her when the rule turned on is not sent');
settings['app|notify.tagOnly'] = ''; delete cache['notify|tagOnly']; ctx.quiet_ = () => false; ctx.pushBundleMin_ = () => 0; sent.length = 0;
ok(run('Paul', [L('todo_add', 'added a bill: Electric', 'bills')], 'on').some(x => x[0] === 'Shana'), 'with the setting blank, Shana gets everything again');
console.log(n + ' tag-only notification checks passed');
