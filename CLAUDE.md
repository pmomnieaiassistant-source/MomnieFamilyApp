# Momnie family app: notes for Claude

## What's new splash screens

**Do not add What's new splashes** unless Paul asks for one (Paul's call, Dec 5 2026). The notes below explain how they work if he does.

**Homa is on for Paul and Shana** (`app|ai.use` = `Paul, Shana`, turned back on Dec 6 2026). If it is ever set to Paul only, Shana sees a "Homa is coming soon" card on the Homa tab instead of the chat.

**Homa in the chat (Paul's call, Dec 7 2026):** tagging a parent no longer keeps Homa out; only private mode does. Private mode (the lock in the chat header) saves to the `PrivateMessages` tab, which is deliberately not in `HOMA_READ_FIELDS_`: never add it there or let Homa read it. How readily Homa joins untagged chat and how much it does on its own are the two sliders in Homa settings (`app|homa.jumpIn` 0-3, `app|homa.initiative` 0-2).

**Homa's tools (Dec 8 2026, script 3.97):** in the Homa chat, the edit and contact tools are offered for any message that is not a question and does not say to leave things alone (`homaWriteOk_`, `homaAgentCanEdit_`); the old word-pattern gates hid them and Homa kept saying it couldn't do things. Homa can open photos saved on cards (`view_photos`; same visibility rules, never private mode). Ask Paul before narrowing either again. Details in `docs/HOMA-TOOLS.md`.

**Homa decides for itself (Dec 8 2026, script 3.98):** a fast triage model reads each Homa message and decides what it is, how much thinking it needs (quick, standard, careful, deep; this picks Haiku, Sonnet or the top model and the effort), and whether to work in the background or use the web. The old word patterns are only the fallback; Settings `app|homa.adaptive` = `0` turns the triage off. Homa can raise its own level mid-task (`think_harder`), open public web pages, and learns lasting preferences on its own (`learn_preference` plus the hourly review), never gift ideas or anything from private threads. Keep the instructions and tool list unchanged during a task; put anything new in the newest message. Details in `docs/HOMA-TOOLS.md`.

**Homa 2.0 (Paul's call, Dec 10 2026, script 4.00, app 17.59):** Homa 2.0 is a Claude Managed Agent. The app talks to a bridge on Vercel (`api/homa/*`, code in `lib/homa2/*`), and the agent reaches household data only through the signed gateway in `apps-script/HomaGateway.gs`. It is **Paul only**.

**The earlier Homa is retired (Paul's call, Dec 16 2026, script 4.13, app 17.85: "phase out the old Homa"):** its chat, questions, research jobs, memory bank, reminders, pilot tests and hourly conversation review are off for everyone (`homa2LegacyBlocked_` in `HomaGateway.gs` refuses its actions; `homaJobWorker` only deletes its own trigger). Paul chose to keep the Today summary card, public event dates, tradition questions and Homa's notes in the Feed, plus "Fill it in" on new forms. Its code stays in place because Homa 2.0 reuses its validation, read rules and tools; rollback is reverting the 4.13 change.

**Homa 2.0 saves changes (Paul's call, Dec 10 2026, script 4.02, app 17.63: "turn Homa on to write capabilities", "Homa saves everything"):** Homa saves what Paul asks for without an Apply tap, through the fixed change tools (`add_record`, `change_*`, `complete_task`, `undo_change`), which reuse the earlier Homa's validation and commit code. Each save can be undone for 6 hours. Rules:
- saving needs Settings `app|homa2.on` and `app|homa2.write` both naming the person (now `Paul`); clearing `app|homa2.write` turns saving off. Keep Shana off until Paul asks;
- the test vault (scope `eval`) is always a dry run; live evaluations must never save;
- keep `_homa2Guard` on around every gateway operation; only `homa2Commit_` lifts it, for one commit;
- Homa marks bills paid with `complete_task` (Paul's call, Dec 10 2026, script 4.03); it records payments, never pays;
- deleting (Paul's call, Dec 10 2026, script 4.10: "as long as there's an undo"): `delete_record` deletes straight away with Undo. Only a big delete (more than 5 records at once, or more than 10 in an hour) waits for a parent's Approve tap (control `approve_delete`, their own app token, gateway `delete_approve`). Never give the agent a tool that approves a delete;
- Homa changes school runs and activity rides for given days with `change_rides` (Overrides rows, with Undo; script 4.10);
- never add Settings, messages or payments to Homa's tools, and never let it read `PrivateMessages`. Ask Paul before widening the list.

Blank `app|homa2.on` turns Paul's own Homa 2.0 off (there is no earlier Homa to fall back to). `HOMA2_DISABLED=1` in Vercel stops the bridge. Tests: `node tests/homa2-gateway.test.cjs` and `node tests/homa2-bridge.test.cjs` (offline); `tests/homa2-live-eval.cjs` runs the live assignments with a test token. Details in `docs/HOMA-2.md`.

**Shared family chat (Paul's call, Dec 10 2026, script 4.07, app 17.72):** Settings `app|homa2.family` (blank until Paul turns it on) gives the listed parents one Paul, Shana & Homa chat on the center tab, run by Homa 2.0 through `/api/homa/family` and the gateway's `family_*` ops. Rules: it starts a new thread (`since` in Script property `HOMA2_FAMILY`) and never exposes Paul's earlier Homa transcript; private mode never reaches Homa; each message gets at most one Homa turn; tool calls run as the sender, so saving follows `app|homa2.write` (now `Paul, Shana`, Paul's change); tagging kids never notifies or authorizes; only the gateway writes Homa's rows. Since script 4.09 the server also refuses a chat message whose sender is not the person signed in, and only the author can change a message's text, because Homa acts as the sender. Details in `docs/HOMA-2.md`.

**Homa remembers on its own (Paul's call, Dec 16 2026, app 17.83):** facts people tell Homa (names and roles, how the house works, preferences) go straight into its private memory store with a one-line confirmation. Homa never asks where to save something it only needs to remember, and adds an app record only when asked or when the fact is plainly a record. Memory still never holds secrets, gift ideas, health details or anything from private messages. Paul's own Homa can also read the shared chat's memory (mounted read-only, app 17.84); never let the shared chat read Paul's memory or make the family store writable from his sessions. See `docs/HOMA-2.md`.

**Password sign-in (Paul's call, Dec 11 2026, script 4.11, app 17.80):** email and password accounts like The Press, in the family's own Supabase project (a separate project, so reset emails come from the family Gmail). Invitation only; Paul invites from Settings > This phone > Accounts. Code in `apps-script/Accounts.gs` and the "Password sign-in" section of `index.html`. Off until Script properties `SUPABASE_URL` and `SUPABASE_KEY` exist; personal links keep working until `LINKS_OFF`. Accounts are Paul and Shana only for now; ask Paul before letting anyone else have one. The secret key stays in Script properties, never in the app, repo, Sheet or chat, and never reaches Homa. Test: `node tests/accounts.test.cjs`. Setup steps in `docs/ACCOUNTS.md`.

**Allowance (Paul's call, Dec 18 2026, script 4.14, app 17.86):** kids' bank accounts under Family > Allowance (`apps-script/Allowance.gs`): money in and out, moves between accounts, and rules for recurring allowances and interest ("more than $100 earns 1% a month"), paid by the hourly tick. Balances are always the sum of the `BankTxns` ledger; the app changes the Bank tabs only through the `money_*` actions, never the generic write. Parents only. **No new accounts (Paul's call, Dec 20 2026):** there are exactly three, one each for Clara, Conrad and Charlie; the app has no add-account button and the server refuses new ones (script 4.16). Don't add accounts or bring the buttons back unless Paul asks. Like payments, keep allowance out of Homa: never add the Bank tabs to `HOMA_READ_FIELDS_` or Homa's tools, and don't log allowance changes to the Feed. Test: `node tests/allowance.test.cjs`. Details in `docs/ALLOWANCE.md`.

**Email to Homa (Paul's call, Dec 11 2026, script 4.12):** email sent to the Homa inbox address goes to Homa in the shared chat (`apps-script/HomaInbox.gs`, every 5 minutes). The chat shows only a short line from the sender ("Emailed to Homa: <subject>") with its photos and PDFs attached; Homa gets the whole email privately (body, PDF text read through Drive's converter, photos via `view_photos`), from a JSON file in the private Drive folder "Momnie Homa inbox" that the gateway adds to that one message (`email` in `family_next`; `emailText` in `lib/homa2/family.js`). Homa says it got it, does what the family would want (a bill: the bill to-do with amount and due date) and says what it did, without restating the email. Settings `app|homa.inbox` holds the address or addresses (blank: `pmomnie.ai.assistant+homa@gmail.com`); `app|homa.inboxFrom` lists who may send, as `Name=email` pairs (Paul and Shana only; blank turns it off). A message counts only if Gmail's DMARC check passed for the sender, or it was sent from the script's own account. Homa acts as that parent, so saving follows `app|homa2.write` with the usual Undo. Never give Homa a way to change `app|homa.inboxFrom` (an email could then add a sender). To move to the family Gmail later: forward momniefamily@gmail.com to the default address and add it to `app|homa.inbox`; no code change. Test: `node tests/homa-inbox.test.cjs`. Setup: run `homaInboxSetup` once in the Apps Script editor (Gmail permission and the trigger).

**Notifications only when tagged (Paul's call, Dec 10 2026, script 4.04):** people named in Settings `app|notify.tagOnly` (now `Shana`) get a phone notification only when someone tags them in a message or comment, or sends them a private message. Nothing else notifies them (changes, reminders, daily notes, Homa, weather, untagged or urgent chat). The in-app chat pop-up follows the same rule. Blank the setting to undo. Test: `node tests/notify-tagonly.test.cjs`.

**No chats in the Feed (Paul's call, Dec 10 2026, app 17.66):** the Feed shows actions only: people's household changes and Homa's (`homa_edit`). Messages, comments, questions, private messages and chat photos stay in the chat. Homa's notes are off in the Feed by default ("Homa's notes" in the Feed menu turns them on).

**Notepad (Paul's call, Dec 7 2026):** shared notes (`Notepad` tab, edit history in `NoteEdits`), opened from Family or the chat menu. Homa saves research and brainstorms there through the `notes` field of its answers. Paul may later move notes to another platform (he mentioned Notion); for now they live in the Sheet.

**Live chat (Paul's call, Dec 6 2026):** chat messages go through Firebase Realtime Database (`chat/main`) as well as the Sheet, so they arrive instantly. This replaces the old rule that Firebase holds only the change number: chat text is allowed there, nothing else. See `docs/APPS-SCRIPT-DEPLOY.md`.

**Add a splash when** people will notice something new they can use or that behaves differently: a new feature, a new screen or button, a changed way of doing something familiar (for example a new post type, the assistant asking new kinds of questions, a new Home page).

**Skip it for** bug fixes, spacing or color tweaks, speed or reliability work, changes to the assistant's behind-the-scenes rules, and anything only Paul sees.

When you do add one, write a row in the Sheet's **Updates** tab (columns: `id, date, title, message, hiddenFrom, label`):
- `id`: any short unique text. `date`: today, `YYYY-MM-DD`.
- `title`: a short, plain headline (for example "Lists are here").
- `message`: two to four short sentences in plain words, saying what changed and where to find it. Light formatting is allowed (`**bold**`, `- ` bullets, blank line between paragraphs). No emoji.
- `hiddenFrom`: leave blank. `label`: optional heading above the title (default is "WHAT'S NEW").

Each person sees a new splash once when they open the app (Close shows it again next time, Hide stops it). Every splash stays readable under Home, "What's new" (the link next to the version at the bottom). Tell Paul in your reply when you added a splash, and what it says.

## Shipping

Bump `APP_VERSION` in `index.html` and `VERSION` in `sw.js` with every change. Apps Script changes deploy automatically from `main` (see `docs/APPS-SCRIPT-DEPLOY.md`).
