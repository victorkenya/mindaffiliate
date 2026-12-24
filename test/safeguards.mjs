// Safeguards that hold brands to the attribution model. Usage: node test/safeguards.mjs [baseUrl]
// Locally it also moves dates in the database and catches the staff email on port 8798.
import crypto from 'node:crypto';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { newClient, openCampaign } from './lib.mjs';

const BASE = process.argv[2] || 'http://localhost:8788';
const LOCAL = BASE.includes('localhost');
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };
const tag = Date.now().toString(36), DAY = 86400e3;
const db = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'mindaffiliate-staging', '--local', '--json', ...(process.env.PERSIST ? ['--persist-to', process.env.PERSIST] : []), '--command', sql], { encoding: 'utf8' }))[0].results;
const client = () => newClient(BASE);
const brand = client(), creator = client(), swahili = client(), admin = client(), anon = client();
const at = (n) => new Date(Date.now() + n * DAY).toISOString();
const rowOf = (html, ref) => html.split('<tr>').find((t) => t.includes(`>${ref}<`)) || '';
const has = (s, ...parts) => parts.every((p) => s.includes(p));

let r = await admin('/admin/login', { method: 'POST', form: { email: process.env.ADMIN_EMAIL || 'admin@example.com', password: 'adminpassword123', setup_token: process.env.ADMIN_SETUP_TOKEN || 'local-setup-token' } });
await brand('/brand/signup', { method: 'POST', form: { workspace: 'Fair ' + tag, kind: 'brand', name: 'Faith Brand', email: `delivered+fair${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
await creator('/creator/signup', { method: 'POST', form: { name: 'Achieng Test', email: `achieng+${tag}@test.co.ke`, password: 'creatorpass1', lang: 'en', accept: 'yes' } });
await swahili('/creator/signup', { method: 'POST', form: { name: 'Juma Test', email: `juma+${tag}@test.co.ke`, password: 'creatorpass1', lang: 'sw', accept: 'yes' } });
const wid = (await admin('/admin/workspaces')).text.split('<tr>').find((t) => t.includes('Fair ' + tag)).match(/workspaces\/(\w+)"/)[1];
const setStatus = (status) => admin(`/admin/workspaces/${wid}`, { method: 'POST', form: { status, plan: 'pilot' } });
let secret = (await brand('/brand/setup')).text.match(/id="sec" readonly value="([a-z0-9]+)"/)[1];
async function hook(...orders) {
  const body = JSON.stringify({ orders });
  const res = await anon('/api/v1/orders', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-MA-Workspace': wid, 'X-MA-Signature': crypto.createHmac('sha256', secret).update(body).digest('hex') } });
  return { status: res.status, ...Object.fromEntries((JSON.parse(res.text).results || []).map((x) => [x.order_ref, x])) };
}

// 1. The rules come first
const newCampaign = (name, extra = {}) => brand('/brand/campaigns', { method: 'POST', form: { name, landing_url: 'https://example.com/shop?x=1', rule_type: 'percent', rule_value: '10', window_days: '30', code_prefix: 'FR', listed: '1', ...extra } });
r = await newCampaign('Fair sale ' + tag);
const cid = r.text.match(/campaigns\/(\w+)\/rules"/)[1];
const step = (name, form, who = brand) => who(`/brand/campaigns/${cid}/${name}`, { method: 'POST', form });
const rules = (value, extra = {}) => step('rules', { rule_type: 'percent', rule_value: String(value), window_days: '30', accept: 'yes', ...extra });
ok(has(r.text, 'not open yet', 'A discount code beats a click', 'duplicate of another order') && !r.text.includes('Join code:'), 'a new campaign shows its rules and no join link');
ok((await step('status', { status: 'active' })).text.includes('accept the campaign rules; choose how sales reach you'), 'it cannot open without accepted rules and tracking');
ok((await rules(10, { accept: '' })).text.includes('Tick the box'), 'rules need an explicit yes');
ok(has((await rules(10)).text, 'Rules accepted', 'by Faith Brand'), 'acceptance records who agreed');
const stranger = client();
await stranger('/brand/signup', { method: 'POST', form: { workspace: 'Nosy ' + tag, kind: 'brand', name: 'Nosy', email: `delivered+nosy${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
await step('rules', { rule_type: 'percent', rule_value: '1', window_days: '1', accept: 'yes' }, stranger);
await step('channel', { channel: 'codes' }, stranger);
ok(has((await brand(`/brand/campaigns/${cid}`)).text, 'Commission is 10%', 'choose how sales reach you'), 'another brand cannot change them');

// 2. A test order proves the website works
r = await step('channel', { channel: 'website' });
const link = new URL(r.text.match(/id="testlink" readonly value="([^"]+)"/)[1].replaceAll('&amp;', '&'));
const testClick = link.searchParams.get('ma_click'), testCode = link.searchParams.get('ma_code');
ok(link.searchParams.get('x') === '1' && testClick && testCode.includes('-SITETEST-'), 'the test link opens the landing page with its own click ID and code');
ok((await step('status', { status: 'active' })).text.includes('send a successful test order'), 'a website campaign cannot open before its test order');
ok((await hook({ order_ref: 'real-1', value: 5 })).status === 403, 'a brand waiting for approval cannot send real sales');
ok((await hook({ order_ref: 'T-1', value: 500, code: testCode }))['T-1'].tracking === 'incomplete' && has((await brand(`/brand/campaigns/${cid}`)).text, 'without the click ID', 'not ready yet'), 'a test order without the click ID fails and says what is missing');
ok((await hook({ order_ref: 'T-2', click_id: testClick }))['T-2'].error.includes('without a value'), 'a test order without a value fails');
ok((await hook({ order_ref: 'T-3', value: 500, click_id: testClick, code: testCode, status: 'paid' }))['T-3'].tracking === 'ok', 'a complete test order passes, even before the brand is approved');
r = await brand('/brand/setup/rotate', { method: 'POST', form: {} });
secret = r.text.match(/id="sec" readonly value="([a-z0-9]+)"/)[1];
ok((await step('status', { status: 'active' })).text.includes('send a successful test order'), 'a new signing secret needs a new test order');
await hook({ order_ref: 'T-4', value: 500, click_id: testClick });
r = await step('status', { status: 'active' });
ok(has(r.text, 'Campaign open', 'Join code:'), 'the campaign opens');
ok(!/T-[1-4]</.test((await brand('/brand/orders')).text), 'test orders are never saved as sales');
ok((await step('channel', { channel: 'codes' })).text.includes('Pause the campaign'), 'tracking cannot be switched while the campaign runs');
await setStatus('active');

// Creators see the rules and the record before they join
const card = async (who) => (await who('/creator/open')).text.split('<div class="card">').find((t) => t.includes('Fair sale ' + tag));
ok(has(await card(creator), 'No track record yet', 'How sales are credited', 'Commission is 10%', 'its answer is final'), 'creators see the rules and the brand’s record before joining');
ok(has(await card(swahili), 'bado haina rekodi', 'Jinsi mauzo yanavyohesabiwa', 'Nambari ya punguzo hutangulia mbofyo'), 'and in Swahili');
for (const c of [creator, swahili]) await c(`/creator/open/${cid}`, { method: 'POST', form: {} });
r = await brand(`/brand/campaigns/${cid}`);
for (const m of r.text.matchAll(/members\/(\w+)"><input type="hidden" name="status" value="approved"/g)) await step(`members/${m[1]}`, { status: 'approved' });
const home = (await creator('/creator')).text;
const slug = home.match(/\/r\/([a-z0-9]{7})"/)[1], code = home.match(/value="(FR-ACHIEN-[A-Z0-9]{4})"/)[1];
const codeSw = (await swahili('/creator')).text.match(/value="(FR-JUMA-[A-Z0-9]{4})"/)[1];

// Rule changes apply only to later sales
const commission = async (ref) => rowOf((await brand('/brand/orders')).text.split('Recent orders')[1], ref).match(/KES[\s\S]*KES ([\d,.]+)<\/td>/)?.[1];
await hook({ order_ref: 'V-before', value: 1000, code });
r = await rules(25, { window_days: '1' });
ok(has(r.text, 'apply to sales made from now on', '10% of each confirmed sale, 30 days → '), 'a rule change keeps the old rules on record');
await new Promise((s) => setTimeout(s, 20));
await hook({ order_ref: 'V-late', value: 1000, code, ordered_at: at(-0.5) }, { order_ref: 'V-today', value: 1000, code, ordered_at: new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10) }, { order_ref: 'V-after', value: 1000, code });
ok(await commission('V-before') === '100' && await commission('V-late') === '100' && await commission('V-today') === '100', 'sales made before the change keep the old commission, even when reported later');
ok(await commission('V-after') === '250', 'sales made after it get the new commission');
ok(has((await creator('/creator')).text, 'Changes: ', '25% of each confirmed sale, 1 day'), 'creators see the change');
r = await anon(`/r/${slug}?p=tiktok`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)' } });
const click = new URL(r.loc).searchParams.get('ma_click');
await new Promise((s) => setTimeout(s, 800));
r = await hook({ order_ref: 'V-win', value: 1000, click_id: click, ordered_at: at(3) });
ok(r['V-win'].reason === 'outside_attribution_window', 'a shorter click window applies to later sales');

// 3. Final results, each with a reason
const result = (form) => brand('/brand/orders/results', { method: 'POST', form });
await hook({ order_ref: 'F-1', value: 100, code }, { order_ref: 'F-2', value: 100, code }, { order_ref: 'F-3', value: 100, code: codeSw }, { order_ref: 'F-4', value: 100, code, status: 'paid' }, { order_ref: 'F-5', value: 100, click_id: click, status: 'paid' });
ok((await result({ order_ref: 'F-1', result: 'paid' })).text.includes('Recorded: 1 paid, 0'), 'the sales team records a paid order by its number');
r = await result({ list: 'F-2,Cancelled,Never collected\nF-3,returned,"Faulty, sent back"\nF-9,paid\nF-4,maybe' });
ok(has(r.text, 'Recorded: 0 paid, 2', 'Not found: F-9', 'not understood: F-4'), 'many results at once, with a list of what could not be recorded');
ok(rowOf((await swahili('/creator/earnings')).text, 'F-3').includes('zilirejeshwa: Faulty, sent back'), 'the creator sees the reason and note, in Swahili too');
ok((await result({ order_ref: 'F-4', result: 'fake' })).text.includes('can only be cancelled or returned'), 'a confirmed sale cannot be reversed for other reasons');
r = await hook({ order_ref: 'F-4', status: 'refunded', reason: 'Wrong size' }, { order_ref: 'F-6', value: 70, code, status: 'cancelled' });
let e = (await creator('/creator/earnings')).text;
ok(r['F-4'].status === 'refunded' && has(rowOf(e, 'F-4'), 'refunded', 'Returned, refunded or charged back: Wrong size', '/dispute'), 'a refund of a confirmed sale stays visible with its reason');
ok(has(rowOf(e, 'F-6'), 'rejected', 'Cancelled or never paid'), 'an order first reported as cancelled is shown to the creator');
ok((await creator('/creator')).text.includes('Sales turned down that you can still question: 3'), 'the creator is told on the home page');

// 4. Evidence, and one question
const perf = (await creator('/creator/performance')).text;
ok(has(rowOf(perf, 'F-1'), 'confirmed', 'Your code was used', code) && has(rowOf(perf, 'F-5'), 'Your link was tapped', 'tiktok'), 'creators see what matched each sale');
ok(!perf.includes('>F-3<'), 'and never another creator’s sales');
const sid = (html, ref) => rowOf(html, ref).match(/(?:orders|sales)\/(\w+)\//)?.[1];
const f4 = sid(e, 'F-4'), ask = (who, id, note) => who(`/creator/sales/${id}/dispute`, { method: 'POST', form: { note } });
ok((await ask(swahili, f4, 'mine now')).text.includes('hauwezi kupingwa'), 'another creator cannot question it');
ok((await ask(creator, f4, 'Buyer kept it')).text.includes('sent to the brand') && (await ask(creator, f4, 'Again')).text.includes('no longer be questioned'), 'a refund can be questioned once');
let b = (await brand('/brand/orders')).text;
ok(has(rowOf(b, 'F-4'), 'Buyer kept it', 'Wrong size', '/keep') && b.includes('within 10 working days') && (await brand('/brand')).text.includes('1 creator questions a sale'), 'the brand sees the question and the time to answer');
await brand(`/brand/orders/${f4}/keep`, { method: 'POST', form: { note: 'Courier confirms the return' } });
e = (await creator('/creator/earnings')).text;
ok(has(rowOf(e, 'F-4'), 'Courier confirms the return', 'final') && !rowOf(e, 'F-4').includes('/dispute'), 'the brand’s answer is final');
ok((await result({ order_ref: 'F-4', result: 'paid' })).text.includes('Recorded: 1 paid'), 'the brand can still put the sale back');

// Refund after the statement was locked
await brand('/brand/statements', { method: 'POST', form: { period: new Date().toISOString().slice(0, 7) } });
await hook({ order_ref: 'F-1', status: 'returned' });
const st = (await creator('/creator/earnings')).text.match(/\/creator\/statements\/(\w+)"/)[1];
r = await creator(`/creator/statements/${st}`);
ok(has(r.text, '1 sale on this statement', 'cancelled or returned after it was locked') && rowOf(r.text, 'F-2') === '', 'a refund after locking shows on the statement');
r = await brand('/brand/statements', { method: 'POST', form: { period: new Date().toISOString().slice(0, 7) } });
ok(!r.text.includes('statements created'), 'refunded and rejected sales never reach a new statement');

// 5. The record and staff checks
ok(/Confirmed \d+% of \d+ creator sales in the last 6 months, in less than a day/.test(await card(creator)) && (await brand('/brand')).text.includes('Your record with creators'), 'creators and the brand see the confirmation record');
await hook(...['a', 'b', 'c', 'd', 'e'].map((x) => ({ order_ref: 'R-' + x, value: 10, code, status: 'cancelled' })));
const check = async () => (await admin('/admin/checks')).text.split('<tr>').find((t) => t.includes('Fair ' + tag)) || '';
ok((await check()).includes('decided sales rejected or refunded'), 'staff see a brand that turns down many sales');
ok((await admin(`/admin/workspaces/${wid}/pause`, { method: 'POST', form: { reason: '' } })).text.includes('Write a reason'), 'pausing needs a reason');
ok((await brand(`/admin/workspaces/${wid}/pause`, { method: 'POST', form: { reason: 'sneaky' }, follow: false })).loc.startsWith('/admin/login'), 'only staff can pause');
await admin(`/admin/workspaces/${wid}/pause`, { method: 'POST', form: { reason: 'Too many rejections' } });
ok((await brand('/brand')).text.includes('paused this workspace: Too many rejections') && !(await card(creator)) && (await creator('/creator')).text.includes('has paused this brand'), 'the brand sees why, new creators cannot find it, its creators are told');
r = await anon(`/r/${slug}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)' } });
ok(!r.loc.includes('ma_click') && (await hook({ order_ref: 'P-1', value: 50, code }))['P-1'].attributed, 'links stop counting but sales are still accepted');
ok((await newCampaign('Blocked ' + tag)).text.includes('Workspace paused'), 'a paused brand cannot start a campaign');
await admin(`/admin/workspaces/${wid}`, { method: 'POST', form: { status: 'paused', plan: 'growth' } });
ok((await check()).includes('Too many rejections'), 'changing the plan keeps the pause and its reason');
await admin(`/admin/workspaces/${wid}/resume`, { method: 'POST', form: {} });
ok(!!(await card(creator)), 'staff can resume the brand');

if (LOCAL) {
  const inbox = [];
  const resend = http.createServer((q, a) => { let t = ''; q.on('data', (d) => { t += d; }); q.on('end', () => { inbox.push(JSON.parse(t)); a.setHeader('Connection', 'close'); a.end('{"id":"1"}'); }); }).listen(8798);
  const daily = () => fetch(BASE + '/cdn-cgi/handler/scheduled');
  // An unanswered question, a decision past its 14 days, and a brand with many clicks but no sales
  const r2 = sid((await creator('/creator/earnings')).text, 'R-a'), r3 = sid((await creator('/creator/earnings')).text, 'R-b');
  await ask(creator, r2, 'This was paid');
  const quiet = await openCampaign(stranger, await stranger('/brand/campaigns', { method: 'POST', form: { name: 'Quiet', landing_url: 'https://example.com/q', rule_type: 'flat', rule_value: '5' } }));
  const qid = quiet.text.match(/campaigns\/(\w+)\/status"/)[1];
  // Campaign as it was before this step existed: active, no accepted rules
  db(`UPDATE orders SET disputed_at=${Date.now() - 15 * DAY} WHERE id='${r2}'; UPDATE orders SET decided_at=${Date.now() - 15 * DAY} WHERE id='${r3}';
    UPDATE workspaces SET status='active' WHERE name='Nosy ${tag}'; DELETE FROM rule_versions WHERE campaign_id='${qid}'; UPDATE campaigns SET channel=NULL, test_click=NULL, created_at=${Date.now() - 30 * DAY} WHERE id='${qid}';
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<200) INSERT INTO clicks (id,membership_id,campaign_id,platform,ts) SELECT 'q${tag}'||i, (SELECT id FROM memberships LIMIT 1), '${qid}', 'x', ${Date.now()} FROM n`);
  ok((await ask(creator, r3, 'Too late?')).text.includes('no longer be questioned'), 'a decision cannot be questioned after 14 days');
  await daily();
  const mine = () => inbox.filter((m) => m.text.includes('Nosy ' + tag) || m.text.includes('Fair ' + tag));
  ok(mine().length === 1 && has(mine()[0].text, `Nosy ${tag}: 200 clicks`, 'no creator sales reported', `Fair ${tag}: 1 creator question unanswered`, 'not proof'), 'the daily run emails staff about unusual brands');
  await daily();
  ok(mine().length === 1, 'the same pattern is not emailed again the next day');
  const old = (form, s = 'rules') => stranger(`/brand/campaigns/${qid}/${s}`, { method: 'POST', form });
  ok((await stranger(`/brand/campaigns/${qid}`)).text.includes('not accepted yet'), 'a campaign opened before this step keeps running and is asked to accept');
  r = await old({ rule_type: 'flat', rule_value: '9', window_days: '30', accept: 'yes' });
  ok(r.text.includes('KES 5 per confirmed sale, 30 days → '), 'its old rules stay on record for earlier sales');
  inbox.length = 0;
  await client()('/brand/signup', { method: 'POST', form: { workspace: 'New ' + tag, kind: 'brand', name: 'Nia', email: `new${tag}@test.co.ke`, password: 'supersecret123', accept: 'yes' } });
  await new Promise((s) => setTimeout(s, 700));
  ok(inbox.length === 1 && inbox[0].bcc.join() === 'info@mindfulmarketing.co.ke,staff@test.co.ke', 'a new brand\'s welcome email copies info@ and the staff in ADMIN_EMAILS');
  await new Promise((s) => { resend.close(s); resend.closeAllConnections(); });
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
