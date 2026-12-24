// One auth service, three user types: brand_user, creator, admin.
import {
  rid, now, esc, html, redirect, form, str, parseCookies, hashPassword, verifyPassword,
  normEmail, normPhone, audit, safeEqual,
} from './lib.js';
import { layout, turnstile } from './views.js';
import { acceptField, accepted, acceptanceStmts } from './legal.js';
import { welcomeBrand } from './welcome.js';

const COOKIE = 'ma_sess';
const SESSION_DAYS = 14;

export async function currentUser(req, env) {
  const sid = parseCookies(req)[COOKIE];
  if (!sid) return null;
  const row = await env.DB.prepare(
    `SELECT u.*, w.name AS workspace_name, w.status AS workspace_status, w.pause_reason, w.plan AS workspace_plan
       FROM sessions s JOIN users u ON u.id = s.user_id
       LEFT JOIN workspaces w ON w.id = u.workspace_id
      WHERE s.id = ? AND s.expires_at > ? AND u.deleted_at IS NULL`
  ).bind(sid, now()).first();
  return row || null;
}

async function startSession(env, user, to) {
  const sid = rid(32);
  await env.DB.prepare('INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)')
    .bind(sid, user.id, now() + SESSION_DAYS * 86400e3).run();
  return redirect(to, {
    'Set-Cookie': `${COOKIE}=${sid}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`,
  });
}

export async function logout(req, env) {
  const sid = parseCookies(req)[COOKIE];
  if (sid) await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();
  return redirect('/', { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
}

export async function turnstileOk(env, f, req) {
  if (!env.TURNSTILE_SECRET) return true;
  const token = str(f, 'cf-turnstile-response', 4000);
  if (!token) return false;
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: req.headers.get('CF-Connecting-IP') || '' }),
  });
  const j = await r.json().catch(() => ({}));
  return !!j.success;
}

const HOME = { brand_user: '/brand', creator: '/creator', admin: '/admin' };
export const LOGIN = { brand_user: '/brand/login', creator: '/creator/login', admin: '/admin/login' };

export function requireType(user, type) {
  if (!user) return redirect(LOGIN[type]);
  if (user.type !== type) return redirect(LOGIN[type] + '?wrong=' + user.type);
  return null;
}

export function authPage(env, { title, portal, fields, action, alt, err, info, lang = 'en', status = 200 }) {
  const body = `<div class="auth"><div class="card"><h1>${esc(title)}</h1>
  ${err ? `<div class="flash err">${esc(err)}</div>` : ''}${info ? `<div class="flash warn">${esc(info)}</div>` : ''}
  <form method="post" action="${action}">${fields}${turnstile(env)}<button style="width:100%">${esc(title)}</button></form>
  <p class="hint" style="margin-top:14px">${alt}</p></div></div>`;
  return html(layout({ title, body, portal, lang }), status);
}

function wrongNote(url) {
  if (url.searchParams.has('reset')) return 'Your password is changed. Sign in with the new one.';
  if (url.searchParams.has('deleted')) return 'Your account is deleted. / Akaunti yako imefutwa.';
  const w = url.searchParams.get('wrong');
  if (!w) return '';
  const names = { brand_user: 'a brand account', creator: 'a creator account', admin: 'a staff account' };
  return `You are signed in with ${names[w] || 'another account'}. Sign in here with the right account, or log out first.`;
}

// ---------- Brand ----------
export function brandLoginPage(env, url, err) {
  const next = safeNext(url.searchParams.get('next'), '/brand');
  return authPage(env, {
    title: 'Brand sign in', portal: 'Brand portal', action: next === '/brand' ? '/brand/login' : `/brand/login?next=${encodeURIComponent(next)}`, err, info: wrongNote(url),
    fields: `<label for="f-email">Work email</label><input id="f-email" name="email" type="email" required autocomplete="email">
             <label for="f-password">Password</label><input id="f-password" name="password" type="password" required autocomplete="current-password">`,
    alt: `New brand or agency? <a href="/brand/signup">Create a workspace</a> · Creator? <a href="/creator/login">Creator sign in</a><br><a href="/brand/forgot">Forgot password?</a>`,
  });
}

export function brandSignupPage(env, err) {
  return authPage(env, {
    title: 'Create brand workspace', portal: 'Brand portal', action: '/brand/signup', err,
    fields: `<label for="f-workspace">Brand or agency name</label><input id="f-workspace" name="workspace" required maxlength="80">
      <label for="f-kind">Workspace type</label><select id="f-kind" name="kind"><option value="brand">Brand</option><option value="agency">Agency (several client brands)</option></select>
      <label for="f-name">Your name</label><input id="f-name" name="name" required maxlength="80">
      <label for="f-email">Work email</label><input id="f-email" name="email" type="email" required autocomplete="email">
      <label for="f-password">Password</label><input id="f-password" name="password" type="password" required minlength="10" autocomplete="new-password">
      <p class="hint">At least 10 characters. We approve new brand accounts within 48 hours. Links start counting after that.</p>
      ${acceptField(env)}`,
    alt: `Already have a workspace? <a href="/brand/login">Sign in</a>`,
  });
}

export async function brandSignup(req, env, url, ctx) {
  const f = await form(req);
  if (!(await turnstileOk(env, f, req))) return brandSignupPage(env, 'Please complete the bot check.');
  const email = normEmail(str(f, 'email'));
  const pw = str(f, 'password', 200);
  const name = str(f, 'name', 80);
  const ws = str(f, 'workspace', 80);
  const kind = str(f, 'kind') === 'agency' ? 'agency' : 'brand';
  if (!email || !name || !ws) return brandSignupPage(env, 'Please fill in every field with a valid email.');
  if (pw.length < 10) return brandSignupPage(env, 'Password must be at least 10 characters.');
  if (!accepted(env, f)) return brandSignupPage(env, 'Please tick the box to accept the Terms of Service.');
  const exists = await env.DB.prepare("SELECT 1 FROM users WHERE type='brand_user' AND email=?").bind(email).first();
  if (exists) return brandSignupPage(env, 'That email already has a brand account. Sign in instead.');
  const wid = rid(), uid = rid();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO workspaces (id,name,kind,plan,status,webhook_secret,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(wid, ws, kind, 'pilot', 'pending', rid(40), now()),
    env.DB.prepare('INSERT INTO users (id,type,email,name,password_hash,workspace_id,role,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(uid, 'brand_user', email, name, await hashPassword(pw), wid, 'owner', now()),
    ...acceptanceStmts(env, uid),
  ]);
  await audit(env, { id: uid, workspace_id: wid }, 'workspace.created', { name: ws, kind });
  ctx.waitUntil(welcomeBrand(env, url.origin, { id: uid, workspace_id: wid, email, name, brand: ws, kind }));
  return startSession(env, { id: uid }, '/brand');
}

export async function brandLogin(req, env, url) {
  const f = await form(req);
  if (!(await turnstileOk(env, f, req))) return brandLoginPage(env, url, 'Please complete the bot check.');
  const email = normEmail(str(f, 'email'));
  const u = await env.DB.prepare("SELECT * FROM users WHERE type='brand_user' AND email=?").bind(email).first();
  if (!u || !(await verifyPassword(str(f, 'password', 200), u.password_hash)))
    return brandLoginPage(env, url, 'Email or password is not right.');
  return startSession(env, u, safeNext(url.searchParams.get('next'), '/brand'));
}

// ---------- Creator ----------
export function creatorLoginPage(env, url, err) {
  const next = url.searchParams.get('next') || '';
  return authPage(env, {
    title: 'Creator sign in', portal: 'Creator portal', action: '/creator/login', err, info: wrongNote(url),
    fields: `<input type="hidden" name="next" value="${esc(next)}">
      <label for="f-id">Phone number or email</label><input id="f-id" name="id" required autocomplete="username" placeholder="07xx xxx xxx">
      <label for="f-password">Password</label><input id="f-password" name="password" type="password" required autocomplete="current-password">`,
    alt: `New creator? <a href="/creator/signup${next ? '?next=' + encodeURIComponent(next) : ''}">Join free</a> · Brand? <a href="/brand/login">Brand sign in</a><br><a href="/creator/forgot">Forgot password?</a>`,
  });
}

export function creatorSignupPage(env, url, err) {
  const next = url.searchParams.get('next') || '';
  return authPage(env, {
    title: 'Join as a creator', portal: 'Creator portal', action: '/creator/signup', err,
    fields: `<input type="hidden" name="next" value="${esc(next)}">
      <label for="f-name">Full name</label><input id="f-name" name="name" required maxlength="80">
      <label for="f-phone">Phone number (M-Pesa line)</label><input id="f-phone" name="phone" placeholder="07xx xxx xxx" autocomplete="tel">
      <label for="f-email">Email (optional if you gave a phone)</label><input id="f-email" name="email" type="email" autocomplete="email">
      <div class="row"><div><label for="f-county">County</label><input id="f-county" name="county" maxlength="40" placeholder="Nairobi"></div>
      <div><label for="f-niche">Niche</label><input id="f-niche" name="niche" maxlength="60" placeholder="Tech, beauty, food..."></div></div>
      <label for="f-handle">TikTok / Instagram handle</label><input id="f-handle" name="handle" maxlength="80" placeholder="@yourname">
      <label for="f-lang">Language</label><select id="f-lang" name="lang"><option value="en">English</option><option value="sw">Kiswahili</option></select>
      <label for="f-password">Password</label><input id="f-password" name="password" type="password" required minlength="8" autocomplete="new-password">
      <p class="hint">Free for creators, always. Brands pay your commission directly to you. MindAffiliate tracks clicks and sales; it never holds or sends the money.</p>
      ${acceptField(env, { adult: true })}`,
    alt: `Already joined? <a href="/creator/login">Sign in</a>`,
  });
}

function safeNext(n, home = '/creator') {
  return typeof n === 'string' && /^\/(creator|brand)(\/[\w\-/]*)?$/.test(n) && (n + '/').startsWith(home + '/') ? n : home;
}

export async function creatorSignup(req, env, url) {
  const f = await form(req);
  if (!(await turnstileOk(env, f, req))) return creatorSignupPage(env, url, 'Please complete the bot check.');
  const phone = normPhone(str(f, 'phone'));
  const email = normEmail(str(f, 'email'));
  const name = str(f, 'name', 80);
  const pw = str(f, 'password', 200);
  if (!name || (!phone && !email)) return creatorSignupPage(env, url, 'Add your name and a valid Kenyan phone number or email.');
  if (pw.length < 8) return creatorSignupPage(env, url, 'Password must be at least 8 characters.');
  if (!accepted(env, f)) return creatorSignupPage(env, url, 'Please tick the box to confirm you are 18 or over and accept the Terms of Service.');
  const dup = await env.DB.prepare("SELECT 1 FROM users WHERE type='creator' AND ((phone IS NOT NULL AND phone=?) OR (email IS NOT NULL AND email=?))")
    .bind(phone || '-', email || '-').first();
  if (dup) return creatorSignupPage(env, url, 'That phone or email is already registered. Sign in instead.');
  const uid = rid();
  const handle = str(f, 'handle', 80);
  const lang = str(f, 'lang') === 'sw' ? 'sw' : 'en';
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,type,email,phone,name,password_hash,lang,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(uid, 'creator', email || null, phone || null, name, await hashPassword(pw), lang, now()),
    env.DB.prepare('INSERT INTO creators (user_id,niche,county,tiktok) VALUES (?,?,?,?)')
      .bind(uid, str(f, 'niche', 60), str(f, 'county', 40), handle),
    ...acceptanceStmts(env, uid, { adult: true }),
  ]);
  await audit(env, { id: uid }, 'creator.created', null);
  return startSession(env, { id: uid }, safeNext(str(f, 'next')));
}

export async function creatorLogin(req, env, url) {
  const f = await form(req);
  if (!(await turnstileOk(env, f, req))) return creatorLoginPage(env, url, 'Please complete the bot check.');
  const id = str(f, 'id');
  const phone = normPhone(id), email = normEmail(id);
  const u = await env.DB.prepare("SELECT * FROM users WHERE type='creator' AND ((phone IS NOT NULL AND phone=?) OR (email IS NOT NULL AND email=?))")
    .bind(phone || '-', email || '-').first();
  if (!u || !(await verifyPassword(str(f, 'password', 200), u.password_hash)))
    return creatorLoginPage(env, url, 'Phone/email or password is not right.');
  return startSession(env, u, safeNext(str(f, 'next')));
}

// ---------- Admin (Mindful Marketing staff) ----------
function adminEmails(env) {
  return String(env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export function adminLoginPage(env, url, err, firstTime = false) {
  return authPage(env, {
    title: 'Staff sign in', portal: 'Admin console', action: '/admin/login', err, info: wrongNote(url),
    fields: `<label for="f-email">Staff email</label><input id="f-email" name="email" type="email" required>
      <label for="f-password">Password</label><input id="f-password" name="password" type="password" required>
      <details${firstTime ? ' open' : ''}><summary class="hint">First time? Enter your one-time setup token</summary><label for="f-setup_token">Setup token</label><input id="f-setup_token" name="setup_token" autocomplete="off"></details>
      <p class="hint">First sign-in on an approved staff email needs the setup token and sets the password (min 12 characters).</p>`,
    alt: `<a href="/">Back to MindAffiliate</a>`,
  });
}

// Line breaks and spaces picked up while copying are not part of the token.
const cleanToken = (t) => String(t || '').replace(/\s+/g, '');

export async function adminLogin(req, env, url) {
  const f = await form(req);
  if (!(await turnstileOk(env, f, req))) return adminLoginPage(env, url, 'Please complete the bot check.');
  const email = normEmail(str(f, 'email'));
  const pw = str(f, 'password', 200);
  if (!email || !adminEmails(env).includes(email)) return adminLoginPage(env, url, 'Not a staff account.');
  let u = await env.DB.prepare("SELECT * FROM users WHERE type='admin' AND email=?").bind(email).first();
  if (!u) {
    const want = cleanToken(env.ADMIN_SETUP_TOKEN);
    const tok = cleanToken(str(f, 'setup_token'));
    if (!tok) return adminLoginPage(env, url, 'The setup token was empty. Paste it below and enter your password again.', true);
    if (!want || !safeEqual(tok, want)) return adminLoginPage(env, url, 'First sign-in needs a valid setup token. The one you entered does not match.', true);
    if (pw.length < 12) return adminLoginPage(env, url, 'The setup token is right. Choose a password of at least 12 characters, and paste the token again.', true);
    u = { id: rid() };
    await env.DB.prepare('INSERT INTO users (id,type,email,name,password_hash,created_at) VALUES (?,?,?,?,?,?)')
      .bind(u.id, 'admin', email, email.split('@')[0], await hashPassword(pw), now()).run();
    await audit(env, u, 'admin.created', { email });
  } else if (!(await verifyPassword(pw, u.password_hash))) {
    return adminLoginPage(env, url, 'Email or password is not right.');
  }
  return startSession(env, u, '/admin');
}

export { HOME };
