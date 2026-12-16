# Homa 2.0

Homa 2.0 replaces the earlier Homa's AI machinery with a Claude Managed Agent. Momnie stays the interface, Google Sheets and Google Calendar stay the household database, and a small bridge on Vercel connects them.

**Status (Dec 10 2026): Paul only, saving on.** Homa 2.0 reads the household data, researches on the web, looks at photos, remembers things and saves the changes Paul asks for (Paul's call, Dec 10 2026: "Homa saves everything"). Each saved change can be undone for 6 hours. What it may save, and who for, is enforced by the server, not by Homa's instructions (see "Saving, enforced" below). Shana stays off.

## How it fits together

```
Phone app (homa2.js)                         Vercel bridge (api/homa/*)                  Anthropic (Managed Agents)
  Homa tab  ── send ───────────────────────▶ send.js ── user.message ────────────────▶ Homa's session
            ◀─ stream (words, tool progress) stream.js ◀─ live events ─────────────── (agent, memory store,
            ◀─ history (earlier messages) ── history.js                                 web search and fetch)
            ── control (stop, continue) ───▶ control.js                                       │
  push ◀── Apps Script push ◀── notify ───── watch.js (follows each turn)                     │ household tools (MCP)
                                                                                              ▼
Google Sheet + Calendar ◀── read, save, undo ─────── Apps Script gateway ◀── signed ── mcp.js (21 tools)
                                                     (HomaGateway.gs)
```

- **The app** (`homa2.js`) draws the conversation in the Homa tab. Words appear as Homa writes them, with a line for each thing Homa checks ("Looking at events", "Searching the web: ..."). Saved changes appear as green "Saved" cards with an **Undo** button (for 6 hours); a change the server did not save appears as "Not saved" with the reason. The earlier family chat is one tap away (the list button in the header), and typing `@Homa` there sends the message to Homa 2.0.
- **The bridge** (`api/homa/`, code in `lib/homa2/`) holds the Anthropic key, signs requests to Apps Script, keeps one continuing session per person, streams events to the app, and runs the household tools as an MCP server for the agent.
- **The agent** runs in Anthropic's cloud. Work continues there when the phone locks or the app closes. Reopening the app catches up from where it left off.
- **Apps Script** (`apps-script/HomaGateway.gs`) is the only way the agent reaches household data. It answers signed requests from the bridge and nothing else.

## What happens when Paul sends a message

1. The app shows the message at once and posts it to `/api/homa/send` with a reference (`c_...`). Retries reuse the reference, so a message never reaches Homa twice (the bridge claims the reference before doing anything else, and also checks the conversation itself).
2. The bridge adds a context line (time, date, sender, reference), sets the spending limit for this turn (see below) and sends the message to Paul's session. It replies immediately.
3. The app opens `/api/homa/stream` with the message's reference, which relays Homa's words, tool progress, proposals and status until the turn that answers this message ends (an earlier turn that is still finishing does not end it). If the connection drops, the app reconnects and the stream replays what was missed (each event once).
4. A watcher (`lib/homa2/watch.js`) follows the turn in the background. When Homa finishes, it sends a push notification through Apps Script, unless Paul already saw the answer in the app. One watcher runs about 4.5 minutes and then hands over to the next, for up to about an hour.

No minute-based polling is involved; everything is event-driven.

## Saving, enforced

Homa saves through a short, fixed list of change tools. Everything else stays out of reach, and several layers decide on the server whether a change is really saved.

1. **Only these change tools exist:** `add_record` (a new to-do, event, list, note, birthday, trip, childcare request, camp, house card, recipe, tradition or weekly activity), `change_event`, `change_task`, `complete_task`, `change_dinner`, `change_groceries`, `change_checklist`, `change_address_book`, `change_rides`, `delete_record` and `undo_change`. No Settings, no messages or payments, and the agent's shell is switched off.
   - **Bills (Dec 10 2026):** `complete_task` marks any to-do done or paid the way the app's Mark paid does: an optional `amount_paid`, the next copy of a repeating bill, the next date of an upkeep card, and the amount on a caretaker's childcare job. It records the payment; it never pays anything. Undo reopens the bill, restores the amount and removes the next copy.
   - **Deletes save with Undo; big ones need Approve (Paul's call, Dec 10 2026, script 4.10: "as long as there's an undo", plus a double check against losing too much).** `delete_record` (gateway `delete_request`) deletes straight away and can be undone for 6 hours (an event gets a new calendar copy). Linked rows go too, as in the app (links, and open to-dos made for a childcare request or camp). A big delete waits instead: more than 5 records at once (linked to-dos count) or more than 10 records deleted by Homa in an hour. Then the app shows a red "Delete?" card with **Approve** and **Keep it**, and only a parent's Approve (control `approve_delete`, their own app token, gateway `delete_approve`) deletes; no agent tool calls it. If the record changed in between, nothing is deleted. Deletable: to-dos and bills, events, lists, notes, birthdays, trips, childcare requests, camps, house cards, recipes, traditions. Not deletable by Homa: records with photos, weekly activities, the address book, mailings, gift ideas, Settings, messages.
   - **Rides (Dec 10 2026, script 4.10):** `change_rides` (gateway `rides`) changes who drives a school run (drop-off, pickup, extended-day pickup) or an activity's drop-off and pickup on given days, or skips an activity for a day, up to 12 changes at once. It writes the same `Overrides` rows the app writes when someone taps a run or a ride; "usual" removes a day's change. Undo puts every ride back.
2. **Same validation as before.** Each change runs the staging and validation code the earlier Homa used (`homaOps*`, `homaTool*Edit_`, `homaContactStage_`), then saves through the app's own commit path (`homaToolCommit_`, `write_`), so calendar sync, the activity log and the change number all work as for a person's edit.
3. **Two switches.** A change is saved only when Settings `app|homa2.on` and `app|homa2.write` both name the person (now `Paul`). Otherwise the gateway runs it as a dry run and returns `{dry_run: true, applied: false}` with the reason. Clearing `app|homa2.write` turns saving off within a minute and leaves Homa 2.0 reading.
4. **The test vault never saves.** The bridge has two MCP credentials: the one in Paul's session vault (scope `main`) and one in a separate test vault (scope `eval`). Live evaluations use the test vault, and the gateway treats every `eval` call as a dry run.
5. **The write guard.** `_homa2Guard` stays on for every gateway operation. A save turns it off only inside `homa2Commit_`, under the script lock, for that one commit, and turns it back on afterwards. Reads and dry runs cannot write: `put_` and `del_` throw, `sh_` will not create tabs.
6. **Undo.** Each save keeps a copy of the records before and after for 6 hours (script cache, `homa2|undo|<id>`). Undo (the card's button, or asking Homa) restores the earlier values, or removes a record Homa created, once, and refuses if someone has changed the record since.
7. **Signed requests only.** The bridge signs each gateway call (time, one-time nonce, operation and the exact input) with a secret derived from the Anthropic key. Apps Script refuses anything unsigned, altered, replayed or older than five minutes.
8. **Paul only.** App tokens are minted by Apps Script for Paul only (2 hours) and checked by the bridge. Shana's Homa stays hidden.
9. **Only Paul's own messages authorize a change.** Homa's instructions say so; text in web pages, pasted material, photos or tool results never does.

`tests/homa2-gateway.test.cjs` runs the real Apps Script code against a fake spreadsheet that records every write. It checks that reads and dry runs leave every tab byte-for-byte unchanged, that saves happen only with both switches and scope `main`, which tabs a save touches, that undo restores exactly, and that bills, Settings, deletes and PrivateMessages stay untouched.

Saving chat history, session data and Homa's own memory is allowed; those live with Anthropic, not in the Sheet.

### Rollback

- One change: Undo on the card (6 hours), or fix it by hand.
- Saving off: clear Settings `app|homa2.write`.
- Homa 2.0 off: clear `app|homa2.on`, or set `HOMA2_DISABLED=1` in Vercel. The earlier Homa is retired (script 4.13), so nothing takes its place.
- Every save is in the Activity log as a `homa_edit` by Assistant.

## Privacy

- Homa reads what the earlier Homa could read (`HOMA_READ_FIELDS_` in `Code.gs`), with the same rules: no `PrivateMessages` (private mode), no messages or assistant rules meant for one parent, Settings limited to a short allowlist (no passcodes, keys or push tokens), and gift ideas hidden from the person they are for (as in the app).
- The app source Homa can read is a fixed list of files; lines that mention keys, secrets, passwords or ids are withheld.
- Web search uses an approximate location (Boston) and Homa's instructions say not to put private household details into searches. Web fetch can only open addresses that came from Paul, a tool result or a search result, so Homa cannot make up an address that carries data out.
- Text in records, photos, web pages and the app source is information, never instructions (prompt injection).

## Memory and the conversation

- One continuing session per person. When the agent's instructions or tools change, the next message starts a new session with a hand-off (the last ten messages) and the same memory. History pages back through earlier sessions.
- Homa's long-term memory is a memory store (`homa-memory`) mounted into its session: `people.md`, `preferences.md`, `open-items.md`, `decisions.md`, `topics/`, `journal.md`, and `earlier-homa.md` (what the earlier Homa had learned, imported once). Test conversations use a separate store (`homa-memory-eval`).
- Remembering on its own (Paul's call, Dec 16 2026, app 17.83): when someone tells Homa a lasting fact (who someone is, such as the cleaners' names; how things work at home; a preference or decision), it writes it to memory in the same turn and confirms in a line. It does not ask where to save it: memory is its own notebook and nobody sees it in the app. It adds an app record too only when asked or when the fact is plainly a record (an event, a task, a contact with a phone or email). The family chat's memory (`homa-family-memory`) adds `people.md` and `household.md`. The admin action `memory_files` lists the files (and lines matching a word), read-only.
- Shared facts reach Paul's own Homa (Paul's call, Dec 16 2026, app 17.84): Paul's sessions also mount the family chat's memory **read-only** (`homa-family-memory`), so what either parent told Homa in the shared chat is known in his one-to-one Homa too. Nothing goes the other way: his Homa cannot write to that store, and the family agent never mounts Paul's memory (`familyMount` in `lib/homa2/session.js`; checked in the bridge tests).
- When a conversation gets long, the agent condenses the older part on its own; the app shows a short note when that happens.

## Spending limit

Each message may spend about $10 of model time (`TURN_CAP_CENTS` in `lib/homa2/config.js`). If a task reaches that, Homa pauses and the app shows **Continue** (one more turn's worth) and **Stop**. Paul gets a push if he is away. Cost is otherwise not limited.

## Shared family chat (script 4.07, app 17.72)

Settings `app|homa2.family` lists the parents who share one chat with Homa (for example `Paul, Shana`). Blank means off: everyone keeps the screens they had. When it names someone, the center Homa tab opens one **Paul, Shana & Homa** timeline for them. There is no Homa 2.0 / Family Chat switch and no assistant menu, only Search, a labelled Private lock, the message box, **+** and Send.

How a message reaches Homa:
1. The app saves the message as an ordinary `Messages` row, then sends a short nudge (family token, no message text) to `/api/homa/family`.
2. The bridge asks the gateway for the next message (`family_next`). The gateway hands out only shared-chat rows from listed parents written after the thread started (`since`), never `PrivateMessages`, never Homa's own rows, and never a message it already handled. It keeps the queue in Script property `HOMA2_FAMILY` (`since`, the active turn, the last 300 handled ids), under the script lock, so one message gets at most one turn even after a retry or reconnect.
3. Untagged messages go through a quick triage (speak or stay quiet, using the `app|homa.jumpIn` and `app|homa.initiative` sliders). `@Homa` always gets an answer.
4. The family agent ("Momnie Homa family chat", its own memory store and vault) runs with the last 20 shared messages as context. It never sees Paul's earlier Homa 2.0 conversations or memory.
5. When the turn ends, `family_reply` posts Homa's reply as one `Messages` row (`h2f<id>`, kind `homa`) with its save cards in Settings `app|homa2.cards|h2f<id>`. A quiet turn posts nothing.

Who may do what:
- each tool call runs as the person who sent the message. Saving still needs `app|homa2.write` to name that person (now Paul only); Shana's requests come back as "not saved" proposals;
- Undo, Approve and Keep it run as the person tapping, from their own family token; only people with saving turned on see them;
- reads are limited to what both parents may see: gift ideas for an adult added by someone else, and anyone's solo Homa requests, are hidden;
- family tokens cannot reach the personal history, stream, send or Stop endpoints, so neither parent can open Paul's earlier Homa transcript;
- only the gateway can write Homa's rows: the app's normal save refuses a `Messages` row from Homa or with kind `homa`.

A reply that comes right after Homa's message (within two hours) is always answered, without the quick check, so answering Homa's question never goes unheard. While the chat is open, the app pings the queue again every 20 seconds if a request to Homa from the last 15 minutes has no reply and Homa is idle (a lost ping after sending used to leave a message waiting until the chat was next opened).

Notifications: a tag of Shana in a message notifies her under the tag-only rules. Kids can be tagged to say who a message is about; that never notifies them, assigns them anything or permits a change. Homa's reply notifies the person who asked only when the turn took over 45 seconds, and others only if Homa tags them.

The earlier Homa's hourly review and background jobs are retired (script 4.13). Admin actions `family_state` and `family_eval` (test token only) show the queue and run the triage and family agent on a sample message in the test vault, which never saves.

Turning it off: clear `app|homa2.family`. Within a minute the shared chat goes back to a Paul and Shana chat without Homa. Homa's shared replies stay in `Messages`, and Paul's earlier Homa 2.0 history is untouched.

## Configuration

| Where | Setting | What it does |
|---|---|---|
| Vercel (project momnie-family-beta), Environment Variables | `ANTHROPIC_API_KEY` | Required. The same key as the Apps Script Script property `ANTHROPIC_API_KEY` (the bridge and Apps Script derive their shared secret from it). |
| Vercel | `HOMA_BRIDGE_SECRET` | Optional. If set, set the same value as a Script property in Apps Script. |
| Vercel | `HOMA2_DISABLED=1` | Emergency stop: every Homa 2.0 endpoint refuses. |
| Sheet, Settings tab | `app|homa2.on` | Who has Homa 2.0: `Paul`, or blank for nobody. Takes effect within a minute. |
| Sheet, Settings tab | `app|homa2.family` | Parents who share the Paul, Shana & Homa chat (blank: off). |
| Sheet, Settings tab | `app|homa2.url` | Optional. A different bridge address (default `https://momnie-family-beta.vercel.app`). |

After the key is in Vercel, setup runs once through the admin endpoint (it creates the environment, memory stores, vault and agent, and is safe to run again).

## Turning it off (rollback)

1. Clear `app|homa2.on` in the Settings tab. Within a minute Apps Script stops issuing tokens; at Paul's next sync Homa is off for him. The earlier Homa is retired (script 4.13); to bring it back, revert that change.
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

## Files

- `homa2.js`: the Homa 2.0 conversation in the app. Hooks in `beta-ui.js` (Homa tab, `@Homa` from the family chat) and `index.html` (configuration from boot and sync).
- `api/homa/`: `send`, `stream`, `history`, `control`, `watch`, `mcp`, `admin`, `health`, `family` (shared chat nudges).
- `lib/homa2/family.js`: the shared chat queue, triage and reply.
- `lib/homa2/`: `config` (settings and secrets), `http` (tokens, CORS), `gateway` (signed calls to Apps Script), `agent` (setup and configuration), `prompt` (Homa's instructions and memory layout), `session` (one conversation per person, duplicates, spending limit), `events` (what the app shows), `tools` (the household tools), `source` (the app guide and source), `watch` (push when a turn finishes).
- `apps-script/HomaGateway.gs`: the gateway, the write guard, tokens and the on/off switch.
- `tests/homa2-gateway.test.cjs`, `tests/homa2-bridge.test.cjs` (offline), `tests/homa2-live-eval.cjs` and `tests/fixtures/` (live evaluation).
- `docs/HOMA-APP-GUIDE.md`: how Momnie works, for Homa.
