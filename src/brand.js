// Brand portal (brand_user login). Every query is scoped to the user's workspace.
import {
  rid, now, esc, kes, num, fmtDate, kenyaDate, html, redirect, form, str, validUrl, upperCode, audit,
  periodEnd, currentPeriod, hashPassword, normEmail,
} from './lib.js';
import { layout, copyField, kpi, table, bars, statusBadge } from './views.js';
import { reviewCards, saleDecision, confirmMany, recordResults, resultsCard } from './confirm.js';
import { AUTO_DAYS, VERSIONS, CUT, isPartReturn, reasonText, parseRules, ruleFields, acceptRules, rulesCard, trackingCard, blockers, newTestClick } from './rules.js';
import { brandRecords, recordLine } from './trust.js';
import { ingestOrder, fixCode, PLATFORMS, REASONS } from './track.js';
import { readOrders, skippedText } from './upload.js';
import { closingBadge, closingCreators } from './closing.js';
import { alertBrand } from './alerts.js';
import { planOf, planCard, isFull, fullText, fullNotice, pauseWarning, openWithinLimit } from './plans.js';

const NAV = [
  ['/brand', 'Dashboard'], ['/brand/campaigns', 'Campaigns'], ['/brand/orders', 'Sales'],
  ['/brand/statements', 'Statements'], ['/brand/setup', 'Tracking setup'], ['/brand/team', 'Team'],
];

const canEdit = (u) => u.role === 'owner' || u.role === 'marketer';
const canFinance = (u) => u.role === 'owner' || u.role === 'finance';

function page(user, active, title, body, flash) {
  const banner = user.workspace_status === 'pending'
    ? `<div class="flash warn">Your workspace is waiting for Mindful Marketing to approve it, within 48 hours of sign-up. You can set up campaigns now; links start counting once it is approved.</div>`
    : user.workspace_status === 'paused' ? `<div class="flash err">Mindful Marketing has paused this workspace${user.pause_reason ? `: ${esc(user.pause_reason)}` : ''}. New clicks do not count and creators cannot join. Please keep reporting and confirming sales.</div>`
    : user.workspace_status === 'suspended' ? `<div class="flash err">This workspace is suspended. Contact Mindful Marketing.</div>` : '';
  return html(layout({ title, user, nav: NAV, active, body: banner + body, flash, portal: user.workspace_name }));
}

function flashFrom(url) {
  const ok = url.searchParams.get('ok'), warn = url.searchParams.get('warn'), err = url.searchParams.get('err');
  return ok ? { msg: ok } : warn ? { msg: warn, kind: 'warn' } : err ? { msg: err, kind: 'err' } : null;
}

function goBase(env, url) {
  return env.GO_BASE || `${url.origin}/r`;
}

function forbidden(user) {
  return page(user, '', 'Not allowed', `<div class="card"><h1>Not allowed</h1><p>Your role (${esc(user.role)}) cannot do this. Ask the workspace owner.</p></div>`);
}

// ---------------- Dashboard ----------------
async function dashboard(env, user, url) {
  const days = [7, 30, 90].includes(Number(url.searchParams.get('d'))) ? Number(url.searchParams.get('d')) : 30;
  const cid = url.searchParams.get('c') || '';
  const since = now() - days * 86400e3;
  const W = user.workspace_id;
  const campaigns = (await env.DB.prepare('SELECT id,name FROM campaigns WHERE workspace_id=? ORDER BY created_at DESC').bind(W).all()).results;
  const cf = cid && campaigns.some((c) => c.id === cid) ? cid : '';
  const campFilter = cf ? 'campaign_id = ?' : 'campaign_id IN (SELECT id FROM campaigns WHERE workspace_id = ?)';
  const cv = cf || W;

  const [tot, intents, sales, perCreator, perPlatform, perDay] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) total, COALESCE(SUM(is_bot=0 AND is_duplicate=0),0) valid, COALESCE(SUM(is_bot),0) bots FROM clicks WHERE ${campFilter} AND ts >= ?`).bind(cv, since).first(),
    env.DB.prepare(`SELECT COUNT(*) n FROM intent_events WHERE ${campFilter} AND ts >= ?`).bind(cv, since).first(),
    env.DB.prepare(`SELECT COUNT(*) n, COALESCE(SUM(o.value),0) rev, COALESCE(SUM(a.commission),0) com FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.${campFilter} AND o.ordered_at >= ? AND o.status='confirmed'`).bind(cv, since).first(),
    env.DB.prepare(`SELECT u.name, m.code, c.name AS cname, m.id,
        (SELECT COUNT(*) FROM clicks k WHERE k.membership_id=m.id AND k.ts>=? AND k.is_bot=0 AND k.is_duplicate=0) clicks,
        (SELECT COUNT(*) FROM intent_events i WHERE i.membership_id=m.id AND i.ts>=?) intents,
        (SELECT COUNT(*) FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.membership_id=m.id AND o.ordered_at>=? AND o.status='confirmed') sales,
        (SELECT COALESCE(SUM(o.value),0) FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.membership_id=m.id AND o.ordered_at>=? AND o.status='confirmed') rev,
        (SELECT COALESCE(SUM(a.commission),0) FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.membership_id=m.id AND o.ordered_at>=? AND o.status='confirmed') com
      FROM memberships m JOIN users u ON u.id=m.creator_id JOIN campaigns c ON c.id=m.campaign_id
      WHERE m.${campFilter} AND m.status='approved' ORDER BY sales DESC, clicks DESC LIMIT 100`).bind(since, since, since, since, since, cv).all(),
    env.DB.prepare(`SELECT k.platform, COUNT(*) clicks,
        (SELECT COUNT(*) FROM attributions a JOIN orders o ON o.id=a.order_id JOIN clicks k2 ON k2.id=o.click_id WHERE k2.platform=k.platform AND a.${campFilter} AND o.ordered_at>=? AND o.status='confirmed') sales
      FROM clicks k WHERE k.${campFilter} AND k.ts>=? AND k.is_bot=0 AND k.is_duplicate=0 GROUP BY k.platform ORDER BY clicks DESC`).bind(cv, since, cv, since).all(),
    env.DB.prepare(`SELECT strftime('%Y-%m-%d', ts/1000, 'unixepoch') d, COUNT(*) n FROM clicks WHERE ${campFilter} AND ts>=? AND is_bot=0 AND is_duplicate=0 GROUP BY d`).bind(cv, since).all(),
  ]);
  const wait = await env.DB.prepare(`SELECT COUNT(*) n, COALESCE(SUM(a.commission),0) com FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.${campFilter} AND o.status='awaiting'`).bind(cv).first();
  const asked = await env.DB.prepare(`SELECT COUNT(*) n FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.${campFilter} AND ${CUT()} AND o.dispute_note IS NOT NULL AND o.dispute_reply IS NULL`).bind(cv).first();
  const record = (await brandRecords(env, [W]))[W];
  const codeOnly = await env.DB.prepare(`SELECT COUNT(*) n FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.${campFilter} AND o.ordered_at>=? AND o.status='confirmed' AND a.method='code'`).bind(cv, since).first();

  const dayMap = Object.fromEntries(perDay.results.map((r) => [r.d, r.n]));
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now() - i * 86400e3).toISOString().slice(0, 10);
    series.push({ label: d, value: dayMap[d] || 0 });
  }
  const conv = tot.valid ? ((sales.n / tot.valid) * 100).toFixed(1) + '%' : '–';
  const cps = sales.n ? kes(sales.com / sales.n) : '–';

  const filters = `<form method="get" class="row" style="max-width:520px;margin-bottom:16px">
    <div><label>Campaign</label><select name="c" onchange="this.form.submit()"><option value="">All campaigns</option>${campaigns.map((c) => `<option value="${c.id}" ${c.id === cf ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    <div><label>Period</label><select name="d" onchange="this.form.submit()">${[7, 30, 90].map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>Last ${d} days</option>`).join('')}</select></div></form>`;

  const onboarding = !campaigns.length
    ? `<div class="card"><h3>Get started in three steps</h3><ol><li><a href="/brand/campaigns">Create a campaign</a> with a landing page and commission rule.</li><li>Accept its rules and show that sales reach us: a test order from your website, or creator codes if you sell on WhatsApp.</li><li>Open the campaign, share the join link with your creators and approve them.</li></ol></div>` : '';

  const waiting = (wait.n ? `<div class="flash warn">${num(wait.n)} ${wait.n === 1 ? 'sale is' : 'sales are'} waiting for you to confirm, worth ${kes(wait.com)} in commission. <a href="/brand/orders">Review sales</a></div>` : '')
    + (asked.n ? `<div class="flash warn">${num(asked.n)} ${asked.n === 1 ? 'creator questions' : 'creators question'} a sale you turned down. <a href="/brand/orders">Answer</a></div>` : '');
  const body = `<h1>Attribution dashboard</h1>${onboarding}${waiting}${planCard(user, await planOf(env, W))}${filters}
  <div class="grid kpis">
    ${kpi('Valid clicks', num(tot.valid), `${num(tot.total - tot.valid)} filtered (bots/duplicates)`)}
    ${kpi('Intent taps', num(intents.n), 'WhatsApp, call, cart, lead')}
    ${kpi('Confirmed sales', num(sales.n), `${num(codeOnly.n)} by code · ${num(sales.n - codeOnly.n)} by click`)}
    ${kpi('Sales value', kes(sales.rev))}
    ${kpi('Commission owed', kes(sales.com))}
    ${kpi('Click → sale', conv, `Cost per sale ${cps}`)}
  </div>
  <div class="card" style="margin-top:16px"><h3>Valid clicks per day</h3>${bars(series)}<div class="hint">${series[0].label} to ${series[series.length - 1].label}</div></div>
  <div class="card"><h3>Your record with creators</h3><p>${esc(recordLine(record))}</p><p class="hint">Creators see this before they join. Sales confirmed, rejected or refunded count; sales still waiting do not.</p></div>
  <div class="grid two">
    <div class="card"><h3>By creator</h3>${table([
      { label: 'Creator', get: (r) => `${esc(r.name)}<div class="hint">${esc(r.code)}${cf ? '' : ' · ' + esc(r.cname)}</div>`, raw: true },
      { label: 'Clicks', n: 1, get: (r) => num(r.clicks) }, { label: 'Intents', n: 1, get: (r) => num(r.intents) },
      { label: 'Sales', n: 1, get: (r) => num(r.sales) }, { label: 'Commission', n: 1, get: (r) => kes(r.com) },
    ], perCreator.results, 'No approved creators yet.')}</div>
    <div class="card"><h3>By platform</h3>${table([
      { label: 'Platform', get: (r) => r.platform }, { label: 'Clicks', n: 1, get: (r) => num(r.clicks) },
      { label: 'Click-attributed sales', n: 1, get: (r) => num(r.sales) },
    ], perPlatform.results, 'No clicks yet.')}<p class="hint">Sales made with a discount code but no click are counted under the creator, not a platform.</p></div>
  </div>`;
  return page(user, '/brand', 'Dashboard', body, flashFrom(url));
}

// ---------------- Campaigns ----------------
const LISTED_HINT = 'Signed-in creators see your brand name, the campaign name, product, commission, dates, brief and disclosure rule. You still approve each creator. Leave it off to invite creators only by link or code.';

async function campaignsList(env, user, url) {
  const rows = (await env.DB.prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM memberships m WHERE m.campaign_id=c.id AND m.status='approved') creators,
            (SELECT COUNT(*) FROM memberships m WHERE m.campaign_id=c.id AND m.status='pending') pending
       FROM campaigns c WHERE c.workspace_id=? ORDER BY c.created_at DESC`
  ).bind(user.workspace_id).all()).results;
  const list = table([
    { label: 'Campaign', get: (r) => `<a href="/brand/campaigns/${r.id}">${esc(r.name)}</a><div class="hint">${esc(r.product || '')}</div>`, raw: true },
    { label: 'Rule', get: (r) => (r.rule_type === 'percent' ? `${r.rule_value}% of sale` : `${kes(r.rule_value)} per sale`) },
    { label: 'Creators', n: 1, get: (r) => `${num(r.creators)}${r.pending ? ` <span class="badge warn">${r.pending} pending</span>` : ''}`, raw: true },
    { label: 'Status', get: (r) => statusBadge(r.status), raw: true },
  ], rows, 'No campaigns yet. Create your first one below.');
  const newForm = canEdit(user) ? `<div class="card"><h3>New campaign</h3><form method="post" action="/brand/campaigns">
    <div class="row"><div><label>Campaign name</label><input name="name" required maxlength="80" placeholder="Black Friday 2026"></div>
    <div><label>Product or offer</label><input name="product" maxlength="120" placeholder="Midea fridges"></div></div>
    <label>Landing page URL</label><input name="landing_url" type="url" required placeholder="https://yourshop.co.ke/black-friday">
    ${ruleFields({ rule_type: 'percent', rule_value: 5, window_days: 30 })}
    <div class="row"><div><label>Discount code prefix</label><input name="code_prefix" maxlength="8" placeholder="BF" pattern="[A-Za-z0-9]{1,8}"></div>
    <div><label>Start date</label><input name="starts_at" type="date"></div><div><label>End date</label><input name="ends_at" type="date"></div></div>
    <label>Brief for creators</label><textarea name="brief" maxlength="3000" placeholder="Key messages, dos and don'ts, posting dates"></textarea>
    <label>Disclosure rule</label><input name="disclosure" maxlength="300" value="Tag every post #ad or #sponsored and say you earn a commission.">
    <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" name="leaderboard" value="1" style="width:auto"> Show a creator leaderboard for this campaign</label>
    <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" name="listed" value="1" style="width:auto"> List this campaign so any creator can ask to join</label>
    <p class="hint">${LISTED_HINT}</p>
    <button>Create campaign</button><p class="hint">Next: accept the campaign rules and check your tracking. Creators can join once you open it.</p></form></div>` : '';
  return page(user, '/brand/campaigns', 'Campaigns', `<h1>Campaigns</h1>${planCard(user, await planOf(env, user.workspace_id))}<div class="card">${list}</div>${newForm}`, flashFrom(url));
}

async function campaignCreate(req, env, user) {
  if (!canEdit(user)) return forbidden(user);
  if (['suspended', 'paused'].includes(user.workspace_status)) return redirect('/brand/campaigns?err=' + encodeURIComponent(`Workspace ${user.workspace_status}.`));
  const f = await form(req);
  const name = str(f, 'name', 80), landing = validUrl(str(f, 'landing_url', 1000));
  if (!name || !landing) return redirect('/brand/campaigns?err=' + encodeURIComponent('Add a name and a valid landing page URL.'));
  const rules = parseRules(f);
  const prefix = (str(f, 'code_prefix', 8).replace(/[^A-Za-z0-9]/g, '') || name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || 'MA').toUpperCase();
  const d = (k) => { const v = str(f, k); const t = v ? Date.parse(v + 'T00:00:00+03:00') : NaN; return Number.isNaN(t) ? null : t; };
  const ends = d('ends_at');
  const id = rid();
  await env.DB.prepare(
    `INSERT INTO campaigns (id,workspace_id,name,product,landing_url,rule_type,rule_value,window_days,code_prefix,join_code,brief,disclosure,leaderboard,listed,status,starts_at,ends_at,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(id, user.workspace_id, name, str(f, 'product', 120), landing, rules.rule_type, rules.rule_value, rules.window_days, prefix, upperCode(6),
    str(f, 'brief', 3000), str(f, 'disclosure', 300), f.get('leaderboard') ? 1 : 0, f.get('listed') ? 1 : 0, 'draft', d('starts_at'), ends ? ends + 86400e3 - 1 : null, now()).run();
  await audit(env, user, 'campaign.created', { id, name });
  return redirect(`/brand/campaigns/${id}?ok=` + encodeURIComponent('Campaign created. Finish the steps below to open it.'));
}

async function getCampaign(env, user, id) {
  return env.DB.prepare(
    `SELECT c.*, ${VERSIONS}, v.accepted_at, u.name AS accepted_name FROM campaigns c
       LEFT JOIN rule_versions v ON v.id=(SELECT id FROM rule_versions WHERE campaign_id=c.id AND accepted_by IS NOT NULL ORDER BY accepted_at DESC LIMIT 1)
       LEFT JOIN users u ON u.id=v.accepted_by WHERE c.id=? AND c.workspace_id=?`
  ).bind(id, user.workspace_id).first();
}

async function campaignView(env, user, url, id) {
  const c = await getCampaign(env, user, id);
  if (!c) return page(user, '/brand/campaigns', 'Not found', '<div class="card"><h1>Campaign not found</h1></div>');
  const members = (await env.DB.prepare(
    `SELECT m.*, u.name, u.phone, u.email, u.delete_at, u.deleted_at, cr.county, cr.niche, cr.tiktok,
        (SELECT COUNT(*) FROM clicks k WHERE k.membership_id=m.id AND k.is_bot=0 AND k.is_duplicate=0) clicks,
        (SELECT COUNT(*) FROM clicks k WHERE k.membership_id=m.id AND (k.is_bot=1 OR k.is_duplicate=1)) flagged,
        (SELECT COUNT(*) FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.membership_id=m.id AND o.status='confirmed') sales,
        (SELECT COALESCE(SUM(a.commission),0) FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.membership_id=m.id AND o.status='confirmed') com
       FROM memberships m JOIN users u ON u.id=m.creator_id LEFT JOIN creators cr ON cr.user_id=m.creator_id
      WHERE m.campaign_id=? ORDER BY m.status='pending' DESC, m.status='declined', sales DESC, m.created_at`
  ).bind(c.id).all()).results;
  const joinUrl = `${url.origin}/creator/join/${c.join_code}`;
  const base = goBase(env, url);
  const act = (m, to, label, cls = 'ghost') => canEdit(user)
    ? `<form class="inline" method="post" action="/brand/campaigns/${c.id}/members/${m.id}"><input type="hidden" name="status" value="${to}"><button class="sm ${cls}">${label}</button></form>` : '';
  const memberTable = table([
    { label: 'Creator', get: (m) => `${esc(m.name)}${closingBadge(m)}<div class="hint">${esc([m.phone || m.email, m.county, m.niche, m.tiktok].filter(Boolean).join(' · '))}</div>`, raw: true },
    { label: 'Link and code', get: (m) => `<span class="mono">${esc(base)}/${esc(m.slug)}</span><div class="hint mono">${esc(m.code)}</div>`, raw: true },
    { label: 'Clicks', n: 1, get: (m) => `${num(m.clicks)}${m.flagged ? `<div class="hint">${num(m.flagged)} flagged</div>` : ''}`, raw: true },
    { label: 'Sales', n: 1, get: (m) => num(m.sales) }, { label: 'Commission', n: 1, get: (m) => kes(m.com) },
    { label: 'Status', get: (m) => statusBadge(m.status) + (m.status === 'paused' && m.paused_at ? `<div class="hint">since ${kenyaDate(m.paused_at)}. Earlier sales still earn</div>` : ''), raw: true },
    { label: '', get: (m) => m.delete_at ? '' : m.status === 'pending' ? act(m, 'approved', 'Approve', '') + ' ' + act(m, 'removed', 'Decline', 'ghost')
        : m.status === 'approved' ? act(m, 'paused', 'Pause') : act(m, 'approved', m.status === 'declined' ? 'Approve' : 'Resume'), raw: true },
  ], members, 'No creators yet. Share the join link above.');

  const todo = blockers(c), draft = c.status === 'draft', ended = c.status === 'ended';
  const plan = await planOf(env, user.workspace_id), full = isFull(plan, c);
  const openForm = `<div class="card"><h3>3. Open the campaign</h3><p class="hint">${todo.length ? `Before you open it: ${todo.join('; ')}.` : full ? 'Everything else is ready.' : 'Everything is ready. Creators can join once you open it.'}</p>${full ? fullNotice(user, plan, c) : canEdit(user) && !todo.length
    ? `<form method="post" action="/brand/campaigns/${c.id}/status"><input type="hidden" name="status" value="active"><button>Open campaign</button></form>` : ''}</div>`;
  const steps = `<div class="grid two">${rulesCard(c, user, canEdit(user))}<div>${trackingCard(c, canEdit(user))}${draft ? openForm : ''}</div></div>`;
  const setTo = (status, label, cls, ask) => `<form method="post" action="/brand/campaigns/${c.id}/status" class="inline"${ask ? ` data-confirm="${esc(ask)}"` : ''}><input type="hidden" name="status" value="${status}"><button class="sm ${cls}">${label}</button></form>`;
  const working = members.filter((m) => ['approved', 'paused'].includes(m.status) && !m.deleted_at).length;
  const endText = `End “${c.name}” now? ${working ? `This affects ${num(working)} ${working === 1 ? 'creator' : 'creators'}: links still open your page but stop counting, and codes earn nothing on later sales. Sales made before now still earn. We do not email creators about this, so please tell them. ` : ''}You cannot open this campaign again.`;
  const statusForm = ended ? '<p class="hint">This campaign has ended and cannot be opened again. Sales made before it ended still earn.</p>' : canEdit(user) && !draft
    ? `${c.status === 'active' ? setTo('paused', 'Pause campaign', 'ghost', pauseWarning(plan, c)) : full ? fullNotice(user, plan, c) : setTo('active', 'Resume campaign', '')} ${setTo('ended', 'End campaign', 'danger', endText)}` : '';
  const listedNote = !c.listed ? LISTED_HINT
    : user.workspace_status !== 'active' ? 'Creators will see this campaign once Mindful Marketing approves your workspace.'
    : draft ? 'Creators will see this campaign once you open it.'
    : c.status !== 'active' ? 'Hidden from creators while the campaign is not active.'
    : c.ends_at && c.ends_at <= now() ? 'Hidden from creators because the campaign has ended.'
    : 'Creators can find this campaign and ask to join. New requests appear below for you to approve.';
  const listForm = canEdit(user) ? `<form method="post" action="/brand/campaigns/${c.id}/listed" class="inline"><input type="hidden" name="listed" value="${c.listed ? 0 : 1}"><button class="sm${c.listed ? ' ghost' : ''}">${c.listed ? 'Stop listing' : 'List this campaign'}</button></form>` : '';
  const body = `<p><a href="/brand/campaigns">← Campaigns</a></p><h1>${esc(c.name)} ${statusBadge(c.status)}</h1>${draft ? steps : ''}
  <div class="grid two">
    <div class="card"><h3>Invite creators</h3>${draft ? '<p class="hint">You get a join link to share once the campaign is open.</p>' : ended ? '<p class="hint">This campaign has ended, so creators can no longer join.</p>' : `<p class="hint">Send creators this link (or the join code). They sign up free, then you approve them here. Each gets a unique link and discount code.</p>
      ${copyField('join', joinUrl)}<p class="hint">Join code: <b class="mono">${esc(c.join_code)}</b></p>`}
      <h3 style="margin-top:16px">Open to all creators <span class="badge ${c.listed ? '' : 'mute'}">${c.listed ? 'listed' : 'not listed'}</span></h3>
      <p class="hint">${listedNote}</p>${listForm}</div>
    <div class="card"><h3>Details</h3><table>
      <tr><th>Landing page</th><td><a href="${esc(c.landing_url)}" target="_blank" rel="noopener">${esc(c.landing_url)}</a></td></tr>
      <tr><th>Commission</th><td>${c.rule_type === 'percent' ? `${c.rule_value}% of confirmed sale value` : `${kes(c.rule_value)} per confirmed sale or lead`}</td></tr>
      <tr><th>Attribution</th><td>Discount code first, for sales dated within the campaign. Otherwise the last click, for ${c.window_days} days after it</td></tr>
      <tr><th>Dates</th><td>${c.starts_at ? kenyaDate(c.starts_at) : 'Now'} → ${c.ends_at ? kenyaDate(c.ends_at) : 'open'}</td></tr>
      <tr><th>Leaderboard</th><td>${c.leaderboard ? 'Shown to creators' : 'Hidden'}</td></tr></table>
      <div style="margin-top:10px">${statusForm}</div></div>
  </div>
  ${draft ? '' : `<div class="card"><h3>Creators (${members.length})</h3>${memberTable}</div>${steps}`}
  ${c.brief ? `<div class="card"><h3>Brief</h3><p style="white-space:pre-wrap">${esc(c.brief)}</p><p class="hint">Disclosure: ${esc(c.disclosure)}</p></div>` : ''}`;
  return page(user, '/brand/campaigns', c.name, body, flashFrom(url));
}

async function memberUpdate(req, env, user, cid, mid, url, ctx) {
  if (!canEdit(user)) return forbidden(user);
  const c = await getCampaign(env, user, cid);
  if (!c) return redirect('/brand/campaigns');
  const f = await form(req);
  const s = str(f, 'status');
  if (s === 'removed') {
    // Kept, not deleted, so a declined creator sees the answer and cannot ask again and again.
    await env.DB.prepare("UPDATE memberships SET status='declined' WHERE id=? AND campaign_id=? AND status='pending'").bind(mid, c.id).run();
  } else if (['approved', 'paused'].includes(s)) {
    // Resuming a paused creator is not a new approval, so it sends no email.
    const fresh = s === 'approved' && await env.DB.prepare("UPDATE memberships SET status='approved', paused_at=NULL WHERE id=? AND campaign_id=? AND status IN ('pending','declined') RETURNING creator_id").bind(mid, c.id).first();
    if (fresh) ctx.waitUntil(alertBrand(env, url.origin, 'approved', c.id, fresh.creator_id, user));
    else if (s === 'approved') await env.DB.prepare("UPDATE memberships SET status='approved', paused_at=NULL WHERE id=? AND campaign_id=?").bind(mid, c.id).run();
    else await env.DB.prepare("UPDATE memberships SET status='paused', paused_at=CASE WHEN status='approved' THEN ? ELSE paused_at END WHERE id=? AND campaign_id=?").bind(now(), mid, c.id).run();
  }
  await audit(env, user, 'membership.' + s, { campaign: c.id, membership: mid });
  return redirect(`/brand/campaigns/${c.id}`);
}

async function campaignStatus(req, env, user, cid) {
  if (!canEdit(user)) return forbidden(user);
  const f = await form(req);
  const s = ['active', 'paused', 'ended'].includes(str(f, 'status')) ? str(f, 'status') : 'paused';
  const c = await getCampaign(env, user, cid);
  if (!c) return redirect('/brand/campaigns');
  const no = (msg) => redirect(`/brand/campaigns/${c.id}?err=` + encodeURIComponent(msg));
  if (c.status === 'ended') return no('This campaign has ended and cannot be opened again.');
  if (s === 'active' && c.status !== 'active') {
    if (['suspended', 'paused'].includes(user.workspace_status)) return no(`Your workspace is ${user.workspace_status}, so campaigns cannot be opened.`);
    const todo = blockers(c);
    if (todo.length) return no(`Before you open this campaign: ${todo.join('; ')}.`);
    const plan = await planOf(env, user.workspace_id);
    if (!await openWithinLimit(env, user.workspace_id, c.id, plan.limit)) return redirect(`/brand/campaigns/${c.id}?warn=` + encodeURIComponent(`Not ${c.status === 'draft' ? 'opened' : 'resumed'}. ${fullText(await planOf(env, user.workspace_id))}`));
  } else if (c.status === 'draft') return no('This campaign is not open yet.');
  // Ending also sets the end date, so sales and clicks after this moment do not earn and the place in the plan is free.
  else if (s === 'ended') await env.DB.prepare("UPDATE campaigns SET status='ended', ends_at=MIN(COALESCE(ends_at,?1),?1) WHERE id=?2").bind(now(), c.id).run();
  else if (s === 'paused') await env.DB.prepare("UPDATE campaigns SET status='paused' WHERE id=? AND status='active'").bind(c.id).run();
  await audit(env, user, 'campaign.' + s, { id: c.id });
  return redirect(`/brand/campaigns/${c.id}` + (c.status === 'draft' ? '?ok=' + encodeURIComponent('Campaign open. Share the join link with your creators.') : s === 'ended' ? '?ok=' + encodeURIComponent('Campaign ended. Please tell its creators.') : ''));
}

async function campaignRules(req, env, user, cid) {
  if (!canEdit(user)) return forbidden(user);
  const c = await getCampaign(env, user, cid);
  if (!c) return redirect('/brand/campaigns');
  const f = await form(req), r = parseRules(f);
  if (str(f, 'accept') !== 'yes') return redirect(`/brand/campaigns/${c.id}?err=` + encodeURIComponent('Tick the box to accept the rules.'));
  await acceptRules(env, user, c, r);
  await audit(env, user, 'campaign.rules_accepted', { id: c.id, ...r });
  return redirect(`/brand/campaigns/${c.id}?ok=` + encodeURIComponent(c.status === 'draft' ? 'Rules accepted.' : 'Rules accepted. They apply to sales made from now on.'));
}

async function campaignChannel(req, env, user, cid) {
  if (!canEdit(user)) return forbidden(user);
  const c = await getCampaign(env, user, cid);
  if (!c) return redirect('/brand/campaigns');
  const channel = str(await form(req), 'channel');
  if (!['website', 'codes'].includes(channel) || (c.status === 'active' && c.channel)) return redirect(`/brand/campaigns/${c.id}?err=` + encodeURIComponent('Pause the campaign before you change where buyers order.'));
  await env.DB.prepare('UPDATE campaigns SET channel=?, test_click=COALESCE(test_click,?) WHERE id=?').bind(channel, newTestClick(), c.id).run();
  await audit(env, user, 'campaign.channel', { id: c.id, channel });
  return redirect(`/brand/campaigns/${c.id}?ok=` + encodeURIComponent('Saved.'));
}

async function campaignListed(req, env, user, cid) {
  if (!canEdit(user)) return forbidden(user);
  const c = await getCampaign(env, user, cid);
  if (!c) return redirect('/brand/campaigns');
  const listed = str(await form(req), 'listed') === '1' ? 1 : 0;
  await env.DB.prepare('UPDATE campaigns SET listed=? WHERE id=?').bind(listed, c.id).run();
  await audit(env, user, listed ? 'campaign.listed' : 'campaign.unlisted', { id: c.id });
  return redirect(`/brand/campaigns/${c.id}?ok=` + encodeURIComponent(listed ? 'Campaign listed for all creators.' : 'Campaign is no longer listed. Creators already in it are not affected.'));
}

// ---------------- Sales / orders ----------------
const fixForm = (o) => `<details><summary>Fix code</summary><form method="post" action="/brand/orders/${o.id}/code" style="min-width:180px">
  <input name="code" required maxlength="40" value="${esc(o.code || '')}" aria-label="Right discount code for ${esc(o.order_ref)}"><button class="sm" style="margin-top:6px">Save code</button></form></details>`;

async function ordersPage(env, user, url) {
  const mayReview = canEdit(user) || canFinance(user);
  const rows = (await env.DB.prepare(
    `SELECT o.*, a.method, a.commission, a.statement_id, u.name AS creator FROM orders o
       LEFT JOIN attributions a ON a.order_id=o.id LEFT JOIN users u ON u.id=a.creator_id
      WHERE o.workspace_id=? ORDER BY o.ordered_at DESC LIMIT 200`
  ).bind(user.workspace_id).all()).results;
  const t = table([
    { label: 'Order', get: (o) => `<span class="mono">${esc(o.order_ref)}</span><div class="hint">${fmtDate(o.ordered_at)} · ${esc(o.source)}</div>`, raw: true },
    { label: 'Value', n: 1, get: (o) => kes(o.value) },
    { label: 'Code / click', get: (o) => `<span class="mono">${esc(o.code || '')}</span>${o.click_id ? `<div class="hint mono">${esc(o.click_id)}</div>` : ''}`, raw: true },
    { label: 'Creator', get: (o) => (o.creator ? `${esc(o.creator)} <span class="badge mute">${esc(o.method)}</span>` : `<span class="muted">Not attributed</span>${mayReview && o.status === 'confirmed' ? fixForm(o) : ''}`), raw: true },
    { label: 'Commission', n: 1, get: (o) => (o.creator ? kes(o.commission) : '') },
    { label: 'Status', get: (o) => statusBadge(o.status) + (['rejected', 'refunded'].includes(o.status) ? `<div class="hint">${esc(reasonText(o))}</div>` : isPartReturn(o) ? `<div class="hint">${kes(o.returned_value)} returned</div>` : '') + (o.statement_id ? ' <span class="badge mute">locked</span>' : ''), raw: true },
  ], rows, 'No sales yet. Upload a CSV, add one below, or connect the webhook.');
  const tools = mayReview ? `${resultsCard()}<div class="grid two">
    <div class="card"><h3>Upload a CSV of orders</h3><form method="post" action="/brand/orders/csv" enctype="multipart/form-data">
      <input type="file" name="file" accept=".csv,text/csv"><label>…or paste rows</label>
      <textarea name="text" placeholder="order_ref,value,code,click_id,date,status&#10;1001,4999,BF-ANNA-7KQ2,,2026-12-01,confirmed"></textarea>
      <label for="csv-lines">If an order has several lines</label><select id="csv-lines" name="lines"><option value="">My file has one line per order</option><option value="products">Each line is a product: add them up</option><option value="total">Each line repeats the order total: count it once</option></select>
      <p class="hint">Columns: <code>order_ref,value,code,click_id,date,status,note</code>. M-Pesa till references work as order_ref, but do not upload an M-Pesa statement: leave out buyers’ names and phone numbers. Re-uploading the same order is ignored, unless it had no creator and now has the right code; status <code>cancelled</code> or <code>returned</code> takes the commission back, and the creator sees that and your note. If only part came back, give the total returned so far as the value: the creator keeps commission on the rest. Sales matched to a creator wait for you to confirm them above.</p>
      <button>Import orders</button></form></div>
    <div class="card"><h3>Add one sale</h3><form method="post" action="/brand/orders/manual">
      <label>Order ID or M-Pesa reference</label><input name="order_ref" required maxlength="120">
      <div class="row"><div><label>Value (KES)</label><input name="value" type="number" step="0.01" min="0" required></div>
      <div><label>Discount code used</label><input name="code" maxlength="40"></div></div>
      <label>Order date</label><input name="ordered_at" type="date">
      <button>Add sale</button></form></div></div>` : '';
  return page(user, '/brand/orders', 'Sales', `<h1>Sales</h1>${await reviewCards(env, user, mayReview)}${tools}<div class="card"><h3>Recent orders</h3>${t}</div>`, flashFrom(url));
}

async function ordersCsv(req, env, user) {
  if (!canEdit(user) && !canFinance(user)) return forbidden(user);
  const f = await form(req);
  let text = str(f, 'text', 500000);
  const file = f.get('file');
  if (file && typeof file === 'object' && file.size) {
    if (file.size > 2e6) return redirect('/brand/orders?err=' + encodeURIComponent('CSV is larger than 2 MB. Split it into smaller files.'));
    text = await file.text();
  }
  const { error, orders, skipped } = readOrders(text, str(f, 'lines'));
  if (error) return redirect('/brand/orders?err=' + encodeURIComponent(error));
  const counts = { created: 0, attributed: 0, corrected: 0, duplicate: 0, refunded: 0, part_returned: 0, error: 0, outside: 0, unknown: 0 };
  for (const r of orders) {
    const res = await ingestOrder(env, user.workspace_id, r, 'csv', user);
    counts[res.status] = (counts[res.status] || 0) + 1;
    if (res.attributed && res.status === 'created') counts.attributed++;
    if (res.reason) counts.outside++;
    if (res.code_unknown) counts.unknown++;
    if (res.status === 'error') skipped.push({ line: r.line, why: res.error });
  }
  counts.error = skipped.length;
  await audit(env, user, 'orders.csv', counts);
  const saved = counts.created + counts.corrected + counts.duplicate + counts.refunded + counts.part_returned;
  return redirect(`/brand/orders?${!skipped.length ? 'ok' : saved ? 'warn' : 'err'}=` + encodeURIComponent(
    `Imported ${counts.created} new orders (${counts.attributed} attributed to creators${counts.attributed ? ', waiting for you to confirm' : ''}). ${counts.corrected ? `${counts.corrected} credited to a creator after a code was corrected. ` : ''}${counts.duplicate} already existed, ${counts.refunded} cancelled or returned, ${counts.part_returned ? `${counts.part_returned} partly returned, ` : ''}${counts.error} skipped.${counts.unknown ? ` ${counts.unknown} had a code that matches no approved creator: use Fix code under Recent orders, or upload the order again with the right code.` : ''}${counts.outside ? ` ${counts.outside} had a creator's code or click but fell outside the campaign dates or attribution window, or came after the creator was paused, so no commission was added.` : ''} ${skippedText(skipped)}`.trim()));
}

async function ordersManual(req, env, user) {
  if (!canEdit(user) && !canFinance(user)) return forbidden(user);
  const f = await form(req);
  const res = await ingestOrder(env, user.workspace_id, {
    order_ref: str(f, 'order_ref', 120), value: str(f, 'value'), code: str(f, 'code', 40), ordered_at: str(f, 'ordered_at'),
  }, 'manual', user);
  const msg = res.status === 'created' ? (res.attributed ? `Sale added and attributed by ${res.method}. Confirm it once it is paid.` : res.reason ? `Sale added without commission: ${REASONS[res.reason]}.` : 'Sale added, but no creator matched that code.')
    : res.status === 'corrected' ? 'Code corrected. The sale is credited to the creator. Confirm it once it is paid.'
    : res.status === 'duplicate' ? 'That order ID already exists.' : res.error ? `Sale not saved: ${res.error}.` : 'Could not add the sale.';
  return redirect('/brand/orders?' + (['created', 'corrected'].includes(res.status) ? 'ok=' : 'err=') + encodeURIComponent(msg));
}

async function orderCode(req, env, user, id) {
  if (!canEdit(user) && !canFinance(user)) return forbidden(user);
  const code = str(await form(req), 'code', 40);
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id=? AND workspace_id=?').bind(id, user.workspace_id).first();
  const r = o ? await fixCode(env, user, o, code) : { error: 'That sale was not found.' };
  return redirect(r.match ? '/brand/orders?ok=' + encodeURIComponent('Code corrected. The sale is credited to the creator. Confirm it once it is paid.')
    : '/brand/orders?err=' + encodeURIComponent(r.error || (r.reason ? `Not credited: ${REASONS[r.reason]}.` : 'No approved creator has that code.')));
}

// ---------------- Statements ----------------
async function statementsPage(env, user, url) {
  const rows = (await env.DB.prepare(
    `SELECT s.*, u.name, u.phone FROM statements s JOIN users u ON u.id=s.creator_id WHERE s.workspace_id=? ORDER BY s.created_at DESC LIMIT 300`
  ).bind(user.workspace_id).all()).results;
  const unlocked = await env.DB.prepare(
    `SELECT COUNT(*) n, COALESCE(SUM(a.commission),0) amt FROM attributions a JOIN orders o ON o.id=a.order_id JOIN campaigns c ON c.id=a.campaign_id
      WHERE c.workspace_id=? AND a.statement_id IS NULL AND o.status='confirmed'`
  ).bind(user.workspace_id).first();
  const owed = rows.filter((r) => r.status !== 'marked_paid').reduce((s, r) => s + r.amount, 0);
  const t = table([
    { label: 'Period', get: (s) => `<a href="/brand/statements/${s.id}">${esc(s.period)}</a>`, raw: true },
    { label: 'Creator', get: (s) => `${esc(s.name)}<div class="hint">${esc(s.phone || '')}</div>`, raw: true },
    { label: 'Orders', n: 1, get: (s) => num(s.order_count) }, { label: 'Amount', n: 1, get: (s) => kes(s.amount) },
    { label: 'Status', get: (s) => statusBadge(s.status) + (s.dispute_note ? `<div class="hint">“${esc(s.dispute_note)}”</div>` : ''), raw: true },
    { label: '', get: (s) => canFinance(user) && s.status !== 'marked_paid'
      ? `<form class="inline" method="post" action="/brand/statements/${s.id}/paid" data-confirm="Confirm you have paid ${esc(s.name)} ${esc(kes(s.amount))} directly?"><button class="sm">Mark paid</button></form>` : '', raw: true },
  ], rows, 'No statements yet.');
  const gen = canFinance(user) ? `<div class="card"><h3>Close a period</h3>
    <p>${num(unlocked.n)} confirmed sales worth <b>${kes(unlocked.amt)}</b> in commission are not on a statement yet. Sales waiting for confirmation are left out until you <a href="/brand/orders">confirm them</a>.</p>
    <form method="post" action="/brand/statements" data-confirm="This locks the order list for each creator. Continue?">
    <div class="row" style="max-width:420px"><div><label>Period (month)</label><input name="period" type="month" value="${currentPeriod()}" required></div></div>
    <p class="hint">Creates one statement per creator covering every unlocked sale dated up to the end of that month. Locked statements cannot change; later refunds are flagged for the next period.</p>
    <button>Generate statements</button></form></div>` : '';
  const body = `<h1>Creator statements</h1><div class="grid kpis">${kpi('Outstanding to creators', kes(owed))}${kpi('Statements', num(rows.length))}</div>
    <div class="flash warn" style="margin-top:16px">You pay creators directly (M-Pesa, bank). MindAffiliate never moves money; “Mark paid” records that you did.</div>
    ${await closingCreators(env, user.workspace_id)}${gen}<div class="card"><h3>Statements</h3>${t}</div>`;
  return page(user, '/brand/statements', 'Statements', body, flashFrom(url));
}

async function statementsGenerate(req, env, user) {
  if (!canFinance(user)) return forbidden(user);
  const f = await form(req);
  const period = str(f, 'period', 7);
  if (!/^\d{4}-\d{2}$/.test(period)) return redirect('/brand/statements?err=' + encodeURIComponent('Pick a month.'));
  const end = periodEnd(period);
  const groups = (await env.DB.prepare(
    `SELECT a.creator_id, COUNT(*) n, SUM(a.commission) amt FROM attributions a JOIN orders o ON o.id=a.order_id JOIN campaigns c ON c.id=a.campaign_id
      WHERE c.workspace_id=? AND a.statement_id IS NULL AND o.status='confirmed' AND o.ordered_at <= ? GROUP BY a.creator_id`
  ).bind(user.workspace_id, end).all()).results;
  if (!groups.length) return redirect('/brand/statements?err=' + encodeURIComponent('No unlocked sales up to the end of ' + period + '.'));
  const stmts = [];
  for (const g of groups) {
    const sid = rid();
    stmts.push(env.DB.prepare('INSERT INTO statements (id,workspace_id,creator_id,period,amount,order_count,status,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(sid, user.workspace_id, g.creator_id, period, Math.round(g.amt * 100) / 100, g.n, 'owed', now()));
    stmts.push(env.DB.prepare(
      `UPDATE attributions SET statement_id=? WHERE creator_id=? AND statement_id IS NULL
         AND campaign_id IN (SELECT id FROM campaigns WHERE workspace_id=?)
         AND order_id IN (SELECT id FROM orders WHERE status='confirmed' AND ordered_at <= ?)`
    ).bind(sid, g.creator_id, user.workspace_id, end));
  }
  await env.DB.batch(stmts);
  await audit(env, user, 'statements.generated', { period, creators: groups.length });
  return redirect('/brand/statements?ok=' + encodeURIComponent(`${groups.length} statements created for ${period}.`));
}

export async function statementDetail(env, user, id, scope) {
  // scope: {workspace_id} for brands, {creator_id} for creators
  const s = await env.DB.prepare(
    `SELECT s.*, u.name AS creator, w.name AS brand FROM statements s JOIN users u ON u.id=s.creator_id JOIN workspaces w ON w.id=s.workspace_id WHERE s.id=?`
  ).bind(id).first();
  if (!s || (scope.workspace_id && s.workspace_id !== scope.workspace_id) || (scope.creator_id && s.creator_id !== scope.creator_id)) return null;
  const orders = (await env.DB.prepare(
    `SELECT o.order_ref, o.value, o.ordered_at, o.status, o.reason_code, o.reject_reason, o.returned_value, o.returned_at, a.method, a.commission, c.name AS campaign FROM attributions a
       JOIN orders o ON o.id=a.order_id JOIN campaigns c ON c.id=a.campaign_id WHERE a.statement_id=? ORDER BY o.ordered_at`
  ).bind(id).all()).results;
  const undone = orders.filter((o) => o.status === 'refunded' || (isPartReturn(o) && o.returned_at > s.created_at));
  // What the statement was locked at, against what its sales are worth now.
  const less = Math.round((s.amount - orders.filter((o) => o.status === 'confirmed').reduce((n, o) => n + o.commission, 0)) * 100) / 100;
  return { s, html: `<h1>Statement ${esc(s.period)} ${statusBadge(s.status)}</h1>
    <div class="grid kpis">${kpi('Brand', s.brand)}${kpi('Creator', s.creator)}${kpi('Amount owed', kes(s.amount))}${kpi('Orders', num(s.order_count))}</div>
    ${s.paid_at ? `<p class="hint">Marked paid by the brand on ${fmtDate(s.paid_at)}.</p>` : ''}
    ${s.dispute_note ? `<div class="flash err">Disputed: ${esc(s.dispute_note)}</div>` : ''}
    ${less < 0 ? `<div class="flash warn">Commission on this statement rose by ${kes(-less)} after it was locked, because a return was taken back. Brand and creator adjust this between them, for example in the next payment.</div>` : ''}
    ${undone.length && less > 0 ? `<div class="flash warn">${num(undone.length)} ${undone.length === 1 ? 'sale' : 'sales'} on this statement, worth ${kes(less)} in commission, ${undone.length === 1 ? 'was' : 'were'} cancelled or returned after it was locked. Brand and creator adjust this between them, for example in the next payment.</div>` : ''}
    <div class="card" style="margin-top:16px"><h3>Locked order list</h3>${table([
      { label: 'Order', get: (o) => `${esc(o.order_ref)}${o.status === 'refunded' ? ` ${statusBadge(o.status)}<div class="hint">${esc(reasonText(o))}</div>` : isPartReturn(o) ? `<div class="hint">${kes(o.returned_value)} returned</div>` : ''}`, raw: true }, { label: 'Date', get: (o) => fmtDate(o.ordered_at) }, { label: 'Campaign', get: (o) => o.campaign },
      { label: 'Matched by', get: (o) => o.method }, { label: 'Sale', n: 1, get: (o) => kes(o.value) }, { label: 'Commission', n: 1, get: (o) => kes(o.commission) },
    ], orders)}</div>` };
}

async function statementPaid(env, user, id) {
  if (!canFinance(user)) return forbidden(user);
  await env.DB.prepare("UPDATE statements SET status='marked_paid', paid_at=? WHERE id=? AND workspace_id=?").bind(now(), id, user.workspace_id).run();
  await audit(env, user, 'statement.marked_paid', { id });
  return redirect('/brand/statements?ok=' + encodeURIComponent('Statement marked paid.'));
}

// ---------------- Tracking setup ----------------
async function setupPage(env, user, url) {
  const ws = await env.DB.prepare('SELECT * FROM workspaces WHERE id=?').bind(user.workspace_id).first();
  const owner = user.role === 'owner';
  const tag = `<script src="${url.origin}/t.js" async></script>`;
  const body = `<h1>Tracking setup</h1>
  <div class="card"><h3>1. Add the snippet to your website</h3><p>Paste this before <code>&lt;/head&gt;</code> on every page (or in Google Tag Manager). It remembers the creator's click for the campaign's attribution window, counts WhatsApp and call taps as intent events, and fills any hidden form field named <code>ma_click</code> or <code>ma_code</code> so your order form captures the creator.</p>
  ${copyField('snip', tag)}
  <p class="hint">Custom intents: add <code>data-ma-intent="add_to_cart"</code> (or <code>lead</code>, <code>checkout_start</code>) to any button, or call <code>MindAffiliate.track('lead')</code>.</p></div>
  <div class="card"><h3>2. Send sales</h3>
  <p><b>Easiest:</b> upload a CSV on the <a href="/brand/orders">Sales</a> page each week. <b>Automatic:</b> post each order to the signed webhook from your shop or backend.</p>
  <label>Webhook URL</label>${copyField('wh', url.origin + '/api/v1/orders')}
  <label>Workspace ID (X-MA-Workspace header)</label>${copyField('wid', ws.id)}
  <label>Signing secret</label>${owner ? copyField('sec', ws.webhook_secret) : '<p class="muted">Only the workspace owner can see the secret.</p>'}
  ${owner ? `<form method="post" action="/brand/setup/rotate" data-confirm="Rotate the secret? Your current integration stops working until you update it."><button class="sm ghost" style="margin-top:8px">Rotate secret</button></form>` : ''}
  <pre>BODY='{"order_ref":"1001","value":4999,"code":"BF-ANNA-7KQ2","click_id":"","ordered_at":"2026-12-01T10:00:00+03:00","status":"paid"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | cut -d' ' -f2)
curl -X POST ${esc(url.origin)}/api/v1/orders \\
  -H "Content-Type: application/json" -H "X-MA-Workspace: ${esc(ws.id)}" -H "X-MA-Signature: $SIG" -d "$BODY"</pre>
  <p class="hint">Send <code>"status":"paid"</code> only for orders the customer has already paid: they are confirmed at once. Leave the status out for unpaid, WhatsApp or cash-on-delivery orders. You confirm those on the <a href="/brand/orders">Sales</a> page, or send the same order_ref again as <code>paid</code> later. After ${AUTO_DAYS} days without an answer they are confirmed automatically.</p>
  <p class="hint">Send <code>"status":"cancelled"</code> or <code>"returned"</code> with the same order_ref to take a commission back. For a part return, send <code>"returned"</code> with the total returned so far as <code>value</code>: the creator keeps commission on the rest. Add <code>"reason"</code> to explain it to the creator. Up to 100 orders per call as <code>{"orders":[...]}</code>. Shopify and WooCommerce plugins are coming in Phase 2.</p></div>
  <div class="card"><h3>3. WhatsApp and M-Pesa till sales</h3><p>Ask buyers for the creator's discount code before payment, and record the M-Pesa reference as the order ID. Codes are matched first, so a WhatsApp sale with a code is credited even without a click. The sale waits on the Sales page until you confirm it was paid.</p></div>`;
  return page(user, '/brand/setup', 'Tracking setup', body, flashFrom(url));
}

async function rotateSecret(env, user) {
  if (user.role !== 'owner') return forbidden(user);
  // Orders signed with the old secret now fail, so earlier test orders no longer prove anything.
  await env.DB.batch([
    env.DB.prepare('UPDATE workspaces SET webhook_secret=? WHERE id=?').bind(rid(40), user.workspace_id),
    env.DB.prepare('UPDATE campaigns SET test_passed_at=NULL WHERE workspace_id=?').bind(user.workspace_id),
  ]);
  await audit(env, user, 'webhook.rotated', null);
  return redirect('/brand/setup?ok=' + encodeURIComponent('New secret issued. Update your shop, then send a new test order for each campaign that uses your website.'));
}

// ---------------- Team ----------------
async function teamPage(env, user, url) {
  const rows = (await env.DB.prepare("SELECT id,name,email,role,created_at FROM users WHERE workspace_id=? AND type='brand_user' ORDER BY created_at").bind(user.workspace_id).all()).results;
  const t = table([{ label: 'Name', get: (r) => r.name }, { label: 'Email', get: (r) => r.email }, { label: 'Role', get: (r) => r.role }, { label: 'Since', get: (r) => fmtDate(r.created_at) }], rows);
  const add = user.role === 'owner' ? `<div class="card"><h3>Add a team member</h3><form method="post" action="/brand/team">
    <div class="row"><div><label>Name</label><input name="name" required maxlength="80"></div><div><label>Work email</label><input name="email" type="email" required></div>
    <div><label>Role</label><select name="role"><option value="marketer">Marketer: campaigns, creators, sales</option><option value="finance">Finance viewer: sales, statements, mark paid</option><option value="owner">Owner: everything</option></select></div></div>
    <label>Temporary password</label><input name="password" required minlength="10"><p class="hint">Share it privately; they can sign in at /brand/login.</p>
    <button>Add member</button></form></div>` : '';
  return page(user, '/brand/team', 'Team', `<h1>Team</h1><div class="card">${t}</div>${add}`, flashFrom(url));
}

async function teamAdd(req, env, user) {
  if (user.role !== 'owner') return forbidden(user);
  const f = await form(req);
  const email = normEmail(str(f, 'email')), name = str(f, 'name', 80), pw = str(f, 'password', 200);
  const role = ['owner', 'marketer', 'finance'].includes(str(f, 'role')) ? str(f, 'role') : 'marketer';
  if (!email || !name || pw.length < 10) return redirect('/brand/team?err=' + encodeURIComponent('Add a name, valid email and a 10+ character password.'));
  const dup = await env.DB.prepare("SELECT 1 FROM users WHERE type='brand_user' AND email=?").bind(email).first();
  if (dup) return redirect('/brand/team?err=' + encodeURIComponent('That email already has a brand account.'));
  await env.DB.prepare('INSERT INTO users (id,type,email,name,password_hash,workspace_id,role,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(rid(), 'brand_user', email, name, await hashPassword(pw), user.workspace_id, role, now()).run();
  await audit(env, user, 'team.added', { email, role });
  return redirect('/brand/team?ok=' + encodeURIComponent(`${name} added as ${role}.`));
}

// ---------------- Router ----------------
export async function brandRoutes(req, env, user, url, ctx) {
  const p = url.pathname, M = req.method;
  let m;
  if (p === '/brand' && M === 'GET') return dashboard(env, user, url);
  if (p === '/brand/campaigns' && M === 'GET') return campaignsList(env, user, url);
  if (p === '/brand/campaigns' && M === 'POST') return campaignCreate(req, env, user);
  if ((m = p.match(/^\/brand\/campaigns\/(\w+)$/)) && M === 'GET') return campaignView(env, user, url, m[1]);
  if ((m = p.match(/^\/brand\/campaigns\/(\w+)\/status$/)) && M === 'POST') return campaignStatus(req, env, user, m[1]);
  if ((m = p.match(/^\/brand\/campaigns\/(\w+)\/rules$/)) && M === 'POST') return campaignRules(req, env, user, m[1]);
  if ((m = p.match(/^\/brand\/campaigns\/(\w+)\/channel$/)) && M === 'POST') return campaignChannel(req, env, user, m[1]);
  if ((m = p.match(/^\/brand\/campaigns\/(\w+)\/listed$/)) && M === 'POST') return campaignListed(req, env, user, m[1]);
  if ((m = p.match(/^\/brand\/campaigns\/(\w+)\/members\/(\w+)$/)) && M === 'POST') return memberUpdate(req, env, user, m[1], m[2], url, ctx);
  if (p === '/brand/orders' && M === 'GET') return ordersPage(env, user, url);
  if (p === '/brand/orders/csv' && M === 'POST') return ordersCsv(req, env, user);
  if (p === '/brand/orders/manual' && M === 'POST') return ordersManual(req, env, user);
  if ((m = p.match(/^\/brand\/orders\/(\w+)\/code$/)) && M === 'POST') return orderCode(req, env, user, m[1]);
  if (p === '/brand/orders/results' && M === 'POST') return canEdit(user) || canFinance(user) ? recordResults(req, env, user) : forbidden(user);
  if (p === '/brand/orders/confirm' && M === 'POST') return canEdit(user) || canFinance(user) ? confirmMany(req, env, user) : forbidden(user);
  if ((m = p.match(/^\/brand\/orders\/(\w+)\/(confirm|reject|keep|restore)$/)) && M === 'POST') return canEdit(user) || canFinance(user) ? saleDecision(req, env, user, m[1], m[2]) : forbidden(user);
  if (p === '/brand/statements' && M === 'GET') return statementsPage(env, user, url);
  if (p === '/brand/statements' && M === 'POST') return statementsGenerate(req, env, user);
  if ((m = p.match(/^\/brand\/statements\/(\w+)$/)) && M === 'GET') {
    const d = await statementDetail(env, user, m[1], { workspace_id: user.workspace_id });
    if (!d) return page(user, '/brand/statements', 'Not found', '<div class="card"><h1>Statement not found</h1></div>');
    return page(user, '/brand/statements', 'Statement', `<p><a href="/brand/statements">← Statements</a></p>${d.html}`);
  }
  if ((m = p.match(/^\/brand\/statements\/(\w+)\/paid$/)) && M === 'POST') return statementPaid(env, user, m[1]);
  if (p === '/brand/setup' && M === 'GET') return setupPage(env, user, url);
  if (p === '/brand/setup/rotate' && M === 'POST') return rotateSecret(env, user);
  if (p === '/brand/team' && M === 'GET') return teamPage(env, user, url);
  if (p === '/brand/team' && M === 'POST') return teamAdd(req, env, user);
  return null;
}

export { PLATFORMS };
