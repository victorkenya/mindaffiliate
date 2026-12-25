// Order uploads: what is refused, skipped, added up and corrected. Usage: node test/upload.mjs [baseUrl]
import crypto from 'node:crypto';
import { newClient, openCampaign } from './lib.mjs';
import { parseAmount, readOrders, looksLikeCode } from '../src/upload.js';
import { orderTime } from '../src/track.js';

const BASE = process.argv[2] || 'http://localhost:8787';
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Reading a file ----------
const good = { '4999': 4999, '4,999.00': 4999, 'Ksh. 4999': 4999, 'Ksh. 4,999.00': 4999, 'Ksh4999': 4999, 'KES 1,250,000.50': 1250000.5, 'kshs 300': 300, 'Sh 50': 50, '4999/=': 4999, '4999/-': 4999, '700 KES': 700, '0': 0 };
for (const [raw, n] of Object.entries(good)) ok(parseAmount(raw) === n, `"${raw}" is read as ${n}`);
for (const raw of ['', '-500', '2026-12-24 10:00:00', '4999,00', '49,99', '254722000000', 'abc', '1.2.3', 'USD 50', '10%']) ok(parseAmount(raw) === null, `"${raw}" is not an amount`);
ok(['BF-ANNA-7KQ2', 'bf-anna', 'WANJIRU10'].every(looksLikeCode) && !['0722000000', '+254722000000', '254 722 000 000', '2547****0000', 'JANE DOE', 'Payment from 254722000000 - JANE DOE'].some(looksLikeCode), 'names with spaces and phone numbers are not codes');
const time = (s) => new Date(orderTime(s).at).toISOString().slice(0, 10);
ok(time('10/12/26') === '2026-12-10' && time('10/12/2026') === '2026-12-10' && orderTime('24 Dezemba').unclear && orderTime('12/24/2026').unclear && !orderTime('').unclear, 'short years are read day first, and an unreadable date is reported');

const values = (text, mode) => { const r = readOrders(text, mode); return r.error || [r.orders.map((o) => `${o.order_ref}=${o.value}`), r.skipped.map((s) => s.line)]; };
ok(same(values('Order ID,Amount (KES),Discount Code\n1,"4,999",X'), [['1=4,999'], []]), 'headings match whatever their spacing and capitals');
ok(same(values('1,10,X\n2,20,Y'), [['1=10', '2=20'], []]), 'rows pasted without headings still work');
ok(['order_ref;value\n1;10', 'order_ref\tvalue\n1\t10', 'December sales\norder_ref,value\n1,10', 'Customer,Phone\nJane,0722000000'].every((t) => /could not read this file/.test(values(t))), 'unknown headings refuse the whole file');
ok(/no value column/.test(values('order_ref,code\n1,X')), 'a missing value column refuses the whole file');
const two = 'order_ref,value,code\n1,1000,X\n1,2000,X\n2,50,Y';
ok(same(values(two), [['2=50'], [2]]), 'an order with several lines is not guessed');
ok(same(values(two, 'products'), [['1=3000', '2=50'], []]), 'product lines are added up');
ok(same(values(two, 'total'), [['2=50'], [2]]), 'different amounts are not a repeated total');
ok(same(values('order_ref,value\n1,3000\n1,3000', 'total'), [['1=3000'], []]), 'a repeated total counts once');
ok(same(values('order_ref,value\n1,1000\n1,1000', 'products'), [['1=2000'], []]), 'two products at the same price both count');
ok(same(values('order_ref,value,status\n1,3000,paid\n1,,'), [['1=3000'], []]), 'a total on the first line only is clear without a choice');
ok(same(values('order_ref,value\n1,0.1\n1,0.2', 'products'), [['1=0.3'], []]), 'cents add up exactly');
ok(same(values('order_ref,value,code\n1,10,X\n1,20,Y', 'products'), [[], [2]]), 'lines with different codes are skipped');
ok(same(values('order_ref,value,status\n1,10,\n1,20,returned', 'products'), [[], [2]]), 'a part return never takes back the whole order');
ok(same(values('order_ref,value\n1,10\n1,what', 'products'), [[], [2]]), 'one unclear line skips the whole order, not only that line');

// ---------- On the site ----------
const client = () => newClient(BASE), tag = Date.now().toString(36);
const brand = client(), creator = client(), admin = client(), stranger = client();
await admin('/admin/login', { method: 'POST', form: { email: process.env.ADMIN_EMAIL || 'admin@example.com', password: 'adminpassword123', setup_token: process.env.ADMIN_SETUP_TOKEN || 'local-setup-token' } });
await brand('/brand/signup', { method: 'POST', form: { workspace: 'Upload ' + tag, kind: 'brand', name: 'Uma', email: `delivered+up${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
await stranger('/brand/signup', { method: 'POST', form: { workspace: 'Other ' + tag, kind: 'brand', name: 'Sam', email: `delivered+oth${tag}@resend.dev`, password: 'supersecret123', accept: 'yes' } });
await creator('/creator/signup', { method: 'POST', form: { name: 'Anna Test', email: `anna+up${tag}@test.co.ke`, password: 'creatorpass1', lang: 'en', accept: 'yes' } });
const wid = (await admin('/admin/workspaces')).text.split('<tr>').find((t) => t.includes('Upload ' + tag)).match(/workspaces\/(\w+)"/)[1];
await admin(`/admin/workspaces/${wid}`, { method: 'POST', form: { status: 'active', plan: 'pilot' } });
let c = await openCampaign(brand, await brand('/brand/campaigns', { method: 'POST', form: { name: 'Upload test', landing_url: 'https://example.com/', rule_type: 'percent', rule_value: '10', window_days: '30', code_prefix: 'UP' } }));
const cid = c.text.match(/action="\/brand\/campaigns\/(\w+)\/status"/)[1];
await creator('/creator/join', { method: 'POST', form: { code: c.text.match(/Join code: <b class="mono">([A-Z0-9]+)</)[1] } });
c = await brand(`/brand/campaigns/${cid}`);
await brand(`/brand/campaigns/${cid}/members/${c.text.match(/members\/(\w+)"/)[1]}`, { method: 'POST', form: { status: 'approved' } });
const code = (await creator('/creator')).text.match(/value="(UP-[A-Z0-9-]+)"/)[1];

const upload = async (text, extra = {}) => (await brand('/brand/orders/csv', { method: 'POST', form: { text, ...extra } })).text;
const page = async () => (await brand('/brand/orders')).text;
const recent = async (ref) => (await page()).split('Recent orders').pop().split('<tr>').find((t) => t.includes(`>${ref}<`)) || '';

let r = await upload('Receipt No.,Completion Time,Details,Transaction Status,Paid In\nTLO1ABC,2026-12-24 10:00:00,Payment from 254722000000 - JANE DOE,Completed,4999.00');
ok(r.includes('looks like an M-Pesa statement') && !r.includes('JANE') && !r.includes('254722') && !r.includes('TLO1ABC'), 'M-Pesa statement refused, nothing of it saved or shown');
r = await upload('TLO1ABC,2026-12-24 10:00:00,Payment from 254722000000 - JANE DOE,Completed,4999.00');
ok(r.includes('nothing was saved') && !(await page()).includes('TLO1ABC'), 'statement lines without their headings are refused too');
r = await upload(`order_ref,value,code,date\nP-1,100,0722000000,\nP-2,100,JANE DOE,\n254722000000,100,${code},\nP-4,100,${code},someday\nP-5,100,${code},`);
ok(r.includes('Imported 1 new orders') && r.includes('4 skipped') && r.includes('line 2 (') && !r.includes('0722000000') && !r.includes('JANE') && !r.includes('254722000000'), 'phone numbers, names and unclear dates are skipped by line number, never repeated');

r = await upload(`order_ref,value,code\nK-1,Ksh. 4999,${code}\nK-2,lots,${code}\nK-3,,${code}`);
ok(r.includes('KES 4,999') && r.includes('KES 499.9') && r.includes('line 3 (the amount is not clear)') && r.includes('line 4 (there is no amount)'), '"Ksh. 4999" is KES 4,999; an unclear or missing amount is not saved as 0');
ok((await recent('K-2')) === '', 'the unclear order is not saved');
ok((await upload('order_ref,value\nZ-9,abc')).includes('flash err'), 'an upload that saved nothing shows as an error');

r = await upload(`order_ref,value,code\nM-1,1000,${code}\nM-1,2000,${code}`);
ok(r.includes('has several lines') && (await recent('M-1')) === '', 'several lines: the brand is asked, nothing saved');
await upload(`order_ref,value,code\nM-1,1000,${code}\nM-1,2000,${code}`, { lines: 'products' });
ok((await recent('M-1')).includes('KES 3,000') && (await recent('M-1')).includes('KES 300'), 'product lines add up to KES 3,000, commission KES 300');

r = await upload('order_ref,value,code,date\nT-1,5000,UP-ANA-XXXX,2026-12-24');
const id = (await recent('T-1')).match(/orders\/(\w+)\/code/)?.[1];
ok(r.includes('1 had a code that matches no approved creator') && (await recent('T-1')).includes('Not attributed') && !!id, 'mistyped code: the brand is told and can fix it');
const fix = async (who, sid, value) => (await who(`/brand/orders/${sid}/code`, { method: 'POST', form: { code: value } })).text;
ok((await fix(brand, id, 'UP-NOPE')).includes('No approved creator has that code'), 'another wrong code is refused');
ok((await fix(stranger, id, code)).includes('That sale was not found') && (await recent('T-1')).includes('Not attributed'), 'another brand cannot touch it');
r = await upload(`order_ref,value,code\nT-1,5000,${code}`);
ok(r.includes('1 credited to a creator after a code was corrected') && (await recent('T-1')).includes('KES 500') && (await recent('T-1')).includes('awaiting'), 'uploading it again with the right code credits the creator, and it waits for the brand');
ok((await creator('/creator/earnings')).text.includes('>T-1<'), 'the creator sees the corrected sale');
r = await upload(`order_ref,value,code\nT-1,9000,${code}`);
ok(r.includes('1 already existed') && (await recent('T-1')).includes('KES 5,000'), 'a credited sale is not changed by another upload');
await brand(`/brand/orders/${id}/confirm`, { method: 'POST', form: {} });
ok((await fix(brand, id, code)).includes('already has a creator') && (await recent('T-1')).includes('confirmed'), 'a confirmed sale cannot be reopened through the code form');

await brand('/brand/orders/manual', { method: 'POST', form: { order_ref: 'T-2', value: '800', code: 'UP-WRONG' } });
r = await fix(brand, (await recent('T-2')).match(/orders\/(\w+)\/code/)[1], code.toLowerCase());
ok(r.includes('Code corrected') && (await recent('T-2')).includes('KES 80'), 'Fix code on the Sales page credits the creator');
r = (await brand('/brand/orders/manual', { method: 'POST', form: { order_ref: 'T-3', value: '800', code: '0722 000 000' } })).text;
ok(r.includes('Sale not saved') && (await recent('T-3')) === '', 'a phone number typed as the code of a single sale is refused');
ok((await admin('/admin/audit')).text.includes('order.code_fixed'), 'corrections are in the audit log');

const secret = (await brand('/brand/setup')).text.match(/id="sec" readonly value="([a-z0-9]+)"/)[1];
const body = JSON.stringify({ orders: [{ order_ref: 'H-1', value: 'Ksh. 700', code, status: 'paid' }, { order_ref: 'H-2', value: 'lots', code }, { order_ref: 'H-3', value: 50, code: 'JANE DOE 0722000000' }, { order_ref: 'H-4', code, status: 'refunded', value: -50 }] });
const res = JSON.parse((await client()('/api/v1/orders', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-MA-Workspace': wid, 'X-MA-Signature': crypto.createHmac('sha256', secret).update(body).digest('hex') } })).text).results;
ok(res[0].attributed && (await recent('H-1')).includes('KES 700') && res[1].status === 'error', 'webhook: a written amount is read, an unclear one is an error');
ok(res[2].status === 'created' && !(await page()).includes('JANE') && res[3].status === 'created' && (await recent('H-4')).includes('rejected'), 'webhook: the order is kept without the name, and a refund with a negative amount still counts');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
