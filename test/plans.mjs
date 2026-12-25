// Plans: the limit on live campaigns, ending a campaign, the staff form and what brands see. Usage: node test/plans.mjs [baseUrl]
// Locally it also checks the log and the daily reminder, and catches staff email on port 8798 (start the server as for safeguards.mjs).
import crypto from 'node:crypto';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { newClient, openCampaign, setPlan } from './lib.mjs';

const BASE = process.argv[2] || 'http://localhost:8788', LOCAL = BASE.includes('localhost');
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };
const tag = Date.now().toString(36), DAY = 86400e3;
const day = (n) => new Date(Date.now() + 3 * 3600e3 + n * DAY).toISOString().slice(0, 10);
const has = (s, ...parts) => parts.every((p) => s.includes(p));
const db = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'mindaffiliate-staging', '--local', '--json', ...(process.env.PERSIST ? ['--persist-to', process.env.PERSIST] : []), '--command', sql], { encoding: 'utf8' }))[0].results;
const client = () => newClient(BASE), brand = client(), creator = client(), admin = client(), anon = client(), marketer = client(), stranger = client();

await admin('/admin/login', { method: 'POST', form: { email: process.env.ADMIN_EMAIL || 'admin@example.com', password: 'adminpassword123', setup_token: process.env.ADMIN_SETUP_TOKEN || 'local-setup-token' } });
await brand('/brand/signup', { method: 'POST', form: { workspace: 'Plan ' + tag, kind: 'brand', name: 'Pia', email: `delivered+plan${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
await stranger('/brand/signup', { method: 'POST', form: { workspace: 'Else ' + tag, kind: 'brand', name: 'Eli', email: `delivered+else${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
await creator('/creator/signup', { method: 'POST', form: { name: 'Anna Test', email: `anna+plan${tag}@test.co.ke`, password: 'creatorpass1', lang: 'en', accept: 'yes' } });
const row = async () => (await admin('/admin/workspaces')).text.split('<tr>').find((t) => t.includes('Plan ' + tag));
const wid = (await row()).match(/workspaces\/(\w+)"/)[1];
await admin(`/admin/workspaces/${wid}`, { method: 'POST', form: { status: 'active' } });
const make = (name, extra = {}, who = brand) => who('/brand/campaigns', { method: 'POST', form: { name, landing_url: 'https://example.com/', rule_type: 'percent', rule_value: '10', window_days: '30', code_prefix: name.replace(/\W/g, '').slice(0, 6), ...extra } });
const idOf = (r) => r.text.match(/campaigns\/(\w+)\/rules"/)[1];
const view = (id) => brand(`/brand/campaigns/${id}`);
const set = (id, status, opts = {}, who = brand) => who(`/brand/campaigns/${id}/status`, { method: 'POST', form: { status }, ...opts });
const isLive = async (id) => (await view(id)).text.includes('Pause campaign');
const card = async (who = brand) => (await who('/brand/campaigns')).text.match(/id="plan">[\s\S]*?<\/div>/)[0];

// ---------- One live campaign ----------
ok(has(await card(), 'Pilot · 0 of 1 live campaign') && has((await brand('/brand')).text, 'id="plan"'), 'a new brand sees its plan and that nothing is live');
const A = idOf(await openCampaign(brand, await make('Alpha sale')));
ok(await isLive(A), 'the first campaign opens');
const b0 = await make('Beta sale'), B = idOf(b0);
let r = await openCampaign(brand, b0);
ok(has(r.text, 'Not opened. Your plan includes 1 live campaign', 'Alpha sale', 'when that campaign ends', 'Ask for another campaign', 'See Alpha sale') && !r.text.includes('<button>Open campaign'), 'the second stays a draft, with a friendly message instead of the button');
ok(decodeURIComponent(r.text.match(/wa\.me\/254720430434\?text=([^"&]*Pilot[^"&]*)"/)[1]).includes(`Plan ${tag} would like another live campaign`), 'the WhatsApp message holds the brand and plan');
r = await set(B, 'active', { follow: false });
ok(r.status === 303 && r.loc.startsWith(`/brand/campaigns/${B}?warn=`) && !(await isLive(B)) && await isLive(A), 'an old tab gets the same answer and changes nothing');
ok(has(await card(), '1 of 1 live campaign', '1 draft'), 'the plan card counts live campaigns and drafts');
ok(!(await view(A)).text.includes('you cannot resume it until'), 'pausing the only live campaign needs no warning');

await set(A, 'paused');
ok(has((await set(B, 'active')).text, 'Campaign open'), 'a paused campaign takes no place');
ok(has((await set(A, 'active')).text, 'Not resumed.', 'resume it when that campaign ends') && !(await isLive(A)), 'the paused one cannot come back while the place is taken');
const past = await openCampaign(brand, await make('Past sale', { starts_at: day(-5), ends_at: day(-1) }));
ok(has(past.text, 'Campaign open') && has(await card(), '1 of 1 live'), 'a campaign past its end date takes no place');
const future = await openCampaign(brand, await make('Future sale', { starts_at: day(5), ends_at: day(9) }));
ok(future.text.includes('Not opened'), 'one that starts later does');

// ---------- Ending a campaign ----------
const join = (await view(B)).text.match(/Join code: <b class="mono">([A-Z0-9]+)</)[1];
await creator('/creator/join', { method: 'POST', form: { code: join } });
await brand(`/brand/campaigns/${B}/members/${(await view(B)).text.match(/members\/(\w+)"/)[1]}`, { method: 'POST', form: { status: 'approved' } });
const h = (await creator('/creator')).text, slug = h.match(/\/r\/([a-z0-9]{7})"/)[1], code = h.match(/value="(BETASA-[A-Z0-9-]+)"/)[1];
const visit = async () => (await anon(`/r/${slug}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)' } })).loc;
const click = new URL(await visit()).searchParams.get('ma_click');
const secret = (await brand('/brand/setup')).text.match(/id="sec" readonly value="([a-z0-9]+)"/)[1];
async function sell(...orders) {
  const body = JSON.stringify({ orders });
  return JSON.parse((await anon('/api/v1/orders', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-MA-Workspace': wid, 'X-MA-Signature': crypto.createHmac('sha256', secret).update(body).digest('hex') } })).text).results;
}
await new Promise((s) => setTimeout(s, 1000));
const before = new Date().toISOString();
await new Promise((s) => setTimeout(s, 50));
ok(has((await view(B)).text, 'End campaign', 'This affects 1 creator', 'We do not email creators'), 'ending asks first and says how many creators it affects');
ok(!has((await set(B, 'ended', {}, stranger)).text, 'Campaign ended') && await isLive(B), 'another brand cannot end it');
r = await set(B, 'ended');
ok(has(r.text, 'Campaign ended. Please tell its creators.', 'cannot be opened again') && !/Resume campaign|Pause campaign|Join code:/.test(r.text), 'the brand ends the campaign');
await new Promise((s) => setTimeout(s, 50));
const s = await sell({ order_ref: 'E-1', value: 1000, code, ordered_at: before }, { order_ref: 'E-2', value: 1000, code }, { order_ref: 'E-3', value: 1000, click_id: click });
ok(s[0].attributed && s[2].method === 'click' && s[1].reason === 'after_campaign_end', 'earlier sales and earlier clicks still earn, later code sales do not');
const after = await visit();
ok(after.startsWith('https://example.com/') && !after.includes('ma_click'), 'the link still opens the brand’s page, without counting');
ok(has((await set(B, 'active')).text, 'cannot be opened again') && has((await set(B, 'paused')).text, 'cannot be opened again'), 'an ended campaign stays ended');
ok((await set(idOf(await make('Draft only')), 'ended')).text.includes('not open yet'), 'a draft cannot be ended');
ok((await set(A, 'active'), await isLive(A)), 'the place is free at once');

// ---------- Two people at the same moment ----------
await set(A, 'ended');
const ready = [];
for (const n of ['One', 'Two', 'Three', 'Four']) { const d = await make('Race ' + n); await openCampaign(async (p, o) => (p.endsWith('/status') ? d : brand(p, o)), d); ready.push(idOf(d)); }
await Promise.all(ready.map((id) => set(id, 'active')));
const won = (await Promise.all(ready.map(isLive))).filter(Boolean).length;
ok(won === 1, `four campaigns opened at once: ${won} is live`);

// ---------- Staff form ----------
const plan = (name, more) => setPlan(admin, wid, name, more);
ok((await plan('track', { reason: '' })).text.includes('Write a reason'), 'a change needs a reason');
ok((await plan('gold')).text.includes('Choose a plan') && (await plan('track', { extra_campaigns: '-1' })).text.includes('whole number') && (await plan('track', { fee: '15,000' })).text.includes('without commas') && (await plan('track', { rate_lock_until: day(30) })).text.includes('needs the agreed fee'), 'unclear values are refused');
ok((await brand(`/admin/workspaces/${wid}/plan`, { follow: false })).loc.startsWith('/admin/login') && (await brand(`/admin/workspaces/${wid}/plan`, { method: 'POST', form: { plan: 'enterprise', extra_campaigns: '9', reason: 'please' }, follow: false })).loc.startsWith('/admin/login'), 'brands cannot open or send the staff form');
r = await plan('managed', { extra_campaigns: '1', fee: '95000', plan_until: day(10), rate_lock_until: day(90), reason: 'Signed for 3 months' });
ok(has(r.text, 'is on Managed and may have 3 live campaigns') && has(await row(), 'Managed', '+ 1 extra', '1 of 3 live', '1 with sales in 30 days', `paid until ${day(10)}`) && !(await row()).includes('price lock'), 'staff set the plan; the list shows use and dates coming up');
ok((await plan('managed', { extra_campaigns: '1', fee: '95000', plan_until: day(10), rate_lock_until: day(90) })).text.includes('Nothing was changed'), 'the same values change nothing');
ok((await admin(`/admin/workspaces/${wid}/plan`, { method: 'POST', form: { seen: '["pilot",0,null,1,null,null]', plan: 'track', extra_campaigns: '0', reason: 'Old tab' } })).text.includes('Someone else changed this plan') && has(await row(), 'Managed'), 'a form opened before another change is refused');
await admin(`/admin/workspaces/${wid}`, { method: 'POST', form: { status: 'active' } });
ok(has(await row(), 'Managed', '+ 1 extra'), 'changing the status leaves the plan alone');
ok(has((await admin('/admin/audit')).text.replaceAll('&quot;', '"'), 'workspace.plan_changed', 'Signed for 3 months', '"fee":95000', '"limit":3', '"live":1'), 'the log holds old and new plan, limit, fee, live campaigns and reason');

// ---------- What the brand sees ----------
await brand('/brand/team', { method: 'POST', form: { name: 'Max', email: `delivered+max${tag}@resend.dev`, role: 'marketer', password: 'supersecret123' } });
await marketer('/brand/login', { method: 'POST', form: { email: `delivered+max${tag}@resend.dev`, password: 'supersecret123' } });
ok(has(await card(), 'Managed · 1 of 3 live campaigns', 'KES 95,000 + VAT a month', `Paid until ${day(10)}`, `Price locked until ${day(90)}`), 'the owner sees the fee and dates');
ok(has(await card(marketer), 'Managed · 1 of 3 live campaigns') && !/KES|until/.test(await card(marketer)), 'a marketer sees the plan without them');

ok((await plan('track', { fee: '40000', fee_months: '2' })).text.includes('how many months'), 'a fee covers 1 or 3 months');
await plan('track', { fee: '40000', fee_months: '3', plan_until: day(90), reason: 'Paid 3 months upfront' });
ok(has(await card(), 'Track', 'KES 40,000 + VAT for 3 months, paid upfront', `Paid until ${day(90)}`) && has((await admin(`/admin/workspaces/${wid}/plan`)).text, 'value="3" selected') && has((await admin('/admin/audit')).text.replaceAll('&quot;', '"'), '"fee":40000,"fee_months":3'), 'a fee for 3 months upfront is kept, shown and logged');
await plan('managed', { extra_campaigns: '1', fee: '95000', reason: 'Back to Managed' });

// ---------- Downgrade ----------
const drafts = ready.slice();
const live = []; for (const id of drafts) if (await isLive(id)) live.push(id);
const spare = drafts.filter((id) => !live.includes(id));
await set(spare[0], 'active');
r = await plan('track', { fee: '15000', reason: 'Moved down' });
ok(has(r.text, 'It has 2 live. They keep running, but it cannot open another.') && has(await row(), 'Over limit: 2 of 1'), 'a smaller plan says what happens and flags the brand');
ok(await isLive(live[0]) && await isLive(spare[0]) && has(await card(), 'Track · 2 live, your plan includes 1', 'Both keep running.'), 'both campaigns keep running');
ok(has((await set(spare[1], 'active')).text, 'Not opened.', 'when both end'), 'no third one opens');
ok(has((await view(live[0])).text, 'If you pause this one, you cannot resume it until another ends'), 'the pause button warns first');
await set(live[0], 'paused');
ok(has((await set(live[0], 'active')).text, 'Not resumed.'), 'and it is right');
ok((await sell({ order_ref: 'D-1', value: 500, code, ordered_at: before }))[0].attributed, 'sales are never limited by the plan');

if (LOCAL) {
  const inbox = [];
  const resend = http.createServer((q, a) => { let t = ''; q.on('data', (d) => { t += d; }); q.on('end', () => { inbox.push(JSON.parse(t)); a.setHeader('Connection', 'close'); a.end('{"id":"1"}'); }); }).listen(8798);
  const daily = async () => { inbox.length = 0; await fetch(BASE + '/cdn-cgi/handler/scheduled'); return inbox.filter((m) => m.text.includes('Plan ' + tag)); };
  await plan('track', { fee: '15000', plan_until: day(20), rate_lock_until: day(60), reason: 'Paid' });
  ok((await daily()).length === 0, 'a date 20 days away is not mentioned');
  await plan('track', { fee: '15000', plan_until: day(12), rate_lock_until: day(60), reason: 'Paid' });
  const [m] = await daily();
  ok(m && has(m.text, `Plan ${tag} (Track): paid until ${day(12)}.`, 'Nothing is switched off') && !m.text.includes('price lock'), 'the daily run emails staff 14 days before');
  ok((await daily()).length === 0, 'the same date is mentioned once');
  await plan('track', { fee: '15000', plan_until: day(-1), reason: 'Late' });
  ok((await daily()).length === 1 && await isLive(spare[0]), 'a date that passed is mentioned and stops nothing');
  db(`UPDATE workspaces SET plan='growth' WHERE id='${wid}'`);
  ok(has(await row(), 'growth', '1 of 1 live') && has((await admin(`/admin/workspaces/${wid}/plan`)).text, 'old name, choose a plan') && has(await card(), 'growth · 1 of 1'), 'an old plan name gets one live campaign until staff choose');
  await new Promise((x) => { resend.close(x); resend.closeAllConnections(); });
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
