// Password sign-in (Paul's call, Dec 11 2026, script 4.11). Built like The Press: email and password accounts in the family's
// own Supabase project, invitation only, reset emails from the family Gmail. Details and setup steps: docs/ACCOUNTS.md.
//
// Script properties (Paul enters them; never in the repo, the Sheet or chat):
//   SUPABASE_URL           the project address, https://<ref>.supabase.co
//   SUPABASE_KEY           the publishable key (public by design; the app is given it to talk to Supabase sign-in)
//   SUPABASE_SERVICE_KEY   the secret key, used server-side for invitations and Benefits; never sent to the app
//   ACCOUNTS               {"email":"Paul",...}: which sign-in email is which person. Kept here so emails stay out of the Sheet.
//   LINKS_OFF              '1' turns the old personal links off; password sign-in only.
// Until SUPABASE_URL and SUPABASE_KEY exist, nothing here is used and the personal links work exactly as before.

var ACCT_PEOPLE_ = ['Paul', 'Shana'];   // who an account can be today. Others (kids, caretakers) need their own limited access first.
var ACCT_CACHE_S_ = 300;

function acctProps_() { return PropertiesService.getScriptProperties(); }
function acctCfg_() {
  var p = acctProps_(), url = String(p.getProperty('SUPABASE_URL') || '').trim().replace(/\/+$/, ''), key = String(p.getProperty('SUPABASE_KEY') || '').trim();
  return /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) && key ? { url: url, key: key } : null;
}
function acctLinksOff_() { return acctProps_().getProperty('LINKS_OFF') === '1' && !!acctCfg_(); }
function acctUsers_() { try { var o = JSON.parse(acctProps_().getProperty('ACCOUNTS') || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
function acctSaveUsers_(o) { acctProps_().setProperty('ACCOUNTS', JSON.stringify(o)); }
function acctEmail_(s) { s = String(s || '').trim().toLowerCase(); return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : ''; }
function acctSha_(s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }

// Who a Supabase sign-in token belongs to: asks Supabase, then looks the email up in ACCOUNTS. Answers are cached for 5 minutes
// (by a hash of the token, never the token itself). Anything unexpected is a no.
function acctPerson_(token) {
  var cfg = acctCfg_();
  token = String(token || '');
  if (!cfg || token.length < 20 || token.length > 4096 || !/^[A-Za-z0-9._-]+$/.test(token)) return null;
  var cache = CacheService.getScriptCache(), ck = 'acct|' + acctSha_(token), hit = cache.get(ck);
  var users = acctUsers_();
  if (hit) return ACCT_PEOPLE_.indexOf(hit) >= 0 && Object.keys(users).some(function (e) { return users[e] === hit; }) ? hit : null;
  var r;
  try { r = UrlFetchApp.fetch(cfg.url + '/auth/v1/user', { method: 'get', muteHttpExceptions: true, followRedirects: false, headers: { apikey: cfg.key, Authorization: 'Bearer ' + token } }); }
  catch (e) { return null; }
  if (r.getResponseCode() !== 200) return null;
  var u; try { u = JSON.parse(r.getContentText()); } catch (e) { return null; }
  var email = acctEmail_(u && u.email), who = email && users[email];
  if (!who || ACCT_PEOPLE_.indexOf(who) < 0) return null;
  cache.put(ck, who, ACCT_CACHE_S_);
  return who;
}

// The one place the server decides who is asking: a password sign-in (session) or, unless turned off, a personal link (passcode).
function acctAuth_(b) {
  if (b && b.session) return acctPerson_(b.session);
  if (acctLinksOff_()) return null;
  return auth_(b && b.passcode);
}

// For the sign-in screen, before anyone is signed in. Only public things: the Supabase address and its publishable key.
function acctConfig_() {
  var cfg = acctCfg_();
  return cfg ? { ok: true, on: true, url: cfg.url, key: cfg.key, linksOff: acctLinksOff_() } : { ok: true, on: false };
}

// Paul's Accounts page (Settings). Emails go to Paul only.
function acctAdmin_(b, me) {
  if (me !== 'Paul') return { ok: false, error: 'Only Paul can manage accounts.' };
  var cfg = acctCfg_();
  if (!cfg) return { ok: false, error: 'Password sign-in is not set up yet.' };
  var users = acctUsers_(), act = b.action;
  var list = function () { return Object.keys(users).sort().map(function (e) { return { email: e, person: users[e] }; }); };
  if (act === 'account_list') return { ok: true, accounts: list(), linksOff: acctLinksOff_(), canInvite: !!acctProps_().getProperty('SUPABASE_SERVICE_KEY'), signedInWithPassword: !!b.session };
  if (act === 'account_invite') {
    var email = acctEmail_(b.email), person = String(b.person || '');
    if (!email) return { ok: false, error: 'Enter a valid email address.' };
    if (ACCT_PEOPLE_.indexOf(person) < 0) return { ok: false, error: 'Choose who this account is for.' };
    var secret = acctProps_().getProperty('SUPABASE_SERVICE_KEY');
    if (!secret) return { ok: false, error: 'Add SUPABASE_SERVICE_KEY in Apps Script first (see docs/ACCOUNTS.md).' };
    var back = String(b.appUrl || ''), to = /^https:\/\/[^\s"<>]{3,300}$/.test(back) ? '?redirect_to=' + encodeURIComponent(back) : '';
    var r, code, sent = 'invite';
    try {
      r = UrlFetchApp.fetch(cfg.url + '/auth/v1/invite' + to, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: false,
        headers: { apikey: secret, Authorization: 'Bearer ' + secret }, payload: JSON.stringify({ email: email }) });
      code = r.getResponseCode();
      if (code === 422 || code === 400) {   // already has an account: send a reset link instead, so they can choose a password
        r = UrlFetchApp.fetch(cfg.url + '/auth/v1/recover' + to, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: false,
          headers: { apikey: cfg.key }, payload: JSON.stringify({ email: email }) });
        code = r.getResponseCode(); sent = 'reset';
      }
    } catch (e) { return { ok: false, error: 'Could not reach the sign-in service. Try again.' }; }
    if (code < 200 || code >= 300) return { ok: false, error: code === 429 ? 'Too many emails just now. Wait a few minutes and try again.' : 'The invitation did not send (' + code + '). Check the email settings in docs/ACCOUNTS.md.' };
    Object.keys(users).forEach(function (e) { if (e === email) delete users[e]; });
    users[email] = person; acctSaveUsers_(users);
    return { ok: true, sent: sent, accounts: list() };
  }
  if (act === 'account_remove') {
    var em = acctEmail_(b.email);
    if (!em || !users[em]) return { ok: false, error: 'That account is not on the list.' };
    if (users[em] === 'Paul' && !Object.keys(users).some(function (e) { return e !== em && users[e] === 'Paul'; }) && acctLinksOff_()) return { ok: false, error: 'Turn personal links back on before removing your only account.' };
    delete users[em]; acctSaveUsers_(users);
    return { ok: true, accounts: list() };
  }
  if (act === 'account_links') {
    if (b.off === true) {
      if (!b.session) return { ok: false, error: 'Sign in with your password on this phone first, so you are not locked out.' };
      var missing = ACCT_PEOPLE_.filter(function (n) { return !Object.keys(users).some(function (e) { return users[e] === n; }); });
      if (missing.length) return { ok: false, error: 'Invite ' + missing.join(' and ') + ' first: without an account they could not get in.' };
      acctProps_().setProperty('LINKS_OFF', '1');
    } else if (b.off === false) acctProps_().deleteProperty('LINKS_OFF');
    else return { ok: false, error: 'Bad request' };
    return { ok: true, linksOff: acctLinksOff_() };
  }
  return { ok: false, error: 'Bad request' };
}
