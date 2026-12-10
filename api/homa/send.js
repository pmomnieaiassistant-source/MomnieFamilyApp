'use strict';
// POST /api/homa/send  { text, photos: [{type, data(base64)}], ref, conv? }  -> { ok, session, sentAt, duplicate? }
// Returns as soon as the message is with the agent. The answer streams through /api/homa/stream; a watcher follows
// the turn in the background and sends a push notification if Paul is not looking at the app when Homa finishes.
const { waitUntil } = require('@vercel/functions');
const { handler, readJson, send } = require('../../lib/homa2/http');
const session = require('../../lib/homa2/session');
const watcher = require('../../lib/homa2/watch');

module.exports = handler(async (req, res, who) => {
  const body = await readJson(req);
  const t0 = Date.now();
  const r = await session.sendMessage(who, body);
  if (!r.duplicate) waitUntil(watcher.watch(watcher.start(r.session, String(body.ref), r.sentAt, who.scope === 'main')).catch(e => console.error('homa2 watch', e && e.message)));
  send(res, 200, { ...r, ms: Date.now() - t0 });
}, { methods: ['POST'] });
