// Sale confirmation. A creator's sale waits as 'awaiting' until the brand confirms or rejects it, or the time limit
// confirms it. Only 'confirmed' sales earn. A rejection needs a reason, and the creator can dispute it once.
// The brand's answer to that dispute is final.
import { now, esc, kes, num, fmtDate, kenyaDate, redirect, form, str, audit } from './lib.js';
import { table, statusBadge } from './views.js';

export const AUTO_DAYS = 14;
const LIMIT = AUTO_DAYS * 86400e3;

// Counted from when the sale reached MindAffiliate, not the order date, so a late upload still gets its full 14 days.
const deadline = (o) => o.created_at + LIMIT;

const toOrders = (kind, msg) => redirect(`/brand/orders?${kind}=` + encodeURIComponent(msg));

export async function autoConfirm(env) {
  const r = await env.DB.prepare("UPDATE orders SET status='confirmed', decided_at=?, decided_by='auto' WHERE status='awaiting' AND created_at <= ?")
    .bind(now(), now() - LIMIT).run();
  if (r.meta.changes) await audit(env, null, 'orders.auto_confirmed', { count: r.meta.changes });
}

// Returns whether the sale changed. `from` lists the statuses it may be confirmed from.
export async function confirmSale(env, actor, id, from) {
  const o = await env.DB.prepare(
    `UPDATE orders SET status='confirmed', decided_at=?, decided_by=? WHERE id=? AND workspace_id=? AND status IN (${from.map(() => '?').join()}) RETURNING order_ref`
  ).bind(now(), actor.id || 'webhook', id, actor.workspace_id, ...from).first();
  if (o) await audit(env, actor, 'order.confirmed', { order_ref: o.order_ref });
  return !!o;
}

export async function confirmMany(req, env, user) {
  const ids = (await form(req)).getAll('id').filter((v) => typeof v === 'string').slice(0, 200);
  let n = 0;
  for (const id of ids) if (await confirmSale(env, user, id, ['awaiting'])) n++;
  return n ? toOrders('ok', `${n} ${n === 1 ? 'sale' : 'sales'} confirmed.`) : toOrders('err', 'Tick the sales you want to confirm.');
}

export async function saleDecision(req, env, user, id, action) {
  if (action === 'confirm') {
    return await confirmSale(env, user, id, ['awaiting', 'rejected']) ? toOrders('ok', 'Sale confirmed. The creator earns the commission.')
      : toOrders('err', 'That sale can no longer be confirmed.');
  }
  const note = str(await form(req), 'note', 300);
  if (note.length < 3) return toOrders('err', 'Write a reason. The creator will see it.');
  const o = action === 'reject'
    ? await env.DB.prepare("UPDATE orders SET status='rejected', reject_reason=?, decided_at=?, decided_by=? WHERE id=? AND workspace_id=? AND status='awaiting' AND created_at > ? RETURNING order_ref")
      .bind(note, now(), user.id, id, user.workspace_id, now() - LIMIT).first()
    : await env.DB.prepare("UPDATE orders SET dispute_reply=? WHERE id=? AND workspace_id=? AND status='rejected' AND dispute_note IS NOT NULL AND dispute_reply IS NULL RETURNING order_ref")
      .bind(note, id, user.workspace_id).first();
  if (!o) return toOrders('err', action === 'reject' ? `That sale can no longer be rejected. Sales are confirmed automatically after ${AUTO_DAYS} days.` : 'That dispute is already closed.');
  await audit(env, user, action === 'reject' ? 'order.rejected' : 'order.dispute_answered', { order_ref: o.order_ref, note });
  return toOrders('ok', action === 'reject' ? 'Sale rejected. The creator sees your reason and can dispute it.' : 'Rejection kept. The creator sees your answer.');
}

const noteForm = (id, action, summary, placeholder, button) => `<details><summary>${summary}</summary>
  <form method="post" action="/brand/orders/${id}/${action}" style="min-width:200px"><textarea name="note" rows="2" required minlength="3" maxlength="300" placeholder="${placeholder}" aria-label="${placeholder}"></textarea><button class="sm danger" style="margin-top:6px">${button}</button></form></details>`;
const confirmForm = (id, label) => `<form class="inline" method="post" action="/brand/orders/${id}/confirm"><button class="sm">${label}</button></form>`;

// The brand's to-do list on the Sales page: disputed rejections first, then sales waiting for an answer.
export async function reviewCards(env, user, mayReview) {
  const list = async (where, order) => (await env.DB.prepare(
    `SELECT o.*, a.commission, u.name AS creator, c.name AS campaign FROM orders o JOIN attributions a ON a.order_id=o.id
       JOIN users u ON u.id=a.creator_id JOIN campaigns c ON c.id=a.campaign_id
      WHERE o.workspace_id=? AND ${where} ORDER BY ${order} LIMIT 200`
  ).bind(user.workspace_id).all()).results;
  const [waiting, disputed, total] = await Promise.all([
    list("o.status='awaiting'", 'o.created_at'),
    list("o.status='rejected' AND o.dispute_note IS NOT NULL AND o.dispute_reply IS NULL", 'o.decided_at'),
    env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE workspace_id=? AND status='awaiting'").bind(user.workspace_id).first(),
  ]);
  const base = [
    { label: 'Order', get: (o) => `<span class="mono">${esc(o.order_ref)}</span><div class="hint">${fmtDate(o.ordered_at)} · ${esc(o.source)}</div>`, raw: true },
    { label: 'Creator', get: (o) => `${esc(o.creator)}<div class="hint">${esc(o.campaign)}</div>`, raw: true },
    { label: 'Value', n: 1, get: (o) => kes(o.value) }, { label: 'Commission', n: 1, get: (o) => kes(o.commission) },
  ];
  const act = (get) => (mayReview ? [{ label: '', get, raw: true }] : []);
  let out = '';
  if (disputed.length) {
    out += `<div class="card"><h3>Disputed rejections (${disputed.length})</h3><p class="hint">The creator says these sales are real. Check your records, then confirm the sale or keep the rejection and explain why. Your answer is final, and the creator will see it.</p>${table([...base,
      { label: 'Your reason', get: (o) => o.reject_reason }, { label: 'Creator says', get: (o) => o.dispute_note },
      ...act((o) => `${confirmForm(o.id, 'Confirm sale')} ${noteForm(o.id, 'keep', 'Keep rejected', 'Your answer to the creator', 'Keep rejected')}`),
    ], disputed)}</div>`;
  }
  if (waiting.length) {
    const more = total.n > waiting.length ? ` Showing the oldest ${num(waiting.length)}.` : '';
    out += `<div class="card"><h3>Awaiting your confirmation (${num(total.n)})</h3><p class="hint">Confirm a sale once it is paid. Reject it if it was cancelled or never paid. If you do nothing, it is confirmed automatically after ${AUTO_DAYS} days.${more}</p>
      ${mayReview ? '<form id="bulk" method="post" action="/brand/orders/confirm"></form>' : ''}${table([
      ...(mayReview ? [{ label: '', get: (o) => `<input type="checkbox" name="id" value="${o.id}" form="bulk" style="width:auto" aria-label="Select ${esc(o.order_ref)}">`, raw: true }] : []),
      ...base, { label: 'Auto-confirms', get: (o) => kenyaDate(deadline(o)) },
      ...act((o) => `${confirmForm(o.id, 'Confirm')} ${noteForm(o.id, 'reject', 'Reject', 'Reason, e.g. never paid', 'Reject sale')}`),
    ], waiting)}${mayReview ? '<button form="bulk" class="sm" style="margin-top:10px">Confirm selected</button>' : ''}</div>`;
  }
  return out;
}

// ---------------- Creator side ----------------
export async function creatorSales(env, user, t) {
  const [sum, rows] = await Promise.all([
    env.DB.prepare("SELECT COALESCE(SUM(a.commission),0) amt FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.creator_id=? AND o.status='awaiting'").bind(user.id).first(),
    env.DB.prepare(`SELECT o.*, a.commission, w.name AS brand FROM attributions a JOIN orders o ON o.id=a.order_id JOIN workspaces w ON w.id=o.workspace_id
      WHERE a.creator_id=? AND o.status IN ('awaiting','rejected') ORDER BY COALESCE(o.decided_at, o.created_at) DESC LIMIT 100`).bind(user.id).all(),
  ]);
  const badge = (o) => (user.lang === 'sw' ? `<span class="badge ${o.status === 'awaiting' ? 'warn' : 'bad'}">${o.status === 'awaiting' ? 'yanasubiri' : 'yamekataliwa'}</span>` : statusBadge(o.status));
  const state = (o) => {
    if (o.status === 'awaiting') return `<div class="hint">${t.autoBy} ${kenyaDate(deadline(o))}</div>`;
    const why = `<div class="hint">${t.reason}: ${esc(o.reject_reason)}</div>`;
    if (o.dispute_reply) return `${why}<div class="hint">${t.brandReply}: ${esc(o.dispute_reply)}</div>`;
    if (o.dispute_note) return `${why}<div class="hint">${t.disputed}</div>`;
    return `${why}<details><summary>${t.dispute}</summary><form method="post" action="/creator/sales/${o.id}/dispute"><textarea name="note" rows="2" required minlength="3" maxlength="300" placeholder="${esc(t.whyWrong)}" aria-label="${esc(t.whyWrong)}"></textarea><button class="sm danger" style="margin-top:6px">${t.dispute}</button></form></details>`;
  };
  return {
    amount: sum.amt,
    html: `<div class="card"><h3>${t.salesReview}</h3><p class="hint">${t.salesNote}</p>${table([
      { label: '', get: (o) => `<span class="mono">${esc(o.order_ref)}</span><div class="hint">${fmtDate(o.ordered_at)} · ${esc(o.brand)}</div>`, raw: true },
      { label: t.commission, n: 1, get: (o) => kes(o.commission) }, { label: '', get: (o) => badge(o) + state(o), raw: true },
    ], rows.results, t.noReview)}</div>`,
  };
}

export async function disputeRejection(req, env, user, id) {
  const note = str(await form(req), 'note', 300);
  const o = note.length >= 3 && await env.DB.prepare(
    `UPDATE orders SET dispute_note=? WHERE id=? AND status='rejected' AND dispute_note IS NULL
       AND EXISTS (SELECT 1 FROM attributions WHERE order_id=orders.id AND creator_id=?) RETURNING order_ref, workspace_id`
  ).bind(note, id, user.id).first();
  if (!o) return redirect('/creator/earnings');
  await audit(env, { id: user.id, workspace_id: o.workspace_id }, 'order.rejection_disputed', { order_ref: o.order_ref, note });
  const sw = user.lang === 'sw';
  return redirect('/creator/earnings?ok=' + encodeURIComponent(sw ? 'Pingamizi limetumwa kwa chapa.' : 'Dispute sent to the brand.'));
}

// ---------------- Staff ----------------
export async function disputedRejections(env) {
  const rows = (await env.DB.prepare(
    `SELECT o.*, a.commission, u.name AS creator, w.name AS brand FROM orders o JOIN attributions a ON a.order_id=o.id JOIN users u ON u.id=a.creator_id
       JOIN workspaces w ON w.id=o.workspace_id WHERE o.status='rejected' AND o.dispute_note IS NOT NULL ORDER BY o.decided_at DESC LIMIT 100`
  ).all()).results;
  return `<div class="card"><h3>Disputed rejections</h3><p class="hint">Sales a brand rejected and the creator says are real. The brand decides, and its answer is final. Listed here so staff can see how brands handle disputes.</p>${table([
    { label: 'Order', get: (o) => `<span class="mono">${esc(o.order_ref)}</span><div class="hint">${esc(o.brand)} · ${esc(o.creator)}</div>`, raw: true },
    { label: 'Commission', n: 1, get: (o) => kes(o.commission) }, { label: 'Rejected', get: (o) => fmtDate(o.decided_at) },
    { label: 'Brand’s reason', get: (o) => o.reject_reason }, { label: 'Creator says', get: (o) => o.dispute_note },
    { label: 'Brand’s answer', get: (o) => o.dispute_reply || 'Not answered yet' },
  ], rows, 'No disputed rejections.')}</div>`;
}
