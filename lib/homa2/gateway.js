'use strict';
// Signed calls from the bridge to Apps Script (doPost action homa_gateway, HomaGateway.gs).
// Apps Script cannot read request headers, so the signature travels in the body. It covers the time, a one-time
// nonce, the operation and the exact input text, and Apps Script refuses anything older than five minutes.
const crypto = require('node:crypto');
const { APPS_SCRIPT_URL, bridgeSecret, hmacHex, sha256Hex } = require('./config');

class GatewayError extends Error {
  constructor(message, code) { super(message); this.code = code || 'gateway'; }
}

async function gateway(op, input, { timeoutMs = 50000 } = {}) {
  const ts = Date.now(), nonce = crypto.randomBytes(12).toString('hex'), text = JSON.stringify(input || {});
  const sig = hmacHex(bridgeSecret(), ['gw', ts, nonce, op, sha256Hex(text)].join('.'));
  const started = Date.now();
  let res;
  try {
    res = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'homa_gateway', ts, nonce, op, input: text, sig }),
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new GatewayError(e && e.name === 'TimeoutError' ? 'The household database took too long to answer.' : 'Could not reach the household database.', 'unreachable');
  }
  const body = await res.text();
  let j;
  try { j = JSON.parse(body); } catch (_) { throw new GatewayError('The household database sent an unreadable reply (HTTP ' + res.status + ').', 'bad_reply'); }
  if (!j || j.ok !== true) throw new GatewayError(String((j && j.error) || 'The household database refused the request.'), (j && j.code) || 'refused');
  return { result: j.result, ms: Date.now() - started, scriptMs: j.ms };
}

module.exports = { gateway, GatewayError };
