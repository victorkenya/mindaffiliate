// Sale decisions. A creator's sale waits as 'awaiting' until the brand confirms or rejects it, or the time limit confirms
// it. Only 'confirmed' sales earn. Turning a sale down always records one of SALE_REASONS, and the creator can question
// that once. The brand's answer is final. Updates work on lists in one query, to stay inside D1's limit per request.
import { now, esc, kes, num, fmtDate, kenyaDate, kenyaTime, redirect, form, str, audit, auditMany } from './lib.js';
import { table, statusBadge } from './views.js';
import { AUTO_DAYS, DISPUTE_DAYS, ANSWER_DAYS, SALE_REASONS, REVERSALS, reasonText } from './rules.js';
import { answerBy } from './trust.js';
import { parseCsv } from './upload.js';

const LIMIT = AUTO_DAYS * 86400e3;
const canQuestion = "status IN ('rejected','refunded') AND dispute_note IS NULL AND decided_at > ?";
const questionLimit = () => now() - DISPUTE_DAYS * 86400e3;

// Counted from when the sale reached MindAffiliate, not the order date, so a late upload still gets its full 14 days.
const deadline = (o) => o.created_at + LIMIT;

const toOrders = (kind, msg) => redirect(`/brand/orders?${kind}=` + encodeURIComponent(msg));
const sales = (n) => `${num(n)} ${n === 1 ? 'sale' : 'sales'}`;

export async function autoConfirm(env) {
  const r = await env.DB.prepare("UPDATE orders SET status='confirmed', decided_at=?, decided_by='auto' WHERE status='awaiting' AND created_at <= ?")
    .bind(now(), now() - LIMIT).run();
  if (r.meta.changes) await audit(env, null, 'orders.auto_confirmed', { count: r.meta.changes });
}

// Returns the sales that changed. `from` lists the statuses a sale may be confirmed from.
export async function confirmSales(env, actor, ids, from) {
  const { results } = await env.DB.prepare(
    `UPDATE orders SET status='confirmed', decided_at=?, decided_by=? WHERE workspace_id=? AND id IN (SELECT value FROM json_each(?))
       AND status IN (SELECT value FROM json_each(?)) RETURNING id, order_ref`
  ).bind(now(), actor.id || 'webhook', actor.workspace_id, JSON.stringify(ids), JSON.stringify(from)).all();
  await auditMany(env, actor, 'order.confirmed', results.map((o) => ({ order_ref: o.order_ref })));
  return results;
}

// Turns sales down: [{id, code, note}]. A waiting sale becomes 'rejected', a confirmed one 'refunded'. Returns the sales that changed.
export async function declineSales(env, actor, items) {
  const { results } = await env.DB.prepare(
    `UPDATE orders SET status=CASE WHEN status='awaiting' AND created_at>?1 THEN 'rejected' ELSE 'refunded' END,
        reason_code=j.value->>'code', reject_reason=j.value->>'note', decided_at=?2, decided_by=?3, dispute_note=NULL, disputed_at=NULL, dispute_reply=NULL
       FROM json_each(?4) j WHERE orders.id=j.value->>'id' AND workspace_id=?5
        AND ((status='awaiting' AND created_at>?1) OR (status IN ('awaiting','confirmed') AND j.value->>'code' IN (SELECT value FROM json_each(?6))))
      RETURNING id, order_ref, status, reason_code, reject_reason`
  ).bind(now() - LIMIT, now(), actor.id || 'webhook', JSON.stringify(items), actor.workspace_id, JSON.stringify(REVERSALS)).all();
  for (const s of ['rejected', 'refunded']) {
    await auditMany(env, actor, 'order.' + s, results.filter((o) => o.status === s).map((o) => ({ order_ref: o.order_ref, reason: o.reason_code, note: o.reject_reason || undefined })));
  }
  return results;
}

export async function confirmMany(req, env, user) {
  const ids = (await form(req)).getAll('id').filter((v) => typeof v === 'string').slice(0, 200);
  const n = (await confirmSales(env, user, ids, ['awaiting'])).length;
  return n ? toOrders('ok', `${sales(n)} confirmed.`) : toOrders('err', 'Tick the sales you want to confirm.');
}

export async function saleDecision(req, env, user, id, action) {
  if (action === 'confirm') {
    return (await confirmSales(env, user, [id], ['awaiting', 'rejected', 'refunded'])).length ? toOrders('ok', 'Sale confirmed. The creator earns the commission.')
      : toOrders('err', 'That sale can no longer be confirmed.');
  }
  const f = await form(req), note = str(f, 'note', 300);
  if (action === 'reject') {
    const code = str(f, 'reason');
    if (!Object.hasOwn(SALE_REASONS, code)) return toOrders('err', 'Pick a reason from the list. The creator will see it.');
    const o = await env.DB.prepare("SELECT 1 FROM orders WHERE id=? AND workspace_id=? AND status='awaiting' AND created_at>?").bind(id, user.workspace_id, now() - LIMIT).first();
    if (!o || !(await declineSales(env, user, [{ id, code, note }])).length) return toOrders('err', `That sale can no longer be rejected. Sales are confirmed automatically after ${AUTO_DAYS} days. If it was later cancelled or returned, record that as its final result.`);
    return toOrders('ok', `Sale rejected. The creator sees your reason and can question it once, for ${DISPUTE_DAYS} days.`);
  }
  if (note.length < 3) return toOrders('err', 'Write an answer. The creator will see it.');
  const o = await env.DB.prepare("UPDATE orders SET dispute_reply=? WHERE id=? AND workspace_id=? AND status IN ('rejected','refunded') AND dispute_note IS NOT NULL AND dispute_reply IS NULL RETURNING order_ref")
    .bind(note, id, user.workspace_id).first();
  if (!o) return toOrders('err', 'That question is already closed.');
  await audit(env, user, 'order.dispute_answered', { order_ref: o.order_ref, note });
  return toOrders('ok', 'Decision kept. The creator sees your answer.');
}

// ---------------- Final results from the sales team ----------------
// Words a shop or a sales team may use, mapped to 'paid' or a reason code.
const RESULTS = { paid: 'paid', confirmed: 'paid', delivered: 'paid', completed: 'paid', refunded: 'returned', return: 'returned', refund: 'returned', chargeback: 'returned', canceled: 'cancelled', unpaid: 'cancelled' };
export function resultOf(word) {
  const w = String(word || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return Object.hasOwn(RESULTS, w) ? RESULTS[w] : Object.hasOwn(SALE_REASONS, w) ? w : null;
}

export async function recordResults(req, env, user) {
  const f = await form(req);
  let rows = [{ order_ref: str(f, 'order_ref', 120), status: str(f, 'result'), note: str(f, 'note', 300) }];
  const list = str(f, 'list', 200000);
  if (list) rows = parseCsv(/^[^\n]*order_(ref|id)/i.test(list) ? list : 'order_ref,result,note\n' + list).rows.slice(0, 1000);
  rows = rows.map((r) => ({ ref: String(r.order_ref || '').trim(), result: resultOf(r.status), note: String(r.note || '').slice(0, 300) })).filter((r) => r.ref);
  if (!rows.length) return toOrders('err', 'Add an order number and its result.');
  const known = Object.fromEntries((await env.DB.prepare('SELECT id, order_ref FROM orders WHERE workspace_id=? AND order_ref IN (SELECT value FROM json_each(?))')
    .bind(user.workspace_id, JSON.stringify(rows.map((r) => r.ref))).all()).results.map((o) => [o.order_ref, o.id]));
  const last = new Map(rows.filter((r) => r.result && Object.hasOwn(known, r.ref)).map((r) => [r.ref, r])); // the last line for an order wins
  const paid = [], declined = [];
  for (const r of last.values()) (r.result === 'paid' ? paid : declined).push({ id: known[r.ref], code: r.result, note: r.note });
  const p = paid.length ? (await confirmSales(env, user, paid.map((x) => x.id), ['awaiting', 'rejected', 'refunded'])).length : 0;
  const d = declined.length ? (await declineSales(env, user, declined)).length : 0;
  const same = last.size - p - d;
  const show = (l) => l.slice(0, 5).map((r) => r.ref).join(', ') + (l.length > 5 ? ` and ${l.length - 5} more` : '');
  const unknown = rows.filter((r) => !Object.hasOwn(known, r.ref)), unclear = rows.filter((r) => !r.result);
  const msg = [
    p || d ? `Recorded: ${num(p)} paid, ${num(d)} cancelled, returned or rejected.` : 'Nothing changed.',
    same ? `${sales(same)} already had that result, or can no longer be changed that way. A confirmed sale can only be cancelled or returned.` : '',
    unknown.length ? `Not found: ${show(unknown)}. Add the sale first.` : '', unclear.length ? `Result not understood: ${show(unclear)}.` : '',
  ].filter(Boolean).join(' ');
  return toOrders(p || d ? 'ok' : 'err', msg);
}

const reasonOptions = Object.entries(SALE_REASONS).map(([k, v]) => `<option value="${k}">${esc(v.en)}</option>`).join('');

export const resultsCard = () => `<div class="card"><h3>Record final results</h3><p class="hint">Your sales team’s final word on each order: paid, cancelled or returned. Creators see the result and the reason.</p>
  <form method="post" action="/brand/orders/results"><div class="row"><div><label for="res-ref">Order ID or M-Pesa reference</label><input id="res-ref" name="order_ref" required maxlength="120"></div>
    <div><label for="res-result">Result</label><select id="res-result" name="result"><option value="paid">Paid</option>${reasonOptions}</select></div></div>
    <label for="res-note">Note for the creator (optional)</label><input id="res-note" name="note" maxlength="300"><button>Save result</button></form>
  <details style="margin-top:10px"><summary>Record many at once</summary><form method="post" action="/brand/orders/results"><label for="res-list">One order per line: <code>order_ref,result,note</code></label>
    <textarea id="res-list" name="list" required placeholder="1001,paid&#10;1002,cancelled,Never collected&#10;1003,returned,Faulty"></textarea><button>Save results</button></form></details></div>`;

// ---------------- Brand side ----------------
// Why the sale was matched to this creator.
const evidence = (o, t = { byCode: 'Code used', byClick: 'Link tapped' }) => `<div class="hint">${[
  o.method === 'code' ? `${t.byCode}: <span class="mono">${esc(o.code)}</span>` : '', o.click_ts ? `${t.byClick}: ${kenyaTime(o.click_ts)}, ${esc(o.click_platform)}` : '',
].filter(Boolean).join(' · ')}</div>`;
const CLICK = 'k.ts AS click_ts, k.platform AS click_platform', CLICK_JOIN = 'LEFT JOIN clicks k ON k.id=o.click_id AND k.membership_id=a.membership_id';

const noteForm = (id, action, summary, placeholder, button) => `<details><summary>${summary}</summary>
  <form method="post" action="/brand/orders/${id}/${action}" style="min-width:200px"><textarea name="note" rows="2" required minlength="3" maxlength="300" placeholder="${placeholder}" aria-label="${placeholder}"></textarea><button class="sm danger" style="margin-top:6px">${button}</button></form></details>`;
const rejectForm = (id) => `<details><summary>Reject</summary><form method="post" action="/brand/orders/${id}/reject" style="min-width:200px"><select name="reason" required aria-label="Reason"><option value="">Pick a reason</option>${reasonOptions}</select>
  <textarea name="note" rows="2" maxlength="300" style="margin-top:6px" placeholder="Details for the creator (optional)" aria-label="Details for the creator (optional)"></textarea><button class="sm danger" style="margin-top:6px">Reject sale</button></form></details>`;
const confirmForm = (id, label) => `<form class="inline" method="post" action="/brand/orders/${id}/confirm"><button class="sm">${label}</button></form>`;

// The brand's to-do list on the Sales page: creators' questions first, then sales waiting for an answer.
export async function reviewCards(env, user, mayReview) {
  const list = async (where, order) => (await env.DB.prepare(
    `SELECT o.*, a.commission, a.method, u.name AS creator, c.name AS campaign, ${CLICK} FROM orders o JOIN attributions a ON a.order_id=o.id
       JOIN users u ON u.id=a.creator_id JOIN campaigns c ON c.id=a.campaign_id ${CLICK_JOIN}
      WHERE o.workspace_id=? AND ${where} ORDER BY ${order} LIMIT 200`
  ).bind(user.workspace_id).all()).results;
  const [waiting, disputed, total] = await Promise.all([
    list("o.status='awaiting'", 'o.created_at'),
    list("o.status IN ('rejected','refunded') AND o.dispute_note IS NOT NULL AND o.dispute_reply IS NULL", 'o.disputed_at'),
    env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE workspace_id=? AND status='awaiting'").bind(user.workspace_id).first(),
  ]);
  const base = [
    { label: 'Order', get: (o) => `<span class="mono">${esc(o.order_ref)}</span><div class="hint">${fmtDate(o.ordered_at)} · ${esc(o.source)}</div>`, raw: true },
    { label: 'Creator', get: (o) => `${esc(o.creator)}<div class="hint">${esc(o.campaign)}</div>${evidence(o)}`, raw: true },
    { label: 'Value', n: 1, get: (o) => kes(o.value) }, { label: 'Commission', n: 1, get: (o) => kes(o.commission) },
  ];
  const act = (get) => (mayReview ? [{ label: '', get, raw: true }] : []);
  let out = '';
  if (disputed.length) {
    out += `<div class="card"><h3>Creators question these decisions (${disputed.length})</h3><p class="hint">The creator says these sales are real. Check your records, then confirm the sale or keep your decision and explain why. Answer within ${ANSWER_DAYS} working days. Your answer is final, and the creator will see it.</p>${table([...base,
      { label: 'Your reason', get: (o) => reasonText(o) }, { label: 'Creator says', get: (o) => o.dispute_note }, { label: 'Answer by', get: answerBy },
      ...act((o) => `${confirmForm(o.id, 'Confirm sale')} ${noteForm(o.id, 'keep', 'Keep decision', 'Your answer to the creator', 'Keep decision')}`),
    ], disputed)}</div>`;
  }
  if (waiting.length) {
    const more = total.n > waiting.length ? ` Showing the oldest ${num(waiting.length)}.` : '';
    out += `<div class="card"><h3>Awaiting your confirmation (${num(total.n)})</h3><p class="hint">Confirm a sale once it is paid. Reject it if it was cancelled or never paid. If you do nothing, it is confirmed automatically after ${AUTO_DAYS} days.${more}</p>
      ${mayReview ? '<form id="bulk" method="post" action="/brand/orders/confirm"></form>' : ''}${table([
      ...(mayReview ? [{ label: '', get: (o) => `<input type="checkbox" name="id" value="${o.id}" form="bulk" style="width:auto" aria-label="Select ${esc(o.order_ref)}">`, raw: true }] : []),
      ...base, { label: 'Auto-confirms', get: (o) => kenyaDate(deadline(o)) },
      ...act((o) => `${confirmForm(o.id, 'Confirm')} ${rejectForm(o.id)}`),
    ], waiting)}${mayReview ? '<button form="bulk" class="sm" style="margin-top:10px">Confirm selected</button>' : ''}</div>`;
  }
  return out;
}

// ---------------- Creator side ----------------
const creatorRows = (env, user, where, order) => env.DB.prepare(
  `SELECT o.*, a.commission, a.method, w.name AS brand, ${CLICK} FROM attributions a JOIN orders o ON o.id=a.order_id JOIN workspaces w ON w.id=o.workspace_id ${CLICK_JOIN}
    WHERE a.creator_id=? AND ${where} ORDER BY ${order} LIMIT 100`
).bind(user.id).all();

const badge = (o, user, t) => (user.lang === 'sw' ? `<span class="badge ${{ awaiting: 'warn', rejected: 'bad', refunded: 'mute' }[o.status] || ''}">${t.saleStatus[o.status]}</span>` : statusBadge(o.status));

// What happened to the sale, why, and what the creator can still do about it.
function saleState(o, user, t, withForm) {
  if (o.status === 'awaiting') return `<div class="hint">${t.autoBy} ${kenyaDate(deadline(o))}</div>`;
  if (o.status === 'confirmed') return o.decided_by === 'auto' ? `<div class="hint">${t.wasAuto}</div>` : '';
  const text = reasonText(o, user.lang === 'sw' ? 'sw' : 'en');
  const why = text ? `<div class="hint">${t.reason}: ${esc(text)}</div>` : '';
  if (o.dispute_reply) return `${why}<div class="hint">${t.brandReply}: ${esc(o.dispute_reply)}</div>`;
  if (o.dispute_note) return `${why}<div class="hint">${t.disputed} ${t.answerBy} ${answerBy(o)}</div>`;
  if (!withForm || !(o.decided_at > questionLimit())) return why;
  return `${why}<div class="hint">${t.questionBy} ${kenyaDate(o.decided_at + DISPUTE_DAYS * 86400e3)}</div><details><summary>${t.dispute}</summary><form method="post" action="/creator/sales/${o.id}/dispute"><textarea name="note" rows="2" required minlength="3" maxlength="300" placeholder="${esc(t.whyWrong)}" aria-label="${esc(t.whyWrong)}"></textarea><button class="sm danger" style="margin-top:6px">${t.dispute}</button></form></details>`;
}

const saleTable = (rows, user, t, withForm, empty) => table([
  { label: '', get: (o) => `<span class="mono">${esc(o.order_ref)}</span><div class="hint">${fmtDate(o.ordered_at)} · ${esc(o.brand)}</div>${evidence(o, t)}`, raw: true },
  { label: t.commission, n: 1, get: (o) => kes(o.commission) }, { label: '', get: (o) => badge(o, user, t) + saleState(o, user, t, withForm), raw: true },
], rows, empty);

// Sales that do not earn, or not yet, with the form to question a decision.
export async function creatorSales(env, user, t) {
  const [sum, rows] = await Promise.all([
    env.DB.prepare("SELECT COALESCE(SUM(a.commission),0) amt FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.creator_id=? AND o.status='awaiting'").bind(user.id).first(),
    creatorRows(env, user, "o.status IN ('awaiting','rejected','refunded')", 'COALESCE(o.decided_at, o.created_at) DESC'),
  ]);
  return { amount: sum.amt, html: `<div class="card"><h3>${t.salesReview}</h3><p class="hint">${t.salesNote}</p>${saleTable(rows.results, user, t, true, t.noReview)}</div>` };
}

// Every sale matched to the creator, with what matched it.
export async function salesEvidence(env, user, t) {
  const rows = (await creatorRows(env, user, '1', 'o.created_at DESC')).results;
  return `<div class="card"><h3>${t.allSales}</h3><p class="hint">${t.allSalesNote}</p>${saleTable(rows, user, t, false, t.noSales)}</div>`;
}

export async function openQuestions(env, user) {
  return (await env.DB.prepare(`SELECT COUNT(*) n FROM orders JOIN attributions a ON a.order_id=orders.id WHERE a.creator_id=? AND ${canQuestion}`).bind(user.id, questionLimit()).first()).n;
}

export async function disputeRejection(req, env, user, id) {
  const note = str(await form(req), 'note', 300);
  const o = note.length >= 3 && await env.DB.prepare(
    `UPDATE orders SET dispute_note=?, disputed_at=? WHERE id=? AND ${canQuestion}
       AND EXISTS (SELECT 1 FROM attributions WHERE order_id=orders.id AND creator_id=?) RETURNING order_ref, workspace_id`
  ).bind(note, now(), id, questionLimit(), user.id).first();
  const sw = user.lang === 'sw';
  if (!o) return redirect('/creator/earnings?err=' + encodeURIComponent(sw ? 'Uamuzi huo hauwezi kupingwa tena.' : 'That decision can no longer be questioned.'));
  await audit(env, { id: user.id, workspace_id: o.workspace_id }, 'order.rejection_disputed', { order_ref: o.order_ref, note });
  return redirect('/creator/earnings?ok=' + encodeURIComponent(sw ? 'Pingamizi limetumwa kwa chapa.' : 'Your question was sent to the brand.'));
}

// ---------------- Staff ----------------
export async function disputedRejections(env) {
  const rows = (await env.DB.prepare(
    `SELECT o.*, a.commission, u.name AS creator, w.name AS brand FROM orders o JOIN attributions a ON a.order_id=o.id JOIN users u ON u.id=a.creator_id
       JOIN workspaces w ON w.id=o.workspace_id WHERE o.status IN ('rejected','refunded') AND o.dispute_note IS NOT NULL ORDER BY o.decided_at DESC LIMIT 100`
  ).all()).results;
  return `<div class="card"><h3>Questioned decisions</h3><p class="hint">Sales a brand rejected or refunded and the creator says are real. The brand decides, and its answer is final. Listed here so staff can see how brands handle questions.</p>${table([
    { label: 'Order', get: (o) => `<span class="mono">${esc(o.order_ref)}</span><div class="hint">${esc(o.brand)} · ${esc(o.creator)}</div>`, raw: true },
    { label: 'Commission', n: 1, get: (o) => kes(o.commission) }, { label: 'Decided', get: (o) => fmtDate(o.decided_at) },
    { label: 'Brand’s reason', get: (o) => reasonText(o) }, { label: 'Creator says', get: (o) => o.dispute_note },
    { label: 'Brand’s answer', get: (o) => o.dispute_reply || `Due by ${answerBy(o)}` },
  ], rows, 'No questioned decisions.')}</div>`;
}
