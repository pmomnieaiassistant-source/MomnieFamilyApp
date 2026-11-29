# Contacts: plan

Contacts live in the Sheet's **Households** and **Contacts** tabs. Paul and Shana both see and edit everything. Contacts are never sent to the assistant. No contact data belongs in this repository (it is public).

## Phase 1 (done, app 16.31)
- Home → Contacts: households (default) and people views, search, tag chips.
- Household card: envelope name (presets or your own wording), address, tags, last confirmed, its people, + Person, edit, delete (removes its people too).
- People: name, title, adult or kid, household, cell, email, birthday (year optional). Birthdays show in Birthdays and on the Planner.
- Closing a card puts the list back where it was (app 16.32).

## Mailings and envelope sessions (done, app 16.37)
- Contacts + → New contact or New mailing. A mailing has a name and optional tags (none = everyone); the form shows how many envelopes.
- Open mailings are pinned at the top of Contacts with progress. The mailing page: start a session (tags, how many, not done yet or skipped), a list by status (to go, skipped, addressed, changed), edit, finish, delete.
- Session: full-screen white card, black text, sideways on an upright phone. Swipe right = addressed (saves what was written), left = skip, up = edit the card and come straight back. Undo; the screen stays awake.
- Editing a household after it was addressed in an open mailing warns you and marks it "Changed since you addressed it".

## Next: confirm addresses by text
- Select several households (or a tag), then Confirm.
- One by one, open Messages with the text filled in: default "Hey, are you guys still at <address>?". The template is editable in Settings, with <first name>, <last name>, <town>, <address>, <household>.
- The iPhone can't send for you or see replies: after each one, choose Same / Moved / Skip. Same sets "last confirmed" to today; Moved opens the card to edit.
- Households without a cell number are skipped and listed at the end.

## Check an address by photo (done, app 16.38)
- Household card → Check address → take or pick a photo of an envelope they sent. The photo is saved on the card (Photos, caption "Envelope (address check)").
- The script sends that photo and only that household's people and address to Claude (addr_check, outside the save lock). It reads the return address and lists what differs.
- Suggestions show current → suggested with a reason; unsure ones say "Check" or "Not sure" and low-confidence ones start unticked. Accept updates the ticked fields and sets "last confirmed"; if the address matches, "Mark as confirmed".
- A different sender (a business, another family) or an unreadable photo is reported, and nothing is suggested.
- If the household was already addressed in an open mailing, accepting a change warns you.

## Addresses
- US by default. Country field for others; the Bahamas has no zip and ends with BAHAMAS on its own line.
