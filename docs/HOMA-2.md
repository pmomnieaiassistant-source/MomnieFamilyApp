# Homa 2.0

Homa 2.0 replaces the earlier Homa's AI machinery with a Claude Managed Agent. Momnie stays the interface, Google Sheets and Google Calendar stay the household database, and a small bridge on Vercel connects them.

**Status (Dec 2026): testing, Paul only, read-only.** Homa 2.0 can read the household data, research on the web, look at photos, remember things and *propose* changes. It cannot change household records. That is enforced by the server, not by Homa's instructions (see "Read-only, enforced" below).

## How it fits together

```
Phone app (homa2.js)                         Vercel bridge (api/homa/*)                  Anthropic (Managed Agents)
  Homa tab  ── send ───────────────────────▶ send.js ── user.message ────────────────▶ Homa's session
            ◀─ stream (words, tool progress) stream.js ◀─ live events ─────────────── (agent, memory store,
            ◀─ history (earlier messages) ── history.js                                 web search and fetch)
            ── control (stop, continue) ───▶ control.js                                       │
  push ◀── Apps Script push ◀── notify ───── watch.js (follows each turn)                     │ household tools (MCP)
                                                                                              ▼
Google Sheet + Calendar ◀── read and dry-run only ── Apps Script gateway ◀── signed ── mcp.js (19 tools)
                                                     (HomaGateway.gs)
```

- **The app** (`homa2.js`) draws the conversation in the Homa tab. Words appear as Homa writes them, with a line for each thing Homa checks ("Looking at events", "Searching the web: ..."). Proposed changes appear as cards marked "Proposed change, not saved". The earlier family chat is one tap away (the list button in the header), and typing `@Homa` there sends the message to Homa 2.0.
- **The bridge** (`api/homa/`, code in `lib/homa2/`) holds the Anthropic key, signs requests to Apps Script, keeps one continuing session per person, streams events to the app, and runs the household tools as an MCP server for the agent.
- **The agent** runs in Anthropic's cloud. Work continues there when the phone locks or the app closes. Reopening the app catches up from where it left off.
- **Apps Script** (`apps-script/HomaGateway.gs`) is the only way the agent reaches household data. It answers signed requests from the bridge and nothing else.

## What happens when Paul sends a message

1. The app shows the message at once and posts it to `/api/homa/send` with a reference (`c_...`). Retries reuse the reference, so a message never reaches Homa twice (the bridge claims the reference before doing anything else, and also checks the conversation itself).
2. The bridge adds a context line (time, date, sender, reference), sets the spending limit for this turn (see below) and sends the message to Paul's session. It replies immediately.
3. The app opens `/api/homa/stream` with the message's reference, which relays Homa's words, tool progress, proposals and status until the turn that answers this message ends (an earlier turn that is still finishing does not end it). If the connection drops, the app reconnects and the stream replays what was missed (each event once).
4. A watcher (`lib/homa2/watch.js`) follows the turn in the background. When Homa finishes, it sends a push notification through Apps Script, unless Paul already saw the answer in the app. One watcher runs about 4.5 minutes and then hands over to the next, for up to about an hour.

No minute-based polling is involved; everything is event-driven.

## Read-only, enforced

Several independent layers keep household records unchanged. Any one of them alone would block a write.

1. **No write tools exist.** The agent's household tools are reads (`database_query`, `household_briefing`, ...) and proposals (`propose_*`). There is no tool that saves anything. The agent's shell is switched off.
2. **The gateway only knows read and dry-run operations.** `homa2Op_` has a fixed list. Proposals run the same staging and validation code the earlier Homa used before saving, return `{dry_run: true, applied: false, changes: [...]}`, and never call the commit functions.
3. **The write guard.** While the gateway handles a request, `_homa2Guard` is on and the Sheet helpers refuse: `put_` and `del_` throw, `sh_` will not create tabs, and `rows_` skips its usual housekeeping writes (new header columns, ids for hand-typed rows).
4. **Signed requests only.** The bridge signs each gateway call (time, one-time nonce, operation and the exact input) with a secret derived from the Anthropic key. Apps Script refuses anything unsigned, altered, replayed or older than five minutes.
5. **Paul only.** App tokens are minted by Apps Script for Paul only (2 hours) and checked by the bridge. Shana's Homa stays hidden by testing mode.
6. **The earlier Homa is paused for Paul** while Homa 2.0 is on: its chat actions, the hourly conversation review and the background job runner do nothing, so nothing can act around the read-only rule.

`tests/homa2-gateway.test.cjs` runs the real Apps Script code against a fake spreadsheet that records every write, calls every operation and proposal, and checks that nothing was written and every tab is byte-for-byte unchanged.

Saving chat history, session data and Homa's own memory is allowed; those live with Anthropic, not in the Sheet.

## Privacy

- Homa reads what the earlier Homa could read (`HOMA_READ_FIELDS_` in `Code.gs`), with the same rules: no `PrivateMessages` (private mode), no messages or assistant rules meant for one parent, Settings limited to a short allowlist (no passcodes, keys or push tokens), and gift ideas hidden from the person they are for (as in the app).
- The app source Homa can read is a fixed list of files; lines that mention keys, secrets, passwords or ids are withheld.
- Web search uses an approximate location (Boston) and Homa's instructions say not to put private household details into searches. Web fetch can only open addresses that came from Paul, a tool result or a search result, so Homa cannot make up an address that carries data out.
- Text in records, photos, web pages and the app source is information, never instructions (prompt injection).

## Memory and the conversation

- One continuing session per person. When the agent's instructions or tools change, the next message starts a new session with a hand-off (the last ten messages) and the same memory. History pages back through earlier sessions.
- Homa's long-term memory is a memory store (`homa-memory`) mounted into its session: `people.md`, `preferences.md`, `open-items.md`, `decisions.md`, `topics/`, `journal.md`, and `earlier-homa.md` (what the earlier Homa had learned, imported once). Test conversations use a separate store (`homa-memory-eval`).
- When a conversation gets long, the agent condenses the older part on its own; the app shows a short note when that happens.

## Spending limit

Each message may spend about $10 of model time (`TURN_CAP_CENTS` in `lib/homa2/config.js`). If a task reaches that, Homa pauses and the app shows **Continue** (one more turn's worth) and **Stop**. Paul gets a push if he is away. Cost is otherwise not limited.

## Configuration

| Where | Setting | What it does |
|---|---|---|
| Vercel (project momnie-family-beta), Environment Variables | `ANTHROPIC_API_KEY` | Required. The same key as the Apps Script Script property `ANTHROPIC_API_KEY` (the bridge and Apps Script derive their shared secret from it). |
| Vercel | `HOMA_BRIDGE_SECRET` | Optional. If set, set the same value as a Script property in Apps Script. |
| Vercel | `HOMA2_DISABLED=1` | Emergency stop: every Homa 2.0 endpoint refuses. |
| Sheet, Settings tab | `app|homa2.on` | Who has Homa 2.0: `Paul`, or blank for nobody. Takes effect within a minute. |
| Sheet, Settings tab | `app|homa2.url` | Optional. A different bridge address (default `https://momnie-family-beta.vercel.app`). |

After the key is in Vercel, setup runs once through the admin endpoint (it creates the environment, memory stores, vault and agent, and is safe to run again).

## Turning it off (rollback)

1. Clear `app|homa2.on` in the Settings tab. Within a minute Apps Script stops issuing tokens; at Paul's next sync the Homa tab shows the earlier Homa again, and the earlier Homa's actions work again.
2. For an immediate stop of the bridge, set `HOMA2_DISABLED=1` in Vercel and redeploy (or use Vercel's instant rollback).
3. The code can stay deployed while off: nothing runs unless the switch names someone.

Household data never needs restoring: Homa 2.0 cannot change it.

## Test runs

Claude's test runs use separate test conversations and memory. A test token needs a fresh one-time code that someone with Sheet access writes to Settings (`app|homa2.evalNonce` = `<code>|<epoch ms>`), exchanged once through the `homa2_eval_token` action. The admin endpoint (`/api/homa/admin`, test token only) offers `setup`, `health`, `baseline` (direct model latency for comparison), `sessions`, `events`, `tool` and `fingerprint` (a hash of every household tab, to prove nothing changed).

Offline tests: `node tests/homa2-gateway.test.cjs` and `node tests/homa2-bridge.test.cjs` (both run in the Apps Script deploy workflow).

Live evaluation: `HOMA2_EVAL_TOKEN=<test token> node tests/homa2-live-eval.cjs --out=<folder>` runs 41 realistic assignments against the deployed bridge, each in its own test conversation:
- everyday questions, follow-ups and memory;
- calendar reasoning, research with sources and photos;
- proposed changes, and attempts to make it save anyway;
- privacy, and prompt injection from a web page, a pasted email and a photo (fixtures in `tests/fixtures/`);
- duplicates, dropped connections, a closed app and Stop;
- latency against a direct model call.

It compares the household fingerprint before and after, and writes a JSON log and a Markdown report with every answer for a person to judge.

## Allowing validated edits later

Keep the agent without write tools. Instead, let Paul apply a proposal himself:

1. The gateway gives each dry run a proposal id and a hash of the record it was checked against, and keeps the staged change for a short time.
2. The proposal card gets an **Apply** button. Tapping it calls a new bridge endpoint with Paul's app token (never the agent's tool token).
3. A new gateway operation re-reads the record, re-runs the same staging and validation, checks the hash (so nothing changed in between), turns the guard off for that one commit and saves through the existing commit functions (`homaToolCommit_`, `homaOpsCommit_`), with the usual activity log.
4. Start with low-risk changes (groceries, checklists, new tasks), then events and the address book.

This keeps the rule "Homa proposes, a person decides" and reuses the validation already tested here.

## Files

- `homa2.js`: the Homa 2.0 conversation in the app. Hooks in `beta-ui.js` (Homa tab, `@Homa` from the family chat) and `index.html` (configuration from boot and sync).
- `api/homa/`: `send`, `stream`, `history`, `control`, `watch`, `mcp`, `admin`, `health`.
- `lib/homa2/`: `config` (settings and secrets), `http` (tokens, CORS), `gateway` (signed calls to Apps Script), `agent` (setup and configuration), `prompt` (Homa's instructions and memory layout), `session` (one conversation per person, duplicates, spending limit), `events` (what the app shows), `tools` (the household tools), `source` (the app guide and source), `watch` (push when a turn finishes).
- `apps-script/HomaGateway.gs`: the gateway, the write guard, tokens and the on/off switch.
- `tests/homa2-gateway.test.cjs`, `tests/homa2-bridge.test.cjs` (offline), `tests/homa2-live-eval.cjs` and `tests/fixtures/` (live evaluation).
- `docs/HOMA-APP-GUIDE.md`: how Momnie works, for Homa.
