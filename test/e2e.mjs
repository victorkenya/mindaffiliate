// End-to-end smoke test. Usage: node test/e2e.mjs [baseUrl]
import crypto from 'node:crypto';

const BASE = process.argv[2] || 'http://localhost:8787';
const LOCAL = BASE.includes('localhost');
const ip = (v) => (LOCAL ? { 'CF-Connecting-IP': v } : {});
const ADMIN = process.env.ADMIN_EMAIL || 'admin@example.com';
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };

function client() {
  const jar = {};
  return async function req(path, { method = 'GET', form, body, headers = {}, follow = true } = {}) {
    const h = { ...headers, Origin: BASE, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let b = body;
    if (form) { b = new URLSearchParams(form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
    const r = await fetch(BASE + path, { method, headers: h, body: b, redirect: 'manual' });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    if (follow && [301, 302, 303].includes(r.status)) {
      const loc = r.headers.get('Location');
      if (loc.startsWith('/') || loc.startsWith(BASE)) return req(loc.replace(BASE, ''), {});
    }
    return { status: r.status, loc: r.headers.get('Location'), text: await r.text() };
  };
}

const tag = Date.now().toString(36);
const brand = client(), creator = client(), creator2 = client(), admin = client(), anon = client();

// Landing
let r = await anon('/');
ok(r.status === 200 && r.text.includes('Know which creators actually drive your sales.') && r.text.includes('mindfulmarketing.co.ke/?ref=ma-util'), 'landing page renders');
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

// Brand signup
r = await brand('/brand/signup', { method: 'POST', form: { workspace: 'Test Brand ' + tag, kind: 'brand', name: 'Bea Brand', email: `bea+${tag}@test.co.ke`, password: 'supersecret123' } });
ok(r.text.includes('Attribution dashboard') && r.text.includes('waiting for Mindful Marketing'), 'brand signup → dashboard with pending banner');

// Campaign
r = await brand('/brand/campaigns', { method: 'POST', form: { name: 'Black Friday', product: 'Fridges', landing_url: 'https://example.com/bf', rule_type: 'percent', rule_value: '10', window_days: '30', code_prefix: 'BF', brief: 'Post twice', disclosure: '#ad' } });
ok(r.text.includes('Campaign created'), 'campaign created');
const joinCode = r.text.match(/Join code: <b class="mono">([A-Z0-9]+)</)?.[1];
const campId = r.text.match(/action="\/brand\/campaigns\/(\w+)\/status"/)?.[1];
ok(!!joinCode && !!campId, 'join code issued: ' + joinCode);

// Creator joins via link before signup
r = await creator(`/creator/join/${joinCode}`, { follow: false });
ok(r.status === 303 && r.loc.startsWith('/creator/signup?next='), 'join link sends new creator to signup');
r = await creator('/creator/signup', { method: 'POST', form: { name: 'Anna Wanjiku', phone: '07' + tag.slice(-8).replace(/\D/g, '1').padEnd(8, '2').slice(0, 8), password: 'creatorpass1', county: 'Nairobi', niche: 'Home', handle: '@anna', lang: 'en', next: `/creator/join/${joinCode}` } });
ok(r.text.includes('Black Friday') && r.text.includes('Join'), 'creator signup → returns to campaign join page');
r = await creator('/creator/join', { method: 'POST', form: { code: joinCode } });
ok(r.text.includes('Request sent') && r.text.includes('Waiting for brand approval'), 'creator join request pending');

// Second creator (Swahili)
await creator2('/creator/signup', { method: 'POST', form: { name: 'Baraka Otieno', email: `baraka+${tag}@test.co.ke`, password: 'creatorpass2', lang: 'sw' } });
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

// Click while workspace pending: redirects but not counted
r = await anon(`/r/${slug}?p=tiktok`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)' } });
ok(r.status === 302 && r.loc === 'https://example.com/bf', 'pending workspace: link redirects without tracking');

// Admin approves workspace
r = await admin('/admin/login', { method: 'POST', form: { email: 'nobody@x.com', password: 'whateverpassword' } });
ok(r.text.includes('Not a staff account'), 'non-staff email refused at admin login');
r = await admin('/admin/login', { method: 'POST', form: { email: ADMIN, password: 'adminpassword123' } });
ok(r.text.includes('valid setup token'), 'admin first sign-in without token refused');
r = await admin('/admin/login', { method: 'POST', form: { email: ADMIN, password: 'adminpassword123', setup_token: process.env.ADMIN_SETUP_TOKEN || 'local-setup-token' } });
ok(r.text.includes('MindAffiliate admin'), 'admin first sign-in');
r = await admin('/admin/workspaces');
const wsId = [...r.text.matchAll(/action="\/admin\/workspaces\/(\w+)"/g)].map((x) => x[1]).find((id) => r.text.includes('Test Brand ' + tag));
const rows = r.text.split('<tr>').find((t) => t.includes('Test Brand ' + tag));
const wid = rows.match(/action="\/admin\/workspaces\/(\w+)"/)[1];
await admin(`/admin/workspaces/${wid}`, { method: 'POST', form: { status: 'active', plan: 'pilot' } });

// Tracked clicks
r = await anon(`/r/${slug}?p=tiktok`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)', ...ip('1.1.1.1') } });
const loc = new URL(r.loc);
const clickId = loc.searchParams.get('ma_click');
ok(r.status === 302 && clickId && loc.searchParams.get('ma_code') === code && loc.searchParams.get('utm_source') === 'tiktok', 'active link redirects with click id, code and UTMs');
await anon(`/r/${slug}?p=tiktok`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)', ...ip('1.1.1.1') } }); // duplicate (same IP)
await anon(`/r/${slug}`, { follow: false, headers: { 'User-Agent': 'facebookexternalhit/1.1' } }); // bot
await anon(`/r/${slug}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 Instagram 300.0', ...ip('2.2.2.2') } });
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
const body = JSON.stringify({ order_ref: 'W-1', value: 50000, click_id: clickId, ordered_at: new Date().toISOString() });
const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
r = await anon('/api/v1/orders', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-MA-Workspace': wid, 'X-MA-Signature': sig } });
let j = JSON.parse(r.text);
ok(j.results?.[0]?.attributed && j.results[0].method === 'click', 'webhook order attributed by click');
r = await anon('/api/v1/orders', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-MA-Workspace': wid, 'X-MA-Signature': 'bad' } });
ok(r.status === 401, 'webhook rejects bad signature');

const csv = `order_ref,value,code,click_id,date,status\nC-1,20000,${code.toLowerCase()},,${new Date().toISOString().slice(0, 10)},confirmed\nC-2,9999,NOPE-CODE,,,\nC-1,20000,${code},,,`;
r = await brand('/brand/orders/csv', { method: 'POST', form: { text: csv } });
ok(r.text.includes('Imported 2 new orders (1 attributed') && r.text.includes('1 already existed'), 'CSV import: code match, unmatched, duplicate');
r = await brand('/brand/orders/manual', { method: 'POST', form: { order_ref: 'QKX123ABC', value: '1000', code } });
ok(r.text.includes('attributed by code'), 'manual M-Pesa ref sale attributed');
// refund before lock
r = await brand('/brand/orders/csv', { method: 'POST', form: { text: `order_ref,value,status\nQKX123ABC,1000,refunded` } });
ok(r.text.includes('1 refunds'), 'refund reverses unlocked commission');

// Dashboard numbers: valid clicks 2 (tiktok + instagram), commission 10% of 70,000 = 7,000
r = await brand('/brand');
ok(LOCAL ? /Valid clicks<\/div><div class="v">2</.test(r.text) : /Valid clicks<\/div><div class="v">[12]</.test(r.text), 'dashboard valid clicks exclude bot and duplicate');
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

// CSRF guard
r = await fetch(BASE + '/brand/campaigns', { method: 'POST', headers: { Origin: 'https://evil.example' }, redirect: 'manual' });
ok(r.status === 403, 'cross-site POST blocked');

// Admin pages
for (const pth of ['/admin', '/admin/creators', '/admin/fraud', '/admin/audit']) {
  r = await admin(pth); ok(r.status === 200, 'admin ' + pth);
}
for (const pth of ['/brand/campaigns', '/brand/orders', '/brand/statements', '/brand/team', '/creator/performance', '/creator/profile']) {
  r = await (pth.startsWith('/brand') ? brand : creator)(pth); ok(r.status === 200 && !r.text.includes('Error'), 'page ' + pth);
}

console.log('CREDS', JSON.stringify({brand: `bea+${tag}@test.co.ke`, creatorPhone: null, tag}));
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
