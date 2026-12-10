'use strict';
// POST /api/homa/control  { op: status | stop | continue | seen | undo | new(tests only), conv?, at?, undo_id? }
const { handler, readJson, send } = require('../../lib/homa2/http');
const session = require('../../lib/homa2/session');

module.exports = handler(async (req, res, who) => {
  send(res, 200, await session.control(who, await readJson(req)));
}, { methods: ['POST'] });
