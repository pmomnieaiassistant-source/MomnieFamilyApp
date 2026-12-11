// ---------- Email to Homa (Paul's call, Dec 11 2026, script 4.12) ----------
// Email the Homa inbox address and Homa takes it from there. The chat shows only a short line from the parent who sent
// it ("Emailed to Homa: Water bill", with any photos or PDFs attached to it); Homa gets the whole email privately
// (body, PDF text, photos through view_photos), says it got it, does what a family would want done with it (a bill:
// the bill to-do with amount and due date) and says what it did. The email itself is never repeated in the chat.
//
// Settings (Sheet, Settings tab):
//   app|homa.inbox      Address or addresses (comma separated) that count as "to Homa". Blank: the default below.
//                       To move to the family Gmail later: forward momniefamily@gmail.com to the default address in
//                       Gmail, then put both addresses here. Nothing else changes.
//   app|homa.inboxFrom  Who may email Homa, as Name=email pairs, for example
//                       "Paul=p.momnie@gmail.com, Paul=pmomnie.ai.assistant@gmail.com, Shana=shana@example.com".
//                       Blank: email to Homa is off. Names must be Paul or Shana.
// Rules:
//   - the script reads the Gmail of the account that owns it (pmomnie.ai.assistant), only messages to the inbox address;
//   - a message counts only if the sender is on the list AND Gmail says the sender's domain checks passed (DMARC), or
//     it was sent from this account itself, so a forged "From:" line is ignored;
//   - each email is posted once (handled ids in Script property HOMA_INBOX_DONE); it is labelled "Homa inbox" in Gmail;
//   - photos and PDFs (up to 5, 15 MB each) are saved on the chat message like any attachment; PDF text is read with
//     Google Drive's converter. The full email for Homa is kept in a private Drive folder ("Momnie Homa inbox"),
//     found through Script property HOMA_INBOX_FILES, and handed to Homa by the gateway with that message only;
//   - Homa then acts as that parent, so saving follows app|homa2.write and every save has the usual Undo.
// Setup: run homaInboxSetup once from the Apps Script editor (it asks for Gmail permission and adds a 5-minute trigger).

var HOMA_INBOX_DEFAULT_ = 'pmomnie.ai.assistant+homa@gmail.com';
var HOMA_INBOX_DONE_KEY_ = 'HOMA_INBOX_DONE';
var HOMA_INBOX_LABEL_ = 'Homa inbox';
var HOMA_INBOX_MAX_ = 4000;

function homaInboxAddresses_() {
  return list_(setting_('app|homa.inbox', '') || HOMA_INBOX_DEFAULT_).map(function (a) { return a.toLowerCase(); }).filter(function (a) { return /^[^\s@]+@[^\s@]+$/.test(a); });
}
/** { 'p.momnie@gmail.com': 'Paul', ... } from app|homa.inboxFrom; only Paul and Shana. */
function homaInboxSenders_() {
  var out = {};
  list_(setting_('app|homa.inboxFrom', '')).forEach(function (pair) {
    var m = /^\s*([A-Za-z]+)\s*=\s*([^\s@]+@[^\s@]+)\s*$/.exec(pair);
    if (!m) return;
    var name = ADULTS.filter(function (a) { return a.toLowerCase() === m[1].toLowerCase(); })[0];
    if (name) out[m[2].toLowerCase()] = name;
  });
  return out;
}
function homaInboxEmailOf_(from) { var m = /<([^>]+)>/.exec(String(from || '')); return String(m ? m[1] : from || '').trim().toLowerCase(); }
/** Did Gmail check this sender (DMARC pass for the From domain), or did this account send it itself? */
function homaInboxGenuine_(msg, email, owner) {
  if (owner && email === owner) {
    try { return GmailApp.search('in:sent rfc822msgid:' + String(msg.getHeader('Message-ID') || '').replace(/[<>]/g, ''), 0, 1).length > 0; } catch (e) { return false; }
  }
  var domain = email.split('@')[1] || '', auth = String(msg.getHeader('Authentication-Results') || '').toLowerCase();
  if (!domain || !auth) return false;
  var m = /dmarc=(\w+)[^;]*header\.from=([^\s;]+)/.exec(auth);
  return !!m && m[1] === 'pass' && m[2] === domain;
}
function homaInboxSubject_(msg) { return String(msg.getSubject() || '').replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '').trim().slice(0, 140); }
/** The new part of the body: quoted replies and signatures cut, forwarded messages kept whole. */
function homaInboxBody_(msg) {
  var body = String(msg.getPlainBody() || '').replace(/\r\n/g, '\n');
  if (!/^\s*-+\s*forwarded message/im.test(body)) body = body.split(/\n\s*On .{5,200}wrote:\s*\n/)[0];
  body = body.split(/\n-- \n/)[0].replace(/\n{3,}/g, '\n\n').trim();
  return body.length > HOMA_INBOX_MAX_ ? body.slice(0, HOMA_INBOX_MAX_) + '\n(email cut short here)' : body;
}
/** What the chat shows: one short line. */
function homaInboxChatLine_(subject) { return 'Emailed to Homa: ' + (subject || '(no subject)'); }
var HOMA_INBOX_FILES_ = 5, HOMA_INBOX_FILE_MB_ = 15, HOMA_INBOX_DOC_CHARS_ = 12000;
/** Text inside a PDF, through Drive's converter (a temporary Google Doc, deleted straight away). '' if it can't be read. */
function homaInboxPdfText_(fileId) {
  var api = 'https://www.googleapis.com/drive/v3/files/', h = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, doc = '';
  try {
    var c = UrlFetchApp.fetch(api + encodeURIComponent(fileId) + '/copy?fields=id', { method: 'post', contentType: 'application/json', headers: h, muteHttpExceptions: true,
      payload: JSON.stringify({ name: 'Homa inbox text (temporary)', mimeType: 'application/vnd.google-apps.document' }) });
    if (c.getResponseCode() !== 200) return '';
    doc = JSON.parse(c.getContentText()).id;
    var t = UrlFetchApp.fetch(api + encodeURIComponent(doc) + '/export?mimeType=text%2Fplain', { headers: h, muteHttpExceptions: true });
    return t.getResponseCode() === 200 ? String(t.getContentText()).replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, HOMA_INBOX_DOC_CHARS_) : '';
  } catch (e) { console.error('homa inbox pdf', e); return ''; }
  finally { if (doc) { try { UrlFetchApp.fetch(api + encodeURIComponent(doc), { method: 'delete', headers: h, muteHttpExceptions: true }); } catch (e) {} } }
}
/** Saves photos and PDFs on the chat message (same folders and Photos rows as the app's attachments). */
function homaInboxAttach_(msg, rowId, name) {
  var out = [];
  msg.getAttachments({ includeInlineImages: false }).forEach(function (a) {
    var mime = String(a.getContentType() || '').toLowerCase(), fname = String(a.getName() || 'attachment').replace(/[\\\/:*?"<>|]+/g, ' ').trim().slice(0, 120);
    var pic = /^image\/(jpeg|png|gif|webp|heic)$/.test(mime), pdf = mime === 'application/pdf';
    if (!pic && !pdf) { out.push({ name: fname, mime: mime, note: 'not opened (only photos and PDFs are)' }); return; }
    if (out.filter(function (x) { return x.photo_id; }).length >= HOMA_INBOX_FILES_ || a.getSize() > HOMA_INBOX_FILE_MB_ * 1048576) { out.push({ name: fname, mime: mime, note: 'not opened (too many or too big)' }); return; }
    var file = (pic ? photoFolder_() : docFolder_()).createFile(a.copyBlob().setName(pic ? 'Messages-' + rowId + '-' + fname : fname));
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { console.error(e); }
    var r = put_('Photos', { time: now_(), who: name, table: 'Messages', ref: rowId, fileId: file.getId(), caption: '', cover: '', name: fname, mime: pic && mime === 'image/jpeg' ? '' : mime });
    out.push({ photo_id: r.id, name: fname, mime: mime, kind: pic ? 'photo' : 'pdf', text: pdf ? homaInboxPdfText_(file.getId()) : '' });
  });
  return out;
}
/** The whole email for Homa, kept privately in Drive and found by chat message id. */
function homaInboxStore_(rowId, mail) {
  var folder = driveFolder_('app|homaInboxFolder', 'Momnie Homa inbox');
  var file = folder.createFile(Utilities.newBlob(JSON.stringify(mail), 'application/json', 'email-' + rowId + '.json'));
  var p = PropertiesService.getScriptProperties(), map; try { map = JSON.parse(p.getProperty('HOMA_INBOX_FILES') || '{}'); } catch (e) { map = {}; }
  map[rowId] = file.getId();
  var keys = Object.keys(map); keys.slice(0, Math.max(0, keys.length - 60)).forEach(function (k) { delete map[k]; });
  p.setProperty('HOMA_INBOX_FILES', JSON.stringify(map));
}
/** For the gateway: the email behind a chat message, or null. Never the raw headers or addresses beyond the sender's name. */
function homaInboxForHoma_(rowId) {
  try {
    var id = (JSON.parse(PropertiesService.getScriptProperties().getProperty('HOMA_INBOX_FILES') || '{}') || {})[rowId];
    return id ? JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString()) : null;
  } catch (e) { console.error('homa inbox read', e); return null; }
}
function homaInboxDone_() { try { var d = JSON.parse(PropertiesService.getScriptProperties().getProperty(HOMA_INBOX_DONE_KEY_) || '[]'); return Array.isArray(d) ? d : []; } catch (e) { return []; } }
function homaInboxSaveDone_(d) { PropertiesService.getScriptProperties().setProperty(HOMA_INBOX_DONE_KEY_, JSON.stringify(d.slice(-300))); }
/** Tells the bridge there is a new message, as that parent (same nudge the app sends after a chat message). */
function homaInboxNudge_(name) {
  try {
    var url = String(setting_('app|homa2.url', '') || HOMA2_URL_DEFAULT_).replace(/\/+$/, '');
    UrlFetchApp.fetch(url + '/api/homa/family', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + homa2Token_(name, 'family', false, 10 * 60000) }, payload: JSON.stringify({ op: 'nudge' }) });
  } catch (e) { console.error('homa inbox nudge', e); }
}

/** Every 5 minutes: posts new emails to Homa. Returns what it did (for the editor log and tests). */
function homaInboxCheck() {
  var senders = homaInboxSenders_(), addrs = homaInboxAddresses_(), out = { posted: 0, ignored: 0, off: false };
  if (!Object.keys(senders).length || !addrs.length) { out.off = true; return out; }
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return out;
  try {
    var owner = ''; try { owner = String(Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (e) {}
    var q = '{' + addrs.map(function (a) { return 'to:' + a + ' deliveredto:' + a; }).join(' ') + '} newer_than:3d -in:trash -in:spam';
    var done = homaInboxDone_(), seen = {}, nudge = {}, label = null;
    done.forEach(function (id) { seen[id] = 1; });
    GmailApp.search(q, 0, 30).forEach(function (thread) {
      var hit = false;
      thread.getMessages().forEach(function (msg) {
        var id = msg.getId();
        if (seen[id]) return;
        seen[id] = 1; done.push(id);
        var to = (String(msg.getTo() || '') + ',' + String(msg.getCc() || '') + ',' + String(msg.getHeader('Delivered-To') || '')).toLowerCase();
        if (!addrs.some(function (a) { return to.indexOf(a) >= 0; })) return;                 // a reply in the thread that wasn't to Homa
        var email = homaInboxEmailOf_(msg.getFrom()), name = senders[email];
        if (!name || !homaInboxGenuine_(msg, email, owner) || !homa2FamilyOn_(name)) { out.ignored++; console.log('Homa inbox ignored a message from ' + email); return; }
        var rowId = 'mail' + homa2Sha_(id).slice(0, 12);
        if (get_('Messages', rowId)) return;
        var subject = homaInboxSubject_(msg), files = homaInboxAttach_(msg, rowId, name);
        homaInboxStore_(rowId, { from: name, subject: subject, body: homaInboxBody_(msg), attachments: files });
        put_('Messages', { id: rowId, time: now_(), from: name, text: homaInboxChatLine_(subject), tags: '', visibility: 'adults', kind: 'homa_request', answerType: '', ref: 'email' });
        out.posted++; nudge[name] = 1; hit = true;
      });
      if (hit) { try { label = label || GmailApp.getUserLabelByName(HOMA_INBOX_LABEL_) || GmailApp.createLabel(HOMA_INBOX_LABEL_); thread.addLabel(label); } catch (e) { console.error(e); } }
    });
    homaInboxSaveDone_(done);
    if (out.posted) bumpVer_();
    Object.keys(nudge).forEach(homaInboxNudge_);
  } finally { lock.releaseLock(); }
  return out;
}

/** Run once from the editor: asks for Gmail permission, marks today's emails as already seen, adds the 5-minute trigger. */
function homaInboxSetup() {
  var addrs = homaInboxAddresses_(), done = homaInboxDone_();
  GmailApp.search('{' + addrs.map(function (a) { return 'to:' + a + ' deliveredto:' + a; }).join(' ') + '} newer_than:3d', 0, 50)
    .forEach(function (t) { t.getMessages().forEach(function (m) { done.push(m.getId()); }); });
  homaInboxSaveDone_(done);
  ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'homaInboxCheck'; }).forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('homaInboxCheck').timeBased().everyMinutes(5).create();
  console.log('Email to Homa is set up for ' + addrs.join(', ') + '. Senders: ' + JSON.stringify(homaInboxSenders_()));
}
