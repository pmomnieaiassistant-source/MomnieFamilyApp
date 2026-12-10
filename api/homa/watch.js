'use strict';
// POST /api/homa/watch  (internal) A signed hand-over from a watcher that ran out of time. Replies at once and keeps
// following the turn in the background.
const { waitUntil } = require('@vercel/functions');
const { handler, readJson, send } = require('../../lib/homa2/http');
const { HttpError } = require('../../lib/homa2/config');
const watcher = require('../../lib/homa2/watch');

module.exports = handler(async (req, res) => {
  const p = await readJson(req);
  if (!watcher.verify(p)) throw new HttpError(403, 'Not allowed.', 'forbidden');
  waitUntil(watcher.watch(p).catch(e => console.error('homa2 watch hop', e && e.message)));
  send(res, 202, { ok: true });
}, { methods: ['POST'], public: true });
