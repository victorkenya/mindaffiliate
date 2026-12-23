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
| Cron | daily 03:17 UTC, confirms sales left unanswered for 14 days and deletes expired sessions |

Worker settings: vars `ENV_NAME`, `GO_BASE`, `ADMIN_EMAILS`, `TURNSTILE_SITEKEY`; secrets `IP_SALT`, `ADMIN_SETUP_TOKEN`, `TURNSTILE_SECRET`, `RESEND_API_KEY`.

## What v1 does (Phase 1 of the Grand Strategy)

- **Brand portal**: campaigns (percent or flat KES commission, attribution window, dates, brief, disclosure, leaderboard toggle), creator join link and approval, optional listing for all creators (off by default), per-creator link and discount code, attribution dashboard (clicks, intent taps, sales, commission, by creator, by platform, per day), sales intake (CSV upload, single sale / M-Pesa reference, signed webhook), refunds, monthly statements with locked order lists, "mark paid", team seats (owner, marketer, finance), tracking setup page.
- **Creator portal** (mobile-first, English / Kiswahili): join by code or link, or ask to join a listed campaign (`/creator/open`), links per platform, discount code, QR code, brief, performance by platform and campaign, leaderboards, earnings owed, statements, disputes, profile.
- **Admin console**: approve / suspend workspaces and set plans, creator list, fraud review (bot and duplicate-click patterns, code leakage), audit log.
- **Sale confirmation** (`src/confirm.js`): a sale matched to a creator waits as "awaiting confirmation" and only earns once confirmed. Orders the brand's system sends to the webhook with `"status":"paid"` (or `confirmed`) are confirmed at once, or later if the same order was sent before without it. CSV and single sales always wait, whatever their status column says. The brand confirms, or rejects with a reason; after 14 days from the day the sale was recorded it can no longer be rejected and the daily run confirms it. The creator sees both amounts and can dispute a rejection once; the brand then confirms the sale or keeps the rejection with an answer, and that decision is final. Staff see disputed rejections under Fraud review but cannot overrule them. A refund of a waiting sale becomes a rejection, so it stays visible and disputable. Sales with no creator have nothing to confirm.
- **Tracking**: short links on go. (302 with `ma_click`, `ma_code` and UTMs), bot and duplicate-click flags, site snippet `/t.js` (stores the click for the campaign's attribution window, passed as `ma_days`, auto-tracks WhatsApp and call taps, fills hidden `ma_click` / `ma_code` form fields), intent endpoint `/e`, webhook `/api/v1/orders` (HMAC-SHA256 signed).
- **Repeat clicks**: the same browser on the same connection opening the same link again within 30 minutes. Bots and link previews are flagged separately and never make a real click a repeat. Devices sharing a connection count separately when their browsers identify themselves differently; two identical phones on one Wi-Fi still count once.
- **Attribution**: discount code first, then click ID. A code sale must be dated inside the campaign dates, and if the order also carries that creator's click, the click must be inside the attribution window. A click sale needs a click inside the campaign dates and an order inside the window, so an order after the end date still counts if its click came before it. Dates without a time zone are read as Kenyan time, and `DD/MM/YYYY` as day first. Orders ruled out are saved without commission, and the webhook returns a `reason`. Pending or suspended workspaces' links still redirect but are not counted.

## Emails to brands about creators

`src/alerts.js` emails a workspace's owners and marketers (the first five) when a creator asks to join a campaign, and again when that creator is approved. Resuming a paused creator sends nothing. Each workspace gets at most 10 of each kind in 24 hours, because all email shares one Resend quota with password resets; requests over the limit still show on the campaign page. Sends, skips and failures go to the audit log as `alert.*`.

## Account deletion

Creators delete their own account under **Profile → Delete my account** (`src/closing.js`), with their password. They see the date first, `DELETE_DAYS` (30) days ahead, and can cancel until the account is deleted.

- **From the request:** their links still redirect but stop counting, and sales dated after the request earn nothing (webhook reason `creator_leaving`). They cannot join campaigns. They can still sign in, see earnings and dispute.
- **On the date:** the daily run erases name, contacts, password, profile, link names and codes, and keeps orders, statements, clicks and the audit log under an internal ID. Changing `DELETE_DAYS` does not move dates already promised.
- **If something is open that day**, only the optional profile details go, and the rest waits: sales awaiting confirmation, rejections the creator can still dispute (14 days) or the brand has not answered, confirmed commission not on a statement, unpaid or disputed statements, and statements marked paid in the last 14 days. The creator can then choose to delete without waiting.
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
```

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
