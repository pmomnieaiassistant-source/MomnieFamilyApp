'use strict';
// One Anthropic client per function instance. The key stays on the server; the agent and the app never see it.
const Anthropic = require('@anthropic-ai/sdk');
const { apiKey } = require('./config');

let client = null, clientKey = '';
function anthropic() {
  const key = apiKey();
  if (!client || clientKey !== key) {
    client = new (Anthropic.default || Anthropic)({ apiKey: key, maxRetries: 2, timeout: 60_000 });
    clientKey = key;
  }
  return client;
}
module.exports = { anthropic };
