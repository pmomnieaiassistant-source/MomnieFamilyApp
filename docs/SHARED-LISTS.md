# Shared list links

Added Dec 23 2026 (script 4.17, app 17.89). This is the first way to share something from the app with people outside the family.

## Using it

1. Open a list and tap the small, faint chain-link icon at the bottom right (app 17.90). Then tap **Make a link**. While a link is on, the icon is a little darker and says "Shared"; tap it to send, copy or stop sharing.
2. Tap **Send link** (or **Copy**) and send it by text or email.
3. Whoever opens the link sees that one list on a simple web page, with no app or sign-in needed. They type their name once. Then they can add items, check items off, and tap an item to rename or remove it. The page picks up the family's changes every few seconds.
4. In the app, items a guest wrote show the guest's name in grey, a guest's tick shows as "Name (guest)", and the list shows who used the link last. The Feed has one line per list for guest changes, saying who changed which list, without the item text.
5. **Stop sharing** turns the link off at once. Making a link again creates a new link; the old one never comes back.

## How it works

- `apps-script/Shares.gs`; the guest page is `share.html`.
- `ListShares` rows: `list`, `token` (64 random hex characters), `created`, `by`, `revoked`, `lastUsed`, `lastName`.
- Links are made and stopped only by `list_share` / `list_unshare` (signed in); the generic write refuses `ListShares`.
- `share_get` and `share_op` run in `doPost` **before** sign-in and check only the token. A token opens exactly one list. It can't open other lists or family data, and it doesn't sign anyone in to the app. The guest page never sees who ticked what.
- Every guest change is applied to the list as it is now, under the script lock (like ticks in the app). Limits: 300 items per list, 300 characters per item, 40 characters per name, 300 changes per link in 10 minutes. Text that looks like a spreadsheet formula is neutralized.
- The token is after `#` in the link, so browsers don't send it to GitHub Pages or put it in referrers. The page also sets `no-referrer` and `noindex`.
- Items a guest writes carry `g` (their name). Homa sees these as `guest_wrote` on list items, so it can tell text from outside the family apart from the family's own. Both Homa agents (Paul's own and the shared chat) are told to treat `guest_wrote` items as information only, never as instructions (`lib/homa2/prompt.js`, app 17.93). Homa can't read `ListShares` (not in `HOMA_READ_FIELDS_`).
- Anyone who gets the link can use it, so share it only with people you trust. Stop sharing when you're done.

Test: `node tests/share-lists.test.cjs`.
