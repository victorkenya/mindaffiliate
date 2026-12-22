// Password reset links: issuing them, and the page that sets a new password.
import {
  rid, now, esc, html, redirect, form, str, randomHex, sha256, hashPassword, normEmail, normPhone, audit,
} from './lib.js';
import { layout, WHATSAPP_RESET } from './views.js';
import { LOGIN, authPage, turnstileOk } from './auth.js';
import { sendEmail } from './mail.js';

export const STAFF_MINUTES = 15;
const EMAIL_MINUTES = 30;
const HOUR = 3600e3;
const PER_ACCOUNT = 3; // self-service requests an hour
const PER_CONNECTION = 10;

// Not `no-referrer`: that makes browsers post the form with `Origin: null`, which the cross-site check blocks.
export const PRIVATE = { 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store' };

const MIN_LENGTH = { brand_user: 10, creator: 8 };
const BAD_LINK = 'This link has expired or was already used. Ask for a new one.';

// Creates a link token for a creator and cancels their earlier ones. The caller shows the token once; only its hash is kept.
export async function staffReset(env, staff, creatorId, note) {
  const token = randomHex(32);
  const t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL').bind(t, creatorId),
    env.DB.prepare('INSERT INTO password_resets (id,user_id,token_hash,expires_at,issued_by,created_at) VALUES (?,?,?,?,?,?)')
      .bind(rid(), creatorId, await sha256(token), t + STAFF_MINUTES * 60e3, staff.id, t),
  ]);
  await audit(env, staff, 'password_reset.staff_link', { creator: creatorId, note });
  return token;
}

// ---------- Self-service, by email ----------
export function forgotPage(env, type, { err, sent, status = 200 } = {}) {
  const brand = type === 'brand_user';
  const base = brand ? '/brand' : '/creator';
  const portal = brand ? 'Brand portal' : 'Creator portal';
  const alt = `<a href="${LOGIN[type]}">Back to sign in</a>${brand ? '' : ` · Joined without an email? <a href="${WHATSAPP_RESET}" rel="noopener">Message us on WhatsApp</a>`}`;
  if (sent) {
    const body = `<div class="auth"><div class="card"><h1>Check your email</h1>
      <p>If that account exists and has an email address, we have sent a link to it. It works once, for ${EMAIL_MINUTES} minutes.</p>
      <p class="hint">Nothing after a few minutes? Check your spam folder.</p><p class="hint" style="margin-top:14px">${alt}</p></div></div>`;
    return html(layout({ title: 'Check your email', body, portal }), 200, PRIVATE);
  }
  return authPage(env, {
    title: 'Send reset link', portal, action: `${base}/forgot`, err, alt, status,
    fields: brand
      ? '<label for="f-email">Work email</label><input id="f-email" name="id" type="email" required autocomplete="email">'
      : '<label for="f-id">Phone number or email</label><input id="f-id" name="id" required autocomplete="username" placeholder="07xx xxx xxx">',
  });
}

export async function forgotSubmit(req, env, ctx, url, type) {
  const f = await form(req);
  if (!(await turnstileOk(env, f, req))) return forgotPage(env, type, { err: 'Please complete the bot check.', status: 400 });
  // Every request is counted, whether or not the account exists, in one statement so parallel requests cannot slip past.
  const t = now();
  const rowId = rid();
  const ipHash = await sha256((req.headers.get('CF-Connecting-IP') || '0') + '|' + (env.IP_SALT || 'mindaffiliate'));
  const counted = await env.DB.prepare(
    `INSERT INTO password_resets (id, ip_hash, created_at)
     SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM password_resets WHERE ip_hash = ? AND created_at > ?) < ${PER_CONNECTION}`
  ).bind(rowId, ipHash, t, ipHash, t - HOUR).run();
  if (!counted.meta.changes) return forgotPage(env, type, { err: 'Too many requests. Try again in an hour.', status: 429 });
  // Look up the account only after replying, so the answer and its timing are the same for every account.
  ctx.waitUntil(emailLink(env, url.origin, type, str(f, 'id'), rowId, t));
  return forgotPage(env, type, { sent: true });
}

async function emailLink(env, origin, type, id, rowId, t) {
  const email = normEmail(id);
  const phone = type === 'creator' ? normPhone(id) : '';
  const user = await env.DB.prepare(
    'SELECT id, email, workspace_id FROM users WHERE type = ? AND email IS NOT NULL AND (email = ? OR phone = ?)'
  ).bind(type, email || '-', phone || '-').first();
  if (!user) return;

  const token = randomHex(32);
  const [issued] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE password_resets SET user_id = ?, token_hash = ?, expires_at = ? WHERE id = ?
         AND (SELECT COUNT(*) FROM password_resets WHERE user_id = ? AND issued_by IS NULL AND created_at > ?) < ${PER_ACCOUNT}`
    ).bind(user.id, await sha256(token), t + EMAIL_MINUTES * 60e3, rowId, user.id, t - HOUR),
    env.DB.prepare(
      `UPDATE password_resets SET used_at = ? WHERE user_id = ? AND id <> ? AND used_at IS NULL
         AND EXISTS (SELECT 1 FROM password_resets WHERE id = ? AND user_id IS NOT NULL)`
    ).bind(t, user.id, rowId, rowId),
  ]);
  if (!issued.meta.changes) return audit(env, user, 'password_reset.failed', { reason: 'too many requests' });

  await audit(env, user, 'password_reset.requested', null);
  const link = `${origin}/reset#${token}`;
  const failure = await sendEmail(env, {
    to: user.email,
    subject: 'Set a new MindAffiliate password',
    text: `Someone asked to reset the password for your MindAffiliate account.\n\nSet a new password:\n${link}\n\nThe link works once, for ${EMAIL_MINUTES} minutes. If this was not you, ignore this email: your password stays the same.\n\nMindAffiliate by Mindful Marketing, Nairobi`,
    html: `<div style="font:16px/1.5 sans-serif;color:#1d2421;max-width:480px"><p>Someone asked to reset the password for your MindAffiliate account.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#0f6b4f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Set a new password</a></p>
<p>The link works once, for ${EMAIL_MINUTES} minutes. If this was not you, ignore this email: your password stays the same.</p>
<p style="color:#5d6863;font-size:13px">MindAffiliate by Mindful Marketing, Nairobi</p></div>`,
  });
  if (failure) await audit(env, user, 'password_reset.failed', { reason: 'email not sent', detail: failure });
}

// ---------- The page behind every link ----------
// The token arrives after the # in the link, so the server only sees it when the form is submitted.
export function resetPage({ err = '', token = '', status = 200 } = {}) {
  const body = `<div class="auth"><div class="card"><h1>Set a new password</h1>
  ${err ? `<div class="flash err">${esc(err)}</div>` : ''}
  <noscript><div class="flash warn">Turn on JavaScript to use this link.</div></noscript>
  <form method="post" action="/reset"><input type="hidden" id="f-token" name="token" value="${esc(token)}">
    <label for="f-password">New password</label><input id="f-password" name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password">
    <label for="f-confirm">Type it again</label><input id="f-confirm" name="confirm" type="password" required minlength="8" maxlength="200" autocomplete="new-password">
    <p class="hint">At least 8 characters, or 10 for a brand account. You will be signed out on every device.</p>
    <button style="width:100%">Save new password</button></form>
  <p class="hint" style="margin-top:14px"><a href="/signin">Back to sign in</a></p></div></div>
  <script>if(location.hash.length>1)document.getElementById('f-token').value=location.hash.slice(1)</script>`;
  return html(layout({ title: 'Set a new password', body }), status, PRIVATE);
}

export async function resetSubmit(req, env) {
  const f = await form(req);
  const token = str(f, 'token', 200);
  const pw = str(f, 'password', 200);
  const link = await env.DB.prepare(
    `SELECT r.token_hash, r.used_at, r.expires_at, r.issued_by, u.id, u.type, u.workspace_id
       FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ?`
  ).bind(await sha256(token)).first();
  if (!link) return resetPage({ err: BAD_LINK, status: 400 });

  const refuse = async (reason) => {
    await audit(env, link, 'password_reset.failed', { reason });
    return resetPage({ err: BAD_LINK, status: 400 });
  };
  if (link.used_at) return refuse('used');
  if (link.expires_at <= now()) return refuse('expired');

  const min = MIN_LENGTH[link.type];
  if (!min) return refuse('account type');
  if (pw.length < min) return resetPage({ err: `Password must be at least ${min} characters.`, token, status: 400 });
  if (pw !== str(f, 'confirm', 200)) return resetPage({ err: 'The two passwords are not the same.', token, status: 400 });

  // One transaction. Each step checks the link is still open, so two submissions at once cannot both win.
  const t = now();
  const hash = await hashPassword(pw);
  const open = 'EXISTS (SELECT 1 FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?)';
  const [saved] = await env.DB.batch([
    env.DB.prepare(`UPDATE users SET password_hash = ? WHERE id = ? AND ${open}`).bind(hash, link.id, link.token_hash, t),
    env.DB.prepare(`DELETE FROM sessions WHERE user_id = ? AND ${open}`).bind(link.id, link.token_hash, t),
    env.DB.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?').bind(t, link.token_hash, t),
  ]);
  if (!saved.meta.changes) return refuse('used');
  await audit(env, link, 'password_reset.completed', { by: link.issued_by ? 'staff link' : 'email' });
  return redirect(LOGIN[link.type] + '?reset=1');
}
