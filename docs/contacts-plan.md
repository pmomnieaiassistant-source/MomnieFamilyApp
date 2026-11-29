# Contacts: plan

Contacts live in the Sheet's **Households** and **Contacts** tabs. Paul and Shana both see and edit everything. Contacts are never sent to the assistant. No contact data belongs in this repository (it is public).

## Phase 1 (done, app 16.31)
- Home → Contacts: households (default) and people views, search, tag chips.
- Household card: envelope name (presets or your own wording), address, tags, last confirmed, its people, + Person, edit, delete (removes its people too).
- People: name, title, adult or kid, household, cell, email, birthday (year optional). Birthdays show in Birthdays and on the Planner.
- Closing a card puts the list back where it was (app 16.32).

## Phase 2: confirm addresses by text
- Select several households (or a whole tag), then Confirm.
- One by one, open Messages with the text filled in: default "Hey, are you guys still at <address>?". The template is editable in Settings, with <first name>, <last name>, <town>, <address>, <household>.
- The iPhone can't send for you or see replies: after each one, choose Same / Moved / Skip. Same sets "last confirmed" to today; Moved opens the card to edit.
- Households without a cell number are skipped and listed at the end.

## Phase 3a: envelope mode
- Pick a mailing (a named round, e.g. "Christmas cards 2026", usually from a tag). Progress is kept per mailing.
- Turn the phone sideways (or tap rotate): the envelope name and mailing address fill the screen, black on white, large.
- **Swipe right**: written, mark it sent for this mailing, next.
- **Swipe left**: skip it for this mailing, next.
- **Swipe up**: edit the card. Saving (or closing) the edit goes straight back to the same envelope in the session.
- No return address.

## Phase 3b: check an address by photo
- From a household card: Check address → take a photo of a return address on an envelope you received.
- The photo is saved on the card. Claude (through the script, with the existing API key) reads the sender block and compares it with the card.
- Suggested changes are listed field by field (with the reason and how sure it is). Nothing changes until you tap Accept. Accepting sets "last confirmed".
- It only suggests changes when the name matches someone on that card; a business or another family is reported as "doesn't match this card".
- Only that one photo and that one card are sent, only when you tap Check.

## Addresses
- US by default. Country field for others; the Bahamas has no zip and ends with BAHAMAS on its own line.
