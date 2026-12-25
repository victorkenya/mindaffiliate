-- MindAffiliate v1 schema (Cloudflare D1 / SQLite)
-- Rule: no money is collected, held or paid out. Amounts are reported only.

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'brand',          -- brand | agency
  plan TEXT NOT NULL DEFAULT 'pilot',          -- pilot | starter | growth | agency | enterprise
  status TEXT NOT NULL DEFAULT 'pending',      -- pending | active | paused | suspended
  pause_reason TEXT,                           -- why staff paused the brand; the brand sees it
  webhook_secret TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,                          -- brand_user | creator | admin
  email TEXT,
  phone TEXT,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  workspace_id TEXT REFERENCES workspaces(id),
  role TEXT,                                   -- owner | marketer | finance (brand users)
  lang TEXT NOT NULL DEFAULT 'en',
  created_at INTEGER NOT NULL,
  delete_requested_at INTEGER,                 -- creator asked to delete the account; later sales do not earn
  delete_at INTEGER,                           -- the date they were shown; null again if they cancel
  deleted_at INTEGER                           -- personal details erased; the row stays for old sales and statements
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(type, email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_phone ON users(type, phone) WHERE phone IS NOT NULL;

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);

-- Password reset links. Only the SHA-256 of a token is stored, never the token itself.
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),           -- null: self-service request that matched no account
  token_hash TEXT UNIQUE,
  expires_at INTEGER,
  used_at INTEGER,                             -- set when used, or when a newer link replaces it
  issued_by TEXT REFERENCES users(id),         -- staff member, or null for self-service
  ip_hash TEXT,                                -- self-service only, for the per-connection limit
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets(user_id, created_at);
CREATE INDEX IF NOT EXISTS password_resets_ip ON password_resets(ip_hash, created_at);

CREATE TABLE IF NOT EXISTS creators (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  niche TEXT,
  county TEXT,
  tiktok TEXT, instagram TEXT, x TEXT, youtube TEXT, whatsapp TEXT
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  product TEXT,
  landing_url TEXT NOT NULL,
  rule_type TEXT NOT NULL DEFAULT 'percent',   -- percent (of order value) | flat (KES per confirmed sale or lead)
  rule_value REAL NOT NULL DEFAULT 0,
  window_days INTEGER NOT NULL DEFAULT 30,
  code_prefix TEXT NOT NULL,
  join_code TEXT NOT NULL UNIQUE,
  brief TEXT,
  disclosure TEXT,
  leaderboard INTEGER NOT NULL DEFAULT 0,
  listed INTEGER NOT NULL DEFAULT 0,           -- 1: shown to every signed-in creator on /creator/open
  status TEXT NOT NULL DEFAULT 'active',       -- draft (not open yet) | active | paused | ended
  channel TEXT,                                -- website | codes (WhatsApp, phone, shop); null: opened before this was asked
  test_click TEXT,                             -- click ID in the brand's own test link
  test_passed_at INTEGER, test_note TEXT,      -- last successful test order; what was wrong with the last failed one
  starts_at INTEGER, ends_at INTEGER,
  created_at INTEGER NOT NULL
);

-- The rules a brand accepted for a campaign, one row per acceptance. A sale follows the row in force when it was made.
CREATE TABLE IF NOT EXISTS rule_versions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  rule_type TEXT NOT NULL,
  rule_value REAL NOT NULL,
  window_days INTEGER NOT NULL,
  accepted_by TEXT,                            -- brand user id; null: rules that applied before acceptance was asked
  accepted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rule_versions_campaign ON rule_versions(campaign_id, accepted_at);

-- One link + one code per creator per campaign
CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  creator_id TEXT NOT NULL REFERENCES users(id),
  slug TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',      -- pending | approved | paused | declined
  paused_at INTEGER,                           -- when an approved creator was paused; sales made before it still earn
  created_at INTEGER NOT NULL,
  UNIQUE(campaign_id, creator_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS memberships_code ON memberships(campaign_id, code);

CREATE TABLE IF NOT EXISTS clicks (
  id TEXT PRIMARY KEY,
  membership_id TEXT NOT NULL REFERENCES memberships(id),
  campaign_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  device TEXT,
  country TEXT,
  ip_hash TEXT,
  visitor_hash TEXT,                           -- salted hash of IP and browser, to spot repeat clicks; null before Dec 2026
  is_bot INTEGER NOT NULL DEFAULT 0,
  is_duplicate INTEGER NOT NULL DEFAULT 0,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS clicks_campaign_ts ON clicks(campaign_id, ts);
CREATE INDEX IF NOT EXISTS clicks_membership ON clicks(membership_id);

CREATE TABLE IF NOT EXISTS intent_events (
  id TEXT PRIMARY KEY,
  click_id TEXT,
  membership_id TEXT,
  campaign_id TEXT NOT NULL,
  kind TEXT NOT NULL,                          -- whatsapp_tap | add_to_cart | lead | call | custom
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS intents_campaign ON intent_events(campaign_id, ts);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  campaign_id TEXT,
  order_ref TEXT NOT NULL,                     -- brand's order ID or M-Pesa till reference
  code TEXT,
  click_id TEXT,
  value REAL NOT NULL DEFAULT 0,               -- what the buyer kept: a part return is already taken off
  returned_value REAL NOT NULL DEFAULT 0,      -- total returned so far while the sale stands
  returned_at INTEGER,
  status TEXT NOT NULL DEFAULT 'confirmed',    -- awaiting | confirmed | rejected | refunded (only confirmed sales earn)
  source TEXT NOT NULL,                        -- webhook | csv | manual | pixel
  ordered_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,                          -- when an awaiting sale was confirmed or rejected
  decided_by TEXT,                             -- brand user id, 'auto' (time limit) or 'webhook'
  reason_code TEXT,                            -- why it was rejected or refunded: a key of SALE_REASONS in src/rules.js
  reject_reason TEXT,                          -- the brand's note on that; before reason codes, the whole reason
  dispute_note TEXT,                           -- the creator's question about a rejection or refund
  disputed_at INTEGER,
  dispute_reply TEXT,                          -- the brand's reason for keeping its decision
  UNIQUE(workspace_id, order_ref)
);

CREATE TABLE IF NOT EXISTS attributions (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  membership_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  creator_id TEXT NOT NULL,
  method TEXT NOT NULL,                        -- code | click
  commission REAL NOT NULL,
  statement_id TEXT
);
CREATE INDEX IF NOT EXISTS attributions_creator ON attributions(creator_id);

CREATE TABLE IF NOT EXISTS statements (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  creator_id TEXT NOT NULL,
  period TEXT NOT NULL,                        -- label, e.g. 2026-12 (covers all unlocked orders up to period end)
  amount REAL NOT NULL,
  order_count INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'owed',         -- owed | marked_paid | disputed
  paid_at INTEGER,
  dispute_note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS statements_creator ON statements(creator_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  workspace_id TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  ts INTEGER NOT NULL
);

-- Who accepted which version of the Terms and Privacy Policy at sign-up, and when
CREATE TABLE IF NOT EXISTS legal_acceptances (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  version TEXT NOT NULL,                       -- LEGAL_VERSION in src/legal.js; "-draft" while the text has gaps
  adult_confirmed INTEGER NOT NULL DEFAULT 0,  -- 1 when the box also confirmed 18 or over (creators)
  accepted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS legal_acceptances_user ON legal_acceptances(user_id);
