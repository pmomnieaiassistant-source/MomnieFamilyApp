# Momnie Beta 0.1 — isolated deployment

This branch is an experimental UI, not a production release. Do not merge it into main or switch the existing GitHub Pages site to this branch. Do not manually run the existing Deploy Apps Script workflow from this branch.

## Frontend deployment
Create a NEW static hosting project with this repository's ui-redesign branch as its production branch. Use a separate HTTPS origin from the existing app. The build settings in vercel.json stage only frontend assets into dist. For a different static host, run the same build command and publish dist. Do not deploy the Apps Script directories as web assets.

Open the new site's URL in Safari using your existing personal key in the fragment (#u=YOUR_EXISTING_KEY). Never share the actual key or commit it. Add to Home Screen. The beta has its own manifest/service worker and deliberately does not register for web push. The production app continues to receive its existing notifications. Test sign-in, sync, calendar, tasks, groceries and messages before relying on the beta.

The beta uses the existing production backend and family data. Real edits are real changes; production automations may respond to them. The beta tracking states and analysis consent are stored in namespaced existing Settings rows. No schema migration is required. On-device question suggestions are simple heuristics, not model inference, and cover recent untagged parent messages. Native structured questions/answers continue to work.

## Optional AI analyzer — not deployed
Create a NEW standalone Google Apps Script project (not the production bound project). Copy beta-backend/Code.gs and beta-backend/appsscript.json into it. Set Script Properties privately: FAMILY_SHEET_ID, PASSCODE_PAUL, PASSCODE_SHANA (existing personal access keys), ANTHROPIC_API_KEY, AI_MODEL (an available Anthropic model ID). Never commit these values. Deploy as a new web app executing as its owner; access is checked by the endpoint itself. The manifest limits Google permissions to reading sheets and external requests. No calendar, Sheet writes or notifications are performed by this endpoint.

Configure its HTTPS deployment URL as window.MOMNIE_BETA_ANALYSIS_URL in a beta-only script loaded before beta-ui.js. A one-time splash and first-send composer disclosure explain that sending enables AI analysis of that parent's new in-app messages. No separate opt-in or joint gate is required. The server filters by each sender's participation start time before submitting bounded conversation context to the configured model. Older messages are not backfilled. Each parent can pause analysis of their own messages. Results are validated for source/evidence IDs, stored via the existing app's Settings write path, and can be overridden by either parent. No tasks or calendar events are created by this new analyzer. Existing production Assistant behavior is unchanged. Auto review is attempted while the beta is open, not in the background. Pausing review requests deletion of beta annotation rows and excludes that sender from future beta model reviews; it does not undo previous provider processing.

## Verification and known limitations
- Syntax checks for main inline JavaScript, beta-ui.js, service worker, and beta analyzer.
- Ten synthetic conversation logic checks passed: ordering, acknowledgment, structured answer, ownership, unread, independence of read/resolve, consent, AI resolution, human reopen and HTML history.
- No real messages sent, backend deployment changed, AI calls executed or device end-to-end tests performed during implementation.
- Separate hosting, iPhone install, sync, and actual AI integration still require verification.
- Beta 0.1 is a first implementation, not every item from the design audit. Global search, richer shopping mode and automatic creation of linked tasks/events are deferred. Manual tracking of a native structured question does not replace answering the original question to finish its existing task.

## Beta 0.3
The Planner and Tasks use one filter sheet each; daily checklist tab and meal swipes are restored. Messages are chronological with a long-press reply menu, exact reply references in Settings, and a simple composer. The existing production ai_convo action is requested after the message outbox syncs when the original Assistant conversation setting is enabled. This action may modify live shared family records and reviews recent in-app threads according to existing production settings. It is not a new isolated AI service. The separate semantic question annotation analyzer remains undeployed. Local question and reply hints are heuristic, not AI results. Actual native Assistant updates can be shown when a matching conversation request record exists. Tests use synthetic data; no live messages or plan edits were sent during verification.
