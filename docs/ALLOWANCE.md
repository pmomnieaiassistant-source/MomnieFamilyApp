# Allowance

Kids' bank accounts, added Dec 18 2026 (script 4.14, app 17.86). Open it from Family > Allowance.

## What parents can do

- **Accounts:** exactly three, one each for Clara, Conrad and Charlie. **We will not add new accounts** (Paul, Dec 20 2026): the app has no add-account button and the server refuses new ones (script 4.16). An account can be renamed, closed (it keeps its history and its rules stop) and reopened.
- **Add money / Take out:** an amount, what it was for, and a date (today or earlier). An account can't go below $0.
- **Move:** from one account to another. This saves two linked entries.
- **Fix a mistake:** tap an entry in History to remove it. Removing one half of a move removes both halves. A payment made by a rule is not paid again after it is removed.
- **Rules:**
  - *Allowance:* a set amount every week, every 2 weeks or every month, on a chosen day.
  - *Interest:* a rate (%) every week, month or year, paid only when the balance is **more than** a minimum. The rate applies either to the whole balance or only to the amount over the minimum. Example: "1% a month on the 1st when over $100".
  - A rule can be paused and resumed. Resuming never back-pays the weeks it was paused.

## How it works

- Tabs: `BankAccounts`, `BankTxns` (the ledger) and `BankRules`. A balance is always the sum of the account's `BankTxns`, never a stored number.
- All checks happen in `apps-script/Allowance.gs`. The app changes these tabs only through the `money_*` actions; the generic `write` refuses them.
- The hourly `tick` pays every rule that is due (`moneyRun_`), in date order, so interest counts an allowance paid earlier the same day. If the script was not running for a while, it catches up. Each payment's id comes from the rule and the date, so it is never paid twice. Saving a rule that is due today pays it straight away.
- Limits: $10,000 per entry or allowance; interest rates up to 20%; monthly days 1 to 28.
- Only Paul and Shana sign in, so only they can see or change accounts. Homa cannot read or change them (the tabs are not in `HOMA_READ_FIELDS_`), and changes are not posted to the Feed, which Homa can read.
- Editing the tabs by hand in the Sheet works (balances are just sums), but keep amounts as plain numbers like `5.00` or `-2.50`.

Test: `node tests/allowance.test.cjs`.
