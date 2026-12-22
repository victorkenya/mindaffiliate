// Password reset links: issuing them, and the page that sets a new password.
import { rid, now, esc, html, redirect, form, str, randomHex, sha256, hashPassword, audit } from './lib.js';
import { layout } from './views.js';
import { LOGIN } from './auth.js';

export const STAFF_MINUTES = 15;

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
