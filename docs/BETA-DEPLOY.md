# Momnie Beta — historical isolated deployment

As of 17.00, the redesigned interface is the primary GitHub Pages app on `main`. The primary release keeps the original app identity and push-enabled worker, with no release splash; the `ui-redesign` branch remains the separate beta. The instructions below describe the original isolated experiment, not the primary deployment.

This branch is an experimental UI, not a production release. Do not merge it into main or switch the existing GitHub Pages site to this branch. Do not manually run the existing Deploy Apps Script workflow from this branch.

## Frontend deployment
Create a NEW static hosting project with this repository's ui-redesign branch as its production branch. Use a separate HTTPS origin from the existing app. The build settings in vercel.json stage only frontend assets into dist. For a different static host, run the same build command and publish dist. Do not deploy the Apps Script directories as web assets.

Open the new site's URL in Safari using your existing personal key in the fragment (#u=YOUR_EXISTING_KEY). Never share the actual key or commit it. Add to Home Screen. The beta has its own manifest/service worker and deliberately does not register for web push. The production app continues to receive its existing notifications. Test sign-in, sync, calendar, tasks, groceries and messages before relying on the beta.

The beta uses the existing production backend and family data. Real edits are real changes; production automations may respond to them. The beta tracking states and analysis consent are stored in namespaced existing Settings rows. No schema migration is required. On-device question suggestions are simple heuristics, not model inference, and cover recent untagged parent messages. Native structured questions/answers continue to work.

## AI conversation review (Close the Loop)
Runs inside the existing family Apps Script as the read-only action `beta_conversation` (script 3.71), so it uses the Claude key already in that project's Script properties and deploys with it. Nothing to set up and no keys to copy. The earlier plan for a separate Apps Script project was dropped.

It works only while the Assistant is on (app|ai.on) and for people listed in app|ai.use. A parent's messages are reviewed only after they send a message following the notice (Settings <name>|beta.analysisSince). Older messages are not backfilled. There is no pause: using the app means accepting AI review, and the Assistant page says it is not secure messaging. The script never writes: the beta saves results as Settings rows app|beta.ai|<message id>. The review runs while the beta is open (after new messages and once a minute at most), not in the background.

## Verification and known limitations
- Syntax checks for main inline JavaScript, beta-ui.js, service worker, and beta analyzer.
- Ten synthetic conversation logic checks passed: ordering, acknowledgment, structured answer, ownership, unread, independence of read/resolve, consent, AI resolution, human reopen and HTML history.
- No real messages sent, backend deployment changed, AI calls executed or device end-to-end tests performed during implementation.
- Separate hosting, iPhone install, sync, and actual AI integration still require verification.
- Beta 0.1 is a first implementation, not every item from the design audit. Global search, richer shopping mode and automatic creation of linked tasks/events are deferred. Manual tracking of a native structured question does not replace answering the original question to finish its existing task.

## Beta 0.3
The Planner and Tasks use one filter sheet each; daily checklist tab and meal swipes are restored. Messages are chronological with a long-press reply menu, exact reply references in Settings, and a simple composer. The existing production ai_convo action is requested after the message outbox syncs when the original Assistant conversation setting is enabled. This action may modify live shared family records and reviews recent in-app threads according to existing production settings. It is not a new isolated AI service. The separate semantic question annotation analyzer remains undeployed. Local question and reply hints are heuristic, not AI results. Actual native Assistant updates can be shown when a matching conversation request record exists. Tests use synthetic data; no live messages or plan edits were sent during verification.
