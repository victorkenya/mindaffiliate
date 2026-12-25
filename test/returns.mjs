// Part returns and paused creators. Usage: node test/returns.mjs [baseUrl]
import crypto from 'node:crypto';
import { newClient, openCampaign, setPlan } from './lib.mjs';
import { readReturn } from '../src/returns.js';

const BASE = process.argv[2] || 'http://localhost:8787';
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };
const DAY = 86400e3, day = (n) => new Date(Date.now() + 3 * 3600e3 + n * DAY).toISOString().slice(0, 10), at = (n) => new Date(Date.now() + n * DAY).toISOString();

const o = { value: 8000, returned_value: 2000 }; // KES 10,000 with 2,000 returned
ok(['', undefined, 0, '10000', '12,000'].every((v) => readReturn(v, o).full), 'no amount, 0 or the whole value is a full return');
ok(readReturn('Ksh. 3,000', o).amount === 3000 && readReturn(-3000, o).amount === 3000, 'a part return is read, also when sent as a negative amount');
ok(readReturn('2000', o).same && readReturn('500', o).error && readReturn('some', o).error, 'the same total changes nothing; a smaller or unclear one is refused');

const client = () => newClient(BASE), tag = Date.now().toString(36);
const brand = client(), creator = client(), admin = client(), stranger = client();
await admin('/admin/login', { method: 'POST', form: { email: process.env.ADMIN_EMAIL || 'admin@example.com', password: 'adminpassword123', setup_token: process.env.ADMIN_SETUP_TOKEN || 'local-setup-token' } });
await brand('/brand/signup', { method: 'POST', form: { workspace: 'Returns ' + tag, kind: 'brand', name: 'Rita', email: `delivered+ret${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
await stranger('/brand/signup', { method: 'POST', form: { workspace: 'Outside ' + tag, kind: 'brand', name: 'Sam', email: `delivered+out${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
await creator('/creator/signup', { method: 'POST', form: { name: 'Anna Test', email: `anna+ret${tag}@test.co.ke`, password: 'creatorpass1', lang: 'en', accept: 'yes' } });
const wid = (await admin('/admin/workspaces')).text.split('<tr>').find((t) => t.includes('Returns ' + tag)).match(/workspaces\/(\w+)"/)[1];
await admin(`/admin/workspaces/${wid}`, { method: 'POST', form: { status: 'active' } });
await setPlan(admin, wid, 'track', { extra_campaigns: '20' }); // this test keeps several campaigns live
async function campaign(prefix, rule_type, rule_value) {
  let c = await openCampaign(brand, await brand('/brand/campaigns', { method: 'POST', form: { name: prefix + ' test', landing_url: 'https://example.com/', rule_type, rule_value, window_days: '30', code_prefix: prefix } }));
  const cid = c.text.match(/action="\/brand\/campaigns\/(\w+)\/status"/)[1];
  await creator('/creator/join', { method: 'POST', form: { code: c.text.match(/Join code: <b class="mono">([A-Z0-9]+)</)[1] } });
  c = await brand(`/brand/campaigns/${cid}`);
  const mid = c.text.match(/members\/(\w+)"/)[1];
  const set = (status) => brand(`/brand/campaigns/${cid}/members/${mid}`, { method: 'POST', form: { status } });
  return { set, open: async () => { await set('approved'); const h = (await creator('/creator')).text; return { code: h.match(new RegExp(`value="(${prefix}-[A-Z0-9-]+)"`))[1], slug: h.split('<div class="card">').find((t) => t.includes(prefix + ' test')).match(/\/r\/([a-z0-9]{7})"/)[1] }; } };
}
const pct = await campaign('PC', 'percent', '10'), flat = await campaign('FL', 'flat', '300');
const never = await campaign('NV', 'percent', '10');
const { code, slug } = await pct.open(), { code: flatCode } = await flat.open();

const secret = (await brand('/brand/setup')).text.match(/id="sec" readonly value="([a-z0-9]+)"/)[1];
async function send(...orders) {
  const body = JSON.stringify({ orders });
  const r = await client()('/api/v1/orders', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-MA-Workspace': wid, 'X-MA-Signature': crypto.createHmac('sha256', secret).update(body).digest('hex') } });
  return JSON.parse(r.text).results;
}
const post = async (path, form, who = brand) => (await who(path, { method: 'POST', form })).text;
const upload = (text) => post('/brand/orders/csv', { text });
const rowIn = (html, ref) => html.split('<tr>').find((t) => t.includes(`>${ref}<`)) || '';
const recent = async (ref) => rowIn((await brand('/brand/orders')).text.split('Recent orders').pop(), ref);
const mine = async (ref) => rowIn((await creator('/creator/earnings')).text, ref);
const has = (s, ...parts) => parts.every((p) => s.includes(p));

// ---------- Part returns ----------
await send({ order_ref: 'A-1', value: 10000, code, status: 'paid' }, { order_ref: 'A-2', value: 10000, code }, { order_ref: 'A-3', value: 10000, code: flatCode, status: 'paid' }, { order_ref: 'A-4', value: 10000, code, status: 'paid' }, { order_ref: 'A-5', value: 5000 });
let r = await upload('order_ref,value,status,note\nA-1,2000,refunded,One shirt');
ok(has(r, '1 partly returned', '0 cancelled or returned') && has(await recent('A-1'), 'KES 8,000', 'KES 800', 'KES 2,000 returned', 'confirmed'), 'KES 2,000 back on KES 10,000: the sale stands and commission falls from 1,000 to 800');
ok(has(await mine('A-1'), 'The buyer returned KES 2,000 of KES 10,000', 'One shirt', '/dispute'), 'the creator sees how much came back and can question it');
r = await upload('order_ref,value,status\nA-1,2000,refunded');
ok(has(r, '1 already existed') && has(await recent('A-1'), 'KES 800'), 'the same file again changes nothing');
let [w] = await send({ order_ref: 'A-1', value: -5000, status: 'returned' });
ok(w.status === 'part_returned' && has(await recent('A-1'), 'KES 5,000', 'KES 500'), 'webhook: a new total of KES 5,000 replaces the earlier one');
[w] = await send({ order_ref: 'A-1', value: 1000, status: 'returned' });
ok(w.status === 'error' && w.error.includes('total returned so far') && has(await recent('A-1'), 'KES 500'), 'a smaller total is refused');
[w] = await send({ order_ref: 'A-2', value: 4000, status: 'refunded' });
ok(w.status === 'part_returned' && has(await recent('A-2'), 'awaiting', 'KES 600'), 'a waiting sale keeps waiting, with commission on the rest');
await send({ order_ref: 'A-3', value: 4000, status: 'returned' });
ok(has(await recent('A-3'), 'KES 6,000', 'KES 300'), 'a fixed commission per sale does not change');
[w] = await send({ order_ref: 'A-2', value: 4000, status: 'cancelled' });
ok(w.status === 'refunded' && has(await recent('A-2'), 'rejected'), 'a cancelled order is turned down whole, whatever its value');
await upload('order_ref,value,status\nA-5,1000,returned');
ok(has(await recent('A-5'), 'KES 4,000', 'KES 1,000 returned'), 'an order without a creator also records what came back');
await upload(`order_ref,value,code\nA-5,5000,${code}`);
ok(has(await recent('A-5'), 'KES 4,000', 'KES 400', 'awaiting'), 'given its code later, it earns on what was kept');

r = await post('/brand/orders/results', { order_ref: 'A-4', result: 'returned', returned: '2,500', note: 'Wrong size' });
ok(has(r, '1 partly returned') && has(await recent('A-4'), 'KES 7,500', 'KES 750'), 'Record final results takes a part return');
r = await post('/brand/orders/results', { list: 'order_ref,result,value\nA-4,returned,lots\nA-5,returned,1500' });
ok(has(r, 'A-4 (the amount returned is not clear)', '1 partly returned') && has(await recent('A-5'), 'KES 3,500', 'KES 350'), 'a list can hold part returns, and unclear ones are named');

const id = (await mine('A-4')).match(/sales\/(\w+)\/dispute/)[1];
await post(`/creator/sales/${id}/dispute`, { note: 'Nothing came back' }, creator);
r = (await brand('/brand/orders')).text;
ok(has(r, 'Nothing came back', 'KES 2,500 of KES 10,000 returned: Wrong size', `/orders/${id}/restore`) && (await brand('/brand')).text.includes('creator questions') && (await admin('/admin/fraud')).text.includes('Nothing came back'), 'the question reaches the brand and staff');
await post(`/brand/orders/${id}/restore`, {}, stranger);
ok(has(await recent('A-4'), 'KES 750'), 'another brand cannot undo it');
await post(`/brand/orders/${id}/restore`, {});
ok(has(await recent('A-4'), 'KES 10,000', 'KES 1,000') && !(await recent('A-4')).includes('returned') && !(await brand('/brand/orders')).text.includes('Nothing came back'), 'Credit in full brings the whole commission back and closes the question');

// Locked statement: A-1 (500) + A-3 (300) + A-4 (1,000)
await post('/brand/statements', { period: day(0).slice(0, 7) });
const st = (await creator('/creator/earnings')).text.match(/\/creator\/statements\/(\w+)/)[1];
const statement = async () => (await creator(`/creator/statements/${st}`)).text;
ok(has(await statement(), 'KES 1,800') && !(await statement()).includes('after it was locked'), 'returns recorded before the statement are already in its amount');
[w] = await send({ order_ref: 'A-4', value: 3000, status: 'returned' });
r = await statement();
ok(w.note?.includes('locked') && has(r, 'KES 1,800', '1 sale on this statement, worth KES 300 in commission', 'cancelled or returned after it was locked'), 'a return after locking leaves the amount and shows the difference');
await send({ order_ref: 'A-1', status: 'refunded' });
ok(has(await statement(), '2 sales on this statement, worth KES 800'), 'a full return after a part one counts only what was left');
await post(`/brand/orders/${(await mine('A-4')).match(/sales\/(\w+)\/dispute/)[1]}/restore`, {});
ok(has(await statement(), '1 sale on this statement, worth KES 500'), 'undoing the return removes it from the difference');

// ---------- Paused creators ----------
const click = new URL((await client()(`/r/${slug}`, { follow: false, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)' } })).loc).searchParams.get('ma_click');
await new Promise((s) => setTimeout(s, 1200));
const before = new Date().toISOString();
await new Promise((s) => setTimeout(s, 50));
r = (await pct.set('paused')).text;
ok(has(r, `since ${day(0)}. Earlier sales still earn`), 'the campaign page shows since when');
await new Promise((s) => setTimeout(s, 50));
w = await send({ order_ref: 'P-1', value: 1000, code, ordered_at: before }, { order_ref: 'P-2', value: 1000, click_id: click, ordered_at: before }, { order_ref: 'P-3', value: 1000, code }, { order_ref: 'P-4', value: 1000, click_id: click }, { order_ref: 'P-5', value: 1000, code, ordered_at: day(0) }, { order_ref: 'P-6', value: 1000, code, ordered_at: day(1) });
ok(w[0].method === 'code' && w[1].method === 'click' && w[4].method === 'code', 'sales made before the pause, or dated that day, earn by code and by click');
ok([2, 3, 5].every((i) => !w[i].attributed && w[i].reason === 'creator_paused'), 'sales made after the pause do not, and say why');
r = await upload(`order_ref,value,code,date\nP-7,1000,${code},${day(1)}`);
ok(has(r, 'after the creator was paused'), 'the upload result mentions the pause');
await pct.set('paused');
[w] = await send({ order_ref: 'P-8', value: 1000, code, ordered_at: before });
ok(w.attributed, 'pausing again does not move the date');
await pct.set('approved');
[w] = await send({ order_ref: 'P-9', value: 1000, code });
ok(w.attributed, 'after Resume, sales earn again');
await never.set('paused'); // asked to join, never approved
const nv = (await brand('/brand/orders/manual', { method: 'POST', form: { order_ref: 'P-10', value: '1000', code: 'NV-NONE', ordered_at: day(-1) } })).text;
ok(nv.includes('no creator matched'), 'an unknown code is still unknown');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
