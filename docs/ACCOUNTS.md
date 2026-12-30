# Password sign-in

Paul's call, Dec 11 2026 (script 4.11, app 17.80). Built like The Press: email and password accounts, invitation only, with
reset emails sent from the family Gmail. The accounts live in the family's own Supabase project. It has to be a separate
project from The Press, because Supabase's email sender is set per project.

## How it works

- **App:** `index.html` (search for "Password sign-in"). It talks to Supabase sign-in directly with the publishable key: sign in,
  Forgot password, choose a password from an email link, change password, sign out. The session (a short-lived access token plus
  a refresh token) is kept on the phone and renewed a minute before it runs out.
- **Script:** `apps-script/Accounts.gs`. Every request carries either `session` (password sign-in) or `passcode` (personal link).
  `acctAuth_` asks Supabase who the token belongs to (`/auth/v1/user`), then looks the email up in the Script property `ACCOUNTS`.
  Answers are cached for 5 minutes under a hash of the token. Removing someone from `ACCOUNTS` takes effect at once.
- **Who can have an account:** Paul and Shana (`ACCT_PEOPLE_`). The email-to-person map leaves room for more people later
  (kids, caretakers), but each new kind of person needs its own limited access first. Ask Paul before adding anyone.
- **Personal links** keep working alongside passwords until Paul turns them off (Settings > This phone > Accounts >
  Turn personal links off, which sets `LINKS_OFF`). The script refuses to turn them off unless Paul is signed in with a password
  and both Paul and Shana have accounts, so nobody is locked out.
- **Homa:** nothing changes. Apps Script still mints Homa's short-lived tokens for whoever is signed in. Nothing in Accounts.gs
  is given to Homa.

## Script properties (Apps Script > Project Settings > Script properties)

| Property | What | Secret? |
|---|---|---|
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | no |
| `SUPABASE_KEY` | the **publishable** key (`sb_publishable_...`) | no (the app gets it) |
| `SUPABASE_SERVICE_KEY` | the **secret** key (`sb_secret_...`), used server-side for invitations and Benefits | **yes**: never in the repo, Sheet or chat |
| `ACCOUNTS` | written by the Accounts page: `{"email":"Paul",...}` | private (emails) |
| `LINKS_OFF` | `1` = personal links off | no |

Until `SUPABASE_URL` and `SUPABASE_KEY` are set, password sign-in is off and the app behaves exactly as before.

## One-time setup (Paul)

1. **Supabase project.** At supabase.com, create a new free project for the family app (for example "momnie-family").
2. **Sign-in settings** (Authentication):
   - Sign In / Providers > Email: on. **Allow new users to sign up: off** (invitation only). Confirm email: on.
   - URL Configuration: Site URL = the app's address (your Home Screen link without the `?u=...` part). Add the same address
     under Redirect URLs.
3. **Gmail app password.** In the family Gmail account: Google Account > Security > turn on 2-Step Verification, then
   App passwords > create one named "Supabase". Copy the 16 letters. Don't paste them anywhere but Supabase.
4. **Email sender** (Supabase > Authentication > Emails > SMTP Settings): enable custom SMTP. Host `smtp.gmail.com`,
   port `465`, username and sender email = the family Gmail address, password = the app password, sender name "Momnie Family".
   Optional: under Emails > Templates, change "Invite user" and "Reset password" wording.
5. **Keys** (Supabase > Project Settings > API Keys): copy the project URL, the publishable key and a secret key.
6. **Apps Script** > Project Settings > Script properties: add `SUPABASE_URL`, `SUPABASE_KEY` and `SUPABASE_SERVICE_KEY`.
7. **In the app:** Family > Settings > This phone > Accounts. Invite yourself, open the email on your phone and choose a password.
   Then invite Shana. When you have both signed in with passwords, you can turn personal links off.

## Rollback

- Turn personal links back on: Accounts > Turn personal links back on, or delete `LINKS_OFF`.
- Turn password sign-in off entirely: delete `SUPABASE_URL` (or `SUPABASE_KEY`). Links work again at once; phones signed in
  with a password are asked to open their personal link.

## Tests

`node tests/accounts.test.cjs` (offline, pretend Supabase). The browser walk-through used for 17.80 covered sign-in, wrong
password, Forgot password, invitation link, change password, Accounts page, links off and sign-out.
