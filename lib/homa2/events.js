'use strict';
// Turns Managed Agents session events into the small items the app draws: messages, live text, tool progress,
// proposed changes and status. Nothing here exposes raw tool results; proposals are summarised for a card.
const tools = require('./tools');

const CONTEXT_RE = /^<momnie\b([^>]*)\/>\s*\n?/;

/** Splits the context line the bridge adds to each message from what the person typed. */
function stripContext(text) {
  const s = String(text || ''), m = CONTEXT_RE.exec(s);
  if (!m) return { text: s, ref: '', sent: '' };
  const attr = k => { const r = new RegExp('\\b' + k + '="([^"]*)"').exec(m[1]); return r ? r[1] : ''; };
  return { text: s.slice(m[0].length), ref: attr('ref'), sent: attr('sent'), from: attr('from') };
}

function textOf(content) {
  return (content || []).filter(b => b && b.type === 'text').map(b => b.text || '').join('\n\n').trim();
}

function friendlyError(err) {
  const t = String((err && err.type) || '');
  if (/overloaded|rate_limited/.test(t)) return 'Homa is busy for a moment and will retry.';
  if (/mcp_/.test(t)) return 'Homa could not reach the household records just now.';
  if (/billing/.test(t)) return 'Homa\'s account has a billing problem. Paul needs to check the Anthropic Console.';
  if (/media|image/.test(t)) return 'Homa could not open one of the photos.';
  if (/compaction_limit/.test(t)) return 'This conversation got too long to continue; Homa will start a fresh one next time.';
  if (/tool_use_limit/.test(t)) return 'Homa used as many tools as it can in one go.';
  return 'Homa ran into a problem' + (err && err.message ? ': ' + String(err.message).slice(0, 160) : '.');
}

function webLabel(name, input) {
  const i = input || {};
  if (name === 'web_search') return 'Searching the web' + (i.query ? ': ' + String(i.query).slice(0, 80) : '');
  if (name === 'web_fetch') { try { return 'Reading ' + new URL(String(i.url)).hostname.replace(/^www\./, ''); } catch (_) { return 'Reading a web page'; } }
  if (name === 'read' || name === 'glob' || name === 'grep') return 'Checking my notes';
  if (name === 'write' || name === 'edit') return 'Updating my notes';
  return 'Working';
}

/** Summary of a change result for the change card: saved (with its undo id), a dry run, or an undo. */
function proposalFrom(name, content) {
  const raw = textOf(content);
  if (!/"(dry_run|applied|undone|pending_approval)"\s*:\s*true/.test(raw)) return null;
  let j; try { j = JSON.parse(raw); } catch (_) { return null; }
  if (!j || (j.dry_run !== true && j.applied !== true && j.undone !== true && j.pending_approval !== true)) return null;
  if (j.undone === true) return { tool: name, undone: true, saved: false, description: String(j.summary || 'Undone.').slice(0, 600), changes: [] };
  const changes = Array.isArray(j.changes) ? j.changes.slice(0, 20).map(c => ({ table: c.table, action: c.action, id: c.id, before: c.before || null, after: c.after || null })) : [];
  if (j.pending_approval === true) {
    // A delete Homa asked for: the app shows Approve / Keep it. Only Paul's tap deletes (control approve_delete).
    const aid = /^[a-z0-9]{8,64}$/i.test(String(j.approval_id || '')) ? String(j.approval_id) : '';
    return { tool: name, saved: false, approval_id: aid, pending: !!aid, description: String(j.description || '').slice(0, 600), changes };
  }
  const saved = j.applied === true;
  return { tool: name || String(j.proposal || ''), saved, undo_id: saved && /^[a-z0-9]{8,64}$/i.test(String(j.undo_id || '')) ? String(j.undo_id) : '', reason: saved ? '' : String(j.note || '').slice(0, 300),
    description: String(j.description || j.summary || '').slice(0, 600), preview: j.preview || null, changes };
}

/**
 * Converts one event. ctx keeps tool names between a tool call and its result: { uses: Map(id -> {name, input}) }.
 * Returns an item or null when the app has nothing to show for it.
 */
function display(ev, ctx) {
  const at = ev.processed_at || null;
  switch (ev.type) {
    case 'user.message': {
      const s = stripContext(textOf(ev.content));
      const photos = (ev.content || []).filter(b => b && b.type === 'image').length;
      return { kind: 'user', id: ev.id, at, text: s.text, ref: s.ref, photos };
    }
    case 'agent.message': return { kind: 'homa', id: ev.id, at, text: textOf(ev.content) };
    case 'agent.thinking': return { kind: 'thinking', id: ev.id, at };
    case 'agent.mcp_tool_use': {
      ctx && ctx.uses.set(ev.id, { name: ev.name, input: ev.input });
      return { kind: 'tool', id: ev.id, at, name: ev.name, label: tools.label(ev.name, ev.input), proposal: tools.CHANGE_TOOLS.has(ev.name) };
    }
    case 'agent.mcp_tool_result': {
      const use = ctx && ctx.uses.get(ev.mcp_tool_use_id);
      const item = { kind: 'tool_done', id: ev.id, at, for: ev.mcp_tool_use_id, ok: !ev.is_error };
      if (!ev.is_error && (!use || tools.CHANGE_TOOLS.has(use.name))) {
        const p = proposalFrom(use ? use.name : '', ev.content);
        if (p) return [item, { kind: 'proposal', id: ev.id + ':p', at, ...p }];
      }
      return item;
    }
    case 'agent.tool_use': {
      ctx && ctx.uses.set(ev.id, { name: ev.name, input: ev.input });
      return { kind: 'tool', id: ev.id, at, name: ev.name, label: webLabel(ev.name, ev.input), web: ev.name === 'web_search' || ev.name === 'web_fetch' };
    }
    case 'agent.tool_result': return { kind: 'tool_done', id: ev.id, at, for: ev.tool_use_id, ok: !ev.is_error };
    case 'agent.thread_context_compacted': return { kind: 'note', id: ev.id, at, text: 'Homa condensed the older part of this conversation to make room.' };
    case 'session.status_running': return { kind: 'status', id: ev.id, at, state: 'running' };
    case 'session.status_rescheduled': return { kind: 'status', id: ev.id, at, state: 'retrying' };
    case 'session.status_idle': {
      const reason = (ev.stop_reason && ev.stop_reason.type) || 'end_turn';
      return { kind: 'status', id: ev.id, at, state: reason === 'budget_reached' ? 'paused' : reason === 'requires_action' ? 'waiting' : 'idle', reason };
    }
    case 'session.status_terminated': return { kind: 'status', id: ev.id, at, state: 'ended' };
    case 'session.error': {
      const retrying = ev.error && ev.error.retry_status && ev.error.retry_status.type === 'retrying';
      return { kind: 'error', id: ev.id, at, text: friendlyError(ev.error), retrying: !!retrying };
    }
    case 'event_start':
      if (ev.event && ev.event.type === 'agent.message') return { kind: 'draft_start', for: ev.event.id };
      if (ev.event && ev.event.type === 'agent.thinking') return { kind: 'thinking', for: ev.event.id };
      return null;
    case 'event_delta':
      if (ev.delta && ev.delta.type === 'content_delta' && ev.delta.content && ev.delta.content.type === 'text') return { kind: 'draft', for: ev.event_id, index: ev.delta.index || 0, text: ev.delta.content.text || '' };
      return null;
    default: return null;
  }
}

/** Items the conversation view keeps (history): messages, proposals, compaction notes and lasting errors. */
function lasting(item) { return item && (item.kind === 'user' || item.kind === 'homa' || item.kind === 'proposal' || item.kind === 'note' || (item.kind === 'error' && !item.retrying)); }

module.exports = { display, lasting, stripContext, textOf, friendlyError, proposalFrom, CONTEXT_RE };
