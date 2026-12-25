// Admin console (Mindful Marketing staff).
import { esc, kes, num, fmtDate, html, redirect, form, str, audit } from './lib.js';
import { layout, kpi, table, statusBadge, copyField } from './views.js';
import { disputedRejections } from './confirm.js';
import { closingBadge, overdueDeletions, staffClosingNote } from './closing.js';
import { checksBody, pauseBrand } from './trust.js';
import { PLAN_COLUMNS, planCell, planPage, planUpdate } from './plans.js';
import { staffReset, STAFF_MINUTES, PRIVATE } from './reset.js';

const NAV = [['/admin', 'Overview'], ['/admin/workspaces', 'Brands'], ['/admin/creators', 'Creators'], ['/admin/checks', 'Brand checks'], ['/admin/fraud', 'Fraud review'], ['/admin/audit', 'Audit log']];
const page = (user, active, title, body, url) => {
  const ok = url?.searchParams.get('ok');
  const err = url?.searchParams.get('err');
  return html(layout({ title, user, nav: NAV, active, body, portal: 'Admin', flash: err ? { msg: err, kind: 'err' } : ok ? { msg: ok } : null }));
};

async function overview(env, user, url) {
  const q = (s) => env.DB.prepare(s).first();
  const [ws, pend, cr, camp, clk, sal] = await Promise.all([
    q("SELECT COUNT(*) n FROM workspaces"), q("SELECT COUNT(*) n FROM workspaces WHERE status='pending'"),
    q("SELECT COUNT(*) n FROM users WHERE type='creator' AND deleted_at IS NULL"), q("SELECT COUNT(*) n FROM campaigns WHERE status='active'"),
    q('SELECT COUNT(*) n FROM clicks WHERE ts > ' + (Date.now() - 30 * 86400e3)),
    q("SELECT COUNT(*) n, COALESCE(SUM(o.value),0) v FROM attributions a JOIN orders o ON o.id=a.order_id WHERE o.status='confirmed'"),
  ]);
  const body = `<h1>MindAffiliate admin</h1><div class="grid kpis">${kpi('Workspaces', num(ws.n), `${num(pend.n)} awaiting approval`)}${kpi('Creators', num(cr.n))}
    ${kpi('Active campaigns', num(camp.n))}${kpi('Clicks (30 days)', num(clk.n))}${kpi('Attributed sales', num(sal.n), kes(sal.v))}</div>
    ${staffClosingNote(await overdueDeletions(env))}${pend.n ? `<p style="margin-top:16px"><a class="btn" href="/admin/workspaces">Review ${pend.n} pending workspace(s)</a></p>` : ''}`;
  return page(user, '/admin', 'Admin', body, url);
}

async function workspaces(env, user, url) {
  const rows = (await env.DB.prepare(
    `SELECT w.*, (SELECT email FROM users u WHERE u.workspace_id=w.id AND u.role='owner' ORDER BY created_at LIMIT 1) owner,
       (SELECT COUNT(*) FROM campaigns c WHERE c.workspace_id=w.id) camps, ${PLAN_COLUMNS} FROM workspaces w ORDER BY w.status='pending' DESC, w.created_at DESC`
  ).bind(Date.now(), Date.now() - 30 * 86400e3).all()).results;
  const t = table([
    { label: 'Workspace', get: (w) => `${esc(w.name)} <span class="badge mute">${esc(w.kind)}</span><div class="hint">${esc(w.owner || '')} · ${fmtDate(w.created_at)}</div>`, raw: true },
    { label: 'Campaigns', n: 1, get: (w) => num(w.camps) },
    { label: 'Status', get: (w) => statusBadge(w.status), raw: true },
    { label: 'Plan', get: planCell, raw: true },
    { label: 'Change status', get: (w) => `<form method="post" action="/admin/workspaces/${w.id}" class="row" style="gap:6px;grid-template-columns:minmax(110px,1fr) auto">
        <select name="status" aria-label="Status of ${esc(w.name)}">${['active', 'pending', 'suspended', ...(w.status === 'paused' ? ['paused'] : [])].map((s) => `<option ${s === w.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <button class="sm" style="margin:0">Save</button></form>`, raw: true },
  ], rows);
  return page(user, '/admin/workspaces', 'Brands', `<h1>Brand and agency workspaces</h1><div class="card">${t}</div>`, url);
}

async function workspaceUpdate(req, env, user, id) {
  const f = await form(req);
  const status = ['active', 'pending', 'suspended', 'paused'].includes(str(f, 'status')) ? str(f, 'status') : 'pending';
  await env.DB.prepare("UPDATE workspaces SET status=?1, pause_reason=CASE WHEN ?1='paused' THEN pause_reason END WHERE id=?2").bind(status, id).run();
  await audit(env, user, 'admin.workspace', { id, status });
  return redirect('/admin/workspaces?ok=' + encodeURIComponent('Workspace updated.'));
}

async function creators(env, user, url) {
  const rows = (await env.DB.prepare(
    `SELECT u.*, c.county, c.niche, c.tiktok, (SELECT COUNT(*) FROM memberships m WHERE m.creator_id=u.id) camps
       FROM users u LEFT JOIN creators c ON c.user_id=u.id WHERE u.type='creator' AND u.deleted_at IS NULL ORDER BY u.created_at DESC LIMIT 500`
  ).all()).results;
  const t = table([
    { label: 'Creator', get: (r) => `${esc(r.name)}${closingBadge(r)}<div class="hint">${esc(r.phone || '')} ${esc(r.email || '')}</div>`, raw: true },
    { label: 'County', get: (r) => r.county || '' }, { label: 'Niche', get: (r) => r.niche || '' }, { label: 'Handle', get: (r) => r.tiktok || '' },
    { label: 'Campaigns', n: 1, get: (r) => num(r.camps) }, { label: 'Joined', get: (r) => fmtDate(r.created_at) },
    { label: 'Password', get: (r) => `<details><summary>Reset</summary><form method="post" action="/admin/creators/${r.id}/reset" style="min-width:220px">
        <label for="note-${r.id}">How did you confirm who they are?</label><textarea id="note-${r.id}" name="note" required maxlength="500" placeholder="Messaged from the number on the account"></textarea>
        <button class="sm" style="margin-top:8px">Create reset link</button></form></details>`, raw: true },
  ], rows);
  return page(user, '/admin/creators', 'Creators', `<h1>Creators (${rows.length})</h1><div class="card">${t}</div>`, url);
}

async function creatorReset(req, env, user, url, id) {
  const back = (msg) => redirect('/admin/creators?err=' + encodeURIComponent(msg));
  const creator = await env.DB.prepare("SELECT id, name, phone, email FROM users WHERE id=? AND type='creator'").bind(id).first();
  if (!creator) return back('Creator not found.');
  const note = str(await form(req), 'note');
  if (!note) return back('Write how you confirmed who the creator is, then create the link.');
  const token = await staffReset(env, user, creator.id, note);
  const body = `<h1>Reset link for ${esc(creator.name)}</h1><div class="card">${copyField('reset-link', `${url.origin}/reset#${token}`)}
    <p>Send it only to ${esc(creator.phone || creator.email)}, the contact on the account. It works once, for ${STAFF_MINUTES} minutes, and replaces any earlier link.</p>
    <p class="hint">Copy it now: it is not shown again.</p><p><a href="/admin/creators">Back to creators</a></p></div>`;
  return html(layout({ title: 'Reset link', user, nav: NAV, active: '/admin/creators', body, portal: 'Admin' }), 200, PRIVATE);
}

async function fraud(env, user, url) {
  const since = Date.now() - 30 * 86400e3;
  const rows = (await env.DB.prepare(
    `SELECT m.id, m.code, u.name, c.name AS cname, w.name AS brand, COUNT(*) total, SUM(k.is_bot) bots, SUM(k.is_duplicate) dups,
       COUNT(DISTINCT k.ip_hash) ips FROM clicks k JOIN memberships m ON m.id=k.membership_id JOIN users u ON u.id=m.creator_id
       JOIN campaigns c ON c.id=m.campaign_id JOIN workspaces w ON w.id=c.workspace_id WHERE k.ts > ?
      GROUP BY m.id HAVING (bots + dups) * 1.0 / total > 0.3 OR (total >= 50 AND ips * 1.0 / total < 0.2) ORDER BY total DESC LIMIT 100`
  ).bind(since).all()).results;
  const leaks = (await env.DB.prepare(
    `SELECT m.code, u.name, w.name AS brand, COUNT(*) n, SUM(CASE WHEN o.click_id IS NULL OR o.click_id='' THEN 1 ELSE 0 END) noclick
       FROM attributions a JOIN orders o ON o.id=a.order_id JOIN memberships m ON m.id=a.membership_id JOIN users u ON u.id=a.creator_id
       JOIN workspaces w ON w.id=o.workspace_id WHERE a.method='code' AND o.ordered_at > ? GROUP BY m.id HAVING n >= 10 AND noclick * 1.0 / n > 0.9 ORDER BY n DESC LIMIT 50`
  ).bind(since).all()).results;
  const body = `<h1>Fraud review (last 30 days)</h1>
    <div class="card"><h3>Suspicious click patterns</h3><p class="hint">More than 30% bot or duplicate clicks, or 50+ clicks from very few devices.</p>${table([
      { label: 'Creator', get: (r) => `${esc(r.name)} · ${esc(r.code)}<div class="hint">${esc(r.cname)} · ${esc(r.brand)}</div>`, raw: true },
      { label: 'Clicks', n: 1, get: (r) => num(r.total) }, { label: 'Bots', n: 1, get: (r) => num(r.bots) }, { label: 'Duplicates', n: 1, get: (r) => num(r.dups) },
      { label: 'Unique IPs', n: 1, get: (r) => num(r.ips) }], rows, 'Nothing flagged.')}</div>
    <div class="card"><h3>Possible code leakage</h3><p class="hint">10+ code sales with almost no matching clicks: the code may be on a coupon site.</p>${table([
      { label: 'Code', get: (r) => `${esc(r.code)} · ${esc(r.name)}<div class="hint">${esc(r.brand)}</div>`, raw: true },
      { label: 'Code sales', n: 1, get: (r) => num(r.n) }, { label: 'Without a click', n: 1, get: (r) => num(r.noclick) }], leaks, 'Nothing flagged.')}</div>${await disputedRejections(env)}`;
  return page(user, '/admin/fraud', 'Fraud review', body, url);
}

async function auditLog(env, user, url) {
  const rows = (await env.DB.prepare(
    `SELECT a.*, u.name, u.type, w.name AS ws FROM audit_log a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN workspaces w ON w.id=a.workspace_id ORDER BY a.ts DESC LIMIT 300`
  ).all()).results;
  const t = table([
    { label: 'When', get: (r) => new Date(r.ts).toISOString().replace('T', ' ').slice(0, 16) },
    { label: 'Who', get: (r) => `${r.name || ''} ${r.type ? '(' + r.type + ')' : ''}` }, { label: 'Workspace', get: (r) => r.ws || '' },
    { label: 'Action', get: (r) => r.action }, { label: 'Detail', get: (r) => `<span class="mono">${esc(r.detail || '')}</span>`, raw: true },
  ], rows);
  return page(user, '/admin/audit', 'Audit log', `<h1>Audit log</h1><div class="card">${t}</div>`, url);
}

export async function adminRoutes(req, env, user, url) {
  const p = url.pathname, M = req.method;
  let m;
  if (p === '/admin') return overview(env, user, url);
  if (p === '/admin/workspaces') return workspaces(env, user, url);
  if ((m = p.match(/^\/admin\/workspaces\/(\w+)$/)) && M === 'POST') return workspaceUpdate(req, env, user, m[1]);
  if ((m = p.match(/^\/admin\/workspaces\/(\w+)\/(pause|resume)$/)) && M === 'POST') return pauseBrand(req, env, user, m[1], m[2] === 'pause');
  if ((m = p.match(/^\/admin\/workspaces\/(\w+)\/plan$/))) {
    if (M === 'POST') return planUpdate(req, env, user, m[1]);
    const body = await planPage(env, m[1]);
    return body && page(user, '/admin/workspaces', 'Plan', body, url);
  }
  if (p === '/admin/checks') return page(user, p, 'Brand checks', await checksBody(env), url);
  if (p === '/admin/creators') return creators(env, user, url);
  if ((m = p.match(/^\/admin\/creators\/(\w+)\/reset$/)) && M === 'POST') return creatorReset(req, env, user, url, m[1]);
  if (p === '/admin/fraud') return fraud(env, user, url);
  if (p === '/admin/audit') return auditLog(env, user, url);
  return null;
}
