# Momnie family app: notes for Claude

## What's new splash screens

**Do not add What's new splashes** unless Paul asks for one (Paul's call, Dec 5 2026). The notes below explain how they work if he does.

**Homa is on for Paul and Shana** (`app|ai.use` = `Paul, Shana`, turned back on Dec 6 2026). If it is ever set to Paul only, Shana sees a "Homa is coming soon" card on the Homa tab instead of the chat.

**Homa in the chat (Paul's call, Dec 7 2026):** tagging a parent no longer keeps Homa out; only private mode does. Private mode (the lock in the chat header) saves to the `PrivateMessages` tab, which is deliberately not in `HOMA_READ_FIELDS_`: never add it there or let Homa read it. How readily Homa joins untagged chat and how much it does on its own are the two sliders in Homa settings (`app|homa.jumpIn` 0-3, `app|homa.initiative` 0-2).

**Homa's tools (Dec 8 2026, script 3.97):** in the Homa chat, the edit and contact tools are offered for any message that is not a question and does not say to leave things alone (`homaWriteOk_`, `homaAgentCanEdit_`); the old word-pattern gates hid them and Homa kept saying it couldn't do things. Homa can open photos saved on cards (`view_photos`; same visibility rules, never private mode). Ask Paul before narrowing either again. Details in `docs/HOMA-TOOLS.md`.

**Homa decides for itself (Dec 8 2026, script 3.98):** a fast triage model reads each Homa message and decides what it is, how much thinking it needs (quick, standard, careful, deep; this picks Haiku, Sonnet or the top model and the effort), and whether to work in the background or use the web. The old word patterns are only the fallback; Settings `app|homa.adaptive` = `0` turns the triage off. Homa can raise its own level mid-task (`think_harder`), open public web pages, and learns lasting preferences on its own (`learn_preference` plus the hourly review), never gift ideas or anything from private threads. Keep the instructions and tool list unchanged during a task; put anything new in the newest message. Details in `docs/HOMA-TOOLS.md`.

**Homa 2.0 (Paul's call, Dec 10 2026, script 4.00, app 17.59):** Homa 2.0 is a Claude Managed Agent. The app talks to a bridge on Vercel (`api/homa/*`, code in `lib/homa2/*`), and the agent reaches household data only through the signed gateway in `apps-script/HomaGateway.gs`. While it is being tested it is **Paul only and read-only, enforced by the server**:
- never give the agent a tool that saves household records, and never add a write operation to the gateway's list;
- keep `_homa2Guard` on around every gateway operation;
- changes are proposals (dry runs) until Paul asks for validated editing (`docs/HOMA-2.md`, "Allowing validated edits later").

The switch is Settings `app|homa2.on` = `Paul`. Blank turns it off, and Paul gets the earlier Homa back at his next sync. `HOMA2_DISABLED=1` in Vercel stops the bridge. While it is on, the earlier Homa's AI paths for Paul are paused (chat answers, the hourly review, background jobs, the managed pilot). Tests: `node tests/homa2-gateway.test.cjs` and `node tests/homa2-bridge.test.cjs` (offline); `tests/homa2-live-eval.cjs` runs 41 live assignments with a test token. Details in `docs/HOMA-2.md`.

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
