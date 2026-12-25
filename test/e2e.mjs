// End-to-end smoke test. Usage: node test/e2e.mjs [baseUrl]
import crypto from 'node:crypto';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { newClient, openCampaign } from './lib.mjs';

const BASE = process.argv[2] || 'http://localhost:8787';
const LOCAL = BASE.includes('localhost');
const ip = (v) => (LOCAL ? { 'CF-Connecting-IP': v } : {});
const ADMIN = process.env.ADMIN_EMAIL || 'admin@example.com';
// Listed in ADMIN_EMAILS (wrangler.jsonc) but never given an account, so its sign-in is a first sign-in on every run.
const NEW_ADMIN = 'first-signin@example.com';
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };

const client = () => newClient(BASE);

const tag = Date.now().toString(36);
const brand = client(), creator = client(), creator2 = client(), admin = client(), anon = client();

// Landing
let r = await anon('/');
ok(r.status === 200 && r.text.includes('Give creators a link.</span> <span>See who sells.') && r.text.includes('mindfulmarketing.co.ke/?ref=ma-util'), 'landing page renders');
ok(r.text.includes('<link rel="canonical" href="https://affiliate.mindfulmarketing.co.ke/">') && r.text.includes('property="og:image" content="https://affiliate.mindfulmarketing.co.ke/img/hero-desktop-1200.webp"'), 'landing page has a canonical address and a full sharing picture address');
ok(r.text.includes('How are creators protected?') && r.text.includes('href="mailto:info@mindfulmarketing.co.ke"'), 'landing page explains creator protection and shows the contact email');
ok(r.text.includes('class="sample-cue"') && r.text.includes('.sample td:first-child{white-space:nowrap}'), 'sample table has its phone layout and swipe cue');
ok(r.text.split('KES 70,000').length === 4 && !r.text.includes('7,500'), 'landing page shows the starting price in all three places');
ok(r.text.includes('We approve new brand accounts within 48 hours') && (await anon('/brand/signup')).text.includes('within 48 hours'), 'landing and brand sign-up pages say how long approval takes');
r = await anon('/signin');
ok(r.status === 200 && r.text.includes('/brand/login') && r.text.includes('/creator/login'), 'sign-in chooser offers brand and creator');
r = await fetch(BASE + '/img/hero-desktop-1600.webp');
ok(r.status === 200 && r.headers.get('content-type') === 'image/webp', 'hero image served from KV');
r = await fetch(BASE + '/img/nope.webp');
ok(r.status === 404, 'missing image 404');
r = await anon('/brand/login');
ok(r.text.includes('https://mindfulmarketing.co.ke/?ref=ma-util') && r.text.includes('?ref=ma-footer'), 'back-link to Mindful Marketing on portal pages');
r = await anon('/brand', { follow: false });
ok(r.status === 303 && r.loc === '/brand/login', 'brand portal requires login');

// Every sign-in and sign-up field has a label tied to it
for (const [path, count] of [['/brand/login', 2], ['/brand/signup', 6], ['/creator/login', 2], ['/creator/signup', 9], ['/admin/login', 3], ['/brand/forgot', 1], ['/creator/forgot', 1]]) {
  r = await anon(path);
  const labels = [...r.text.matchAll(/<label\b([^>]*)>/g)].map((m) => m[1].match(/\bfor="([^"]+)"/)?.[1]);
  const ids = [...r.text.matchAll(/<[a-z][^>]*?\sid="([^"]+)"/g)].map((m) => m[1]);
  ok(labels.length === count && labels.every((id) => id && ids.filter((x) => x === id).length === 1), `${path}: all ${count} fields have a linked label`);
}

// Privacy Policy and Terms
for (const [path, title, line] of [['/privacy', 'Privacy Policy', '13 months, then deleted'], ['/terms', 'Terms of Service', 'Raise it within 14 days']]) {
  r = await anon(path);
  ok(r.status === 200 && r.text.includes(`<h1>${title}</h1>`) && r.text.includes(line), `${path} page renders`);
  const gaps = r.text.includes('class="gap"');
  ok(gaps === r.text.includes('Draft for review, not in force') && (!gaps || r.text.includes('noindex')), `${path}: labelled a draft while it has gaps`);
}
for (const path of ['/', '/signin', '/brand/signup', '/creator/signup']) {
  r = await anon(path);
  ok(r.text.includes('<a href="/privacy">Privacy Policy</a>') && r.text.includes('<a href="/terms">Terms of Service</a>'), `${path}: footer links to privacy and terms`);
}
ok((await anon('/terms')).text.includes('We do not owe creators commission') && (await anon('/creator/signup')).text.includes('MindAffiliate never holds or sends it'), 'terms and creator sign-up say brands, not MindAffiliate, pay creators');
r = await anon('/brand/signup');
ok(/<input id="f-accept"[^>]*required>/.test(r.text) && !/<input id="f-accept"[^>]*checked/.test(r.text) && !r.text.includes('18 or over'), 'brand sign-up has an unticked acceptance box');
r = await anon('/creator/signup');
ok(/<input id="f-accept"[^>]*required>/.test(r.text) && !/<input id="f-accept"[^>]*checked/.test(r.text) && r.text.includes('I am 18 or over.'), 'creator sign-up box also confirms 18 or over');
r = await anon('/brand/signup', { method: 'POST', form: { workspace: 'No Box ' + tag, name: 'No Box', email: `nobox+${tag}@test.co.ke`, password: 'supersecret123' }, follow: false });
ok(r.status === 200 && r.text.includes('Please tick the box'), 'brand sign-up without the box is refused');
r = await anon('/creator/signup', { method: 'POST', form: { name: 'No Box', email: `nobox+${tag}@test.co.ke`, password: 'creatorpass1' }, follow: false });
ok(r.status === 200 && r.text.includes('Please tick the box'), 'creator sign-up without the box is refused');

// Brand signup
r = await brand('/brand/signup', { method: 'POST', form: { workspace: 'Test Brand ' + tag, kind: 'brand', name: 'Bea Brand', email: `delivered+bea${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
ok(r.text.includes('Attribution dashboard') && r.text.includes('waiting for Mindful Marketing'), 'brand signup → dashboard with pending banner');

// Campaign
r = await brand('/brand/campaigns', { method: 'POST', form: { name: 'Black Friday', product: 'Fridges', landing_url: 'https://example.com/bf', rule_type: 'percent', rule_value: '10', window_days: '30', code_prefix: 'BF', brief: 'Post twice', disclosure: '#ad' } });
ok(r.text.includes('Campaign created') && r.text.includes('not open yet'), 'campaign created, not open yet');
r = await openCampaign(brand, r);
ok(r.text.includes('Campaign open'), 'campaign opens once its rules are accepted and tracking is settled');
const joinCode = r.text.match(/Join code: <b class="mono">([A-Z0-9]+)</)?.[1];
const campId = r.text.match(/action="\/brand\/campaigns\/(\w+)\/status"/)?.[1];
ok(!!joinCode && !!campId, 'join code issued: ' + joinCode);

// Creator joins via link before signup
r = await creator(`/creator/join/${joinCode}`, { follow: false });
ok(r.status === 303 && r.loc.startsWith('/creator/signup?next='), 'join link sends new creator to signup');
r = await creator('/creator/signup', { method: 'POST', form: { name: 'Anna Wanjiku', phone: '07' + String(crypto.randomInt(1e8)).padStart(8, '0'), password: 'creatorpass1', county: 'Nairobi', niche: 'Home', handle: '@anna', lang: 'en', next: `/creator/join/${joinCode}`, accept: 'yes' } });
ok(r.text.includes('Black Friday') && r.text.includes('Join'), 'creator signup → returns to campaign join page');
r = await creator('/creator/join', { method: 'POST', form: { code: joinCode } });
ok(r.text.includes('Request sent') && r.text.includes('Waiting for brand approval'), 'creator join request pending');

// Second creator (Swahili)
await creator2('/creator/signup', { method: 'POST', form: { name: 'Baraka Otieno', email: `baraka+${tag}@test.co.ke`, password: 'creatorpass2', lang: 'sw', accept: 'yes' } });
r = await creator2('/creator/join', { method: 'POST', form: { code: joinCode } });
ok(r.text.includes('Kampeni zangu'), 'Swahili creator UI');

// Login separation
r = await creator('/brand', { follow: false });
ok(r.status === 303 && r.loc.includes('/brand/login?wrong=creator'), 'creator cannot open brand portal');
r = await brand('/creator', { follow: false });
ok(r.status === 303 && r.loc.includes('/creator/login?wrong=brand_user'), 'brand cannot open creator portal');
r = await brand('/admin', { follow: false });
ok(r.status === 303, 'brand cannot open admin');

// Brand approves both
r = await brand(`/brand/campaigns/${campId}`);
const mids = [...r.text.matchAll(/action="\/brand\/campaigns\/\w+\/members\/(\w+)"><input type="hidden" name="status" value="approved"/g)].map((x) => x[1]);
ok(mids.length === 2, 'two pending creators shown to brand');
for (const mid of mids) await brand(`/brand/campaigns/${campId}/members/${mid}`, { method: 'POST', form: { status: 'approved' } });

r = await creator('/creator');
const slug = r.text.match(/\/r\/([a-z0-9]{7})"/)?.[1];
const code = r.text.match(/value="(BF-ANNA-[A-Z0-9]{4})"/)?.[1];
ok(!!slug && !!code, `creator sees link ${slug} and code ${code}`);
const slug2 = (await creator2('/creator')).text.match(/\/r\/([a-z0-9]{7})"/)[1];

// Click while workspace pending: redirects but not counted
r = await anon(`/r/${slug}?p=tiktok`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)' } });
ok(r.status === 302 && r.loc === 'https://example.com/bf', 'pending workspace: link redirects without tracking');

// Admin approves workspace
r = await admin('/admin/login', { method: 'POST', form: { email: 'nobody@x.com', password: 'whateverpassword' } });
ok(r.text.includes('Not a staff account'), 'non-staff email refused at admin login');
const noToken = await admin('/admin/login', { method: 'POST', form: { email: NEW_ADMIN, password: 'adminpassword123' } });
const badToken = await admin('/admin/login', { method: 'POST', form: { email: NEW_ADMIN, password: 'adminpassword123', setup_token: 'wrong-token' } });
ok(noToken.text.includes('setup token was empty') && badToken.text.includes('valid setup token'), 'admin first sign-in without the right token refused');
ok([noToken, badToken].every((x) => x.text.includes('<details open>')), 'setup token box stays open after a refused first sign-in');
r = await admin('/admin/login', { method: 'POST', form: { email: ADMIN, password: 'adminpassword123', setup_token: process.env.ADMIN_SETUP_TOKEN || 'local-setup-token' } });
ok(r.text.includes('MindAffiliate admin'), 'admin first sign-in');
r = await admin('/admin/workspaces');
const wsId = [...r.text.matchAll(/action="\/admin\/workspaces\/(\w+)"/g)].map((x) => x[1]).find((id) => r.text.includes('Test Brand ' + tag));
const rows = r.text.split('<tr>').find((t) => t.includes('Test Brand ' + tag));
const wid = rows.match(/action="\/admin\/workspaces\/(\w+)"/)[1];
await admin(`/admin/workspaces/${wid}`, { method: 'POST', form: { status: 'active', plan: 'pilot' } });

// Tracked clicks. A link preview opens the link first, from the same connection: it must not use up the real click.
await anon(`/r/${slug}`, { follow: false, headers: { 'User-Agent': 'WhatsApp/2.23.20.0', ...ip('1.1.1.1') } });
r = await anon(`/r/${slug}?p=tiktok`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)', ...ip('1.1.1.1') } });
const loc = new URL(r.loc);
const clickId = loc.searchParams.get('ma_click');
ok(r.status === 302 && clickId && loc.searchParams.get('ma_code') === code && loc.searchParams.get('utm_source') === 'tiktok', 'active link redirects with click id, code and UTMs');
await anon(`/r/${slug}?p=tiktok`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)', ...ip('1.1.1.1') } }); // duplicate (same device and IP)
await anon(`/r/${slug}?p=tiktok`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14)', ...ip('1.1.1.1') } }); // other device on the same connection: counts
await anon(`/r/${slug}`, { follow: false, headers: { 'User-Agent': 'facebookexternalhit/1.1' } }); // bot
// Instagram click on the second creator's link: duplicates are per link
await anon(`/r/${slug2}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 Instagram 300.0', ...ip('2.2.2.2') } });
if (LOCAL) await anon(`/r/${slug}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)', ...ip('2.2.2.2') } }); // same link, other IP: counts
r = await anon('/r/nosuch1', { follow: false });
ok(r.status === 404, 'unknown slug → 404');
await new Promise((s) => setTimeout(s, 800));

// Intent event
r = await anon(`/e?c=${clickId}&k=whatsapp_tap`, { method: 'POST' });
ok(r.status === 200 && JSON.parse(r.text).ok, 'intent event recorded');
r = await anon('/t.js');
ok(r.text.includes('MindAffiliate') && r.text.includes('/e'), 'site snippet served');

// Sales: webhook (click attribution), CSV (code attribution), manual
r = await brand('/brand/setup');
const secret = r.text.match(/id="sec" readonly value="([a-z0-9]+)"/)?.[1];
ok(!!secret, 'owner sees webhook secret');
const body = JSON.stringify({ order_ref: 'W-1', value: 50000, click_id: clickId, ordered_at: new Date().toISOString(), status: 'paid' });
const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
r = await anon('/api/v1/orders', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-MA-Workspace': wid, 'X-MA-Signature': sig } });
let j = JSON.parse(r.text);
ok(j.results?.[0]?.attributed && j.results[0].method === 'click' && !j.results[0].awaiting, 'paid webhook order attributed by click and confirmed at once');
r = await anon('/api/v1/orders', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-MA-Workspace': wid, 'X-MA-Signature': 'bad' } });
ok(r.status === 401, 'webhook rejects bad signature');

const csv = `order_ref,value,code,click_id,date,status\nC-1,20000,${code.toLowerCase()},,${new Date().toISOString().slice(0, 10)},confirmed\nC-2,9999,NOPE-CODE,,,`;
r = await brand('/brand/orders/csv', { method: 'POST', form: { text: csv } });
ok(r.text.includes('Imported 2 new orders (1 attributed') && r.text.includes('1 had a code that matches no approved creator'), 'CSV import: code match, unmatched');
r = await brand('/brand/orders/csv', { method: 'POST', form: { text: `order_ref,value,code\nC-1,20000,${code}` } });
ok(r.text.includes('Imported 0 new orders') && r.text.includes('1 already existed'), 'CSV import: the same order uploaded again is ignored');
r = await brand('/brand/orders/manual', { method: 'POST', form: { order_ref: 'QKX123ABC', value: '1000', code } });
ok(r.text.includes('attributed by code. Confirm it'), 'manual M-Pesa ref sale attributed, waits for the brand');
// refund before lock
r = await brand('/brand/orders/csv', { method: 'POST', form: { text: `order_ref,value,status\nQKX123ABC,1000,refunded` } });
ok(r.text.includes('1 cancelled or returned'), 'refund takes the commission back');
const orderId = (html, ref) => html.split('<tr>').find((t) => t.includes(`>${ref}<`))?.match(/\/(?:orders|sales)\/(\w+)\//)?.[1];
r = await brand('/brand');
ok(!r.text.includes('KES 7,000') && r.text.includes('waiting for you to confirm'), 'unconfirmed sale is not counted, dashboard asks for an answer');
r = await brand(`/brand/orders/${orderId((await brand('/brand/orders')).text, 'C-1')}/confirm`, { method: 'POST', form: {} });
ok(r.text.includes('Sale confirmed'), 'brand confirms an uploaded sale');

// Commission rules: campaign dates and attribution window
const day = (n) => new Date(Date.now() + 3 * 3600e3 + n * 86400e3).toISOString().slice(0, 10); // Kenyan calendar date
const at = (n) => new Date(Date.now() + n * 86400e3).toISOString();
async function send(orders) {
  const b = JSON.stringify({ orders });
  const s = crypto.createHmac('sha256', secret).update(b).digest('hex');
  const res = await anon('/api/v1/orders', { method: 'POST', body: b, headers: { 'Content-Type': 'application/json', 'X-MA-Workspace': wid, 'X-MA-Signature': s } });
  return Object.fromEntries(JSON.parse(res.text).results.map((x) => [x.order_ref, x]));
}
async function ruleCampaign(name, prefix, extra) {
  const c = await openCampaign(brand, await brand('/brand/campaigns', { method: 'POST', form: { name, landing_url: 'https://example.com/r', rule_type: 'flat', rule_value: '0', window_days: '7', code_prefix: prefix, ...extra } }));
  const id = c.text.match(/action="\/brand\/campaigns\/(\w+)\/status"/)[1];
  await creator('/creator/join', { method: 'POST', form: { code: c.text.match(/Join code: <b class="mono">([A-Z0-9]+)</)[1] } });
  const v = await brand(`/brand/campaigns/${id}`);
  await brand(`/brand/campaigns/${id}/members/${v.text.match(/members\/(\w+)"/)[1]}`, { method: 'POST', form: { status: 'approved' } });
  const h = await creator('/creator');
  const card = h.text.split('<div class="card">').find((t) => t.includes(`>${name} `) || t.includes(`<h3>${name}`));
  return { slug: card.match(/\/r\/([a-z0-9]{7})"/)[1], code: card.match(new RegExp(`value="(${prefix}-[A-Z0-9-]+)"`))[1] };
}
const why = (x) => x.attributed ? x.method : x.reason;

const endsToday = await ruleCampaign('Ends today', 'END', { starts_at: day(-3), ends_at: day(0) });
r = await anon(`/r/${endsToday.slug}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)', ...ip('3.3.3.3') } });
const endClick = new URL(r.loc).searchParams.get('ma_click');
ok(new URL(r.loc).searchParams.get('ma_days') === '7', 'link passes the attribution window to the site snippet');
await new Promise((s) => setTimeout(s, 800));
const E = endsToday.code;
let o = await send([
  { order_ref: 'R-first', code: E, ordered_at: day(-3) },
  { order_ref: 'R-last', code: E, ordered_at: day(0) },
  { order_ref: 'R-dmy', code: E, ordered_at: day(-1).split('-').reverse().join('/') },
  { order_ref: 'R-late', code: E, ordered_at: `${day(0)} 23:30` },
  { order_ref: 'R-early', code: E, ordered_at: day(-4) },
  { order_ref: 'R-after', code: E, ordered_at: day(1) },
  { order_ref: 'R-sameday', click_id: endClick, ordered_at: day(0) },
  { order_ref: 'R-click-after', code: E, click_id: endClick, ordered_at: at(3) },
  { order_ref: 'R-click-old', code: E, click_id: endClick, ordered_at: at(8) },
]);
ok(why(o['R-first']) === 'code' && why(o['R-last']) === 'code' && why(o['R-late']) === 'code', 'code sale on the first and last campaign day earns');
ok(why(o['R-dmy']) === 'code', 'DD/MM/YYYY order date read as day first');
ok(why(o['R-early']) === 'before_campaign_start', 'code sale before the start date does not earn');
ok(why(o['R-after']) === 'after_campaign_end', 'code sale after the end date does not earn');
ok(why(o['R-sameday']) === 'click', 'click sale with a date-only order on the same day earns');
ok(why(o['R-click-after']) === 'click', 'order after the end date earns when its click came before the end');
ok(!o['R-click-old'].attributed, 'order after the end date and the window does not earn');

const openEnd = await ruleCampaign('Open ended', 'OPN', {});
r = await anon(`/r/${openEnd.slug}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)', ...ip('4.4.4.4') } });
const openClick = new URL(r.loc).searchParams.get('ma_click');
await new Promise((s) => setTimeout(s, 800));
o = await send([
  { order_ref: 'W-in', code: openEnd.code, click_id: openClick, ordered_at: at(6) },
  { order_ref: 'W-out', code: openEnd.code, click_id: openClick, ordered_at: at(8) },
  { order_ref: 'W-typed', code: openEnd.code, ordered_at: at(8) },
]);
ok(why(o['W-in']) === 'code', 'code with a click inside the window earns');
ok(why(o['W-out']) === 'outside_attribution_window', 'code with a click older than the window does not earn');
ok(why(o['W-typed']) === 'code', 'code given without any click earns while the campaign runs');

const future = await ruleCampaign('Starts later', 'FUT', { starts_at: day(2) });
r = await anon(`/r/${future.slug}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)', ...ip('5.5.5.5') } });
ok(r.status === 302 && r.loc === 'https://example.com/r', 'link before the start date redirects without tracking');
r = await brand('/brand/orders/manual', { method: 'POST', form: { order_ref: 'F-1', value: '500', code: future.code } });
ok(r.text.includes('before the campaign started'), 'manual sale explains why no commission was added');
r = await brand('/brand/orders/csv', { method: 'POST', form: { text: `order_ref,value,code,date\nF-2,500,${future.code},${day(0)}` } });
ok(r.text.includes('(0 attributed') && r.text.includes('1 had a creator'), 'CSV import reports sales outside the rules');

// Site snippet forgets the creator when the window closes
{
  const src = (await anon('/t.js')).text;
  const store = {}; let clock = Date.now();
  const visit = (search) => {
    const input = { name: 'ma_code', value: '' };
    const document = { cookie: '', readyState: 'complete', addEventListener() {}, querySelectorAll: (q) => (q.includes('ma_code') ? [input] : []) };
    const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
    class D extends Date { static now() { return clock; } }
    const window = {};
    new Function('window', 'document', 'localStorage', 'location', 'navigator', 'Date', src)(window, document, localStorage, { search }, {}, D);
    return { input: input.value, click: window.MindAffiliate.clickId(), cookie: document.cookie };
  };
  const a = visit('?ma_click=abcdefgh1&ma_code=BF-X&ma_days=7');
  ok(a.input === 'BF-X' && a.cookie.includes('max-age=604800'), 'snippet fills the code and keeps it for the campaign window');
  clock += 6 * 86400e3; ok(visit('').input === 'BF-X', 'snippet still fills the code on day 6');
  clock += 2 * 86400e3; const z = visit(''); ok(z.input === '' && z.click === null, 'snippet forgets code and click after the window');
}

// Open campaigns: a brand lists one, creators ask to join without a code
{
  const name = 'Listed ' + tag;
  const c = await openCampaign(brand, await brand('/brand/campaigns', { method: 'POST', form: { name, product: 'Kettles', landing_url: 'https://example.com/l', rule_type: 'flat', rule_value: '250', code_prefix: 'LST', brief: 'Show the kettle', starts_at: day(1), ends_at: day(5) } }));
  const id = c.text.match(/action="\/brand\/campaigns\/(\w+)\/status"/)[1];
  const list = (on, who = brand) => who(`/brand/campaigns/${id}/listed`, { method: 'POST', form: { listed: on ? '1' : '0' } });
  const ask = (who, cid = id) => who(`/creator/open/${cid}`, { method: 'POST', form: {} });
  const seen = async (who) => (await who('/creator/open')).text.split('<div class="card">').find((t) => t.includes(name));
  ok(c.text.includes('not listed') && c.text.includes(`${day(1)} → ${day(5)}`), 'new campaign is not listed, and shows the dates the brand typed');
  ok(!(await seen(creator)) && (await ask(creator)).text.includes('no longer open'), 'unlisted campaign is hidden and refuses requests');

  const other = client();
  await other('/brand/signup', { method: 'POST', form: { workspace: 'Other ' + tag, kind: 'brand', name: 'Otis', email: `delivered+other${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
  await list(true, other);
  ok(!(await seen(creator)), 'another brand cannot list it');
  const own = await openCampaign(other, await other('/brand/campaigns', { method: 'POST', form: { name: 'Pending ' + tag, landing_url: 'https://example.com/p', rule_type: 'percent', rule_value: '5', listed: '1' } }));
  ok(own.text.includes('once Mindful Marketing approves') && !(await creator('/creator/open')).text.includes('Pending ' + tag), 'campaign of a brand waiting for approval stays hidden');

  ok((await list(true)).text.includes('Campaign listed'), 'brand lists the campaign');
  let card = await seen(creator);
  ok(['Kettles', 'KES 250', 'Show the kettle', day(1), day(5), 'Request to join'].every((x) => card.includes(x)) && !card.includes('example.com'), 'creator sees the offer and its dates');
  ok((await seen(creator2)).includes('Omba kujiunga'), 'open campaigns in Swahili');
  ok((await anon('/creator/open', { follow: false })).loc === '/creator/login', 'open campaigns need a creator sign-in');

  const twice = await Promise.all([ask(creator), ask(creator)]);
  ok(twice.every((x) => x.status === 200 && x.text.includes('Request sent')) && !(await seen(creator)).includes('<button'), 'request sent once, even when tapped twice');
  await ask(creator2);
  let v = await brand(`/brand/campaigns/${id}`);
  const mid = (n) => v.text.split('<tr>').find((t) => t.includes(n))?.match(/members\/(\w+)"/)?.[1];
  const [annaId, barakaId] = [mid('Anna Wanjiku'), mid('Baraka Otieno')];
  ok(v.text.includes('Creators (2)') && !!annaId && !!barakaId, 'both requests wait for the brand');
  const set = (m, status) => brand(`/brand/campaigns/${id}/members/${m}`, { method: 'POST', form: { status } });
  await set(annaId, 'approved'); await set(barakaId, 'removed');
  ok((await creator('/creator')).text.includes('LST-ANNA-') && (await seen(creator)).includes('already in this campaign'), 'approved creator gets a link and code');
  ok((await seen(creator2)).includes('haikukubali') && (await ask(creator2)).text.includes('flash err'), 'declined creator sees the answer and cannot ask again');
  ok((await creator2('/creator')).text.includes('haikukubali') && !(await creator2('/creator')).text.includes('LST-BARAKA'), 'declined creator gets no code');
  await set(barakaId, 'approved');
  ok((await creator2('/creator')).text.includes('LST-BARAKA-'), 'brand can still approve a declined creator');

  await brand(`/brand/campaigns/${id}/status`, { method: 'POST', form: { status: 'paused' } });
  ok(!(await seen(creator)), 'paused campaign is hidden');
  await brand(`/brand/campaigns/${id}/status`, { method: 'POST', form: { status: 'active' } });
  await list(false);
  ok(!(await seen(creator)) && (await creator('/creator')).text.includes('LST-ANNA-'), 'no longer listed: hidden, but its creators keep their links');
  const past = await openCampaign(brand, await brand('/brand/campaigns', { method: 'POST', form: { name: 'Past ' + tag, landing_url: 'https://example.com/o', rule_type: 'flat', rule_value: '1', starts_at: day(-5), ends_at: day(-1), listed: '1' } }));
  ok(past.text.includes('campaign has ended') && !(await creator('/creator/open')).text.includes('Past ' + tag), 'ended campaign is hidden');
}

// Dashboard numbers: commission 10% of 70,000 = 7,000. Valid clicks: tiktok from two devices, instagram, two rule tests = 5, plus one more:
// locally the click from another IP; on staging the repeat click, only if it left through a different IP than the first.
r = await brand('/brand');
const valid = Number(r.text.match(/Valid clicks<\/div><div class="v">(\d+)</)?.[1]);
ok(LOCAL ? valid === 6 : valid === 5 || valid === 6, 'dashboard valid clicks: previews and repeats excluded, second device on one connection included');
ok(r.text.includes('KES 7,000'), 'dashboard commission KES 7,000');
ok(r.text.includes('tiktok') && r.text.includes('instagram'), 'platform breakdown');

// Statements
const period = new Date().toISOString().slice(0, 7);
r = await brand('/brand/statements', { method: 'POST', form: { period } });
ok(r.text.includes('1 statements created'), 'statement generated');
const stId = r.text.match(/href="\/brand\/statements\/(\w+)"/)?.[1];
r = await creator('/creator/earnings');
ok(r.text.includes('KES 7,000') && r.text.includes('owed'), 'creator sees KES 7,000 owed');
r = await creator(`/creator/statements/${stId}`);
ok(r.text.includes('W-1') && r.text.includes('C-1'), 'creator sees locked order list');
r = await creator2(`/creator/statements/${stId}`);
ok(r.text.includes('Not found'), 'other creator cannot read statement');
r = await brand(`/brand/statements/${stId}/paid`, { method: 'POST', form: {} });
ok(r.text.includes('Statement marked paid'), 'brand marks paid');
r = await creator('/creator/earnings');
ok(r.text.includes('marked paid'), 'creator sees marked paid');

// Sale confirmation: only confirmed sales earn; a rejection needs a reason and can be disputed
{
  const sales = async (who) => (await who(who === brand ? '/brand/orders' : '/creator/earnings')).text;
  const act = (id, action, form = {}, who = brand, opts = {}) => who(`/brand/orders/${id}/${action}`, { method: 'POST', form, ...opts });
  const rowOf = (html, ref) => html.split('<tr>').find((t) => t.includes(`>${ref}<`)) || '';
  const generate = () => brand('/brand/statements', { method: 'POST', form: { period } });
  await generate(); // closes whatever earlier checks left confirmed

  o = await send([{ order_ref: 'S-1', value: 1000, code }, { order_ref: 'S-2', value: 2000, code }, { order_ref: 'S-paid', value: 10, code, status: 'paid' }, { order_ref: 'S-none', value: 5, code: 'NOPE' }]);
  ok(o['S-1'].awaiting && o['S-1'].attributed && !o['S-paid'].awaiting && !o['S-none'].awaiting, 'webhook sale waits unless sent as paid; a sale with no creator has nothing to confirm');
  await brand('/brand/orders/csv', { method: 'POST', form: { text: `order_ref,value,code,date,status\nS-3,3000,${code},,paid\nS-4,4000,${code},,confirmed\nS-5,5000,${code},,` } });
  let b = await sales(brand), c = await sales(creator);
  ok(['S-3', 'S-4', 'S-5'].every((x) => rowOf(b, x).includes('/reject')), 'uploaded sales always wait, whatever the status column says');
  ok(rowOf(c, 'S-1').includes('awaiting confirmation') && c.includes('Confirmed automatically after'), 'creator sees the waiting sale and its deadline');
  ok((await sales(creator2)).includes('Yanasubiri uthibitisho'), 'earnings page in Swahili');
  const id = Object.fromEntries(['S-1', 'S-2', 'S-3', 'S-4', 'S-5'].map((x) => [x, orderId(b, x)]));

  await generate();
  ok(rowOf(await sales(creator), 'S-1').includes('awaiting') && !(await generate()).text.includes('statements created'), 'waiting sales stay off statements');
  o = await send([{ order_ref: 'S-2', status: 'paid' }]);
  ok(o['S-2'].status === 'confirmed' && !rowOf(await sales(creator), 'S-2'), 'webhook can report the payment later');

  ok((await act(id['S-1'], 'reject', { note: 'because' })).text.includes('Pick a reason'), 'rejection needs a reason from the list');
  const stranger = client();
  await stranger('/brand/signup', { method: 'POST', form: { workspace: 'Stranger ' + tag, kind: 'brand', name: 'Sam', email: `delivered+stranger${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
  await act(id['S-1'], 'confirm', {}, stranger); await act(id['S-1'], 'reject', { reason: 'fake' }, stranger);
  ok((await act(id['S-1'], 'confirm', {}, creator, { follow: false })).loc.startsWith('/brand/login') && rowOf(await sales(brand), 'S-1').includes('/reject'), 'only the brand itself can answer');

  ok((await act(id['S-1'], 'reject', { reason: 'cancelled', note: 'Never <paid>' })).text.includes('Sale rejected'), 'brand rejects with a reason');
  c = await sales(creator);
  ok(rowOf(c, 'S-1').includes('Cancelled or never paid: Never &lt;paid&gt;') && rowOf(c, 'S-1').includes('/dispute'), 'creator sees the reason and can dispute');
  const dispute = (who, sid, note) => who(`/creator/sales/${sid}/dispute`, { method: 'POST', form: { note } });
  await dispute(creator2, id['S-1'], 'let me in');
  ok(!(await sales(brand)).includes('let me in'), 'another creator cannot dispute it');
  await dispute(creator, id['S-1'], 'Customer has the receipt');
  ok((await sales(brand)).includes('Customer has the receipt') && (await admin('/admin/fraud')).text.includes('Customer has the receipt'), 'brand and staff see the dispute');
  await act(id['S-1'], 'keep', { note: 'Receipt is from May' });
  ok(rowOf(await sales(creator), 'S-1').includes('Receipt is from May') && rowOf(await sales(creator), 'S-1').includes('final') && !rowOf(await sales(creator), 'S-1').includes('/dispute'), 'the brand’s answer closes the dispute');
  ok((await act(id['S-1'], 'confirm')).text.includes('Sale confirmed') && !rowOf(await sales(creator), 'S-1'), 'brand can still confirm a rejected sale');
  ok((await act(id['S-1'], 'reject', { reason: 'fake', note: 'changed my mind' })).text.includes('can no longer be rejected'), 'confirmed sale cannot be rejected');

  await send([{ order_ref: 'S-3', status: 'refunded' }]);
  ok(rowOf(await sales(creator), 'S-3').includes('Returned, refunded or charged back'), 'refund of a waiting sale shows as a rejection the creator can dispute');
  ok((await send([{ order_ref: 'S-3', status: 'refunded' }]))['S-3'].status === 'duplicate' && rowOf(await sales(creator), 'S-3').includes('/dispute'), 'sending the refund again does not erase it');
  r = await brand('/brand/orders/confirm', { method: 'POST', body: `id=${id['S-4']}&id=${id['S-5']}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  ok(r.text.includes('2 sales confirmed'), 'brand confirms several at once');
  ok((await generate()).text.includes('statements created') && (await sales(creator)).includes('KES 1,201'), 'statement holds only the confirmed sales: 10% of 12,010');

  if (LOCAL) {
    const db = (sql) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'mindaffiliate-staging', '--local', '--json', ...(process.env.PERSIST ? ['--persist-to', process.env.PERSIST] : []), '--command', sql], { encoding: 'utf8' });
    await send([{ order_ref: 'S-old', value: 700, code }, { order_ref: 'S-new', value: 800, code }]);
    b = await sales(brand);
    const old = orderId(b, 'S-old');
    db(`UPDATE orders SET created_at=created_at-${14 * 86400e3} WHERE id='${old}'; UPDATE orders SET created_at=created_at-${13 * 86400e3} WHERE id='${orderId(b, 'S-new')}'`);
    ok((await act(old, 'reject', { reason: 'fake', note: 'too late' })).text.includes('can no longer be rejected'), 'no rejection after 14 days');
    await fetch(BASE + '/cdn-cgi/handler/scheduled');
    b = await sales(brand);
    ok(!rowOf(b, 'S-old').includes('/reject') && rowOf(b, 'S-old').includes('confirmed') && rowOf(b, 'S-new').includes('/reject'), 'daily run confirms sales after 14 days, not after 13');
  }
}

// Account deletion: asked for by the creator, 30 days ahead, waits while something is open
{
  const phone = '07' + String(crypto.randomInt(1e8)).padStart(8, '0'), email = `delivered+del${tag}@resend.dev`, name = 'Delia ' + tag;
  const leaver = client(), post = (path, form = {}, opts) => leaver(path, { method: 'POST', form, ...opts });
  await post('/creator/signup', { name, phone, email, password: 'creatorpass9', county: 'Kisumu', lang: 'en', accept: 'yes' });
  await post('/creator/join', { code: joinCode });
  const member = async () => (await brand(`/brand/campaigns/${campId}`)).text.split('<tr>').find((t) => t.includes(name)).split('</tr>')[0];
  await brand(`/brand/campaigns/${campId}/members/${(await member()).match(/members\/(\w+)"/)[1]}`, { method: 'POST', form: { status: 'approved' } });
  const h = (await leaver('/creator')).text, slug3 = h.match(/\/r\/([a-z0-9]{7})"/)[1], code3 = h.match(/value="(BF-DELIA-[A-Z0-9]{4})"/)[1];
  await send([{ order_ref: 'D-1', value: 1000, code: code3 }]);

  const date = day(30);
  ok((await leaver('/creator/profile')).text.includes('href="/creator/delete"'), 'profile links to account deletion');
  r = await leaver('/creator/delete');
  ok(r.text.includes(`deleted on <b>${date}</b>`) && r.text.includes('Sales waiting for the brand to confirm (1)'), 'creator sees the date and what is open before confirming');
  r = await post('/creator/delete', { password: 'wrong' });
  ok(r.text.includes('not right') && !(await leaver('/creator')).text.includes('will be deleted on'), 'deletion needs the password');
  ok((await post('/creator/delete', { password: 'creatorpass9' })).text.includes('Cancel deletion') && (await leaver('/creator')).text.includes(`will be deleted on ${date}`), 'request accepted, every page shows the date');
  const click = () => anon(`/r/${slug3}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)', ...ip('7.7.7.7') } });
  ok((await click()).loc === 'https://example.com/bf', 'link still redirects but no longer counts');
  ok((await post('/creator/join', { code: joinCode })).text.includes('Cancel that first'), 'no new campaigns while leaving');
  o = await send([{ order_ref: 'D-before', value: 500, code: code3, ordered_at: at(-1) }, { order_ref: 'D-after', value: 500, code: code3, ordered_at: at(1) }]);
  ok(o['D-before'].attributed && o['D-after'].reason === 'creator_leaving', 'sales before the request earn, later ones do not');
  r = await brand('/brand/statements');
  ok(r.text.includes('Creators deleting their accounts') && r.text.includes(`leaving ${date}`) && !(await member()).includes('<button'), 'brand sees who is leaving and what to settle');
  ok((await admin('/admin/creators')).text.includes(`leaving ${date}`), 'staff see it too');
  ok((await post('/creator/delete/now', { password: 'creatorpass9' })).text.includes('Cancel deletion'), 'cannot skip the wait before the date');
  ok((await post('/creator/delete/cancel')).text.includes('Deletion cancelled') && (await click()).loc.includes('ma_click='), 'cancelling makes the link count again');

  if (LOCAL) {
    const db = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'mindaffiliate-staging', '--local', '--json', ...(process.env.PERSIST ? ['--persist-to', process.env.PERSIST] : []), '--command', sql], { encoding: 'utf8' }))[0].results;
    const daily = () => fetch(BASE + '/cdn-cgi/handler/scheduled');
    const uid = db(`SELECT id FROM users WHERE email='${email}'`)[0].id;
    const alive = async () => (await leaver('/creator', { follow: false })).status === 200; // a deleted account is signed out
    const due = () => db(`UPDATE users SET delete_at=${Date.now() - 1000} WHERE id='${uid}'`);
    const old = 15 * 86400e3, sale = async (ref) => orderId((await brand('/brand/orders')).text, ref);
    await post('/creator/delete', { password: 'creatorpass9' });
    await daily(); ok(await alive(), 'nothing is deleted before the date');
    due(); await daily();
    ok(await alive() && db(`SELECT 1 FROM creators WHERE user_id='${uid}'`).length === 0, 'waits for unconfirmed sales, but erases optional details');
    ok((await leaver('/creator/delete')).text.includes('Delete now without waiting'), 'after the date the creator may stop waiting');
    db(`UPDATE users SET delete_requested_at=delete_requested_at-${91 * 86400e3} WHERE id='${uid}'`);
    ok((await admin('/admin')).text.includes('over 90 days ago'), 'staff are told about accounts still waiting after 90 days');

    await brand(`/brand/orders/${await sale('D-1')}/confirm`, { method: 'POST', form: {} });
    const rejected = await sale('D-before');
    await brand(`/brand/orders/${rejected}/reject`, { method: 'POST', form: { reason: 'cancelled', note: 'never paid' } });
    await daily(); ok(await alive(), 'waits for commission not on a statement');
    await brand('/brand/statements', { method: 'POST', form: { period: day(0).slice(0, 7) } });
    await daily(); ok(await alive(), 'waits for an unpaid statement');
    db(`UPDATE statements SET status='marked_paid', paid_at=${Date.now()} WHERE creator_id='${uid}'; UPDATE orders SET decided_at=decided_at-${old} WHERE id='${rejected}'`);
    await daily(); ok(await alive(), 'waits 14 days after a statement is marked paid');
    db(`UPDATE statements SET paid_at=paid_at-${old} WHERE creator_id='${uid}'; UPDATE orders SET decided_at=${Date.now()} WHERE id='${rejected}'`);
    await daily(); ok(await alive(), 'waits while a rejection can be disputed');
    await post(`/creator/sales/${rejected}/dispute`, { note: 'It was paid' });
    db(`UPDATE orders SET decided_at=decided_at-${old} WHERE id='${rejected}'`);
    await daily(); ok(await alive(), 'waits for the brand to answer a dispute');
    await brand(`/brand/orders/${rejected}/keep`, { method: 'POST', form: { note: 'Checked again' } });

    const inbox = [];
    const resend = http.createServer((q, a) => {
      let b = ''; q.on('data', (d) => { b += d; });
      q.on('end', () => { inbox.push(JSON.parse(b)); a.setHeader('Connection', 'close'); a.end('{"id":"1"}'); });
    }).listen(8799);
    await daily(); await new Promise((s) => setTimeout(s, 500));
    const u = db(`SELECT * FROM users WHERE id='${uid}'`)[0], left = JSON.stringify([u, db(`SELECT * FROM memberships WHERE creator_id='${uid}'`), db(`SELECT * FROM audit_log WHERE user_id='${uid}'`)]);
    ok(u.deleted_at && u.name === 'Deleted account' && !left.includes(name) && !left.includes(email) && !left.includes(phone.slice(1)) && !left.includes(code3), 'once settled, the daily run erases the personal details');
    ok(inbox.length === 1 && inbox[0].to[0] === email && inbox[0].subject.includes('is deleted'), 'creator gets one email that it is done');
    ok(db(`SELECT COUNT(*) n FROM attributions WHERE creator_id='${uid}'`)[0].n === 2 && (await brand('/brand/statements')).text.includes('Deleted account'), 'sales and statements are kept');
    ok((await leaver('/creator', { follow: false })).status === 303 && (await click()).status === 404, 'signed out, and the old link is gone');
    ok((await client()('/creator/login', { method: 'POST', form: { id: phone, password: 'creatorpass9' } })).text.includes('is not right'), 'a deleted account cannot sign in');
    await daily(); await new Promise((s) => setTimeout(s, 300));
    ok(inbox.length === 1, 'a second run does nothing');

    // The same phone can join again, and may choose not to wait once the date has passed.
    inbox.length = 0;
    await post('/creator/signup', { name, phone, email, password: 'creatorpass9', lang: 'sw', accept: 'yes' });
    ok((await leaver('/creator/delete')).text.includes('Futa akaunti yako'), 'same phone can join again; deletion page in Swahili');
    await post('/creator/delete', { password: 'creatorpass9' }); await new Promise((s) => setTimeout(s, 500));
    ok(inbox.length === 1 && inbox[0].subject.includes('itafutwa') && inbox[0].text.includes('/creator/delete'), 'request emails the date and how to cancel');
    const uid2 = db(`SELECT id FROM users WHERE email='${email}'`)[0].id;
    db(`UPDATE users SET delete_at=${Date.now() - 1000} WHERE id='${uid2}'; INSERT INTO statements (id,workspace_id,creator_id,period,amount,order_count,created_at) VALUES ('st${tag}','${wid}','${uid2}','2026-12',10,1,1)`);
    ok((await post('/creator/delete/now', { password: 'wrong' })).text.includes('si sahihi'), 'deleting without waiting needs the password too');
    r = await post('/creator/delete/now', { password: 'creatorpass9' });
    ok(r.text.includes('Your account is deleted') && db(`SELECT phone FROM users WHERE id='${uid2}'`)[0].phone === null, 'creator deletes without waiting, even with an unpaid statement');
    await new Promise((s) => { resend.close(s); resend.closeAllConnections(); });
  }
}

// Password reset: staff-issued link
{
  const phone = '07' + String(crypto.randomInt(1e8)).padStart(8, '0');
  const old = client(), fresh = client();
  const login = (c, password) => c('/creator/login', { method: 'POST', form: { id: phone, password } });
  const save = (token, password, confirm = password) => anon('/reset', { method: 'POST', form: { token, password, confirm }, follow: false });
  await old('/creator/signup', { method: 'POST', form: { name: 'Reset ' + tag, phone, password: 'forgotten-1', lang: 'en', accept: 'yes' } });
  r = await admin('/admin/creators');
  const id = r.text.split('<tr>').find((t) => t.includes('Reset ' + tag))?.match(/action="\/admin\/creators\/(\w+)\/reset"/)?.[1];
  ok(!!id, 'admin sees a reset form for each creator');
  const issue = (c, note, opts) => c(`/admin/creators/${id}/reset`, { method: 'POST', form: { note }, ...opts });
  const tokenIn = (x) => x.text.match(/\/reset#([0-9a-f]{64})"/)?.[1];

  ok((await issue(admin, ' ')).text.includes('how you confirmed'), 'reset link needs a note');
  const refused = await Promise.all([brand, old, anon].map((c) => issue(c, 'x', { follow: false })));
  ok(refused.every((x) => x.status === 303 && x.loc.startsWith('/admin/login')), 'only staff can issue a reset link');

  const first = tokenIn(await issue(admin, 'Called from the number on the account ' + tag));
  const second = tokenIn(await issue(admin, 'Sent again ' + tag));
  ok(!!first && !!second && first !== second, 'staff get a reset link');
  ok((await save(first, 'brand-new-1')).status === 400, 'a newer link cancels the older one');
  ok((await save(second.replace(/^./, (c) => (c === 'a' ? 'b' : 'a')), 'brand-new-1')).status === 400, 'altered link refused');
  r = await fetch(BASE + '/reset');
  ok(r.status === 200 && r.headers.get('cache-control') === 'no-store' && r.headers.get('referrer-policy') === 'same-origin', 'reset page is not cached and sends no referrer to other sites');
  ok((await save(second, 'short')).text.includes('at least 8') && (await save(second, 'brand-new-1', 'brand-new-2')).text.includes('not the same'), 'short or mismatched password refused, link still open');
  ok((await login(client(), 'forgotten-1')).text.includes('My campaigns'), 'old password works until the reset is done');

  const both = await Promise.all([save(second, 'brand-new-1'), save(second, 'brand-new-1')]);
  ok(both.map((x) => x.status).sort().join() === '303,400' && both.some((x) => x.loc === '/creator/login?reset=1'), 'reset link works once, even when sent twice at the same time');
  ok((await save(second, 'brand-new-3')).status === 400, 'used link refused');
  r = await old('/creator', { follow: false });
  ok(r.status === 303 && r.loc === '/creator/login', 'reset signs out existing sessions');
  ok((await login(client(), 'forgotten-1')).text.includes('is not right') && (await login(fresh, 'brand-new-1')).text.includes('My campaigns'), 'only the new password works');

  r = await admin('/admin/audit');
  ok(r.text.includes('Called from the number on the account ' + tag) && r.text.includes('password_reset.completed') && r.text.includes('password_reset.failed'), 'audit log records issue, completion and failure');
  ok(!r.text.includes(first) && !r.text.includes(second), 'audit log never holds the token');
  if (LOCAL) {
    const db = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'mindaffiliate-staging', '--local', '--json', ...(process.env.PERSIST ? ['--persist-to', process.env.PERSIST] : []), '--command', sql], { encoding: 'utf8' }))[0].results;
    const stored = JSON.stringify(db('SELECT * FROM password_resets')) + JSON.stringify(db('SELECT * FROM audit_log'));
    ok(stored.includes(crypto.createHash('sha256').update(second).digest('hex')) && !stored.includes(second), 'database holds the hash, not the token');
    const late = tokenIn(await issue(admin, 'Expiry ' + tag));
    db(`UPDATE password_resets SET expires_at=${Date.now() - 1000} WHERE token_hash='${crypto.createHash('sha256').update(late).digest('hex')}'`);
    ok((await save(late, 'brand-new-4')).status === 400 && (await login(client(), 'brand-new-1')).text.includes('My campaigns'), 'expired link refused');
  }
}

// Emails to the brand about creators. Checked locally only: a stand-in for Resend catches them.
if (LOCAL) {
  const inbox = [];
  const resend = http.createServer((q, a) => {
    let b = ''; q.on('data', (d) => { b += d; });
    q.on('end', () => { inbox.push(JSON.parse(b)); a.setHeader('Connection', 'close'); a.end('{"id":"1"}'); });
  }).listen(8799);
  const settle = () => new Promise((s) => setTimeout(s, 500));
  const sql = (q) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'mindaffiliate-staging', '--local', ...(process.env.PERSIST ? ['--persist-to', process.env.PERSIST] : []), '--command', q]);
  sql("DELETE FROM audit_log WHERE action='welcome.sent'"); // earlier sign-ups count toward the daily limit
  const team = client(), at = (who) => `${who}${tag}@test.co.ke`;
  await team('/brand/signup', { method: 'POST', form: { workspace: 'Alerts ' + tag, kind: 'brand', name: 'Olive Owner', email: at('owner'), password: 'supersecret123', accept: 'yes' } });
  await settle();
  const hi = inbox[0];
  ok(inbox.length === 1 && hi.to.join() === at('owner') && hi.subject === `Welcome to MindAffiliate, Alerts ${tag}` && hi.text.includes('/brand\n') && hi.text.includes('within 48 hours'), 'a new brand gets one welcome email');
  ok(hi?.bcc?.includes('info@mindfulmarketing.co.ke') && !hi.cc && hi.reply_to === 'info@mindfulmarketing.co.ke' && !hi.bcc.some((x) => x.endsWith('@example.com')), 'the team is copied without the brand seeing it, and replies go to info@');
  const signUp = (form) => client()('/brand/signup', { method: 'POST', form: { workspace: 'Copy ' + tag, kind: 'agency', name: 'Cate', password: 'supersecret123', accept: 'yes', ...form } });
  inbox.length = 0;
  await signUp({ email: at('owner') }); await signUp({ email: `delivered+copy${tag}@resend.dev`, workspace: 'Win <b>evil.example/x</b>' }); await settle();
  ok(inbox.length === 1 && !inbox[0].bcc && inbox[0].text.includes('(agency)') && !/evil\.example|<b>/.test(inbox[0].subject + inbox[0].text + inbox[0].html), 'a taken email sends nothing, a test address copies nobody, and names cannot add links');
  sql("INSERT INTO audit_log (id,action,ts) SELECT 'cap' || value, 'welcome.sent', unixepoch()*1000 FROM json_each('[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15]')");
  inbox.length = 0;
  ok((await signUp({ email: at('late') })).text.includes('Attribution dashboard') && (await settle(), inbox.length === 0), 'over the daily limit a brand still signs up, without an email');
  sql("DELETE FROM audit_log WHERE id LIKE 'cap%'");
  for (const role of ['marketer', 'finance']) await team('/brand/team', { method: 'POST', form: { name: role, email: at(role), role, password: 'supersecret123' } });
  const c = await openCampaign(team, await team('/brand/campaigns', { method: 'POST', form: { name: 'Easter & more', landing_url: 'https://example.com/a', rule_type: 'flat', rule_value: '5' } }));
  const id = c.text.match(/action="\/brand\/campaigns\/(\w+)\/status"/)[1], join = c.text.match(/Join code: <b class="mono">([A-Z0-9]+)</)[1];
  const newCreator = async (n, name) => {
    const x = client();
    await x('/creator/signup', { method: 'POST', form: { name, email: at('c' + n), password: 'creatorpass1', lang: 'en', accept: 'yes' } });
    const ask = () => x('/creator/join', { method: 'POST', form: { code: join } });
    await ask();
    return ask;
  };
  inbox.length = 0;
  const again = await newCreator(0, 'Zawadi <b>evil.example/x</b>');
  await settle();
  const to = () => inbox.map((m) => m.to[0]).sort().join();
  ok(inbox.length === 2 && to() === [at('marketer'), at('owner')].join(), 'a request emails the owner and marketer, not finance');
  const m0 = inbox[0];
  ok(m0?.text.includes('has requested to join your campaign, Easter & more') && m0.text.includes(`/brand/campaigns/${id}\n`) && m0.html.includes('Easter &amp; more'), 'request email names the creator and campaign and links to it');
  ok(!/evil\.example|<b>/.test(m0?.subject + m0?.text + m0?.html), 'a creator name cannot add links or markup to the email');
  await again(); await settle();
  ok(inbox.length === 2, 'asking twice sends one email');

  const mid = (await team(`/brand/campaigns/${id}`)).text.match(/members\/(\w+)"/)[1];
  const set = (status) => team(`/brand/campaigns/${id}/members/${mid}`, { method: 'POST', form: { status } });
  inbox.length = 0;
  await set('approved'); await settle();
  ok(inbox.length === 2 && inbox.every((m) => m.subject.includes('has been approved') && m.text.includes('brief them on how they should use') && m.text.includes('Looking forward to a great campaign!')), 'approval emails the briefing reminder');
  await set('paused'); await set('approved'); await settle();
  ok(inbox.length === 2, 'pausing and resuming a creator sends nothing');

  inbox.length = 0;
  await Promise.all(Array.from({ length: 5 }, (_, i) => newCreator(i + 1, 'Early ' + i))); await settle();
  await Promise.all(Array.from({ length: 4 }, (_, i) => newCreator(i + 6, 'Later ' + i))); await settle();
  await newCreator(10, 'Over the limit'); await settle();
  ok(inbox.length === 18 && !inbox.some((m) => m.subject.includes('Over the limit')), 'at most 10 request emails a day per brand');
  ok((await team(`/brand/campaigns/${id}`)).text.includes('Over the limit'), 'a request over the limit still shows on the campaign page');

  const link = `/brand/campaigns/${id}`, out = client();
  r = await out(link, { follow: false });
  ok(r.loc === '/brand/login?next=' + encodeURIComponent(link), 'the email link asks a signed-out brand to sign in');
  const login = (c2, next, password = 'supersecret123') => c2('/brand/login?next=' + encodeURIComponent(next), { method: 'POST', form: { email: at('owner'), password }, follow: false });
  ok((await login(out, link, 'wrong')).text.includes(`next=${encodeURIComponent(link)}"`) && (await login(out, link)).loc === link, 'after sign-in it opens the campaign, even after a wrong password');
  ok((await login(client(), 'https://evil.example')).loc === '/brand' && (await login(client(), '//evil.example')).loc === '/brand' && (await login(client(), '/creator')).loc === '/brand', 'sign-in never redirects elsewhere');
  await new Promise((s) => { resend.close(s); resend.closeAllConnections(); });
}

// Password reset: by email. Locally a stand-in for Resend catches the emails; on staging only the replies are checked.
{
  const email = `delivered+${tag}@resend.dev`; // Resend's own test address: staging sends for real
  const session = client();
  await session('/brand/signup', { method: 'POST', form: { workspace: 'Reset ' + tag, kind: 'brand', name: 'Rita', email, password: 'forgotten-22', accept: 'yes' } });
  await new Promise((s) => setTimeout(s, 700)); // let the welcome email go before the inbox below opens
  const net = () => ip(`10.${[1, 2, 3].map(() => crypto.randomInt(256)).join('.')}`); // a new connection each time, locally
  const ask = (id, headers = net(), portal = 'brand') => anon(`/${portal}/forgot`, { method: 'POST', form: { id }, headers });
  const inbox = [];
  const resend = LOCAL && http.createServer((q, a) => {
    let b = ''; q.on('data', (d) => { b += d; });
    q.on('end', () => { inbox.push({ auth: q.headers.authorization, ...JSON.parse(b) }); a.end('{"id":"1"}'); });
  }).listen(8799);
  const settle = () => new Promise((s) => setTimeout(s, 700));

  const known = await ask(email), unknown = await ask(`nobody+${tag}@test.co.ke`);
  ok(known.text === unknown.text && known.status === unknown.status && [200, 429].includes(known.status), 'known and unknown accounts get the same reply');
  if (LOCAL) {
    await settle();
    ok(inbox.length === 1 && inbox[0].to[0] === email && inbox[0].auth === 'Bearer test' && inbox[0].from.endsWith('@mindfulmarketing.co.ke>'), 'only the real account is emailed');
    const tokenOf = (m) => m?.text.match(/\/reset#([0-9a-f]{64})\n/)?.[1];
    const save = (token, password) => anon('/reset', { method: 'POST', form: { token, password, confirm: password }, follow: false });
    await ask(email); await settle();
    const [first, second] = inbox.map(tokenOf);
    ok(!!first && !!second && inbox[1].html.includes(second), 'email carries the link in text and HTML');
    ok((await save(first, 'brand-new-22')).status === 400, 'a second request cancels the first email');
    ok((await save(second, 'nine-char')).text.includes('at least 10'), 'brand password needs 10 characters');
    r = await save(second, 'brand-new-22');
    ok(r.status === 303 && r.loc === '/brand/login?reset=1', 'emailed link sets a new brand password');
    ok((await session('/brand', { follow: false })).status === 303, 'emailed reset signs out existing sessions');
    ok((await client()('/brand/login', { method: 'POST', form: { email, password: 'brand-new-22' } })).text.includes('Attribution dashboard'), 'brand signs in with the new password');
    await ask(email); await ask(email); await settle();
    ok(inbox.length === 3, 'at most 3 emails an hour per account');
    ok((await save(tokenOf(inbox[2]), 'brand-new-33')).status === 303, 'a request over the limit leaves the last link working');

    const phone = '07' + String(crypto.randomInt(1e8)).padStart(8, '0');
    await client()('/creator/signup', { method: 'POST', form: { name: 'Phone only', phone, password: 'creatorpass3', lang: 'en', accept: 'yes' } });
    await ask(phone, net(), 'creator'); await ask(`baraka+${tag}@test.co.ke`, net(), 'brand'); await settle();
    ok(inbox.length === 3, 'no email for a phone-only creator, or for a creator on the brand page');
    await ask(`baraka+${tag}@test.co.ke`, net(), 'creator'); await settle();
    ok(inbox.length === 4 && inbox[3].to[0] === `baraka+${tag}@test.co.ke`, 'creator with an email is emailed');

    const one = net();
    const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => ask(`burst${i}+${tag}@test.co.ke`, one)));
    ok(burst.filter((x) => x.status === 200).length === 10 && burst.filter((x) => x.status === 429).length === 2, 'at most 10 requests an hour per connection');
    r = await admin('/admin/audit');
    ok(r.text.includes('password_reset.requested') && r.text.includes('too many requests') && !inbox.some((m) => r.text.includes(tokenOf(m))), 'audit log records requests and limits, never the token');
    resend.close();
  }
}

// CSRF guard
r = await fetch(BASE + '/brand/campaigns', { method: 'POST', headers: { Origin: 'https://evil.example' }, redirect: 'manual' });
ok(r.status === 403, 'cross-site POST blocked');

// Admin pages
for (const pth of ['/admin', '/admin/creators', '/admin/checks', '/admin/fraud', '/admin/audit']) {
  r = await admin(pth); ok(r.status === 200, 'admin ' + pth);
}
for (const pth of ['/brand/campaigns', '/brand/orders', '/brand/statements', '/brand/team', '/creator/performance', '/creator/profile']) {
  r = await (pth.startsWith('/brand') ? brand : creator)(pth); ok(r.status === 200 && !r.text.includes('Error'), 'page ' + pth);
}

console.log('CREDS', JSON.stringify({brand: `delivered+bea${tag}@resend.dev`, creatorPhone: null, tag}));
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
