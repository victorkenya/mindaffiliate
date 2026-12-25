// Clean-up periods, stored acceptances and the production guard, against an in-memory database. Usage: node test/legal.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { cleanup, monthsBefore } from '../src/cleanup.js';
import { deleteAccounts } from '../src/closing.js';
import { LEGAL_DRAFT, LEGAL_VERSION } from '../src/legal.js';

// The part of the D1 API the Worker uses.
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (list) => { const out = []; for (const s of list) out.push(await s.all()); return out; } };
}
const col = (DB, sql) => DB.raw.prepare(sql).all().map((r) => Object.values(r)[0]);

// Clean-up
{
  const DB = d1(), now = Date.UTC(2028, 2, 31, 3, 17);
  assert.equal(monthsBefore(now, 13), Date.UTC(2027, 1, 28, 3, 17), 'short month uses its last day');
  const click = monthsBefore(now, 13), audit = monthsBefore(now, 24);
  DB.raw.exec('PRAGMA foreign_keys = OFF');
  for (const [id, ts] of [['old', click - 1], ['edge', click], ['new', now]]) {
    DB.raw.prepare("INSERT INTO clicks (id,membership_id,campaign_id,platform,ts) VALUES (?,'m','c','x',?)").run(id, ts);
    DB.raw.prepare("INSERT INTO intent_events (id,click_id,campaign_id,kind,ts) VALUES (?,?,'c','lead',?)").run(id, id, ts);
    DB.raw.prepare("INSERT INTO orders (id,workspace_id,order_ref,click_id,source,ordered_at,created_at) VALUES (?,'w',?,?,'csv',?,?)").run(id, id, id, ts, ts);
  }
  for (const [id, ts] of [['old', audit - 1], ['edge', audit]]) DB.raw.prepare("INSERT INTO audit_log (id,action,ts) VALUES (?,'x',?)").run(id, ts);
  for (const [id, ts] of [['old', now - 1], ['new', now + 1]]) DB.raw.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,'u',?)").run(id, ts);
  for (const [id, ts] of [['old', now - 2 * 86400e3 - 1], ['new', now - 86400e3]]) DB.raw.prepare('INSERT INTO password_resets (id,created_at) VALUES (?,?)').run(id, ts);
  await cleanup({ DB }, now);
  assert.deepEqual(col(DB, 'SELECT id FROM clicks ORDER BY id'), ['edge', 'new']);
  assert.deepEqual(col(DB, 'SELECT id FROM intent_events ORDER BY id'), ['edge', 'new']);
  assert.deepEqual(col(DB, 'SELECT id FROM audit_log'), ['edge']);
  assert.deepEqual(col(DB, 'SELECT id FROM sessions'), ['new']);
  assert.deepEqual(col(DB, 'SELECT id FROM password_resets'), ['new']);
  assert.equal(col(DB, 'SELECT id FROM orders').length, 3, 'orders are kept');
  console.log('PASS  clean-up deletes only what is past its period');
}

// Acceptance and visibility
const get = (env, path) => worker.fetch(new Request('https://x.test' + path), env, { waitUntil() {} });
const post = (env, path, form) => worker.fetch(new Request('https://x.test' + path, { method: 'POST', body: new URLSearchParams(form) }), env, { waitUntil() {} });
const brand = { workspace: 'W', name: 'B', email: 'b@test.co.ke', password: 'supersecret123' };
const creator = { name: 'C', email: 'c@test.co.ke', password: 'creatorpass1' };
{
  const env = { DB: d1(), ENV_NAME: 'staging' };
  assert.equal((await post(env, '/brand/signup', brand)).status, 200);
  assert.equal((await post(env, '/creator/signup', creator)).status, 200);
  assert.equal(col(env.DB, 'SELECT id FROM users').length, 0, 'no account without the box');
  assert.equal((await post(env, '/brand/signup', { ...brand, accept: 'yes' })).status, 303);
  assert.equal((await post(env, '/creator/signup', { ...creator, accept: 'yes' })).status, 303);
  const rows = env.DB.raw.prepare('SELECT u.type, l.version, l.adult_confirmed a, l.accepted_at t FROM legal_acceptances l JOIN users u ON u.id=l.user_id ORDER BY u.type').all();
  assert.deepEqual(rows.map((r) => [r.type, r.version, r.a]), [['brand_user', LEGAL_VERSION, 0], ['creator', LEGAL_VERSION, 1]]);
  assert.ok(rows.every((r) => Math.abs(Date.now() - r.t) < 60e3));
  console.log('PASS  sign-up stores version, date and 18+ confirmation');
  env.DB.raw.exec("UPDATE users SET delete_requested_at=1, delete_at=2 WHERE type='creator'");
  assert.equal(await deleteAccounts(env), 1);
  assert.deepEqual(col(env.DB, 'SELECT u.type FROM legal_acceptances l JOIN users u ON u.id=l.user_id'), ['brand_user']);
  console.log('PASS  deleting an account deletes its acceptance record');
}
if (LEGAL_DRAFT) {
  const env = { DB: d1(), ENV_NAME: 'production' };
  env.DB.raw.exec('DROP TABLE legal_acceptances'); // a draft release must not need the new table
  for (const p of ['/privacy', '/terms']) assert.equal((await get(env, p)).status, 404);
  for (const p of ['/', '/brand/signup', '/creator/signup']) assert.ok(!/href="\/(privacy|terms)"|f-accept/.test(await (await get(env, p)).text()));
  assert.equal((await post(env, '/brand/signup', brand)).status, 303);
  assert.equal((await post(env, '/creator/signup', creator)).status, 303);
  env.DB.raw.exec("UPDATE users SET delete_requested_at=1, delete_at=2 WHERE type='creator'");
  assert.equal(await deleteAccounts(env), 1, 'deletion works without the table');
  console.log('PASS  production hides the draft and sign-up still works');
}
