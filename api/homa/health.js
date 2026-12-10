'use strict';
// GET /api/homa/health  Public and secret-free: is the bridge deployed, configured and switched on.
const { handler, send } = require('../../lib/homa2/http');

module.exports = handler(async (req, res) => {
  send(res, 200, { ok: true, service: 'homa2', configured: !!process.env.ANTHROPIC_API_KEY, disabled: process.env.HOMA2_DISABLED === '1', region: process.env.VERCEL_REGION || '', commit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) });
}, { methods: ['GET'], public: true });
