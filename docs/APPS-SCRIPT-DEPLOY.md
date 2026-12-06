# Automatic Apps Script deploy

When `apps-script/Code.gs` changes on `main`, GitHub pushes it to the Apps Script project and makes a new version of the existing web app deployment (same web address). Workflow: `.github/workflows/deploy-apps-script.yml`.

## One-time setup

The project has two files, `Code.gs` and `Push.js` (iPhone push notifications). Both must be in `apps-script/` in the repo. The deploy copies the repo over the project and removes anything not in the repo, so it refuses to run until `apps-script/Push.gs` (or `Push.js`) and `apps-script/appsscript.json` exist.

1. **Turn on the Apps Script API.** Go to https://script.google.com/home/usersettings and switch on "Google Apps Script API".

2. **Get the project ID.** Open the project at script.google.com, then Project Settings (gear). Copy the **Script ID**.

3. **Get the deployment ID.** Deploy → Manage deployments. Copy the **Deployment ID** of the web app (starts with `AKfycb…`).

4. **Sign in with clasp.** In Google Cloud Shell (shell.cloud.google.com) or any terminal:
   ```
   npm install -g @google/clasp@3
   clasp login --no-localhost
   ```
   Then open the project folder: `clasp clone <Script ID>` and then `clasp pull`. This creates `appsscript.json` (time zone, scopes). Copy that file into `apps-script/appsscript.json` in the repo and commit it. The deploy is skipped until this file exists, so the project's time zone is never overwritten.

5. **Store the secrets in GitHub.** Repo → Settings → Secrets and variables → Actions → New repository secret:
   - `CLASP_RC_B64`: the contents of `~/.clasprc.json` as one line of base64 text. In Cloud Shell, run `base64 -w0 ~/.clasprc.json > ~/clasprc.b64`, download `clasprc.b64`, and paste its single line. This signs in as your Google account, so treat it like a password. Don't paste it in chat or commit it.
   - `APPS_SCRIPT_ID`: the Script ID from step 2.
   - `APPS_SCRIPT_DEPLOYMENT_ID`: the Deployment ID from step 3.

## After that

Every merge to `main` that changes `apps-script/` deploys automatically. Check the run under the repo's Actions tab. To deploy without a change, run "Deploy Apps Script" from the Actions tab.

Before deploying, the workflow checks every `.gs`/`.js` file in `apps-script/` for syntax errors and checks that `appsscript.json` is valid JSON. If anything is broken, the run fails with "has a syntax error near line N. Not deploying." and the previous version stays live. Fix the file and push again. This catches typos such as a missing bracket, not logic mistakes.

If the login ever stops working (Google revokes it, or you change your password), run `clasp login --no-localhost` again and update the `CLASP_RC_B64` secret.

The workflow uses clasp 3. A login made with clasp 2 (which saves `token` instead of `tokens.default`) will not work with it, so log in with clasp 3. Check with `clasp --version`.

## Live sync (script 3.63, app 16.57)

The app asks the script "what changed since version N?" every 3 seconds while it is in use (10 seconds when idle, paused in the background) and redraws only when something is new, so a tick, to-do or list item from the other phone shows up within a few seconds. The script keeps a change counter in the script property `DATAVER` (bumped after every save, the daily jobs, school posts and hand edits to the Sheet) and answers the read-only `sync` action without taking the lock. The app never redraws while you are typing or dragging; it catches up when you finish.

### Live ping through Firebase (script 3.64, app 16.58)

On every change the script also writes the change number to Firebase Realtime Database at `sync/ver` (only that number, never data). Open apps listen to it and sync at once (about a second), and the regular check slows to every 30 seconds as a safety net. Without the database, or if it can't be reached, everything works as before (3-second check) and the script stops trying for 15 minutes at a time, so saves never slow down.

One-time setup, in the Firebase console for project `momniefamilyapplication`:
1. Build, Realtime Database, Create database. Location: United States (us-central1). Start in locked mode.
2. Rules tab, replace everything with:
   ```json
   { "rules": { ".read": false, ".write": false, "sync": { ".read": true } } }
   ```
   and Publish. Anyone can read the change number; only the script (through `FIREBASE_SERVICE_ACCOUNT`, the same key push uses) can write.
3. If the database address is not `https://momniefamilyapplication-default-rtdb.firebaseio.com` (another location), add it as the script property `RTDB_URL` and set `self.FIREBASE_DB_URL` to it in `config.js`.

### Live chat (app 17.27, script 3.82)

Chat messages also travel through the same database, under `chat/main` (`msgs` and `typing`), so the other phone sees them at once. The Sheet stays the full record; Firebase keeps two weeks.
- The script adds the `chat` rules itself the first time a phone asks for a chat sign-in (`fb_token`), keeping the other rules, and sets the script property `CHAT_RULES=1`. Only family sign-ins (custom tokens the script makes for people Homa is on for, claim `fam`) can read or write chat.
- If the rules can't be changed automatically, the phone records the reason in the Sheet's Settings tab as `Paul|chat.live` (for example `on (rules: manual)` or `error: auth/...`). `on` means it is working.
- If sign-in fails with a configuration error, open Firebase console, Build, Authentication, and click Get started once (no sign-in method needs turning on).


## Is the live script the same as GitHub?

GitHub is the source of truth: every deploy runs `clasp push --force`, which replaces the Apps Script project's files with exactly `apps-script/` (Code.gs, Push.gs, appsscript.json). Anything added or edited by hand in the Apps Script editor is overwritten on the next deploy, so make changes here, not in the editor.

To check, run **Actions → Check Apps Script matches GitHub → Run workflow** (it also runs every Monday). It downloads the live project and compares it file by file, printing only file names and line counts (this repo is public, so contents are never printed). Script properties (keys and passwords) and triggers are settings, not code, and are not in GitHub on purpose.
