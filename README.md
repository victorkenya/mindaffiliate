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

## Cloudflare resources (account "Victormurithi@gmail.com's Account")

| Resource | Name |
|---|---|
| Worker (production) | `mindaffiliate` (custom domains affiliate. and go.mindfulmarketing.co.ke) |
| Worker (staging) | `mindaffiliate-staging` (workers.dev) |
| D1 (production) | `mindaffiliate-prod` · fcfa70d3-6eab-4bac-a27e-3e979bf2f968 |
| D1 (staging) | `mindaffiliate-staging` · 9450e6e0-20fd-49dc-b785-7b3a513ab228 |
| Turnstile widget | `MindAffiliate` (production sign-up and login forms) |
| Cron | daily 03:17 UTC, deletes expired sessions |

Worker settings: vars `ENV_NAME`, `GO_BASE`, `ADMIN_EMAILS`, `TURNSTILE_SITEKEY`; secrets `IP_SALT`, `ADMIN_SETUP_TOKEN`, `TURNSTILE_SECRET`.

## What v1 does (Phase 1 of the Grand Strategy)

- **Brand portal**: campaigns (percent or flat KES commission, attribution window, dates, brief, disclosure, leaderboard toggle), creator join link and approval, per-creator link and discount code, attribution dashboard (clicks, intent taps, sales, commission, by creator, by platform, per day), sales intake (CSV upload, single sale / M-Pesa reference, signed webhook), refunds, monthly statements with locked order lists, "mark paid", team seats (owner, marketer, finance), tracking setup page.
- **Creator portal** (mobile-first, English / Kiswahili): join by code or link, links per platform, discount code, QR code, brief, performance by platform and campaign, leaderboards, earnings owed, statements, disputes, profile.
- **Admin console**: approve / suspend workspaces and set plans, creator list, fraud review (bot and duplicate-click patterns, code leakage), audit log.
- **Tracking**: short links on go. (302 with `ma_click`, `ma_code` and UTMs), bot and duplicate-click flags, site snippet `/t.js` (stores the click for 60 days, auto-tracks WhatsApp and call taps, fills hidden `ma_click` / `ma_code` form fields), intent endpoint `/e`, webhook `/api/v1/orders` (HMAC-SHA256 signed).
- **Attribution**: discount code first, then click ID within the campaign window. Pending or suspended workspaces' links still redirect but are not counted.

## Develop

```bash
npm install
printf 'ADMIN_SETUP_TOKEN=local-setup-token\n' > .dev.vars
npx wrangler d1 execute mindaffiliate-staging --local --file schema.sql
npx wrangler dev --port 8787 --local
node test/e2e.mjs                      # 48 end-to-end checks against localhost
```

Against staging: `NODE_USE_ENV_PROXY=1 ADMIN_SETUP_TOKEN=<staging token> node test/e2e.mjs https://mindaffiliate-staging.victormurithi.workers.dev`
(on a shared database, re-runs report two expected failures: the admin already exists, and all test clicks share one IP).

## Deploy

With a Cloudflare API token (Workers Scripts Edit, D1 Edit) and the real `database_id` values in `wrangler.jsonc`:

```bash
npx wrangler deploy                    # staging
npx wrangler deploy --env production   # production: only after Victor approves
```

Secrets are already set on both Workers; `wrangler deploy` keeps them.

## Not in v1 yet (from the roadmap)

- SMS / email one-time codes (needs Africa's Talking and an email sender); v1 uses passwords.
- Shopify app and WooCommerce plugin (Phase 2); the signed webhook covers custom shops today.
- Agency multi-client switcher and white-label subdomains (Phase 3).
- Plans, limits and software-fee invoicing; Zoho CRM sync (Phase 3).
- Queues / Analytics Engine for very high click volume; D1 handles pilot volumes.
- Password reset flow: for now an admin resets by support request.
