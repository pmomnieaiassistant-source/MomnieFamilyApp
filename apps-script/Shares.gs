/** Shared list links (Paul's call, Dec 23 2026, script 4.17): a parent makes a secret link to ONE list and sends it to anyone.
 *  Whoever has the link can see that list's title and items, add, tick, rename and remove items, and nothing else: no other
 *  list, no family data, no names of who ticked what. The link works until a parent taps Stop sharing.
 *  ListShares rows: one per link (token = 64 random hex characters). share_get / share_op run before sign-in and check only the
 *  token. Items a guest writes carry g (the name they typed), so the family and Homa can tell them apart. */
var SHARE_MAX_ITEMS_ = 300, SHARE_MAX_TEXT_ = 300, SHARE_RATE_ = 300;   // per link: at most 300 changes in 10 minutes

function shareToken_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase(); }
function shareFind_(token) {
  token = String(token || '');
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  var s = rows_('ListShares').find(function (x) { return x.token === token && !x.revoked; });
  if (!s) return null;
  var l = get_('Lists', s.list);
  return l ? { share: s, list: l } : null;
}
function shareText_(s, max) { s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); return /^[=+@\-]/.test(s) ? "'" + s : s; }
function shareView_(l) {
  var its = []; try { its = checklistNormalize(JSON.parse(l.items || '[]')); } catch (e) {}
  return { title: l.title || 'List', items: its.map(function (x) { var o = { k: x.k, t: x.t, d: x.d ? 1 : 0 }; if (x.p) o.p = x.p; return o; }), by: String(l.by || '').split(' ')[0] };
}

/** Signed in: the list's link (made the first time). */
function listShare_(b, me) {
  var l = get_('Lists', String(b.list || '')); if (!l) throw Error('That list is gone.');
  var s = rows_('ListShares').find(function (x) { return x.list === l.id && !x.revoked; });
  if (!s) s = put_('ListShares', { id: id_(), list: l.id, token: shareToken_(), created: now_(), by: me });
  return { token: s.token };
}
/** Signed in: stop sharing. The old link stops working at once; sharing again makes a new link. */
function listUnshare_(b) {
  var n = 0; rows_('ListShares').forEach(function (x) { if (x.list === String(b.list || '') && !x.revoked) { put_('ListShares', { id: x.id, revoked: now_() }); n++; } });
  return { stopped: n };
}

/** Link only: the list, as the guest sees it. */
function shareGet_(b) {
  var f = shareFind_(b.token);
  if (!f) return { ok: false, gone: true, error: 'This link no longer works. Ask the family for a new one.' };
  var v = shareView_(f.list); v.ok = true; return v;
}
/** Link only: one change by the guest, applied to the list as it is now, under the script lock.
 *  op: { add: { t, p? } } | { k, d } (tick) | { edit: { k, t } } | { del: { k } } */
function shareOp_(b) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    _cache = {}; _dirty = {};
    var f = shareFind_(b.token);
    if (!f) return { ok: false, gone: true, error: 'This link no longer works. Ask the family for a new one.' };
    var c = CacheService.getScriptCache(), rk = 'shr|' + f.share.id, used = Number(c.get(rk) || 0);
    if (used >= SHARE_RATE_) return { ok: false, error: 'Too many changes at once. Try again in a few minutes.' };
    c.put(rk, String(used + 1), 600);
    var name = shareText_(String(b.name || '').replace(/^[\s=+@'\-]+/, ''), 40) || 'Guest', op = b.op || {}, its = [];
    try { its = checklistNormalize(JSON.parse(f.list.items || '[]')); } catch (e) {}
    var find = function (k) { return its.find(function (x) { return x.k === String(k || ''); }); }, what;
    if (op.add) {
      var t = shareText_(op.add.t, SHARE_MAX_TEXT_); if (!t) return { ok: false, error: 'Type something to add.' };
      if (its.length >= SHARE_MAX_ITEMS_) return { ok: false, error: 'This list is full.' };
      var k = id_() + id_(), p = find(op.add.p);
      its.push(Object.assign({ k: k, t: t, d: 0, g: name }, p && !p.p ? { p: p.k } : {})); its = checklistNormalize(its); what = 'added an item';
    } else if (op.edit) {
      var x = find(op.edit.k), nt = shareText_(op.edit.t, SHARE_MAX_TEXT_);
      if (!x) return Object.assign(shareView_(f.list), { ok: true, stale: true });
      if (!nt) return { ok: false, error: 'An item needs some text.' };
      x.t = nt; x.g = name; what = 'changed an item';
    } else if (op.del) {
      var dx = find(op.del.k); if (!dx) return Object.assign(shareView_(f.list), { ok: true, stale: true });
      its = checklistNormalize(its.filter(function (y) { return y.k !== dx.k && y.p !== dx.k; })); what = 'removed an item';
    } else if (op.k !== undefined) {
      if (!find(op.k)) return Object.assign(shareView_(f.list), { ok: true, stale: true });
      its = checklistApply(its, { k: String(op.k), d: op.d ? 1 : 0, by: name + ' (guest)' }); what = op.d ? 'checked off an item' : 'unchecked an item';
    } else return { ok: false, error: 'Unknown change.' };
    var l = put_('Lists', { id: f.list.id, items: JSON.stringify(its) });
    put_('ListShares', { id: f.share.id, lastUsed: now_(), lastName: name });
    // One Feed card per list for guest changes (newer ones replace older ones). No item text: it only says who and which list.
    log_('App', { type: 'list', text: name + ' (shared link) ' + what + ' on ' + (l.title || 'a list'), table: 'Lists', ref: l.id, subject: 'share|' + l.id });
    Object.keys(_dirty).forEach(function (t) { cachePut_('tb|' + t, out_(t), TB_TTL); });
    bumpVer_();
    var v = shareView_(l); v.ok = true; return v;
  } finally { lock.releaseLock(); }
}
