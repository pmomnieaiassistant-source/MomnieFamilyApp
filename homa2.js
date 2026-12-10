/* Homa 2.0 (testing, Paul only): the Homa conversation, talking to the Homa 2.0 bridge (api/homa on Vercel).
   Homa's words stream in as they are written and the app shows what Homa is checking. The work itself runs in
   Anthropic's cloud, so it carries on if the app closes; reopening the app catches up and reconnects.
   Homa saves the changes Paul asks for (when Settings app|homa2.write names him); each saved change shows a card with Undo. */
(() => {
  'use strict';
  const H = {
    cfg: null, mode: 'homa', items: [], loaded: false, loading: false, cursor: null, status: 'idle', since: '',
    draft: '', files: [], sending: false, turn: null, live: null, retries: 0, error: '', seenAt: '', lastHtml: '', older: false,
  };
  const cfgKey = () => 'homa2.cfg.' + ME, cacheKey = () => 'homa2.items.' + ME;
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const load = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } };
  const rid = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
  const isoMax = (a, b) => (!a ? b : !b ? a : (Date.parse(a) >= Date.parse(b) ? a : b));
  const threadEl = () => document.querySelector('#view > .h2-thread');

  // ---------- configuration (sent by Apps Script with boot and sync) ----------
  function config(c) {
    // The shared family chat (17.72): a family token replaces this person's own Homa conversation. The personal token and
    // the copy of that conversation kept on this phone are dropped; the conversation itself stays private on the server.
    if (c && c.on && c.family && c.url && c.token) {
      const had = !!H.fam;
      H.fam = { url: String(c.url).replace(/\/+$/, ''), token: c.token, exp: c.exp || 0, since: String(c.since || ''), write: !!c.write };
      save(famKey(), H.fam);
      H.cfg = null; H.items = []; H.loaded = false;
      try { localStorage.removeItem(cfgKey()); localStorage.removeItem(cacheKey()); } catch (_) {}
      if (H.live) H.live.abort();
      if (!had && typeof view !== 'undefined' && view === 'messages' && typeof render === 'function') render();
      return;
    }
    if (H.fam) { H.fam = null; try { localStorage.removeItem(famKey()); } catch (_) {} if (typeof view !== 'undefined' && view === 'messages' && typeof render === 'function') render(); }
    const next = c && c.on && c.url && c.token ? { url: String(c.url).replace(/\/+$/, ''), token: c.token, exp: c.exp || 0 } : null;
    const was = !!H.cfg;
    H.cfg = next;
    if (next) save(cfgKey(), next); else { try { localStorage.removeItem(cfgKey()); } catch (_) {} if (H.live) H.live.abort(); }
    if (was !== !!next && typeof view !== 'undefined' && view === 'messages' && typeof render === 'function') render();
  }
  const famKey = () => 'homa2.fam.' + ME;
  function restore() {
    if (typeof ME !== 'string' || !ME) return;
    if (!H.fam) { const f = load(famKey()); if (f && f.url && f.token) H.fam = f; }
    if (!H.cfg && !H.fam) { const c = load(cfgKey()); if (c && c.url && c.token) H.cfg = c; }
  }
  const family = () => { restore(); return H.fam || null; };
  // Family chat calls: only "there may be new messages" and the Undo / Approve / Keep it buttons. The bridge refuses
  // family tokens for any personal Homa conversation.
  async function famCall(path, body, retried) {
    const f = family(); if (!f) throw new Error('The family chat with Homa is off.');
    const r = await fetch(f.url + '/api/homa/' + path, { method: 'POST', cache: 'no-store', headers: { Authorization: 'Bearer ' + f.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let j = {}; try { j = await r.json(); } catch (_) {}
    if (r.status === 401 && !retried && await refreshToken()) return famCall(path, body, true);
    if (!r.ok || j.ok === false) { const e = new Error(j.error || 'Homa is unavailable right now. Please try again.'); e.status = r.status; throw e; }
    return j;
  }
  let rescueAt = 0, nudgedAt = 0, progressBusy = false, progressAt = 0, progressOwner = '', sharedProgress = null;
  function famProgress() { return progressOwner === ME ? sharedProgress : null; }
  async function pollFamilyProgress(force) {
    if (!family() || document.hidden || typeof view === 'undefined' || view !== 'messages' || progressBusy) return;
    if (progressOwner !== ME) { progressOwner = ME; sharedProgress = null; progressAt = 0; }
    if (!force && Date.now() - progressAt < (sharedProgress && sharedProgress.stage !== 'idle' ? 3500 : 10000)) return;
    const owner = ME; progressBusy = true; progressAt = Date.now();
    try {
      const result = await famCall('family', { op: 'status' });
      if (owner !== ME || !family()) return;
      const next = { id: result.id || '', stage: result.stage || 'idle', label: result.label || '', checked: Date.now() };
      const changed = !sharedProgress || ['id','stage','label'].some(k => sharedProgress[k] !== next[k]);
      const ended = sharedProgress && sharedProgress.stage !== 'idle' && next.stage === 'idle';
      sharedProgress = next;
      // Safety net: a send's ping can be lost (no signal, an update in progress). While the chat is open and Homa is idle,
      // an unanswered request is pinged again every 20 seconds; the server still answers each message only once.
      if (next.stage === 'idle' && Date.now() - rescueAt > 20000 && typeof window.famUnanswered === 'function' && window.famUnanswered()) { rescueAt = Date.now(); nudge(true); }
      if (ended && typeof load === 'function') { try { await load(); } catch (_) {} }
      if ((changed || next.stage === 'idle') && view === 'messages' && typeof render === 'function') render();
    } catch (_) { /* retain the last known state; the chat remains usable */ }
    finally { progressBusy = false; }
  }
  function nudge(force) { if (!family() || (!force && Date.now() - nudgedAt < 1500)) return; nudgedAt = Date.now(); famCall('family', { op: 'nudge' }).then(()=>pollFamilyProgress(true)).catch(() => {}); }
  setInterval(()=>pollFamilyProgress(false), 4000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&family()&&typeof view!=='undefined'&&view==='messages'){nudge();pollFamilyProgress(true);}});
  const famControl = (op, body) => famCall('control', Object.assign({ op }, body || {}));
  const on = () => { restore(); return !!H.cfg && !H.fam; };
  const active = () => on() && H.mode === 'homa';

  // ---------- talking to the bridge ----------
  async function call(path, body, retried) {
    const r = await fetch(H.cfg.url + '/api/homa/' + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: Object.assign({ Authorization: 'Bearer ' + H.cfg.token }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    let j = {}; try { j = await r.json(); } catch (_) {}
    if (r.status === 401 && !retried && await refreshToken()) return call(path, body, true);
    if (!r.ok || j.ok === false) { const e = new Error(j.error || 'Homa is unavailable right now. Please try again.'); e.status = r.status; e.code = j.code || ''; throw e; }
    return j;
  }
  async function refreshToken() {
    const before = (H.cfg && H.cfg.token) || (H.fam && H.fam.token);
    try { if (typeof api === 'function') { const j = await api('sync', { since: typeof VER !== 'undefined' ? VER : null }); if (j && 'homa2' in j) config(j.homa2); } } catch (_) {}
    const now = (H.cfg && H.cfg.token) || (H.fam && H.fam.token);
    return !!(now && now !== before);
  }

  // ---------- the live stream ----------
  function newTurn(ref) { return { ref: ref || '', sawMine: false, tools: [], drafts: new Map(), thinking: false, sawRunning: false, note: '' }; }
  // Still waiting for Homa to take the message just sent (or, after Continue, to start working again).
  const waiting = () => !!(H.turn && (H.turn.ref ? !H.turn.sawMine : !H.turn.sawRunning));
  async function follow(wait) {
    if (!on()) return;
    if (H.live) H.live.abort();
    const ac = new AbortController(); H.live = ac;
    let again = false, ended = false;
    try {
      const qs = new URLSearchParams(); if (H.since) qs.set('since', H.since); if (wait) qs.set('wait', '1');
      if (wait && H.turn && H.turn.ref && !H.turn.sawMine) qs.set('ref', H.turn.ref);   // wait for the turn that answers this message
      const r = await fetch(H.cfg.url + '/api/homa/stream?' + qs, { headers: { Authorization: 'Bearer ' + H.cfg.token }, signal: ac.signal, cache: 'no-store' });
      if (r.status === 401) { again = await refreshToken(); return; }
      if (!r.ok || !r.body) throw new Error('stream ' + r.status);
      const reader = r.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          for (const line of block.split('\n')) {
            if (!line.startsWith('data: ')) continue;
            let it; try { it = JSON.parse(line.slice(6)); } catch (_) { continue; }
            if (it.kind === 'reconnect') again = true;
            if (it.kind === 'end') ended = true;
            onItem(it);
          }
        }
      }
      if (!ended && !again) again = true;          // the connection dropped part-way
      H.retries = 0;
    } catch (e) {
      if (ac.signal.aborted) return;
      again = true; H.retries++;
    } finally {
      if (H.live === ac) H.live = null;
    }
    if (again && !document.hidden && on()) setTimeout(() => { if (!H.live) follow(waiting()); }, Math.min(15000, 400 + 800 * H.retries));
  }

  function onItem(it) {
    if (it.at) H.since = isoMax(H.since, it.at);
    const t = () => (H.turn = H.turn || newTurn());
    switch (it.kind) {
      case 'hello':                                   // a new connection: words streamed before a drop cannot be completed, so wait for the full message
        if (H.turn) H.turn.drafts.clear();
        if (it.status === 'running') { t().sawRunning = true; H.status = 'running'; }
        break;
      case 'user': {
        if (H.turn && H.turn.ref && it.ref === H.turn.ref) H.turn.sawMine = true;
        const mine = H.items.find(x => x.kind === 'user' && x.ref && x.ref === it.ref);
        if (mine) Object.assign(mine, { id: it.id, at: it.at, pending: false, failed: false });
        else if (!H.items.some(x => x.id === it.id)) H.items.push(it);
        break;
      }
      case 'homa':
        if (H.turn) H.turn.drafts.delete(it.id);
        if (!H.items.some(x => x.id === it.id)) H.items.push(it);
        break;
      case 'proposal': case 'note':
        if (!H.items.some(x => x.id === it.id)) H.items.push(it);
        break;
      case 'error':
        if (it.retrying) t().note = it.text;
        else if (!H.items.some(x => x.id === it.id)) H.items.push(it);
        break;
      case 'draft_start': t().drafts.set(it.for, []); break;
      case 'draft': { const d = H.turn && H.turn.drafts.get(it.for); if (!d) return; d[it.index || 0] = (d[it.index || 0] || '') + it.text; paintDraft(it.for); return; }
      case 'thinking': t().thinking = true; break;
      case 'tool':
        if (H.turn && H.turn.ref && !H.turn.sawMine) break;          // progress from an earlier turn that was still finishing
        if (t().tools.some(x => x.id === it.id)) break;
        t().tools.push({ id: it.id, label: it.label, web: !!it.web, done: false, ok: true }); t().thinking = false; break;
      case 'tool_done': { const x = H.turn && H.turn.tools.find(y => y.id === it.for); if (x) { x.done = true; x.ok = it.ok; } break; }
      case 'status':
        if (it.state === 'running') { t().sawRunning = true; H.status = 'running'; }
        else if (it.state === 'retrying') t().note = 'Homa hit a hiccup and is retrying…';
        break;
      case 'end':
        H.status = it.state === 'paused' ? 'paused' : it.state === 'none' ? 'idle' : 'idle';
        if (it.state === 'paused') H.paused = true; else H.paused = false;
        H.turn = null;
        persist(); markSeen();
        break;
      default: return;
    }
    paint();
  }

  // ---------- history ----------
  async function history(older) {
    if (!on() || H.loading) return;
    H.loading = true; H.error = '';
    try {
      const qs = new URLSearchParams({ limit: '40' });
      if (older && H.cursor) { qs.set('sid', H.cursor.sid); if (H.cursor.before) qs.set('before', H.cursor.before); }
      const j = await call('history?' + qs);
      const have = new Set(H.items.map(x => x.id));
      if (older) H.items = j.items.filter(x => !have.has(x.id)).concat(H.items);
      else {
        const got = new Set(j.items.map(x => x.id)), refs = new Set(j.items.filter(x => x.ref).map(x => x.ref));
        H.items = j.items.concat(H.items.filter(x => !got.has(x.id) && x.pending && !refs.has(x.ref)));
        H.status = j.status === 'running' ? 'running' : H.status === 'paused' ? 'paused' : 'idle';
        for (const x of j.items) if (x.at) H.since = isoMax(H.since, x.at);
      }
      H.cursor = j.cursor; H.loaded = true;
      persist();
      if (!older) {
        if (j.status === 'running' && !H.live) { H.turn = H.turn || newTurn(); H.turn.sawRunning = true; follow(false); }
        else if (j.status === 'idle' && !H.live) status();
        markSeen();
      }
    } catch (e) { H.error = e.code === 'no_key' || e.code === 'not_setup' ? 'Homa 2.0 is not set up on the server yet.' : (e.message || 'Could not load the conversation.'); }
    finally { H.loading = false; H.older = false; paint(); }
  }
  async function status() {
    try { const s = await call('control', { op: 'status' }); if (s.stop === 'budget_reached') { H.paused = true; H.status = 'paused'; paint(); } } catch (_) {}
  }
  function persist() { save(cacheKey(), { items: H.items.filter(x => !x.pending && !x.failed).slice(-60), since: H.since }); }
  function markSeen() {
    if (document.hidden || typeof view === 'undefined' || view !== 'messages' || !active()) return;
    const last = H.items.filter(x => x.kind === 'homa' && x.at).pop();
    if (!last || last.at === H.seenAt) return;
    H.seenAt = last.at;
    call('control', { op: 'seen', at: last.at }).catch(() => {});
  }

  // ---------- sending ----------
  async function send(retryRef) {
    if (!on() || H.sending) return;
    let item;
    if (retryRef) {
      item = H.items.find(x => x.ref === retryRef);
      if (!item) return;
      item.failed = false; item.pending = true;
    } else {
      const text = H.draft.trim(), files = H.files.slice();
      if (!text && !files.length) return;
      item = { kind: 'user', id: 'local:' + rid(10), ref: 'c_' + rid(18), text, at: new Date().toISOString(), pending: true, photos: files.length, urls: files.map(f => f.url), files };
      H.items.push(item); H.draft = ''; H.files = [];
      const box = document.getElementById('h2Draft'); if (box) { box.value = ''; box.style.height = 'auto'; }
    }
    H.sending = true; H.paused = false; H.turn = newTurn(item.ref); H.turn.thinking = true; paint(true);
    let r = null, err = null;
    try {
      const photos = [];
      for (const f of item.files || []) {
        const url = await shrinkPhoto(f.file);
        photos.push({ type: 'image/jpeg', data: String(url).split(',')[1] || '' });
      }
      for (let attempt = 0; attempt < 3 && !r; attempt++) {
        try { r = await call('send', { text: item.text, photos, ref: item.ref }); }
        catch (e) { err = e; if (e.status && e.status < 500 && e.status !== 408 && e.status !== 429) break; await new Promise(ok => setTimeout(ok, 700 * (attempt + 1))); }
      }
    } catch (e) { err = e; }
    H.sending = false;
    if (!r) {
      item.pending = false; item.failed = true; item.error = (err && err.message) || 'Could not reach Homa.';
      H.turn = null; paint(true); return;
    }
    item.pending = false;
    (item.urls || []).forEach(u => { try { URL.revokeObjectURL(u); } catch (_) {} });
    item.urls = []; delete item.files;
    if (r.sentAt) H.since = isoMax(H.since, new Date(Date.parse(r.sentAt) - 1500).toISOString());
    H.status = 'running';
    follow(true);
    paint(true);
  }

  // ---------- drawing ----------
  const timeOf = at => { const d = new Date(at); return isNaN(d) ? '' : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
  const dayOf = at => { const d = new Date(at); return isNaN(d) ? '' : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function md(text) {
    const links = [];
    const inline = s => {
      let out = esc(s);
      out = out.replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,900})\)/g, (_, label, url) => { links.push('<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>'); return '\u0000' + (links.length - 1) + '\u0000'; });
      out = out.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, (_, pre, url) => { links.push('<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48) + (url.length > 60 ? '…' : '') + '</a>'); return pre + '\u0000' + (links.length - 1) + '\u0000'; });
      out = out.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<i>$2</i>');
      return out.replace(/\u0000(\d+)\u0000/g, (_, n) => links[+n]);
    };
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    let html = '', para = [], list = null;
    const flushPara = () => { if (para.length) { html += '<p>' + para.map(inline).join('<br>') + '</p>'; para = []; } };
    const flushList = () => { if (list) { html += '<' + list.tag + '>' + list.items.map(x => '<li>' + inline(x) + '</li>').join('') + '</' + list.tag + '>'; list = null; } };
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');
      const bullet = /^\s*[-*•]\s+(.*)$/.exec(line), num = /^\s*\d{1,2}[.)]\s+(.*)$/.exec(line), head = /^\s*#{1,4}\s+(.*)$/.exec(line);
      if (!line.trim()) { flushPara(); flushList(); continue; }
      if (bullet || num) { flushPara(); const tag = bullet ? 'ul' : 'ol'; if (list && list.tag !== tag) flushList(); list = list || { tag, items: [] }; list.items.push((bullet || num)[1]); continue; }
      flushList();
      if (head) { flushPara(); html += '<p><b>' + inline(head[1]) + '</b></p>'; continue; }
      para.push(line);
    }
    flushPara(); flushList();
    return html;
  }
  function userHTML(x) {
    const pics = (x.urls || []).map(u => '<img src="' + esc(u) + '" alt="">').join('');
    const note = !pics && x.photos ? '<div class="h2-photos">' + x.photos + ' photo' + (x.photos > 1 ? 's' : '') + '</div>' : '';
    return '<article class="beta-bubblewrap mine' + (x.failed ? ' h2-failed' : '') + '"><div class="beta-bubble"><div class="beta-message">' + esc(x.text) + '</div>' + (pics ? '<div class="h2-pics">' + pics + '</div>' : '') + note + '</div>' +
      (x.failed ? '<button class="beta-annotation" data-a="h2Retry" data-v="' + esc(x.ref) + '">Not sent: ' + esc(x.error || '') + ' Tap to try again.</button>' : '<div class="b3-msgtime">' + (x.pending ? 'Sending…' : esc(timeOf(x.at))) + '</div>') + '</article>';
  }
  function homaHTML(x) {
    return '<article class="beta-bubblewrap theirs"><div class="homa-sender">Homa</div><div class="beta-bubble h2-homa"><div class="h2-md">' + md(x.text) + '</div></div><div class="b3-msgtime">' + esc(timeOf(x.at)) + '</div></article>';
  }
  function proposalHTML(x) {
    const rows = (x.changes || []).map(c => {
      if (c.action === 'delete') return '<div class="h2-change">' + Object.keys(c.before || {}).slice(0, 8).map(k => '<div class="h2-field"><span>' + esc(k) + '</span>' + esc(String(c.before[k]).slice(0, 200)) + '</div>').join('') + '</div>';
      const keys = Object.keys(c.after || {}).filter(k => k.charAt(0) !== '_').slice(0, 12);
      const what = (c.action === 'create' ? 'New ' : 'Change ') + esc(c.table || '');
      return '<div class="h2-change"><b>' + what + '</b>' + keys.map(k => {
        const before = c.before && c.before[k] != null ? String(c.before[k]) : '', after = String(c.after[k] == null ? '' : c.after[k]);
        if (c.action !== 'create' && before === after) return '';
        return '<div class="h2-field"><span>' + esc(k) + '</span>' + (c.action !== 'create' && before ? '<s>' + esc(before.slice(0, 140)) + '</s> → ' : '') + esc(after.slice(0, 240) || '(blank)') + '</div>';
      }).join('') + '</div>';
    }).join('');
    if (x.approval_id !== undefined && !x.saved) {
      // A delete Homa asked for. Nothing is deleted until Paul taps Approve (control approve_delete); the outcome is kept on this phone.
      const st = delState()[x.approval_id] || null, what = x.description ? '<div class="h2-proposal-desc">' + esc(x.description) + '</div>' : '';
      let foot;
      if (!x.approval_id) foot = '<div class="h2-proposal-foot">' + esc(String(x.reason || 'Not deleted.').replace(/^(DRY RUN[^.]*|NOT SAVED)\.\s*/, '')) + '</div>';
      else if (st && st.s === 'deleted') foot = st.undone ? '<div class="h2-proposal-foot">Deleted, then undone.</div>' : '<div class="h2-proposal-foot row" style="gap:8px;align-items:center">' + (st.u && Date.now() - st.at < 6 * 3600e3 ? '<button class="btn gray sm" data-a="h2Undo" data-v="' + esc(st.u) + '">' + ic('undo', 14) + ' Undo</button>' : '') + '<span>Deleted</span></div>';
      else if (st && st.s === 'kept') foot = '<div class="h2-proposal-foot">Kept. Nothing was deleted.</div>';
      else if (x.at && Date.now() - Date.parse(x.at) > 24 * 3600e3) foot = '<div class="h2-proposal-foot">This request expired. Nothing was deleted.</div>';
      else foot = '<div class="h2-proposal-foot row" style="gap:8px;align-items:center"><button class="btn danger sm" data-a="h2DelOk" data-v="' + esc(x.approval_id) + '">' + ic('trash', 14) + ' Approve</button><button class="btn gray sm" data-a="h2DelKeep" data-v="' + esc(x.approval_id) + '">Keep it</button></div>';
      const gone = st && st.s === 'deleted' && !st.undone;
      return '<article class="h2-proposal ' + (gone ? 'deleted' : 'ask') + '"><div class="h2-proposal-head">' + ic('trash', 16) + (gone ? ' Deleted' : st && st.s === 'kept' ? ' Not deleted' : ' Delete?') + '</div>' + what + rows + foot + '</article>';
    }
    if (x.undone) return '<article class="h2-proposal undone"><div class="h2-proposal-head">' + ic('undo', 16) + ' Undone</div>' + (x.description ? '<div class="h2-proposal-desc">' + esc(x.description) + '</div>' : '') + '</article>';
    if (x.saved) {
      const done = undoneIds().includes(x.undo_id), fresh = x.at && Date.now() - Date.parse(x.at) < 6 * 3600e3;
      const foot = done ? '<div class="h2-proposal-foot">Undone.</div>' : x.undo_id && (fresh || !x.at) ? '<div class="h2-proposal-foot row" style="gap:8px;align-items:center"><button class="btn gray sm" data-a="h2Undo" data-v="' + esc(x.undo_id) + '">' + ic('undo', 14) + ' Undo</button><span>Saved by Homa</span></div>' : '<div class="h2-proposal-foot">Saved by Homa. Change it in the app if needed.</div>';
      return '<article class="h2-proposal saved' + (done ? ' undone' : '') + '"><div class="h2-proposal-head">' + ic('check', 16) + ' Saved</div>' + (x.description ? '<div class="h2-proposal-desc">' + esc(x.description) + '</div>' : '') + rows + foot + '</article>';
    }
    return '<article class="h2-proposal"><div class="h2-proposal-head">' + ic('list', 16) + ' Not saved</div>' + (x.description ? '<div class="h2-proposal-desc">' + esc(x.description) + '</div>' : '') + rows +
      '<div class="h2-proposal-foot">' + esc(String(x.reason || 'This was checked but not saved.').replace(/^(DRY RUN[^.]*|NOT SAVED)\.\s*/, '')) + '</div></article>';
  }
  function activityHTML() {
    const t = H.turn;
    if (!t && !H.paused) return '';
    if (!t) return '<div class="h2-paused"><span>Homa paused because this request reached its spending limit.</span><span class="row" style="gap:8px"><button class="btn sm" data-a="h2Continue">Continue</button><button class="btn gray sm" data-a="h2Stop">Stop</button></span></div>';
    const drafts = [...t.drafts.entries()].map(([id, parts]) => '<article class="beta-bubblewrap theirs h2-draft" data-draft="' + esc(id) + '"><div class="homa-sender">Homa</div><div class="beta-bubble h2-homa"><div class="h2-md">' + md(parts.join('')) + '</div></div></article>').join('');
    const tools = t.tools.slice(-6).map(x => '<div class="h2-tool' + (x.done ? (x.ok ? ' done' : ' bad') : '') + '"><span class="h2-dot"></span>' + esc(x.label) + '</div>').join('');
    const working = !t.drafts.size ? '<div class="h2-tool h2-think"><span class="h2-dot"></span>' + (H.sending ? 'Sending…' : t.tools.length ? 'Working…' : 'Thinking…') + '</div>' : '';
    return '<div class="h2-activity" role="status" aria-live="polite">' + tools + working + (t.note ? '<div class="h2-tool h2-retry">' + esc(t.note) + '</div>' : '') +
      (!H.sending ? '<button class="h2-stop" data-a="h2Stop">Stop</button>' : '') + '</div>' + drafts;
  }
  function threadHTML() {
    let html = '', day = '';
    if (H.cursor) html += '<button type="button" class="beta-link h2-older" data-a="h2Older">' + (H.older ? 'Loading…' : 'Load earlier messages') + '</button>';
    for (const x of H.items) {
      const d = dayOf(x.at);
      if (d && d !== day) { day = d; html += '<div class="beta-date">' + esc(typeof fmtLong === 'function' ? fmtLong(d) : d) + '</div>'; }
      if (x.kind === 'user') html += userHTML(x);
      else if (x.kind === 'homa') html += homaHTML(x);
      else if (x.kind === 'proposal') html += proposalHTML(x);
      else if (x.kind === 'note' || x.kind === 'error') html += '<div class="h2-note' + (x.kind === 'error' ? ' bad' : '') + '">' + esc(x.text) + '</div>';
    }
    if (!H.items.length) html += H.loaded || H.error ? '<div class="h2-empty"><b>Homa 2.0</b><p>Ask anything about the household, or give Homa something to work on. Homa can check every part of the app, research on the web and read photos.</p><p class="small muted">Homa can make the changes you ask for. Each one shows a card with Undo.</p></div>' : '<div class="h2-empty"><p class="small muted">Loading the conversation…</p></div>';
    if (H.error) html += '<div class="h2-note bad">' + esc(H.error) + ' <button class="beta-link" data-a="h2Reload">Try again</button></div>';
    return html + activityHTML();
  }
  function headHTML() {
    return '<div class="homa-chat-header"><div class="homa-avatars"><span class="h2-avatar">' + ic('spark', 18) + '</span></div><div><b>Homa</b><small>Homa 2.0</small></div>' +
      '<button class="b3-chat-icon h2-mode" data-a="h2Mode" data-v="family" aria-label="Open the earlier chat">' + ic('list', 19) + '</button></div>';
  }
  function picsHTML() {
    return H.files.length ? '<div class="b3-pics">' + H.files.map((f, i) => '<div class="b3-pic"><img src="' + esc(f.url) + '" alt=""><button type="button" data-a="h2Unpic" data-v="' + i + '" aria-label="Remove photo">×</button></div>').join('') + '</div>' : '';
  }
  function composerHTML() {
    return '<div class="beta-composer b3-composer h2-composer">' + picsHTML() + '<div class="b3-inputrow"><button type="button" class="b3-attach" data-a="h2Photo" aria-label="Add a photo">' + ic('camera', 21) + '</button>' +
      '<textarea id="h2Draft" rows="1" aria-label="Message Homa" placeholder="Message Homa…">' + esc(H.draft) + '</textarea>' +
      '<button class="b3-send" data-a="h2Send" aria-label="Send to Homa" ' + (canSend() ? '' : 'disabled') + '><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V4M5 11l7-7 7 7"/></svg></button></div></div>';
  }
  const canSend = () => !H.sending && (!!H.draft.trim() || H.files.length > 0);
  const nearBottom = t => !t || t.scrollHeight - t.scrollTop - t.clientHeight < 140;

  /** Draws the conversation into the Homa tab (#view). Keeps the text box and its keyboard untouched. */
  function paintInto(v) {
    let thread = v.querySelector(':scope > .h2-thread');
    if (!thread) {
      v.classList.add('b3-chat-active');
      v.innerHTML = '<div class="beta-chathead b3-chathead h2-head">' + headHTML() + '</div><div class="beta-thread h2-thread"></div>' + composerHTML();
      thread = v.querySelector(':scope > .h2-thread'); H.lastHtml = '';
      if (!H.loaded && !H.loading) { const c = load(cacheKey()); if (c && Array.isArray(c.items) && !H.items.length) { H.items = c.items; H.since = c.since || ''; } history(false); }
      else markSeen();
    }
    paint(true);
  }
  function paint(scroll) {
    const t = threadEl();
    if (!t) return;
    const stick = scroll || nearBottom(t), html = threadHTML();
    if (html !== H.lastHtml) { t.innerHTML = html; H.lastHtml = html; }
    const comp = document.querySelector('#view > .h2-composer');
    if (comp) {
      const send = comp.querySelector('.b3-send'); if (send) send.disabled = !canSend();
      const pics = comp.querySelector('.b3-pics'), want = picsHTML();
      if (pics && !want) pics.remove(); else if (want && (!pics || pics.outerHTML !== want)) { if (pics) pics.remove(); comp.insertAdjacentHTML('afterbegin', want); }
    }
    if (stick) { t.scrollTop = t.scrollHeight; requestAnimationFrame(() => { const u = threadEl(); if (u && stick) u.scrollTop = u.scrollHeight; }); }
  }
  let draftFrame = 0;
  function paintDraft(id) {
    cancelAnimationFrame(draftFrame);
    draftFrame = requestAnimationFrame(() => {
      const t = threadEl(), el = t && t.querySelector('[data-draft="' + CSS.escape(id) + '"] .h2-md');
      if (!el) return paint();
      const stick = nearBottom(t), parts = H.turn && H.turn.drafts.get(id);
      el.innerHTML = md((parts || []).join(''));
      H.lastHtml = '';
      if (stick) t.scrollTop = t.scrollHeight;
    });
  }

  // ---------- actions ----------
  A.h2Send = () => send();
  A.h2Retry = ref => send(ref);
  const undoneIds = () => { try { return JSON.parse(localStorage.getItem('homa2.undone.' + ME) || '[]'); } catch (_) { return []; } };
  const delState = () => { try { return JSON.parse(localStorage.getItem('homa2.deletes.' + ME) || '{}'); } catch (_) { return {}; } };
  const delSet = (aid, v) => { try { const m = delState(); m[aid] = v; const ks = Object.keys(m); if (ks.length > 200) delete m[ks[0]]; localStorage.setItem('homa2.deletes.' + ME, JSON.stringify(m)); } catch (_) {} };
  A.h2DelOk = async (aid, el) => {
    if (!aid || delState()[aid]) return;
    if (el) el.disabled = true;
    try { const j = await call('control', { op: 'approve_delete', approval_id: aid }); delSet(aid, { s: 'deleted', u: j.undo_id || '', at: Date.now() }); toast(j.summary || 'Deleted'); paint(true); }
    catch (e) { if (el) el.disabled = false; toast(e.message); }
  };
  A.h2DelKeep = async (aid, el) => {
    if (!aid || delState()[aid]) return;
    if (el) el.disabled = true;
    try { await call('control', { op: 'cancel_delete', approval_id: aid }); } catch (_) { /* expired is fine: nothing was deleted */ }
    delSet(aid, { s: 'kept', at: Date.now() }); toast('Kept it'); paint(true);
  };
  A.h2Undo = async (id, el) => {
    if (!id || undoneIds().includes(id)) return;
    if (el) el.disabled = true;
    try {
      const j = await call('control', { op: 'undo', undo_id: id });
      try { localStorage.setItem('homa2.undone.' + ME, JSON.stringify(undoneIds().concat(id).slice(-200))); } catch (_) {}
      try { const m = delState(); Object.keys(m).forEach(k => { if (m[k].u === id) { m[k].undone = true; delSet(k, m[k]); } }); } catch (_) {}
      toast(j.summary || 'Undone'); paint(true);
    } catch (e) { if (el) el.disabled = false; toast(e.message); }
  };
  A.h2Stop = async () => { try { await call('control', { op: 'stop' }); H.paused = false; if (!H.turn) paint(); } catch (e) { toast(e.message); } };
  A.h2Continue = async () => { try { await call('control', { op: 'continue' }); H.paused = false; H.turn = newTurn(); paint(true); follow(true); } catch (e) { toast(e.message); } };
  A.h2Older = () => { if (!H.cursor || H.loading) return; H.older = true; const t = threadEl(), h = t ? t.scrollHeight : 0, y = t ? t.scrollTop : 0; history(true).then(() => { const u = threadEl(); if (u) u.scrollTop = y + u.scrollHeight - h; }); paint(); };
  A.h2Reload = () => history(false);
  A.h2Mode = v => { H.mode = v === 'family' ? 'family' : 'homa'; H.lastHtml = ''; if (typeof render === 'function') render(); };
  A.h2Unpic = i => { const f = H.files.splice(+i, 1)[0]; if (f) try { URL.revokeObjectURL(f.url); } catch (_) {} paint(); };
  A.h2Photo = () => {
    if (H.files.length >= 4) return toast('Up to 4 photos at a time.');
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
    inp.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;';
    inp.onchange = () => { for (const f of [...inp.files].slice(0, 4 - H.files.length)) H.files.push({ file: f, url: URL.createObjectURL(f) }); inp.remove(); paint(); };
    inp.addEventListener('cancel', () => inp.remove(), { once: true });
    document.body.appendChild(inp); inp.click();
  };
  document.addEventListener('input', e => {
    if (e.target.id !== 'h2Draft') return;
    H.draft = e.target.value;
    e.target.style.height = 'auto'; e.target.style.height = Math.min(120, e.target.scrollHeight) + 'px';
    const s = document.querySelector('#view > .h2-composer .b3-send'); if (s) s.disabled = !canSend();
  });
  document.addEventListener('keydown', e => { if (e.target.id === 'h2Draft' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !on()) return;
    if (H.turn || H.status === 'running') { if (!H.live) follow(waiting()); }
    else if (H.loaded && typeof view !== 'undefined' && view === 'messages' && active()) history(false);
    markSeen();
  });

  /** Sends a message typed elsewhere (the family chat with @Homa) to the Homa 2.0 conversation. */
  function sendFrom(text, files) {
    H.mode = 'homa';
    H.draft = String(text || '').replace(/^\s*@?homa\b[\s,:]*/i, '').trim();
    H.files = (files || []).slice(0, 4);
    if (typeof view !== 'undefined' && view !== 'messages' && typeof A.nav === 'function') A.nav('messages'); else if (typeof render === 'function') render();
    send();
  }

  window.HOMA2 = { config, on, active, paint: paintInto, sendFrom, md, family, nudge, famControl, famProgress, pollFamilyProgress, _state: H };
})();
