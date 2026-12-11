// Password sign-in (Paul's call, Dec 11 2026, script 4.11, Accounts.gs). Offline, with a pretend Supabase.
// Run: node tests/accounts.test.cjs
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const ctx = { console, Date, JSON, Math, RegExp, Object, Array, String, Number, Error, isFinite, parseInt, encodeURIComponent };
vm.createContext(ctx);
const props = {}, cache = {}, calls = [];
ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; }, getProperties: () => Object.assign({}, props) }) };
ctx.CacheService = { getScriptCache: () => ({ get: k => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) };
ctx.Utilities = { DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' }, computeDigest: (a, s) => [...crypto.createHash('sha256').update(String(s)).digest()], base64EncodeWebSafe: b => Buffer.from(b.map(x => x & 255)).toString('base64url') };
// Pretend Supabase: two good tokens, invite answers 200 unless the email already exists.
const TOK = { goodPaul: 'aaaaaaaaaaaaaaaaaaaaaaaa.paul', goodShana: 'bbbbbbbbbbbbbbbbbbbbbbbb.shana', stranger: 'cccccccccccccccccccccccc.x' };
const EMAIL = { [TOK.goodPaul]: 'paul@example.com', [TOK.goodShana]: 'Shana@Example.com', [TOK.stranger]: 'someone@example.com' };
let down = false;
ctx.UrlFetchApp = { fetch: (url, o) => {
  calls.push({ url, o });
  if (down) throw new Error('offline');
  const res = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body || {}) });
  if (/\/auth\/v1\/user$/.test(url)) { const t = String(o.headers.Authorization).replace('Bearer ', ''); return EMAIL[t] ? res(200, { email: EMAIL[t] }) : res(401); }
  if (/\/auth\/v1\/invite/.test(url)) return JSON.parse(o.payload).email === 'paul@example.com' ? res(422) : res(200);
  if (/\/auth\/v1\/recover/.test(url)) return res(200);
  return res(404);
} };
for (const f of ['Accounts.gs']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', f), 'utf8'), ctx, { filename: f });
ctx.auth_ = p => (p === 'pp' ? 'Paul' : p === 'ss' ? 'Shana' : null);   // the personal-link check in Code.gs
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok ' + m); };

// Off until set up
ok(ctx.acctConfig_().on === false, 'off until the Supabase address and key are saved');
ok(ctx.acctAuth_({ passcode: 'pp' }) === 'Paul' && ctx.acctAuth_({ passcode: 'ss' }) === 'Shana', 'personal links work as before');
ok(ctx.acctAuth_({ session: TOK.goodPaul }) === null && calls.length === 0, 'a session is refused (and Supabase not called) while off');
props.LINKS_OFF = '1';
ok(ctx.acctAuth_({ passcode: 'pp' }) === 'Paul', 'LINKS_OFF does nothing while sign-in is not set up (nobody locked out)');
delete props.LINKS_OFF;

// Set up
props.SUPABASE_URL = 'https://abcdefgh.supabase.co/'; props.SUPABASE_KEY = 'sb_publishable_x';
const cfg = ctx.acctConfig_();
ok(cfg.on && cfg.url === 'https://abcdefgh.supabase.co' && cfg.key === 'sb_publishable_x' && !('service' in cfg), 'config shares only the address and the publishable key');
props.SUPABASE_SERVICE_KEY = 'sb_secret_y';
ok(!JSON.stringify(ctx.acctConfig_()).includes('sb_secret'), 'the secret key never reaches the app');
ok(ctx.acctAuth_({ session: TOK.goodPaul }) === null, 'a valid Supabase account not on the ACCOUNTS list is refused');
props.ACCOUNTS = JSON.stringify({ 'paul@example.com': 'Paul', 'shana@example.com': 'Shana', 'kid@example.com': 'Kid' });
ok(ctx.acctAuth_({ session: TOK.goodPaul }) === 'Paul', 'Paul signs in with his session');
ok(ctx.acctAuth_({ session: TOK.goodShana }) === 'Shana', 'Shana signs in (email matched without regard to case)');
ok(ctx.acctAuth_({ session: TOK.stranger }) === null, 'someone else is refused');
ok(ctx.acctAuth_({ session: 'garbage' }) === null && ctx.acctAuth_({ session: 'x'.repeat(30) + '"<>' }) === null, 'malformed tokens are refused without asking Supabase');
const before = calls.length; ctx.acctAuth_({ session: TOK.goodPaul });
ok(calls.length === before, 'a repeat check within 5 minutes uses the cache');
ok(!Object.keys(cache).some(k => k.includes(TOK.goodPaul)), 'the cache key is a hash, never the token');
ok(calls.every(c => c.o.headers.apikey === 'sb_publishable_x' || /invite/.test(c.url)), 'token checks use the publishable key');
ok(ctx.acctAuth_({ session: TOK.goodPaul, passcode: 'ss' }) === 'Paul', 'a session wins over a link');
props.ACCOUNTS = JSON.stringify({ 'shana@example.com': 'Shana' });
ok(ctx.acctAuth_({ session: TOK.goodPaul }) === null, 'removing an account takes effect at once, even with a cached answer');
props.ACCOUNTS = JSON.stringify({ 'paul@example.com': 'Paul', 'shana@example.com': 'Shana' });
down = true; for (const k in cache) delete cache[k];
ok(ctx.acctAuth_({ session: TOK.goodShana }) === null, 'Supabase unreachable: refused, not let in');
down = false;

// Admin
ok(ctx.acctAdmin_({ action: 'account_list' }, 'Shana').ok === false, 'only Paul manages accounts');
const L = ctx.acctAdmin_({ action: 'account_list' }, 'Paul');
ok(L.ok && L.accounts.length === 2 && L.canInvite === true && L.linksOff === false, 'Paul sees the list');
let r = ctx.acctAdmin_({ action: 'account_invite', email: 'bad', person: 'Shana' }, 'Paul');
ok(!r.ok, 'a bad email is refused');
r = ctx.acctAdmin_({ action: 'account_invite', email: 'x@example.com', person: 'Grandma' }, 'Paul');
ok(!r.ok, 'only Paul or Shana for now');
r = ctx.acctAdmin_({ action: 'account_invite', email: 'New.Shana@example.com', person: 'Shana', appUrl: 'https://example.github.io/MomnieFamilyApp/' }, 'Paul');
const inv = calls[calls.length - 1];
ok(r.ok && r.sent === 'invite' && /redirect_to=https%3A%2F%2Fexample.github.io/.test(inv.url) && inv.o.headers.apikey === 'sb_secret_y', 'invites with the secret key and the app address to come back to');
ok(JSON.parse(props.ACCOUNTS)['new.shana@example.com'] === 'Shana', 'the invited email is saved for Shana');
r = ctx.acctAdmin_({ action: 'account_invite', email: 'paul@example.com', person: 'Paul' }, 'Paul');
ok(r.ok && r.sent === 'reset' && /recover/.test(calls[calls.length - 1].url) && calls[calls.length - 1].o.headers.apikey === 'sb_publishable_x', 'an existing account gets a reset link instead');
r = ctx.acctAdmin_({ action: 'account_invite', email: 'x@example.com', person: 'Shana', appUrl: 'javascript:alert(1)' }, 'Paul');
ok(r.ok && /invite$/.test(calls[calls.length - 1].url), 'a non-https return address is dropped');
ctx.acctAdmin_({ action: 'account_remove', email: 'x@example.com' }, 'Paul');
ok(!('x@example.com' in JSON.parse(props.ACCOUNTS)), 'remove takes an account off the list');

// Links off
r = ctx.acctAdmin_({ action: 'account_links', off: true }, 'Paul');
ok(!r.ok && !props.LINKS_OFF, 'cannot turn links off unless signed in with a password (no lock-out)');
props.ACCOUNTS = JSON.stringify({ 'paul@example.com': 'Paul' });
r = ctx.acctAdmin_({ action: 'account_links', off: true, session: 'x' }, 'Paul');
ok(!r.ok && /Shana/.test(r.error), 'cannot turn links off before Shana has an account');
props.ACCOUNTS = JSON.stringify({ 'paul@example.com': 'Paul', 'shana@example.com': 'Shana' });
r = ctx.acctAdmin_({ action: 'account_links', off: true, session: 'x' }, 'Paul');
ok(r.ok && r.linksOff && ctx.acctAuth_({ passcode: 'pp' }) === null, 'links off: the personal link no longer signs in');
ok(ctx.acctConfig_().linksOff === true, 'the sign-in screen is told links are off');
r = ctx.acctAdmin_({ action: 'account_remove', email: 'paul@example.com' }, 'Paul');
ok(!r.ok, 'Paul cannot remove his only account while links are off');
r = ctx.acctAdmin_({ action: 'account_links', off: false }, 'Paul');
ok(r.ok && !r.linksOff && ctx.acctAuth_({ passcode: 'pp' }) === 'Paul', 'links back on works (the rollback)');

// Code.gs wiring
const code = fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8');
ok(/account_config'\) return json_\(acctConfig_\(\)\);[\s\S]{0,200}var me = acctAuth_\(b\);/.test(code), 'doPost: public config first, then one sign-in check');
ok(!/HOMA2?_READ|homa2/i.test(fs.readFileSync(path.join(ROOT, 'apps-script', 'Accounts.gs'), 'utf8')), 'nothing here is given to Homa');
console.log('\n' + n + ' checks passed');
