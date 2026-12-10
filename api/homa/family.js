'use strict';
// POST /api/homa/family  The shared family chat (Paul, Shana & Homa).
//   { op: 'nudge' } with a parent's family token: "there may be new messages". Replies at once; in the background the
//   queue is taken one message at a time (lib/homa2/family.js) and Homa's answer is posted to the chat when its turn ends.
//   { pump: { exp, sig } } (internal, signed): the same, handed over from the call that just finished a turn.
// A nudge carries no message text and names no sender: the gateway reads both from the Sheet.
const { waitUntil } = require('@vercel/functions');
const { handler, readJson, send, verifyToken, bearer } = require('../../lib/homa2/http');
const { HttpError } = require('../../lib/homa2/config');
const family = require('../../lib/homa2/family');
const watcher = require('../../lib/homa2/watch');

async function run() {
  const r = await family.pump();
  if (r.watch) {
    const w = r.watch, p = watcher.start(w.sid, w.ref, new Date().toISOString(), false, { id: w.fam, started: w.started });
    const out = await watcher.watch(p);
    return { ...r, watched: out };
  }
  return r;
}

module.exports = handler(async (req, res) => {
  const b = await readJson(req);
  if (b && b.pump) {
    if (!family.verifyPump(b.pump)) throw new HttpError(403, 'Not allowed.', 'forbidden');
  } else {
    const who = verifyToken(bearer(req));
    if (who.scope !== 'family') throw new HttpError(403, 'Not allowed.', 'forbidden');
    if (b && b.op === 'status') return send(res, 200, { ok: true, ...(await family.progress()) });
    if (String(b && b.op || '') !== 'nudge') throw new HttpError(400, 'Unknown action.');
  }
  waitUntil(run().catch(e => console.error('homa2 family', e && (e.message || e))));
  send(res, 202, { ok: true });
}, { methods: ['POST'], public: true });
