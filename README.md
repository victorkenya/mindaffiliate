# MindAffiliate

Affiliate tracking for Kenyan brands and creators, by Mindful Marketing Solutions.
MindAffiliate proves which creator drove which sale. It never collects, holds or pays out money: brands pay creators directly.

## Live

| What | URL |
|---|---|
| Portals (production) | https://affiliate.mindfulmarketing.co.ke |
| Short links (production) | https://go.mindfulmarketing.co.ke/<slug> |
| Staging (test data only) | https://mindaffiliate-staging.victormurithi.workers.dev |
| Brand portal | /brand/login · /brand/signup |
| Creator portal | /creator/login · /creator/signup |
| Admin console | /admin/login (staff emails in `ADMIN_EMAILS`; first sign-in needs `ADMIN_SETUP_TOKEN`) |

## Cross-navigation with mindfulmarketing.co.ke

- **Flagship → MindAffiliate:** "MindAffiliate" tab (pill + "New" badge) in the flagship header, a full-width row in its mobile drawer, and "MindAffiliate portal" in its footer, all linking to `https://affiliate.mindfulmarketing.co.ke/?ref=mm-nav` (`ref=mm-footer` from the footer).
  The flagship has no source repository, so `flagship/patch_nav.py` patches its compiled Vite bundle (`flagship/original/` is the pre-patch build). **If the flagship is ever rebuilt and redeployed, re-run the patch** or add the item in its source.
- **MindAffiliate → flagship:** utility bar on every page ("← Mindful Marketing", `?ref=ma-util`), "by Mindful Marketing" under the logo, and footer links (`?ref=ma-footer`).

## Homepage

Brand-first hero (Higgsfield photography, `public/images/`, served from the `FILES` KV namespace at `/img/*`), sample-data dashboard card, proof strip, how it works, pricing cards, Kenya comparison, FAQ, CTA band. `/signin` lets visitors choose brand or creator sign-in.
The hero photo is AI-generated: never caption it, name the person or place it next to a testimonial.

## Cloudflare resources (account "Victormurithi@gmail.com's Account")

| Resource | Name |
|---|---|
| Worker (production) | `mindaffiliate` (custom domains affiliate. and go.mindfulmarketing.co.ke) |
| Worker (staging) | `mindaffiliate-staging` (workers.dev) |
| D1 (production) | `mindaffiliate-prod` · fcfa70d3-6eab-4bac-a27e-3e979bf2f968 |
| D1 (staging) | `mindaffiliate-staging` · 9450e6e0-20fd-49dc-b785-7b3a513ab228 |
| Turnstile widget | `MindAffiliate` (production sign-up and login forms) |
| KV namespace | `mindaffiliate-files` · f7a1f96356344b9fbdc3e33e51648e70 (hero images under `img/`, deploy artefacts, flagship backups) |
| Upload Worker | `mindaffiliate-uploader` (workers.dev **disabled**; token-protected PUT into the KV namespace, used to move build files to Cloudflare. Re-enable its workers.dev URL and rotate `UPLOAD_TOKEN` before using it again) |
| Cron | daily 03:17 UTC, confirms sales left unanswered for 14 days, deletes expired sessions, and emails staff about unusual brands |

Worker settings: vars `ENV_NAME`, `GO_BASE`, `ADMIN_EMAILS`, `TURNSTILE_SITEKEY`; secrets `IP_SALT`, `ADMIN_SETUP_TOKEN`, `TURNSTILE_SECRET`, `RESEND_API_KEY`.

## What v1 does (Phase 1 of the Grand Strategy)

- **Brand portal**: campaigns (percent or flat KES commission, attribution window, dates, brief, disclosure, leaderboard toggle), creator join link and approval, optional listing for all creators (off by default), per-creator link and discount code, attribution dashboard (clicks, intent taps, sales, commission, by creator, by platform, per day), sales intake (CSV upload, single sale / M-Pesa reference, signed webhook), refunds, monthly statements with locked order lists, "mark paid", team seats (owner, marketer, finance), tracking setup page.
- **Creator portal** (mobile-first, English / Kiswahili): join by code or link, or ask to join a listed campaign (`/creator/open`), links per platform, discount code, QR code, brief, performance by platform and campaign, leaderboards, earnings owed, statements, disputes, profile.
- **Admin console**: approve / suspend workspaces, set plans (see Plans), creator list, fraud review (bot and duplicate-click patterns, code leakage), audit log.
- **Sale confirmation** (`src/confirm.js`): a sale matched to a creator waits as "awaiting confirmation" and only earns once confirmed. Orders the brand's system sends to the webhook with `"status":"paid"` (or `confirmed`) are confirmed at once, or later if the same order was sent before without it. CSV and single sales always wait, unless their status says cancelled or returned. After 14 days from the day the sale was recorded the daily run confirms it. Sales with no creator have nothing to confirm.
- **Tracking**: short links on go. (302 with `ma_click`, `ma_code` and UTMs), bot and duplicate-click flags, site snippet `/t.js` (stores the click for the campaign's attribution window, passed as `ma_days`, auto-tracks WhatsApp and call taps, fills hidden `ma_click` / `ma_code` form fields), intent endpoint `/e`, webhook `/api/v1/orders` (HMAC-SHA256 signed).
- **Repeat clicks**: the same browser on the same connection opening the same link again within 30 minutes. Bots and link previews are flagged separately and never make a real click a repeat. Devices sharing a connection count separately when their browsers identify themselves differently; two identical phones on one Wi-Fi still count once.
- **Attribution**: discount code first, then click ID. A code sale must be dated inside the campaign dates, and if the order also carries that creator's click, the click must be inside the attribution window. A click sale needs a click inside the campaign dates and an order inside the window, so an order after the end date still counts if its click came before it. Dates without a time zone are read as Kenyan time, and `DD/MM/YYYY` as day first. Orders ruled out are saved without commission, and the webhook returns a `reason`. Pending or suspended workspaces' links still redirect but are not counted.

## Holding brands to the attribution model

The brand has the final say on whether a sale happened. The rules it accepted decide which creator is credited and for how much. Staff cannot overrule a decision, only pause the brand.

1. **Rules first** (`src/rules.js`). A new campaign is a `draft`: creators cannot join until the brand accepts its rules and settles tracking. Each acceptance is a row in `rule_versions` with who and when. A sale follows the version in force when it was made, however late it is reported; a sale with only a date follows the rules that day began with. Campaigns opened before this existed keep running and are asked to accept; once paused, they need the same steps to resume.
2. **Tracking works.** For campaigns that sell on a website, the brand opens a test link, places an order, and its shop sends that order to the webhook. It must carry the test click ID, an `order_ref` and a value above 0. Test orders are never saved, and also work before the workspace is approved. Rotating the signing secret cancels earlier tests, which matters the next time a campaign is opened or resumed. Brands that sell on WhatsApp, by phone or in a shop choose codes instead. The test proves the pipe works, not that every sale will be sent.
3. **Final results.** On the Sales page the sales team records each order as paid, or with one of the reasons in `SALE_REASONS`, one at a time or as a list. Webhook and CSV accept `cancelled`, `returned` and `refunded`, with an optional `reason` (CSV: `note`). A waiting sale can be rejected for any listed reason; a confirmed one can only be cancelled or returned.
4. **Evidence.** Creators see every sale matched to them, what matched it (code, or the time and platform of the click), the result and the reason. They can question a rejection or refund once, within 14 days. The brand should answer within 10 working days (public holidays are not taken out); its answer is final.
5. **Fairness is visible** (`src/trust.js`). Before joining, creators see the share of a brand's creator sales that were confirmed and how long it took, over 6 months, once it has decided 5. **Admin → Brand checks** lists brands with, in the last 30 days: 200 clicks or 20 taps and no creator sales, over 30% of decided sales turned down, over half left to confirm automatically, or questions past their 10 days. The daily run emails new ones to `ADMIN_EMAILS`, each at most once in 30 days. Pausing stops clicks, joining and new campaigns; sales are still accepted and decided.

## Plans and the limit on live campaigns

`src/plans.js` holds the plans and how many campaigns each may have live at once: pilot 1, Track 1, Track and check 2, Managed 2, Enterprise 5, plus `workspaces.extra_campaigns`. An old plan name counts as 1 until staff choose a plan.

- **What counts:** open campaigns whose end date is empty or in the future, including ones that start later. Drafts, paused and ended campaigns do not.
- **Where it is checked:** only when a campaign is opened or resumed, in one database statement, so two people cannot both take the last place. At the limit the button is replaced by a message and a WhatsApp link.
- **Never limited:** sales by webhook, upload or hand, codes, links, statements, and creators joining a live campaign. Codes also keep earning while a campaign is paused, so the limit can be stretched by brands that sell by code; staff see how many campaigns had sales in 30 days.
- **A smaller plan stops nothing.** Live campaigns keep running and the brand cannot open or resume another until it is under its limit. Staff see "Over limit".
- **End campaign:** sets the end date to that moment and is final. Earlier sales, and orders from earlier clicks inside the window, still earn. Links keep opening the brand's page. Creators are not emailed.
- **Staff form** (Admin → Brands → Change plan): plan, extra campaigns, fee for 1 month or for 3 paid upfront, paid until (or pilot end), price locked until, and a reason. Each change is logged as `workspace.plan_changed` with old and new values, in the same transaction. A form opened before someone else's change is refused.
- **Dates only remind.** The daily run emails `ADMIN_EMAILS` once about each date from 14 days before. Nothing is switched off.
- Brands see their plan on the dashboard and Campaigns page. Only owners and finance users see the fee and dates.

`node test/plans.mjs` covers all of this.

## Order uploads

`src/upload.js` checks a CSV before anything is saved. Nothing is guessed, and messages name lines, never what they hold.

- **Refused whole:** a file whose columns we do not know (the first line must name `order_ref` and `value`, or be an order itself), and M-Pesa statements, because they hold buyers' names and phone numbers.
- **Skipped, with the line number and reason:** an amount that is missing, unclear, negative or above KES 100 million; an unclear date; a phone number as the order number or code; a code with spaces or symbols. `Ksh. 4,999` and `4999/=` are read as amounts. A one-word name in the code column cannot be told from a code. The webhook keeps the order but drops such a code, and returns an error for an unclear amount.
- **Several lines with one order number** are skipped until the brand says what they mean: products to add up, or a repeated total to count once. Lines with different codes, or with only some returned, are always skipped.
- **Part returns** (`src/returns.js`): an order that exists, sent again as `returned` or `refunded` with a value below its own, is a part return. The sale stands, its value drops to what the buyer kept, and percentage commission is worked out again; a fixed amount per sale does not change. The value is the **total returned so far**, so sending it twice changes nothing. No value, 0, or the whole value is a full return. Works by CSV, webhook and **Record final results**. The creator sees it and can question it once, like a refund; **Credit in full** undoes it. On a locked statement the amount stays and the statement shows the difference to settle.
- **Paused creators** earn on sales dated up to the pause (`memberships.paused_at`), by code or click. Later sales return the reason `creator_paused`; a sale sent without a date counts as made when it is sent. After **Resume**, every sale counts again, including those made during the pause. Creators paused before this was released have no pause date and are treated as before: nothing is credited until they are resumed.
- **Wrong code:** a sale with no creator can be given the right code with **Fix code** on the Sales page, or by uploading the order again. It then waits for the brand like a new sale, with a new 14 days, and `order.code_fixed` goes to the audit log. A sale that already has a creator is never moved this way.

`node test/upload.mjs` covers all of this.

## Emails to brands about creators

`src/alerts.js` emails a workspace's owners and marketers (the first five) when a creator asks to join a campaign, and again when that creator is approved. Resuming a paused creator sends nothing. Each workspace gets at most 10 of each kind in 24 hours, because all email shares one Resend quota with password resets; requests over the limit still show on the campaign page. Sends, skips and failures go to the audit log as `alert.*`.

## Welcome email to new brands

`src/welcome.js` emails a brand when it creates a workspace: what it signed up with and what happens next. `info@mindfulmarketing.co.ke` and `ADMIN_EMAILS` get a blind copy, so the brand never sees them, and replies go to `info@`. Each sign-up uses three or more of the Resend quota, so at most `WELCOMES_A_DAY` (15) go out in 24 hours across all brands; later sign-ups still appear under **Admin → Brands**. Sign-ups with a Resend test address send no copies. Sends, skips and failures go to the audit log as `welcome.*`.

## Account deletion

Creators delete their own account under **Profile → Delete my account** (`src/closing.js`), with their password. They see the date first, `DELETE_DAYS` (30) days ahead, and can cancel until the account is deleted.

- **From the request:** their links still redirect but stop counting, and sales dated after the request earn nothing (webhook reason `creator_leaving`). They cannot join campaigns. They can still sign in, see earnings and dispute.
- **On the date:** the daily run erases name, contacts, password, profile, link names and codes, and keeps orders, statements, clicks and the audit log under an internal ID. Changing `DELETE_DAYS` does not move dates already promised.
- **If something is open that day**, only the optional profile details go, and the rest waits: sales awaiting confirmation, rejections and refunds the creator can still dispute (14 days) or the brand has not answered, confirmed commission not on a statement, unpaid or disputed statements, and statements marked paid in the last 14 days. The creator can then choose to delete without waiting.
- **Brands** see who is leaving and what to settle on the Statements page. **Staff** see it under Creators, and a notice on the overview for accounts still waiting 90 days after the request.
- A new table with a creator's personal details needs a line in `deleteAccounts()`.

## Password reset

**By email:** "Forgot password?" on the brand and creator sign-in pages emails a link that works once, for 30 minutes. The page gives the same answer whether or not the account exists. Limits: 3 requests an hour per account, 10 per connection. Email goes through Resend from `no-reply@mindfulmarketing.co.ke` and needs the `RESEND_API_KEY` secret on each Worker; without it nothing is sent and the audit log says so. **Keep click and open tracking off for that domain in Resend:** tracking rewrites the link through Resend's servers.

**By staff, for creators who joined without an email:** they message us on WhatsApp. Staff open **Admin → Creators → Reset**, write how they confirmed who the creator is, and send the link they get to the contact on the account. The link works once, for 15 minutes; using it signs out every session of that account. The staff member and note go to the audit log.

- The token sits after the `#` in the link, so browsers never send it in a URL and it stays out of request logs. Only its SHA-256 is stored (`password_resets`).
- Reset pages use `Referrer-Policy: same-origin`, not `no-referrer`: with `no-referrer`, browsers post forms with `Origin: null` and the cross-site check blocks them.

## Develop

```bash
npm install
printf 'ADMIN_SETUP_TOKEN=local-setup-token\nRESEND_API_KEY=test\nRESEND_URL=http://localhost:8799/emails\n' > .dev.vars  # the test catches emails on 8799
npx wrangler d1 execute mindaffiliate-staging --local --file schema.sql
npx wrangler dev --port 8787 --local
node test/e2e.mjs                      # end-to-end checks against localhost
node test/upload.mjs                   # order uploads
node test/returns.mjs                  # part returns and paused creators
node test/safeguards.mjs http://localhost:8787   # needs its own port for emails, see below
node test/plans.mjs http://localhost:8787        # the same server as safeguards.mjs
```

`test/safeguards.mjs` reads the staff email on port 8798, so start its server with `--var RESEND_URL:http://localhost:8798/emails --var ADMIN_EMAILS:admin@example.com,staff@test.co.ke`. To run both tests at once, give each server its own `--port`, `--inspector-port` and `--persist-to` folder, and pass that folder to the test as `PERSIST`.

Against staging: `NODE_USE_ENV_PROXY=1 ADMIN_SETUP_TOKEN=<staging token> node test/e2e.mjs https://mindaffiliate-staging.victormurithi.workers.dev`
(safe to re-run on the shared database: every check should pass. `first-signin@example.com` must stay in staging's `ADMIN_EMAILS` and never get an account, because the test uses it to check that a first sign-in needs the setup token).

## Deploy

**Before the first release with campaign listing**, add its column to that environment's database. The older code ignores it, so it is safe to add early; the new code fails without it. Run it once: a second run reports a duplicate column.

```sql
ALTER TABLE campaigns ADD COLUMN listed INTEGER NOT NULL DEFAULT 0;
```

**Before the first release with sale confirmation**, add its columns too, once. The older code ignores them; the new code cannot save decisions or show the Sales page without them.

```sql
ALTER TABLE orders ADD COLUMN decided_at INTEGER;
ALTER TABLE orders ADD COLUMN decided_by TEXT;
ALTER TABLE orders ADD COLUMN reject_reason TEXT;
ALTER TABLE orders ADD COLUMN dispute_note TEXT;
ALTER TABLE orders ADD COLUMN dispute_reply TEXT;
```

**Before the first release with the attribution safeguards**, run this once, then `schema.sql` (it adds the `rule_versions` table and changes nothing else). The older code ignores all of it.

```sql
ALTER TABLE workspaces ADD COLUMN pause_reason TEXT;
ALTER TABLE campaigns ADD COLUMN channel TEXT;
ALTER TABLE campaigns ADD COLUMN test_click TEXT;
ALTER TABLE campaigns ADD COLUMN test_passed_at INTEGER;
ALTER TABLE campaigns ADD COLUMN test_note TEXT;
ALTER TABLE orders ADD COLUMN reason_code TEXT;
ALTER TABLE orders ADD COLUMN disputed_at INTEGER;
```

**Before the first release with part returns and pause dates**, run this once. The older code ignores the columns; the new code cannot record returns or show the Sales page without them.

```sql
ALTER TABLE orders ADD COLUMN returned_value REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN returned_at INTEGER;
ALTER TABLE memberships ADD COLUMN paused_at INTEGER;
```

**Before the first release with plan limits**, run this once. The older code ignores the columns; the new code cannot show the dashboard, campaigns or Brands pages without them. If you go back to older code, do not save anything on its Brands page: it does not know the new plan names and would reset them to `pilot`.

```sql
ALTER TABLE workspaces ADD COLUMN extra_campaigns INTEGER NOT NULL DEFAULT 0;
ALTER TABLE workspaces ADD COLUMN fee INTEGER;
ALTER TABLE workspaces ADD COLUMN fee_months INTEGER NOT NULL DEFAULT 1;
ALTER TABLE workspaces ADD COLUMN plan_until INTEGER;
ALTER TABLE workspaces ADD COLUMN rate_lock_until INTEGER;
```

With a Cloudflare API token (Workers Scripts Edit, D1 Edit) and the real `database_id` values in `wrangler.jsonc`:

```bash
npx wrangler deploy                    # staging
npx wrangler deploy --env production   # production: only after Victor approves
```

**Before the first release with account deletion**, add its columns, once. The older code ignores them; without them the new code cannot sign anyone in.

```sql
ALTER TABLE users ADD COLUMN delete_requested_at INTEGER;
ALTER TABLE users ADD COLUMN delete_at INTEGER;
ALTER TABLE users ADD COLUMN deleted_at INTEGER;
```

Do not roll back to older code while accounts are waiting to be deleted without telling those creators: it ignores their request.

Databases created before `clicks.visitor_hash` existed need it added **before** this code is deployed, or no clicks are saved:
`ALTER TABLE clicks ADD COLUMN visitor_hash TEXT;` (the older code ignores the column, so rolling back is safe).

Secrets are already set on both Workers; `wrangler deploy` keeps them.

## Not in v1 yet (from the roadmap)

- SMS one-time codes (needs Africa's Talking); v1 uses passwords.
- Shopify app and WooCommerce plugin (Phase 2); the signed webhook covers custom shops today.
- Agency multi-client switcher and white-label subdomains (Phase 3).
- Plans, limits and software-fee invoicing; Zoho CRM sync (Phase 3).
- Queues / Analytics Engine for very high click volume; D1 handles pilot volumes.
- Password reset for staff accounts: brand and creator accounts have one (see Password reset).
