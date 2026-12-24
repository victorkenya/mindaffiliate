// The rules a brand agrees to before a campaign opens, and the test that proves its tracking works.
// The brand decides whether a sale happened. These rules decide which creator gets the credit, and for how much.
import { rid, now, esc, kes, str, kenyaDate } from './lib.js';
import { copyField } from './views.js';

const DAY = 86400e3;
export const AUTO_DAYS = 14;    // no answer by then: the sale is confirmed
export const DISPUTE_DAYS = 14; // a creator can question a decision this long
export const ANSWER_DAYS = 10;  // working days the brand has to answer; public holidays are not taken out

// The only reasons a creator's sale can be turned down. The keys are stored in orders.reason_code.
export const SALE_REASONS = {
  cancelled: { en: 'Cancelled or never paid', sw: 'Agizo lilifutwa au halikulipwa' },
  returned: { en: 'Returned, refunded or charged back', sw: 'Bidhaa ilirudishwa au pesa zilirejeshwa' },
  duplicate: { en: 'Duplicate of another order', sw: 'Agizo limerudiwa' },
  not_found: { en: 'Not in the brand’s order records', sw: 'Agizo halipo kwenye rekodi za chapa' },
  fake: { en: 'Test, fake or fraudulent order', sw: 'Agizo la majaribio, bandia au la ulaghai' },
  own_order: { en: 'Ordered by the creator', sw: 'Agizo lilifanywa na mbunifu mwenyewe' },
};
// Once a sale is confirmed, only these can reverse it.
export const REVERSALS = ['cancelled', 'returned'];

// A decision that cost the creator commission, which they can question: turned down, or partly returned. `p` is the table prefix.
export const CUT = (p = 'o.') => `(${p}status IN ('rejected','refunded') OR ${p}returned_value > 0)`;
export const CUT_AT = (p = 'o.') => `CASE WHEN ${p}status IN ('rejected','refunded') THEN ${p}decided_at ELSE ${p}returned_at END`;
export const isCut = (o) => ['rejected', 'refunded'].includes(o.status) || o.returned_value > 0;
export const isPartReturn = (o) => o.returned_value > 0 && ['awaiting', 'confirmed'].includes(o.status);

export const reasonText = (o, lang = 'en') => [SALE_REASONS[o.reason_code]?.[lang], o.reject_reason].filter(Boolean).join(': ');

// Working days from a date, forwards or backwards, counted in Kenyan time.
export function workingDays(ts, n) {
  let t = ts;
  for (let left = Math.abs(n); left > 0;) {
    t += Math.sign(n) * DAY;
    const d = new Date(t + 3 * 3600e3).getUTCDay();
    if (d !== 0 && d !== 6) left--;
  }
  return t;
}

export function parseRules(f) {
  const type = str(f, 'rule_type') === 'flat' ? 'flat' : 'percent';
  const value = Math.max(0, Number(str(f, 'rule_value')) || 0);
  return {
    rule_type: type, rule_value: type === 'percent' ? Math.min(value, 100) : value,
    window_days: Math.min(90, Math.max(1, Math.round(Number(str(f, 'window_days')) || 30))),
  };
}

const days = (n, lang) => (lang === 'sw' ? `siku ${n}` : `${n} ${n === 1 ? 'day' : 'days'}`);
const rate = (r, lang) => (r.rule_type === 'percent' ? `${r.rule_value}%` : kes(r.rule_value)) + (lang === 'sw'
  ? (r.rule_type === 'percent' ? ' ya kila mauzo yaliyothibitishwa' : ' kwa kila mauzo yaliyothibitishwa')
  : (r.rule_type === 'percent' ? ' of each confirmed sale' : ' per confirmed sale'));

// The same list for the brand that accepts it and the creators who work under it.
export function ruleList(c, lang = 'en') {
  const reasons = Object.values(SALE_REASONS).map((r) => r[lang].toLowerCase()).join('; ');
  const items = lang === 'sw' ? [
    `Kamisheni ni ${rate(c, lang)}.`,
    `Mauzo huhesabiwa hadi ${days(c.window_days, lang)} baada ya mteja kubofya kiungo cha mbunifu.`,
    'Nambari ya punguzo hutangulia mbofyo: mbunifu ambaye nambari yake ilitumika ndiye anayepata mauzo.',
    `Chapa huthibitisha au hukataa kila mauzo. Isipojibu ndani ya siku ${AUTO_DAYS}, mauzo huthibitishwa yenyewe.`,
    `Mauzo yanaweza kukataliwa kwa sababu hizi tu: ${reasons}. Yakishathibitishwa, yanaweza kubatilishwa tu yakifutwa au yakirudishwa.`,
    'Mteja akirudisha sehemu ya agizo, kamisheni ya asilimia huhesabiwa kwa alichobaki nacho. Kiasi maalum kwa kila mauzo hakibadiliki.',
    `Mbunifu anaweza kupinga uamuzi mara moja, ndani ya siku ${DISPUTE_DAYS}. Chapa hujibu ndani ya siku ${ANSWER_DAYS} za kazi, na jibu lake ni la mwisho.`,
    'Mabadiliko ya sheria hizi hutumika tu kwa mauzo yatakayofanyika baadaye.',
  ] : [
    `Commission is ${rate(c, lang)}.`,
    `A sale counts for up to ${days(c.window_days, lang)} after the buyer taps a creator’s link.`,
    'A discount code beats a click: the creator whose code was used gets the sale.',
    `The brand confirms or rejects each sale. With no answer in ${AUTO_DAYS} days, the sale is confirmed automatically.`,
    `A sale can be rejected only for these reasons: ${reasons}. Once confirmed, only a cancellation or a return can reverse it.`,
    'If part of an order is returned, percentage commission is worked out on what the buyer kept. A fixed amount per sale does not change.',
    `A creator can question a decision once, within ${DISPUTE_DAYS} days. The brand answers within ${ANSWER_DAYS} working days, and its answer is final.`,
    'Changes to these rules apply only to sales made after the change.',
  ];
  return `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
}

// ---------------- Versions ----------------
// Each acceptance is a row in rule_versions. A sale follows the version in force when it was made, however late it is
// reported. A sale with only a date follows the rules that day began with. Campaigns opened before versions existed
// have none, and use the values on the campaign.
export const VERSIONS = `(SELECT json_group_array(json_object('rule_type',v.rule_type,'rule_value',v.rule_value,'window_days',v.window_days,'accepted_at',v.accepted_at))
  FROM rule_versions v WHERE v.campaign_id=c.id) AS versions`;
export const versionsOf = (c) => JSON.parse(c.versions || '[]').sort((a, b) => a.accepted_at - b.accepted_at);

export function applyRules(c, when) {
  const all = versionsOf(c);
  if (!all.length) return c;
  const { rule_type, rule_value, window_days } = all.findLast((v) => v.accepted_at <= when.from) || all[0];
  return { ...c, rule_type, rule_value, window_days };
}

export async function acceptRules(env, user, c, r) {
  const add = (rules, at, by) => env.DB.prepare('INSERT INTO rule_versions (id,campaign_id,rule_type,rule_value,window_days,accepted_by,accepted_at) VALUES (?,?,?,?,?,?,?)')
    .bind(rid(), c.id, rules.rule_type, rules.rule_value, rules.window_days, by, at);
  const stmts = [];
  if (c.status === 'draft') stmts.push(env.DB.prepare('DELETE FROM rule_versions WHERE campaign_id=?').bind(c.id)); // nobody has worked under it yet
  else if (!c.accepted_at) stmts.push(add(c, c.created_at, null)); // opened before this step existed: keep its old rules on record
  stmts.push(add(r, now(), user.id));
  stmts.push(env.DB.prepare('UPDATE campaigns SET rule_type=?, rule_value=?, window_days=? WHERE id=?').bind(r.rule_type, r.rule_value, r.window_days, c.id));
  await env.DB.batch(stmts);
}

export function ruleHistory(c, lang = 'en') {
  const versions = versionsOf(c);
  if (versions.length < 2) return '';
  return `<p class="hint">${lang === 'sw' ? 'Mabadiliko' : 'Changes'}: ${versions.map((v) => `${kenyaDate(v.accepted_at)}: ${esc(rate(v, lang))}, ${days(v.window_days, lang)}`).join(' → ')}</p>`;
}

// ---------------- Tracking test ----------------
// The brand opens a test link, orders on its own site, and its shop sends that order to the webhook. A click ID that
// comes back proves the snippet kept it and the shop passes it on. Test orders are never saved as sales.
export const newTestClick = () => 'test' + rid(12);
const testCode = (c) => `${c.code_prefix}-SITETEST-${c.test_click.slice(4, 8).toUpperCase()}`;

function testLink(c) {
  const u = new URL(c.landing_url);
  u.searchParams.set('ma_click', c.test_click);
  u.searchParams.set('ma_code', testCode(c));
  u.searchParams.set('ma_days', '1');
  return u.toString();
}

// Returns null for a normal order.
export async function siteTest(env, workspaceId, o) {
  const click = String(o?.click_id || '').trim(), code = String(o?.code || '').trim().toUpperCase();
  if (!click.startsWith('test') && !code.includes('-SITETEST-')) return null;
  const c = await env.DB.prepare(
    `SELECT id, test_click FROM campaigns WHERE workspace_id=?1 AND (test_click=?2 OR upper(code_prefix || '-SITETEST-' || substr(test_click,5,4))=?3)
      ORDER BY test_click=?2 DESC LIMIT 1`
  ).bind(workspaceId, click, code).first();
  if (!c) return null;
  const problem = c.test_click !== click ? 'The test order arrived with the discount code but without the click ID. Send the hidden ma_click field as click_id.'
    : !String(o.order_ref || '').trim() ? 'The test order arrived without an order_ref.'
    : !(Number(o.value) > 0) ? 'The test order arrived without a value above 0, so commission could not be worked out.' : null;
  await env.DB.prepare('UPDATE campaigns SET test_note=?, test_passed_at=COALESCE(?, test_passed_at) WHERE id=?').bind(problem, problem ? null : now(), c.id).run();
  return problem ? { status: 'test', tracking: 'incomplete', error: problem } : { status: 'test', tracking: 'ok' };
}

// ---------------- Opening a campaign ----------------
export function blockers(c) {
  const out = [];
  if (!c.accepted_at) out.push('accept the campaign rules');
  if (!c.channel) out.push('choose how sales reach you');
  else if (c.channel === 'website' && !c.test_passed_at) out.push('send a successful test order from your website');
  return out;
}

export const ruleFields = (c) => `<div class="row"><div><label for="rule_type">Commission rule</label><select id="rule_type" name="rule_type"><option value="percent">Percent of sale value</option><option value="flat"${c.rule_type === 'flat' ? ' selected' : ''}>Flat KES per confirmed sale or lead</option></select></div>
    <div><label for="rule_value">Rate (% or KES)</label><input id="rule_value" name="rule_value" type="number" step="0.01" min="0" required value="${c.rule_value}"></div>
    <div><label for="window_days">Click window (days)</label><input id="window_days" name="window_days" type="number" min="1" max="90" value="${c.window_days}"></div></div>`;

const check = 'display:flex;gap:8px;align-items:flex-start;font-weight:500';

function acceptForm(c, user, button) {
  return `<form method="post" action="/brand/campaigns/${c.id}/rules">${ruleFields(c)}
    <label style="${check}"><input type="checkbox" name="accept" value="yes" required style="width:auto;margin-top:3px"> <span>For ${esc(user.workspace_name)}, I accept these rules and will report the result of every sale a creator brings.</span></label>
    <button class="sm" style="margin-top:10px">${button}</button></form>`;
}

export function rulesCard(c, user, mayEdit) {
  const accepted = c.accepted_at ? `<p class="hint">Accepted ${kenyaDate(c.accepted_at)}${c.accepted_name ? ` by ${esc(c.accepted_name)}` : ''}.</p>` : '';
  const draft = c.status === 'draft';
  const form = !mayEdit ? '' : c.accepted_at
    ? `<details><summary>Change the commission or click window</summary>${draft ? '' : '<p class="hint">Applies only to sales made after you save. Creators see the change and its date.</p>'}${acceptForm(c, user, 'Accept and save')}</details>`
    : acceptForm(c, user, 'Accept the rules');
  return `<div class="card" id="rules"><h3>${draft ? '1. ' : ''}Campaign rules ${c.accepted_at ? '<span class="badge">accepted</span>' : '<span class="badge warn">not accepted yet</span>'}</h3>
    <p class="hint">You decide whether a sale happened. These rules decide which creator is credited. Creators see the same list.</p>${ruleList(c)}${accepted}${ruleHistory(c)}${form}</div>`;
}

export function trackingCard(c, mayEdit) {
  const draft = c.status === 'draft';
  const done = c.channel === 'codes' || c.test_passed_at;
  const choose = mayEdit && (c.status !== 'active' || !c.channel) ? `<form method="post" action="/brand/campaigns/${c.id}/channel">
    <label style="${check}"><input type="radio" name="channel" value="website" required${c.channel === 'website' ? ' checked' : ''} style="width:auto;margin-top:3px"> <span>On our website. Orders are sent to MindAffiliate automatically.</span></label>
    <label style="${check}"><input type="radio" name="channel" value="codes"${c.channel === 'codes' ? ' checked' : ''} style="width:auto;margin-top:3px"> <span>Only on WhatsApp, by phone or in a shop. We ask each buyer for the creator’s code and record the sale.</span></label>
    <button class="sm ghost" style="margin-top:8px">Save</button></form>` : '';
  let body = '';
  if (c.channel === 'codes') body = '<p>Sales are matched by discount code. Record every sale and its result on the <a href="/brand/orders">Sales</a> page.</p>';
  if (c.channel === 'website') {
    body = `${c.test_passed_at ? `<p>Test order received ${kenyaDate(c.test_passed_at)}. The click ID came through.</p>` : ''}${c.test_note ? `<div class="flash err">${esc(c.test_note)}</div>` : ''}
      <details${c.test_passed_at ? '' : ' open'}><summary>${c.test_passed_at ? 'Test again' : 'Send a test order'}</summary><ol><li>Finish <a href="/brand/setup">Tracking setup</a>: the snippet on your site, and orders sent to the webhook.</li>
      <li>Open this link and place an order on your site, as a buyer would.${copyField('testlink', testLink(c))}</li>
      <li>Reload this page once the order is sent. It is not saved as a sale.</li></ol></details>`;
  }
  return `<div class="card" id="tracking"><h3>${draft ? '2. ' : ''}Where buyers order ${done ? '<span class="badge">ready</span>' : '<span class="badge warn">not ready yet</span>'}</h3>${body}${c.channel && choose ? `<details><summary>Change this</summary>${choose}</details>` : choose}</div>`;
}
