// How brands treat creators' sales: the record creators see before joining, and the patterns staff are alerted to.
// Staff can pause a brand. They cannot change its decision on a sale.
import { now, esc, num, kenyaDate, redirect, form, str, audit } from './lib.js';
import { table, statusBadge } from './views.js';
import { sendEmail } from './mail.js';
import { AUTO_DAYS, ANSWER_DAYS, workingDays, CUT } from './rules.js';

const DAY = 86400e3;
const RECORD_DAYS = 180;
const MIN_SALES = 5;       // fewer decided sales than this say little about a brand
const QUIET_CLICKS = 200;  // valid clicks in 30 days with no creator sale at all
const QUIET_TAPS = 20;     // or WhatsApp, call and cart taps
const MAX_REFUSED = 0.3, MAX_SILENT = 0.5;

// ---------------- Record shown to creators ----------------
// Of the creator sales a brand has decided: how many stand as confirmed, and how long the first decisions took.
export async function brandRecords(env, workspaceIds) {
  const { results } = await env.DB.prepare(
    `SELECT o.workspace_id, COUNT(*) n, SUM(o.status='confirmed') good,
        AVG(CASE WHEN o.status<>'refunded' THEN MIN(MAX(COALESCE(o.decided_at,o.created_at)-o.created_at,0),?) END) wait
       FROM orders o JOIN attributions a ON a.order_id=o.id
      WHERE o.workspace_id IN (SELECT value FROM json_each(?)) AND o.status<>'awaiting' AND o.created_at>? GROUP BY o.workspace_id`
  ).bind(AUTO_DAYS * DAY, JSON.stringify([...new Set(workspaceIds)]), now() - RECORD_DAYS * DAY).all();
  return Object.fromEntries(results.map((r) => [r.workspace_id, r]));
}

export function recordLine(r, lang = 'en') {
  const sw = lang === 'sw';
  if (!r || r.n < MIN_SALES) return sw ? `Chapa hii bado haina rekodi: imeamua mauzo chini ya ${MIN_SALES}.` : `No track record yet: this brand has decided fewer than ${MIN_SALES} creator sales.`;
  const pct = Math.floor((r.good / r.n) * 100), d = Math.round((r.wait || 0) / DAY);
  return sw ? `Imethibitisha ${pct}% ya mauzo ${num(r.n)} ya wabunifu katika miezi 6 iliyopita, kwa wastani wa ${d < 1 ? 'chini ya siku moja' : `siku ${d}`}.`
    : `Confirmed ${pct}% of ${num(r.n)} creator sales in the last 6 months, in ${d < 1 ? 'less than a day' : `${d} ${d === 1 ? 'day' : 'days'}`} on average.`;
}

// ---------------- Patterns for staff ----------------
export async function brandFlags(env) {
  const since = now() - 30 * DAY;
  const rows = (await env.DB.prepare(
    `SELECT w.id, w.name, w.status, w.pause_reason, COALESCE(s.sales,0) sales, COALESCE(s.decided,0) decided, COALESCE(s.refused,0) refused, COALESCE(s.silent,0) silent,
        (SELECT COUNT(*) FROM campaigns c JOIN clicks k ON k.campaign_id=c.id WHERE c.workspace_id=w.id AND k.ts>?1 AND k.is_bot=0 AND k.is_duplicate=0) clicks,
        (SELECT COUNT(*) FROM campaigns c JOIN intent_events i ON i.campaign_id=c.id WHERE c.workspace_id=w.id AND i.ts>?1) taps,
        (SELECT COUNT(*) FROM orders o JOIN attributions a ON a.order_id=o.id WHERE o.workspace_id=w.id AND ${CUT()} AND o.dispute_reply IS NULL AND o.disputed_at<?2) late
       FROM workspaces w LEFT JOIN (
         SELECT o.workspace_id, COUNT(*) sales, SUM(o.status<>'awaiting') decided, SUM(o.status IN ('rejected','refunded')) refused, SUM(o.decided_by IS 'auto') silent
           FROM orders o JOIN attributions a ON a.order_id=o.id WHERE o.created_at>?1 GROUP BY o.workspace_id
       ) s ON s.workspace_id=w.id WHERE w.status IN ('active','paused') ORDER BY w.name`
  ).bind(since, workingDays(now(), -ANSWER_DAYS)).all()).results;
  return rows.map((w) => {
    const flags = [];
    if (!w.sales && (w.clicks >= QUIET_CLICKS || w.taps >= QUIET_TAPS)) flags.push(['no_sales', `${num(w.clicks)} clicks and ${num(w.taps)} WhatsApp, call or cart taps, but no creator sales reported`]);
    if (w.decided >= MIN_SALES && w.refused / w.decided > MAX_REFUSED) flags.push(['refused', `${num(w.refused)} of ${num(w.decided)} decided sales rejected or refunded`]);
    if (w.decided >= MIN_SALES && w.silent / w.decided > MAX_SILENT) flags.push(['silent', `${num(w.silent)} of ${num(w.decided)} decided sales were left for ${AUTO_DAYS} days until they confirmed automatically`]);
    if (w.late) flags.push(['late', `${num(w.late)} creator ${w.late === 1 ? 'question' : 'questions'} unanswered after ${ANSWER_DAYS} working days`]);
    return { ...w, flags };
  }).filter((w) => w.flags.length || w.status === 'paused');
}

// Daily: one email to staff about new patterns. The same pattern for the same brand is not repeated for 30 days.
export async function alertStaff(env) {
  const seen = new Set((await env.DB.prepare("SELECT workspace_id || detail AS k FROM audit_log WHERE action='brand.flagged' AND ts>?").bind(now() - 30 * DAY).all()).results.map((r) => r.k));
  const lines = [], fresh = [];
  for (const w of await brandFlags(env)) {
    if (w.status !== 'active') continue;
    for (const [kind, text] of w.flags) {
      if (seen.has(w.id + JSON.stringify({ kind }))) continue;
      fresh.push({ w: w.id, kind });
      lines.push(`${w.name}: ${text}.`);
    }
  }
  if (!fresh.length) return;
  for (const f of fresh) await audit(env, { workspace_id: f.w }, 'brand.flagged', { kind: f.kind });
  await tellStaff(env, {
    kind: 'brand_checks', path: '/admin/checks', subject: `MindAffiliate: ${lines.length} brand ${lines.length === 1 ? 'pattern' : 'patterns'} to check`,
    intro: 'These patterns from the last 30 days are worth a look. They are not proof that a brand did anything wrong.', lines,
  });
}

// One email to everyone in ADMIN_EMAILS: an intro, a list and the staff page to open.
export async function tellStaff(env, { kind, path, subject, intro, lines }) {
  const where = env.GO_BASE ? env.GO_BASE.replace('//go.', '//affiliate.') + path : `Admin: ${path}`;
  const mail = {
    subject, text: `${intro}\n\n${lines.join('\n')}\n\n${where}`,
    html: `<div style="font:16px/1.5 sans-serif;max-width:520px"><p>${intro}</p><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><p>${esc(where)}</p></div>`,
  };
  for (const to of String(env.ADMIN_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const failure = await sendEmail(env, { to, ...mail });
    if (failure) await audit(env, null, 'alert.failed', { kind, detail: failure });
  }
}

export async function checksBody(env) {
  const rows = await brandFlags(env);
  return `<h1>Brand checks (last 30 days)</h1><div class="card"><p class="hint">Unusual patterns, not proof of wrongdoing. Pausing a brand stops new clicks, new creators and new campaigns. It can still report and decide sales, and its decisions stand.</p>${table([
    { label: 'Brand', get: (w) => `${esc(w.name)} ${statusBadge(w.status)}${w.pause_reason ? `<div class="hint">${esc(w.pause_reason)}</div>` : ''}`, raw: true },
    { label: 'What we noticed', get: (w) => (w.flags.length ? w.flags.map(([, t]) => `<div>${esc(t)}</div>`).join('') : '<span class="muted">Nothing now</span>'), raw: true },
    { label: '', get: (w) => (w.status === 'paused' ? `<form method="post" action="/admin/workspaces/${w.id}/resume"><button class="sm">Resume brand</button></form>`
      : `<details><summary>Pause brand</summary><form method="post" action="/admin/workspaces/${w.id}/pause" style="min-width:220px"><label for="why-${w.id}">Reason. The brand sees this.</label><textarea id="why-${w.id}" name="reason" rows="2" required minlength="3" maxlength="300"></textarea><button class="sm danger" style="margin-top:6px">Pause brand</button></form></details>`), raw: true },
  ], rows, 'Nothing unusual.')}</div>`;
}

export async function pauseBrand(req, env, user, id, pause) {
  const back = (k, msg) => redirect(`/admin/checks?${k}=` + encodeURIComponent(msg));
  const reason = pause ? str(await form(req), 'reason', 300) : null;
  if (pause && reason.length < 3) return back('err', 'Write a reason. The brand sees it.');
  const w = await env.DB.prepare('UPDATE workspaces SET status=?, pause_reason=? WHERE id=? AND status=? RETURNING name')
    .bind(pause ? 'paused' : 'active', reason, id, pause ? 'active' : 'paused').first();
  if (!w) return back('err', 'That brand’s status has already changed.');
  await audit(env, { id: user.id, workspace_id: id }, pause ? 'brand.paused' : 'brand.resumed', reason && { reason });
  return back('ok', `${w.name} ${pause ? 'paused' : 'resumed'}.`);
}

export const answerBy = (o) => kenyaDate(workingDays(o.disputed_at || o.decided_at, ANSWER_DAYS));
