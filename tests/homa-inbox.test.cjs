// Email to Homa (Paul's call, Dec 11 2026, script 4.12, HomaInbox.gs). Offline, with a pretend Gmail.
// Run: node tests/homa-inbox.test.cjs
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const ctx = { console: { log() {}, error() {} }, Date, JSON, Math, RegExp, Object, Array, String, Number, Error, parseInt };
vm.createContext(ctx);
const props = {}, settings = {}, messages = {}, fetches = [], labels = [];
let triggers = [];
ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) };
ctx.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
ctx.Session = { getEffectiveUser: () => ({ getEmail: () => 'pmomnie.ai.assistant@gmail.com' }) };
ctx.UrlFetchApp = { fetch: (url, o) => { fetches.push({ url, o }); return { getResponseCode: () => 202 }; } };
ctx.ScriptApp = { getProjectTriggers: () => triggers, deleteTrigger: t => { triggers = triggers.filter(x => x !== t); },
  newTrigger: h => ({ timeBased: () => ({ everyMinutes: n => ({ create: () => triggers.push({ getHandlerFunction: () => h, n }) }) }) }) };
// helpers from Code.gs / Birthdays.gs / HomaGateway.gs, kept small
ctx.ADULTS = ['Paul', 'Shana'];
ctx.list_ = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
ctx.setting_ = (k, d) => (settings[k] ? settings[k] : d);
ctx.get_ = (t, id) => (t === 'Messages' ? messages[id] || null : null);
ctx.put_ = (t, o) => { messages[o.id] = o; return o; };
ctx.now_ = () => '2026-12-11T09:00:00';
ctx.bumpVer_ = () => {};
ctx.HOMA2_URL_DEFAULT_ = 'https://bridge.example';
ctx.homa2Token_ = (u, s) => 'tok-' + u + '-' + s;
ctx.homa2Sha_ = s => crypto.createHash('sha256').update(String(s)).digest('hex');
let familyOn = ['Paul', 'Shana'];
ctx.homa2FamilyOn_ = n => familyOn.includes(n);

// Pretend Gmail
let mail = [], sent = new Set();
const msg = o => Object.assign({ id: 'm' + (mail.length + 1), to: 'pmomnie.ai.assistant+homa@gmail.com', cc: '', subject: 'Field trip form', body: 'Please sign by Friday.', files: 0, auth: '' }, o);
const dmarc = d => 'mx.google.com; dkim=pass header.i=@' + d + '; spf=pass; dmarc=pass (p=NONE) header.from=' + d;
const asGmail = m => ({ getId: () => m.id, getTo: () => m.to, getCc: () => m.cc, getFrom: () => m.from, getSubject: () => m.subject, getPlainBody: () => m.body,
  getAttachments: () => new Array(m.files), getHeader: h => (h === 'Authentication-Results' ? m.auth : h === 'Message-ID' ? '<' + m.id + '@mail>' : h === 'Delivered-To' ? (m.delivered || '') : '') });
ctx.GmailApp = {
  search: (q) => {
    const rid = /rfc822msgid:(\S+)/.exec(q);
    if (rid) return sent.has(rid[1].replace('@mail', '')) ? [{}] : [];
    return mail.map(m => ({ getMessages: () => [asGmail(m)], addLabel: () => labels.push(m.id) }));
  },
  getUserLabelByName: () => null, createLabel: n => ({ n })
};
for (const f of ['HomaInbox.gs']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', f), 'utf8'), ctx, { filename: f });
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok ' + m); };
const posted = () => Object.values(messages);

// Off until senders are listed
mail.push(msg({ from: 'Paul <p.momnie@gmail.com>', auth: dmarc('gmail.com') }));
ok(ctx.homaInboxCheck().off === true && posted().length === 0, 'off until app|homa.inboxFrom lists who may email Homa');

settings['app|homa.inboxFrom'] = 'Paul=p.momnie@gmail.com, Paul=pmomnie.ai.assistant@gmail.com, Shana=shana@example.com, Kid=kid@example.com';
ok(JSON.stringify(ctx.homaInboxSenders_()) === JSON.stringify({ 'p.momnie@gmail.com': 'Paul', 'pmomnie.ai.assistant@gmail.com': 'Paul', 'shana@example.com': 'Shana' }), 'only Paul and Shana can be senders');

let r = ctx.homaInboxCheck();
ok(r.posted === 1 && posted()[0].from === 'Paul' && posted()[0].kind === 'homa_request' && posted()[0].visibility === 'adults', 'a checked email from Paul becomes a Homa request from Paul');
ok(/^@Homa \(sent by email\)\nSubject: Field trip form\n\nPlease sign by Friday\.$/.test(posted()[0].text), 'chat text has the subject and body');
ok(fetches.length === 1 && fetches[0].url === 'https://bridge.example/api/homa/family' && fetches[0].o.headers.Authorization === 'Bearer tok-Paul-family', 'Homa is nudged as Paul with a family token');
ok(labels.length === 1, 'the Gmail thread is labelled');
ok(ctx.homaInboxCheck().posted === 0 && posted().length === 1, 'each email is posted once');

// Forged or unknown senders
mail.push(msg({ from: 'Shana <shana@example.com>', auth: 'mx.google.com; spf=fail; dmarc=fail (p=NONE) header.from=example.com' }));
mail.push(msg({ from: 'stranger@spam.example', auth: dmarc('spam.example') }));
mail.push(msg({ from: 'Shana <shana@example.com>', auth: dmarc('other.example') }));
mail.push(msg({ from: 'Paul <pmomnie.ai.assistant@gmail.com>' }));                 // claims to be this account, not in Sent
r = ctx.homaInboxCheck();
ok(r.posted === 0 && r.ignored === 4 && posted().length === 1, 'failed checks, strangers, a mismatched domain and a forged own address are ignored');

// Sent from this account itself (no Authentication-Results on self-sent mail)
const own = msg({ from: 'Paul <pmomnie.ai.assistant@gmail.com>', subject: 'Re: Fwd: Dentist', body: 'Book it for March\n\nOn Tue, Dec 9, 2026 at 9:00 AM Dentist <d@x.com> wrote:\n> old text' });
mail.push(own); sent.add(own.id);
ctx.homaInboxCheck();
const last = posted()[posted().length - 1];
ok(last.from === 'Paul' && /Subject: Dentist\n\nBook it for March$/.test(last.text), 'self-sent email counts, Re:/Fwd: and the quoted reply are cut');

// Replies in a thread that were not sent to Homa, and attachments, and long mail
mail.push(msg({ from: 'Shana <shana@example.com>', auth: dmarc('example.com'), to: 'someone@else.com' }));
mail.push(msg({ from: 'Shana <shana@example.com>', auth: dmarc('example.com'), files: 2, body: 'x'.repeat(9000) }));
r = ctx.homaInboxCheck();
const sh = posted()[posted().length - 1];
ok(r.posted === 1 && sh.from === 'Shana' && sh.text.length <= 4000 && /email cut short here/.test(sh.text), 'only mail to Homa counts; long mail is cut');

// Switching to the family Gmail: forwarded mail keeps To: momniefamily, Delivered-To is this inbox
settings['app|homa.inbox'] = 'momniefamily@gmail.com, pmomnie.ai.assistant+homa@gmail.com';
mail.push(msg({ from: 'Paul <p.momnie@gmail.com>', auth: dmarc('gmail.com'), to: 'momniefamily@gmail.com', subject: 'Soccer moved' }));
ok(ctx.homaInboxCheck().posted === 1 && /Soccer moved/.test(posted()[posted().length - 1].text), 'mail to momniefamily@gmail.com counts once that address is in app|homa.inbox');

// Family chat off for the sender
familyOn = ['Paul'];
mail.push(msg({ from: 'Shana <shana@example.com>', auth: dmarc('example.com'), subject: 'New one' }));
ok(ctx.homaInboxCheck().ignored === 1, 'ignored when the shared chat is off for that parent');

// Setup: marks recent mail seen, one 5-minute trigger
props.HOMA_INBOX_DONE = '[]'; mail.push(msg({ from: 'Paul <p.momnie@gmail.com>', auth: dmarc('gmail.com') }));
ctx.homaInboxSetup(); ctx.homaInboxSetup();
ok(triggers.length === 1 && triggers[0].n === 5 && JSON.parse(props.HOMA_INBOX_DONE).length >= mail.length, 'setup adds one 5-minute trigger and skips mail already there');

console.log(n + ' checks passed');
