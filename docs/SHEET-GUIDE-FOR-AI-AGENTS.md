# Momnie Family app: guide for AI agents editing the Google Sheet

You are helping Paul (and sometimes Shana) keep their family app up to date. The app is a phone web app (tabs: Today, Planner, Homa, Tasks, Family; Meals & recipes and Groceries open from Family. Homa is the family chat with the built-in AI Assistant) for the family (Paul, Shana and their kids Clara, Conrad and Charlie). **Everything the app shows is stored in one Google Sheet.** Each tab is a table: row 1 holds the column names and each row below is one item. If you edit the Sheet correctly, the app shows the change on both phones, usually within a minute or two.

Paul will give you the Sheet's link or ID. This guide never includes it, because this repository is public.

## 1. Before you edit

1. **Read before you write.** Read the tab's header row and a few existing rows, so you copy the real column order and value style.
2. **Check for duplicates.** Before adding something, look for an existing row with the same title or name. If one exists, update that row instead.
3. **Say what you'll do.** For anything bigger than one small change, tell Paul what you will add, change or delete, then do it.
4. **Re-read after writing.** Read the rows back to confirm what landed. Then tell Paul exactly what changed, in plain words.

## 2. Hard rules

- **Never change row 1** (the headers). Never rename, reorder or delete columns or tabs. If a column you need is missing, ask Paul.
- **Add rows at the bottom.** Append; don't insert rows in the middle, and don't sort the tabs.
- **Every row needs a unique `id`** in column A. Use 8 lowercase letters and digits that always include at least one letter (for example `k3f9a2bd`). Never reuse or change an existing id, because other rows point to ids.
- **Delete only by removing the whole row**, and only when Paul asks. Deleting a row deletes the item in the app.
- **Never write passwords, account numbers, card numbers or other sensitive information**, even if asked. The Sheet is not secure.
- **Keep what you read in the Sheet to the task.** Don't copy contacts, gift ideas or other family details anywhere outside the Sheet unless Paul asks.
- **Leave the app's own bookkeeping tabs alone:** `Settings`, `Activity`, `ai_requests`, `ai_rules`, `Comments`, `Reactions`, `Links`, `Photos`, `NeedsReview`, `daily_completions`, `Weeks`, `homa_memory`, `homa_memory_log`, `homa_actions` (Homa's memory and edit log), `Messages`, `Updates`. The app and its script manage these. (One exception: Paul may ask you to add a "What's new" row to `Updates`; see section 6.)

## 3. How to write values

These formats matter. A value in the wrong format is usually just ignored by the app, so the item seems to vanish.

| Kind of value | Write it as | Example |
|---|---|---|
| Date | `YYYY-MM-DD` | `2026-12-15` |
| Time | 24-hour `HH:MM` | `16:30` (not 4:30 PM) |
| Date and time | `YYYY-MM-DDTHH:MM:SS` | `2026-12-04T09:15:00` |
| Yes / on | `1` | `1` |
| No / off | leave blank | |
| Several names or days | comma and a space | `Clara, Conrad` · `Mon, Wed, Fri` |
| Days of the week | `Mon Tue Wed Thu Fri Sat Sun` | |
| People | exactly `Paul`, `Shana`, `Clara`, `Conrad`, `Charlie` | |
| Money | a plain number, no `$` | `38` or `701.25` |

**Google Sheets turns dates, times and numeric ids into its own formats unless you stop it.** Put an apostrophe in front of dates, times, date-times and ids when you write through the Sheets API (`'2026-12-15`, `'16:30`). The apostrophe is not stored; it just keeps the value as text. If a value came back changed when you re-read it (for example `2026-12-15` became `12/15/2026` or `46006`), fix it the same way.

Reference values used across tabs:
- **Houses** (`house` column): `boston` (home) or `cape` (the Cape house). Blank means home.
- **Schools** (`schoolId`): `chs` (Clara and Conrad), `panda` (Charlie's school, Panda Cub).
- **Event categories** (`category`): `School`, `Work`, `Kids`, `Family`, `Medical`. The app uses its own categories for camps, dinners and birthdays, so don't use those here.

## 4. The tabs you'll use most

Only the columns that matter are explained. Leave every other column blank on new rows.

### Recipes (Family → Meals & recipes)
`id, name, description, unique, pantry, steps, tags, link, ratings, status, pausedUntil, addedBy, created`
- `name`: the recipe title. `description`: one sentence.
- `unique`: ingredients to buy for this recipe, comma separated, amounts in brackets if known: `chicken breast (1 lb), pita bread, hummus`.
- `pantry`: staples usually on hand (oil, salt, spices).
- `steps`: numbered lines separated by line breaks: `1. …` newline `2. …`.
- `tags`: comma separated (`chicken, greek, quick and easy`). `addedBy`: `Paul` or `Shana`. `created`: today's date.
- Leave `ratings`, `status` and `pausedUntil` blank.

### Todos (Tasks tab)
`id, created, type, title, amount, where, due, status, assignee, addedBy, doneOn, doneBy, notes, house, kid, repeat, link, source`
- `type`: `task`, `bill`, `school`, `errand`, `appt` (appointment to book), `house`, `buy`, `paycare` (pay a caretaker). The full list is in the `TodoTypes` tab.
- `title`: short. `due`: a date. `status`: `Open`, or `Done` when finished.
- `assignee`: `Paul`, `Shana`, or blank (anyone).
- To complete a to-do: set `status` to `Done`, `doneOn` to today, and `doneBy` to the person.
- Bills: `amount` (number) and `where` (who to pay). School and appointment to-dos can use `kid`.
- Leave `source` blank. The app uses it for to-dos it makes itself; don't edit those rows.

### Events (Planner tab)
`id, title, date, endDate, allDay, start, end, category, people, house, location, dropoff, pickup, notes, gcal, gcalId, createdBy, proposal, …`
- `title`, `date`, `start`/`end` (times), or `allDay` = `1` with no times. `endDate` only for multi-day events.
- `category`: see section 3. `people`: who it's for, comma separated. `location`: free text.
- `dropoff` / `pickup`: who drives (`Paul` or `Shana`) when a kid needs a ride.
- `createdBy`: `Paul` or `Shana`.
- **Leave `gcal`, `gcalId`, `proposal` and everything after it blank.** Events added in the Sheet are **not** copied to Google Calendar automatically. If Paul wants a new event on his calendar too, tell him to add it in the app instead, or to open the Sheet and run **Family app → Copy everything to the calendar**.
- Don't edit rows that have a `gcalId`: they're linked to calendar events. Ask Paul to edit those in the app.

### Activities (weekly recurring kid activities)
`id, name, kids, days, start, end, from, until, location, teacher, dropoff, pickup, house, notes, gcalId`
- One row per weekly slot, for example Hockey on `Sat` from `11:00` to `12:00`. Add a second row if it also meets on another day at a different time.
- `from` / `until`: the season's dates (blank = ongoing). `dropoff` / `pickup`: who drives.

### Lists (shared checklists, such as packing or pick-up lists)
`id, time, by, title, items`
- `items` is JSON: `[{"k":"a1b2c3d4","t":"Two bags of ice","d":0,"by":"Paul"}]`
  - `k`: unique key per item. `t`: the text. `d`: `1` done, `0` not done. `by`: who added it.
  - Optional `p`: the `k` of a heading item, which puts this item one level under that heading (lists can be organized into groups). Items without `p` are top level.
- To add an item, read the cell, add one object to the array, and write the whole cell back. Keep valid JSON, with straight double quotes.

### daily_items (Daily checklist, on the Tasks tab)
`id, title, days, time_of_day, for_person, visible_to, created_by, active`
- `days`: `Mon, Tue, Wed, Thu, Fri, Sat, Sun` or a subset. `time_of_day`: `Morning` or `Evening`.
- `for_person`: whose job it is (blank = anyone). `visible_to`: `Paul, Shana`.
- `active`: `1`. To turn an item off without deleting it, set `active` to `0`.

### Groceries and GroceryList (Family → Groceries)
- `Groceries` is the catalog of things you buy: `name`, `category` (such as `Dairy` or `Produce`).
- `GroceryList` is the current shopping list. To add an item: `id`, `groceryId` (the matching `Groceries` id, or blank), `name`, `status` = `open`, `source` = `manual`, `house` (blank = home). When bought, the app sets `status` to `bought`. Prefer adding groceries in the app, which also handles quantities and recurring items.

### Menus (the weekly dinner plan)
`id, week, day, date, recipeId, note, away, skipped, kept, cook`
- One row per night. `id` is `<Monday date>-<Day>`, for example `2026-12-07-Wed`. `week` is that Monday's date and `date` is the night's own date.
- To plan a dinner, put the recipe's `id` (from Recipes) in `recipeId`. For something that isn't a recipe ("Takeout", "Leftovers"), put it in `note`.
- If that night's row doesn't exist yet, it's simpler to plan the dinner in the app. Don't create rows for a whole week yourself.

### Households and Contacts (Family → Contacts, the address book)
Contacts are grouped by address: one `Households` row per address, and one `Contacts` row per person living there.
- `Households`: `id, style, addressee, family, together, formal, superformal, street, street2, city, state, zip, country, company, tags, notes, confirmedOn, askedOn, updatedOn, anniversary`
  - Address: `street`, `street2` (apartment or unit), `city`, `state` (two letters, such as `MA`), `zip` (as text, keeping leading zeros: `'02458`), `country` (`United States`).
  - `style` picks the name printed on envelopes. Use `gtogether` ("Jim & Colleen Grout") unless Paul says otherwise. Other choices: `gfamily` (The Grout Family), `plural` (The Grouts), `mrmrs` (Mr. & Mrs. Jim Grout), `mrmrslast` (Mr. & Mrs. Grout), or `custom` with the exact wording in `addressee`.
  - `tags`: comma-separated groups used for mailings, such as `Christmas cards`.
  - When you change an address, set `updatedOn` to today. Leave `family`, `together`, `formal` and `superformal` alone; they hold wording from an earlier import.
- `Contacts`: `id, household, title, first, last, role, phone, email, birthday, notes`
  - `household`: the `id` of their `Households` row. `role`: `adult` or `kid`. `title`: optional (`Dr.`).
  - `birthday`: `YYYY-MM-DD`, or `MM-DD` if the year is unknown.
- Before adding anyone, search both tabs by last name and street. If they exist, update the existing rows. If a family moved, change the household's address rather than making a new household.
- Leave `Mailings` and `MailItems` alone. They track holiday-card mailings and who has addressed which envelope.

### gifts (gift ideas)
`id, recipient, added_by, name, description, url, photo, assigned_to, created_at`
- `recipient`: who the gift is for. `name`: the idea. `url`: a link. `added_by`: `Paul` or `Shana`. `created_at`: date and time.
- Gift ideas are often surprises: never mention them in `Messages`, `Updates` or anywhere the kids might see.

### Other tabs that are safe to edit
- `Birthdays`: `name`, `date` (`YYYY-MM-DD`, or `MM-DD` if the year is unknown), `notes`.
- `Vacations`: `name`, `where`, `from`, `to`, `people` (blank = whole family).
- `Annuals` (yearly traditions): `name`, `from`, `to`, `when`, `where`, `link`, `notes`.
- `SchoolCal` (school calendar): `schoolId`, `date`, `endDate`, `title`, `kind`. `kind` is `off` (no school), `half` (half day, with `start`/`end`) or `event` (school is on).
- `Camps`: two kinds of rows linked by `campId`. Prefer the app's Camps page for these.
- `HouseCards` (house info and maintenance): `house`, `kind`, `title`, `body`.
- `notes` (shared notes on the Family tab): `time`, `who`, `text`.

## 5. When will the phones see it?

- The family script checks the Sheet for outside edits about once a minute, so **changes normally appear on both phones within a minute or two** while the app is open. Tapping the refresh button at the top of the app, or closing and reopening it, also works.
- If something still hasn't shown up after five minutes, ask Paul to open the Sheet and choose **Family app → Refresh the app's copy**.
- Edits made in the Sheet don't send notifications. If someone needs to know about a change, tell Paul so he can mention it.

## 6. "What's new" screens (only when Paul asks)

Paul sometimes adds a pop-up announcement for the family. To add one, append a row to `Updates`:
- `id`: short unique text, such as `upd1204a`.
- `date`: today.
- `title`: a short headline.
- `message`: two to four plain sentences. `**bold**` and `- ` bullets are allowed. No emoji.
- `hiddenFrom`: blank. `label`: optional (defaults to "WHAT'S NEW").

## 7. Reading the app (questions, not edits)

You can answer questions such as "what's on Thursday?" from `Events`, `Activities`, `SchoolCal`, `Menus` and `Todos`. Weekly `Activities` repeat on their `days`. School runs and work schedules are worked out by the app, so if asked about rides, say the app's Planner is the source of truth.

## 8. Changing the app itself (code, not data)

This guide covers the Sheet only. The app's code lives in the GitHub repository `MomnieFamilyApp`. `index.html` is the app; `apps-script/` is the script, which deploys automatically from the `main` branch, after a syntax check. The `ui-redesign` branch is a separate beta. Read `CLAUDE.md` and `docs/APPS-SCRIPT-DEPLOY.md` before changing code, and bump `APP_VERSION` in `index.html` and `VERSION` in `sw.js` with every change.
