// Plans: how many campaigns a brand can have live at once, the staff form that sets it, and what the brand sees.
// The limit is checked only when a campaign is opened or resumed. A plan change never stops a campaign that is live.
import { rid, now, esc, kes, num, kenyaDate, redirect, form, str } from './lib.js';
import { WHATSAPP_CHAT } from './views.js';
import { tellStaff } from './trust.js';

const DAY = 86400e3;
export const EXTRA_FEE = 25000;  // KES a month for one more campaign, agreed with staff
export const REMIND_DAYS = 14;   // plan dates only remind staff: they never switch anything off
const FEE_MONTHS = [1, 3];         // a fee is paid by the month, or for 3 months upfront
const MAX_EXTRA = 50, MAX_FEE = 1e8;

export const PLANS = {
  pilot: { name: 'Pilot', live: 1 },
  track: { name: 'Track', live: 1 },
  track_check: { name: 'Track and check', live: 2 },
  managed: { name: 'Managed', live: 2 },
  enterprise: { name: 'Enterprise', live: 5 },
};
// Workspaces may still hold a plan name from before these existed. They get one live campaign until staff choose a plan.
const isPlan = (p) => Object.hasOwn(PLANS, p);
export const planName = (p) => (isPlan(p) ? PLANS[p].name : p);
export const limitOf = (w) => (isPlan(w.plan) ? PLANS[w.plan].live : 1) + w.extra_campaigns;
const feePeriod = (n) => (n === 1 ? 'a month' : `for ${n} months, paid upfront`);
const campaigns = (n) => `${num(n)} live ${n === 1 ? 'campaign' : 'campaigns'}`;

// A campaign takes a place while it is open and its end date has not passed. One that starts later counts too: creators can already join it.
const LIVE = (p, at) => `${p}.status='active' AND (${p}.ends_at IS NULL OR ${p}.ends_at>${at})`;

export async function planOf(env, workspaceId) {
  const [w, c] = await env.DB.batch([
    env.DB.prepare(`SELECT plan, extra_campaigns, fee, fee_months, plan_until, rate_lock_until,
      (SELECT COUNT(*) FROM campaigns c WHERE c.workspace_id=w.id AND c.status='draft') drafts FROM workspaces w WHERE id=?`).bind(workspaceId),
    env.DB.prepare(`SELECT id, name, ends_at FROM campaigns c WHERE workspace_id=?1 AND ${LIVE('c', '?2')} ORDER BY created_at`).bind(workspaceId, now()),
  ]);
  return { ...w.results[0], live: c.results, limit: limitOf(w.results[0]) };
}

// ---------------- The limit ----------------
const over = (c) => c.ends_at && c.ends_at <= now(); // opening it again takes no place
export const isFull = (plan, c) => !over(c) && plan.live.filter((x) => x.id !== c.id).length >= plan.limit;

// Counts and opens in one statement, so two people opening campaigns at the same moment cannot both take the last place.
export async function openWithinLimit(env, workspaceId, id, limit) {
  return env.DB.prepare(
    `UPDATE campaigns SET status='active' WHERE id=?1 AND workspace_id=?2 AND status IN ('draft','paused')
       AND (ends_at<=?3 OR (SELECT COUNT(*) FROM campaigns o WHERE o.workspace_id=?2 AND o.id<>?1 AND ${LIVE('o', '?3')}) < ?4) RETURNING id`
  ).bind(id, workspaceId, now(), limit).first();
}

const names = (list) => list.map((c) => `“${c.name}”`).join(', ').replace(/, ([^,]*)$/, ' and $1');
export const fullText = (plan) => `Your plan includes ${campaigns(plan.limit)}, and ${names(plan.live)} ${plan.live.length === 1 ? 'is' : 'are'} live now.`;

const askLink = (user, plan) => `${WHATSAPP_CHAT}?text=${encodeURIComponent(`Hi Mindful Marketing, ${user.workspace_name} would like another live campaign on MindAffiliate. We are on the ${planName(plan.plan)} plan with ${campaigns(plan.limit)} included.`)}`;
const askButton = (user, plan, cls = '') => `<a class="btn sm${cls}" href="${esc(askLink(user, plan))}" target="_blank" rel="noopener">Ask for another campaign</a>`;

// Shown where the open or resume button would be.
export function fullNotice(user, plan, c) {
  const n = plan.live.length, toEnd = n - plan.limit + 1;
  const free = n === 1 ? 'that campaign ends' : toEnd === 1 ? 'one of them ends' : toEnd < n ? `${num(toEnd)} of them end` : n === 2 ? 'both end' : 'all of them end';
  return `<div class="flash warn" style="font-weight:400"><b>Your plan includes ${campaigns(plan.limit)}</b><p style="margin:6px 0">${esc(names(plan.live))} ${n === 1 ? 'is' : 'are'} live now. This ${c.status === 'draft' ? 'draft' : 'campaign'} is saved, and you can ${c.status === 'draft' ? 'open' : 'resume'} it when ${free}.</p>
    ${askButton(user, plan)} ${plan.live.map((x) => `<a class="btn sm ghost" href="/brand/campaigns/${x.id}">See ${esc(x.name)}</a>`).join(' ')}
    <p class="hint">Creators and links in your live campaigns are not affected.</p></div>`;
}

// After pausing, this campaign could not be resumed: the others already fill the plan.
export const pauseWarning = (plan, c) => (isFull(plan, c)
  ? `Your plan includes ${campaigns(plan.limit)} and you have ${num(plan.live.length)}. If you pause this one, you cannot resume it until another ends. Creators' clicks stop counting now. Pause it?` : '');

// ---------------- What the brand sees ----------------
export function planCard(user, plan) {
  const n = plan.live.length, money = user.role === 'owner' || user.role === 'finance';
  const facts = money ? [
    plan.fee !== null && `Fee: ${kes(plan.fee)} + VAT ${feePeriod(plan.fee_months)}`,
    plan.plan_until && `${plan.plan === 'pilot' ? 'Pilot until' : 'Paid until'} ${kenyaDate(plan.plan_until)}`,
    plan.rate_lock_until && `Price locked until ${kenyaDate(plan.rate_lock_until)}`,
  ].filter(Boolean) : [];
  const use = n > plan.limit ? `${num(n)} live, your plan includes ${num(plan.limit)}` : `${num(n)} of ${num(plan.limit)} live ${plan.limit === 1 ? 'campaign' : 'campaigns'}`;
  return `<div class="card" id="plan"><h3>${esc(planName(plan.plan))} · ${use}${plan.drafts ? ` · ${num(plan.drafts)} ${plan.drafts === 1 ? 'draft' : 'drafts'}` : ''}</h3>
    <p class="hint">${n > plan.limit ? `${n === 2 ? 'Both' : 'All'} keep running. ` : ''}Your plan includes ${campaigns(plan.limit)} at a time. Drafts, paused and ended campaigns do not count.</p>
    ${facts.length ? `<p class="hint">${facts.join(' · ')}</p>` : ''}${n >= plan.limit ? askButton(user, plan, ' ghost') : ''}</div>`;
}

// ---------------- Staff ----------------
// For the list of brands. Binds: ?1 now, ?2 30 days ago.
export const PLAN_COLUMNS = `(SELECT COUNT(*) FROM campaigns c WHERE c.workspace_id=w.id AND ${LIVE('c', '?1')}) live,
  (SELECT COUNT(DISTINCT a.campaign_id) FROM orders o JOIN attributions a ON a.order_id=o.id WHERE o.workspace_id=w.id AND o.ordered_at>?2 AND o.status IN ('awaiting','confirmed')) selling`;

const dates = (w) => [['plan_until', w.plan === 'pilot' ? 'pilot ends' : 'paid until'], ['rate_lock_until', 'price lock ends']].filter(([k]) => w[k]).map(([k, text]) => ({ kind: k, at: w[k], text }));

export function planCell(w) {
  const limit = limitOf(w);
  const soon = dates(w).filter((d) => d.at < now() + REMIND_DAYS * DAY).map((d) => `<div><span class="badge warn">${d.text} ${kenyaDate(d.at)}</span></div>`).join('');
  return `<b>${esc(planName(w.plan))}</b>${w.extra_campaigns ? ` + ${num(w.extra_campaigns)} extra` : ''}
    <div class="hint">${w.live > limit ? `<span class="badge bad">Over limit: ${num(w.live)} of ${num(limit)}</span>` : `${num(w.live)} of ${num(limit)} live`} · ${num(w.selling)} with sales in 30 days</div>${soon}
    <a href="/admin/workspaces/${w.id}/plan">Change plan</a>`;
}

const FIELDS = ['plan', 'extra_campaigns', 'fee', 'fee_months', 'plan_until', 'rate_lock_until'];
// The plan as one value: a save goes through only if it is still what the staff member saw.
const STATE = `json_array(${FIELDS.join(',')})`;
const stateOf = (w) => JSON.stringify(FIELDS.map((k) => w[k]));

export async function planPage(env, id) {
  const w = await env.DB.prepare(`SELECT w.*, ${PLAN_COLUMNS} FROM workspaces w WHERE w.id=?3`).bind(now(), now() - 30 * DAY, id).first();
  if (!w) return null;
  const known = isPlan(w.plan);
  const options = (known ? '' : `<option value="" selected disabled>${esc(w.plan)} (old name, choose a plan)</option>`)
    + Object.entries(PLANS).map(([k, p]) => `<option value="${k}" data-live="${p.live}"${k === w.plan ? ' selected' : ''}>${p.name} (${campaigns(p.live)})</option>`).join('');
  const date = (k, label, hint) => `<div><label for="${k}">${label}</label><input id="${k}" name="${k}" type="date" value="${kenyaDate(w[k])}"><div class="hint">${hint}</div></div>`;
  return `<p><a href="/admin/workspaces">← Brands</a></p><h1>Plan for ${esc(w.name)}</h1>
  <div class="card"><p>Now: <b>${esc(planName(w.plan))}</b>, ${num(w.live)} of ${num(limitOf(w))} live. ${num(w.selling)} ${w.selling === 1 ? 'campaign' : 'campaigns'} with sales in the last 30 days.</p>
  <form method="post" action="/admin/workspaces/${w.id}/plan" id="plan-form" data-live="${w.live}" data-limit="${limitOf(w)}">
    <input type="hidden" name="seen" value="${esc(stateOf(w))}">
    <div class="row"><div><label for="plan">Plan</label><select id="plan" name="plan" required>${options}</select></div>
    <div><label for="extra_campaigns">Extra live campaigns</label><input id="extra_campaigns" name="extra_campaigns" type="number" min="0" max="${MAX_EXTRA}" step="1" required value="${w.extra_campaigns}"><div class="hint">${kes(EXTRA_FEE)} a month each. Goes back to 0 when you pick another plan.</div></div>
    <div><label for="fee">Agreed fee (KES, before VAT)</label><input id="fee" name="fee" type="number" min="0" max="${MAX_FEE}" step="1" value="${w.fee ?? ''}"><div class="hint">The whole amount for the period, extra campaigns included. Empty if nothing is agreed.</div></div>
    <div><label for="fee_months">The fee covers</label><select id="fee_months" name="fee_months">${FEE_MONTHS.map((n) => `<option value="${n}"${n === w.fee_months ? ' selected' : ''}>${n === 1 ? '1 month' : `${n} months, paid upfront`}</option>`).join('')}</select></div></div>
    <div class="row">${date('plan_until', 'Paid until, or pilot ends', `A reminder only: we email staff ${REMIND_DAYS} days before. Nothing is switched off.`)}${date('rate_lock_until', 'Price locked until', 'Needs an agreed fee.')}</div>
    <label for="reason">Reason for this change</label><textarea id="reason" name="reason" rows="2" required minlength="3" maxlength="300"></textarea>
    <p class="flash warn" id="effect" role="status" hidden style="margin-top:12px"></p>
    <button>Save plan</button><p class="hint">The owner and finance users of this brand see the fee and dates. Every change goes to the audit log.</p></form></div>
  <script>(function(){var f=document.getElementById('plan-form'),p=f.plan,x=f.extra_campaigns,e=document.getElementById('effect'),live=+f.dataset.live,was=+f.dataset.limit;
  function show(){var o=p.selectedOptions[0],to=o&&o.dataset.live?+o.dataset.live+(+x.value||0):was;e.hidden=to===was;e.textContent='The limit goes from '+was+' to '+to+'. This brand has '+live+' live.'+(live>to?' They keep running, but it cannot open another.':'')}
  p.addEventListener('change',function(){x.value=0;show()});x.addEventListener('input',show)})()</script>`;
}

// The end of that day in Kenya, or null when empty. NaN when it is not a date.
const lastMoment = (v) => (v ? Date.parse(v + 'T00:00:00+03:00') + DAY - 1 : null);
const whole = (v) => (/^\d{1,9}$/.test(v) ? Number(v) : NaN);

export async function planUpdate(req, env, user, id) {
  const f = await form(req), back = (msg) => redirect(`/admin/workspaces/${id}/plan?err=` + encodeURIComponent(msg));
  const fee = str(f, 'fee'), months = str(f, 'fee_months') || '1', reason = str(f, 'reason', 300), seen = str(f, 'seen');
  const to = { plan: str(f, 'plan'), extra_campaigns: whole(str(f, 'extra_campaigns')), fee: fee ? whole(fee) : null, fee_months: fee ? Number(months) : 1, plan_until: lastMoment(str(f, 'plan_until')), rate_lock_until: lastMoment(str(f, 'rate_lock_until')) };
  if (!isPlan(to.plan)) return back('Choose a plan.');
  if (!(to.extra_campaigns <= MAX_EXTRA)) return back(`Extra campaigns must be a whole number from 0 to ${MAX_EXTRA}.`);
  if (to.fee !== null && !(to.fee <= MAX_FEE)) return back('Write the fee as a whole number, without commas.');
  if (!FEE_MONTHS.includes(to.fee_months)) return back('Choose how many months the fee covers.');
  if (Number.isNaN(to.plan_until) || Number.isNaN(to.rate_lock_until)) return back('One of the dates is not clear.');
  if (to.rate_lock_until && to.fee === null) return back('A price lock needs the agreed fee.');
  if (reason.length < 3) return back('Write a reason for the change.');
  const w = await env.DB.prepare(`SELECT ${FIELDS.join(',')}, name FROM workspaces WHERE id=?`).bind(id).first();
  if (!w) return redirect('/admin/workspaces?err=' + encodeURIComponent('Brand not found.'));
  if (stateOf(w) !== seen) return back('Someone else changed this plan meanwhile. Check it below, then make your change again.');
  if (stateOf(to) === seen) return back('Nothing was changed.');
  const t = now(), limit = limitOf(to);
  const side = (x) => ({ ...Object.fromEntries(FIELDS.map((k) => [k, k.endsWith('_until') ? kenyaDate(x[k]) || null : x[k]])), limit: limitOf(x) });
  // Both statements check the same state in one transaction, so the change and its log entry are stored together or not at all.
  const [, saved] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO audit_log (id,user_id,workspace_id,action,detail,ts)
      SELECT ?1,?2,w.id,'workspace.plan_changed',json_set(?3,'$.live',(SELECT COUNT(*) FROM campaigns c WHERE c.workspace_id=w.id AND ${LIVE('c', '?4')})),?4 FROM workspaces w WHERE w.id=?5 AND ${STATE}=?6`)
      .bind(rid(), user.id, JSON.stringify({ from: side(w), to: side(to), reason }), t, id, seen),
    env.DB.prepare(`UPDATE workspaces SET plan=?, extra_campaigns=?, fee=?, fee_months=?, plan_until=?, rate_lock_until=? WHERE id=? AND ${STATE}=?`)
      .bind(to.plan, to.extra_campaigns, to.fee, to.fee_months, to.plan_until, to.rate_lock_until, id, seen),
  ]);
  if (!saved.meta.changes) return back('Someone else changed this plan meanwhile. Check it below, then make your change again.');
  const live = (await planOf(env, id)).live.length;
  return redirect('/admin/workspaces?ok=' + encodeURIComponent(`${w.name} is on ${planName(to.plan)} and may have ${campaigns(limit)}.${live > limit ? ` It has ${num(live)} live. They keep running, but it cannot open another.` : ''}`));
}

// Daily: one email about plan dates in the next 14 days, or just passed. Each date is mentioned once.
export async function remindPlanDates(env) {
  const until = now() + REMIND_DAYS * DAY;
  const rows = (await env.DB.prepare("SELECT id, name, plan, plan_until, rate_lock_until FROM workspaces WHERE status<>'suspended' AND (plan_until<?1 OR rate_lock_until<?1) ORDER BY name").bind(until).all()).results;
  if (!rows.length) return;
  const said = new Set((await env.DB.prepare("SELECT workspace_id || detail AS k FROM audit_log WHERE action='plan.reminded'").all()).results.map((r) => r.k));
  const fresh = rows.flatMap((w) => dates(w).filter((d) => d.at < until).map((d) => ({ id: w.id, detail: JSON.stringify({ kind: d.kind, date: kenyaDate(d.at) }), line: `${w.name} (${planName(w.plan)}): ${d.text} ${kenyaDate(d.at)}.` })))
    .filter((x) => !said.has(x.id + x.detail));
  if (!fresh.length) return;
  await env.DB.batch(fresh.map((x) => env.DB.prepare("INSERT INTO audit_log (id,workspace_id,action,detail,ts) VALUES (?,?,'plan.reminded',?,?)").bind(rid(), x.id, x.detail, now())));
  await tellStaff(env, {
    kind: 'plan_dates', path: '/admin/workspaces', subject: `MindAffiliate: ${fresh.length} plan ${fresh.length === 1 ? 'date' : 'dates'} coming up`,
    intro: 'These dates are close or have just passed. Nothing is switched off when they pass: please talk to the brand.', lines: fresh.map((x) => x.line),
  });
}
