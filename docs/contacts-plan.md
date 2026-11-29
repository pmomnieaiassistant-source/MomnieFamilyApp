# Contacts: plan

Contacts live in the Sheet's **Households** and **Contacts** tabs. Paul and Shana both see and edit everything. The contacts already in the app are never sent to the assistant (only a photo or text you choose to send, below). No contact data belongs in this repository (it is public).

## Phase 1 (done, app 16.31)
- Home → Contacts: households (default) and people views, search, tag chips.
- Household card: envelope name (presets or your own wording), address, tags, last confirmed, its people, + Person, edit, delete (removes its people too).
- People: name, title, adult or kid, household, cell, email, birthday (year optional). Birthdays show in Birthdays and on the Planner.
- Closing a card puts the list back where it was (app 16.32).

## Mailings and envelope sessions (done, app 16.37)
- Contacts + → New contact or New mailing. A mailing has a name and optional tags (none = everyone); the form shows how many envelopes.
- Open mailings are pinned at the top of Contacts with progress. The mailing page: start a session (tags, how many, not done yet or skipped), a list by status (to go, skipped, addressed, changed), edit, finish, delete.
- Session: full-screen white card, black text, sideways on an upright phone. Tap the right half = addressed and on to the next (saves what was written); tap the left half = back one (undoes it); swipe down = skip; swipe up = edit the card and come straight back (app 16.51: sideways swipes do nothing). Each action shows a big round badge (Addressed, Skipped, Back, Edit), a tap ripple, SKIP / EDIT stamps while dragging, and soft Back / Next hints at the sides (app 16.49). Marking addressed plays a short low "tock" like a haptic tap, made with Web Audio (Android also buzzes); the speaker button in the session bar turns it off, and the iPhone silent switch mutes it (app 16.50). Undo; the screen stays awake.
- Skipped ones are kept, not lost (app 16.52). On the mailing page, **Which envelopes** is three chips with counts: *All* (new and skipped, everything not addressed yet), *New* (the default, never touched, so it leaves out skipped), or *Skipped* (app 16.54 renamed them). The Skipped list has a **Go through the N skipped** button, and the end of any session offers **Go through the N skipped now** (or come back later). Skipped ones show a "Skipped before" tag in the session; skipping again keeps them skipped.
- To-dos (script 3.61, app 16.53): while a mailing has envelopes left (to go or skipped), Paul and Shana each get an open to-do "Address envelopes: <mailing> (N to go)", due a week after the mailing is made, with an **Open the mailing** button. The count updates as envelopes are addressed; the app ticks them off when none are left or the mailing is finished, reopens them if more appear (a household added or tagged later is caught by the daily run), and removes open ones if the mailing is deleted. A to-do someone ticked off themselves stays ticked while envelopes remain.
- Two people at once (script 3.62, app 16.55): starting a session reserves its envelopes on the server (mail_claim, inside the save lock; MailItems `by` and `claimed`). Ones already addressed or held by the other person in the last 20 minutes are passed over, so both can address the same mailing without overlap. The session keeps its hold alive every 5 minutes and when the app comes back to the front, and Done lets go (so does leaving it for 20 minutes). The mailing page says "Shana is addressing 25 right now" and the start count leaves those out. Offline, a session starts anyway with a warning that it isn't reserved. `by` stays on addressed envelopes as who did it.
- Editing a household after it was addressed in an open mailing warns you and marks it "Changed since you addressed it".

## Confirm addresses by text (done, app 16.39)
- Contacts three-bar menu: **Select households** (tap cards to tick them, "Select all shown" works with search and tag filters) or **Confirm addresses by text…** (pick tags, or everyone).
- Setup: skip ones confirmed in the last 6 months / year / 2 years (or none); shows how many have a cell and how many don't; the message is editable and saved (Settings `app|confirmText`), with <first name>, <last name>, <town>, <address>, <household>. Default: "Hey, are you guys still at <address>?".
- Session, one household at a time: pick who to text when there are two cells, see the message, **Open Messages** (an `sms:` link, which sets "asked"), then **Same address** (sets last confirmed), **Moved** (edit the card; a changed address also counts as confirmed) or **Skip**.
- Summary at the end, with the households that have no cell number (tap to add one).
- List cards no longer turn addresses and phone numbers into links, so a tap opens (or selects) the card.

## Check an address by photo (done, app 16.38)
- Household card → Check address → take or pick a photo of an envelope they sent. The photo is saved on the card (Photos, caption "Envelope (address check)").
- The script sends that photo and only that household's people and address to Claude (addr_check, outside the save lock). It reads the return address and lists what differs.
- Suggestions show current → suggested with a reason; unsure ones say "Check" or "Not sure" and low-confidence ones start unticked. Accept updates the ticked fields and sets "last confirmed"; if the address matches, "Mark as confirmed".
- A different sender (a business, another family) or an unreadable photo is reported, and nothing is suggested.
- If the household was already addressed in an open mailing, accepting a change warns you.

## Add or update contacts with the assistant (done, app 16.42)
- Contacts + → **Add / update contacts** or **New mailing**. With the assistant on for you, Add / update opens a text box and up to three photos (a contact card, an envelope, a holiday card, a screenshot); otherwise it opens the New contact form. "Fill in a form instead" is always there.
- The script (contact_parse, outside the save lock) sends only that text and those photos to Claude, which returns households with people, address, cells, emails and birthdays. Nothing already in Contacts is sent.
- The phone matches each one to an existing household (same first and last name, or the same house number, street and zip). The preview shows **Update** (old → new for each changed field, cells compared by digits) or **New**; every change has its own tick box (each address field, each person's field, each new person, the photo), and the box at the top skips the whole household; then Save (app 16.45). The button that sends it is called **Send**. Anyone already up to date is left alone.
- Updating an address in an open mailing you already addressed warns you.
- The photo a household was read from is saved on its card (Photos, "Contact photo (added with the assistant)") when you save (app 16.44). Claude says which photo each household came from; with one photo and no text, it is that one. Nothing saved, no photo kept.

## The Assistant button and contacts (done, app 16.47, script 3.59)
- The Assistant box has **Add photo** (up to three): a flier, an invitation, a schedule, a holiday card. Photos go to Claude only with that request.
- The Assistant recognises contact changes ("the Grouts moved to…", "Corey's new cell is…", a holiday card) and returns them separately; they are never saved straight away. They open the same preview as Add / update contacts, with a tick box per change. Events and other items in the same request are made as usual.
- Matching stays on the phone (the address book is never sent). A full name or the same street settles it. A family name only ("the Grouts"), a first name only, or a new person with no address offers the households it could be: one is picked for you with **Not them?** to change it; several ask **Which Grouts?** with each household's people and current address, plus **Someone new**. Save waits until it is answered or skipped.
- A new household with only a family name is named "The Baker Family".
- Photos sent to the Assistant are kept as a comment on everything it made from them ("… sent this to the assistant, which made this from it", with the photo; tap to open). A photo a contact came from goes on that household the same way (app 16.48, script 3.60: photo_add takes `comment`). Photos shown in comments aren't repeated under Photos and files.

## A to Z (done, app 16.43)
- Households and People are sorted by last name (names starting with a number or symbol go last under #), with a thin divider for each letter.
- A slim A–Z rail on the left lights up the letter you're scrolling through. Tap a letter, or hold and slide, to jump; a big letter shows while you hold. Letters with nobody are dimmed and jump to the next one.
- The rail and dividers show only when the list has 15 or more cards (not on a short search).

## Addresses
- US by default. Country field for others; the Bahamas has no zip and ends with BAHAMAS on its own line.
