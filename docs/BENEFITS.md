# Family → Cards & perks

Three tiles: Promotions (credit card credits, perks and reimbursements), Gift cards, and Memberships. Memberships are kind `other` with the category `Membership`; everything else that is not a gift card shows under Promotions.

The original CreditBenefits rows keep their editor and reminder schedule. New credits, gift cards, memberships and reimbursements live in the family Supabase project. The total collected includes amounts actually recorded on new credits and reimbursements. Gift card balances, recorded spending and existing credits are separate.

## Using the page

- A date creates a task by default 30 days ahead, with a configurable lead time. For repeating benefits, the reminder stays within its period. The existing credit tracker retains its calendar-month rule.
- Select Promotions → Add claim to set a recurring submission deadline. Mark submitted to schedule a check for payment, then record the amount received or a denial. Older unpaid claims remain open when a new period starts. Use the period in Archive to correct a mistake or pause a completed recurring benefit before it rolls over.
- Checking off a new reminder in Tasks dismisses that reminder. Record use, submission or receipt in Benefits. Claims use generic reminder titles. Ordinary benefit and gift tasks include the benefit title or merchant.
- A blank gift balance means unknown. Zero moves the card to Archive. Set a positive balance to restore a valid card. Choose whether a decrease counts as spending. For an expired gift card, correct its date to restore it.
- For scans, use the gift icon in Homa or Gift cards → Scan. One card at a time, front and optional back. This sends photos to the configured Claude processor after a parent selects Read gift card. Review the extracted fields before saving. Ordinary chat attachments follow the usual chat retention rules. Avoid sending card images in regular messages.
- Export for Excel produces a CSV without protected fields. Treat it as private because it includes locations and balances. Edit only Balance USD and import the CSV to review changes. The app verifies IDs and row revisions. Changes save individually and may be partially applied if interrupted. Export again after a conflict. No merchant is contacted automatically.

## Operations

The database snapshot is in database/benefits.sql. Use it only to provision an empty database. The family project's migration is family_benefits_and_gift_vault. No client roles have grants or RLS policies for these private tables. Only the trusted backend may execute the security-invoker RPC using the server credential. Protected gift fields are in Supabase Vault. The normal list returns only a suffix and presence flag. A parent password session is required for scanning, setting or revealing secrets. Family sign-in links can manage ordinary records. Do not put payment credentials or sensitive health details in ordinary fields.

Deploy the web client and Apps Script together. Apps Script reuses the family Accounts configuration (SUPABASE_URL, SUPABASE_KEY and SUPABASE_SERVICE_KEY), existing hourly tick, and Homa model configuration. No new client keys. If the service credential is absent, verify Accounts configuration. Test login, a synthetic gift card, a due reminder, a private photo scan with an artificial card and the payment flow on the deployed app. Check both parents' sign-ins before relying on protected fields.

Run node tests/benefits.test.cjs and node tests/credit-benefits.test.cjs. For a disposable empty Supabase project, tests/benefits.sql runs transactional checks and rolls back. The independent desktop preview is outside the production web client.

