// Reading order lists that brands upload or paste. A list is checked before anything is saved: a file we cannot read is
// refused whole, and a line that is not clearly an order is skipped and named. Money and codes are never guessed.
// Messages give line numbers only, never what a cell holds, because it may be a buyer's name or phone number.
import { num } from './lib.js';
import { resultOf } from './confirm.js';

const MAX_LINES = 5000;
const MAX_VALUE = 1e8; // KES 100 million: above this it is a phone number, a date or a typing mistake

// "4999", "4,999.00", "Ksh. 4,999", "KES 4999", "4999/=" → a number. Anything else, such as a date or "-5", → null.
export function parseAmount(raw) {
  const s = String(raw ?? '').trim().replace(/^(kes|kshs?|shs?)\.?\s*/i, '').replace(/\s*(\/[=-]|kes|kshs?\.?)$/i, '');
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(s)) return null;
  const n = Number(s.replace(/,/g, ''));
  return n <= MAX_VALUE ? n : null;
}

const isPhone = (s) => /^\+?(254|0)?[17]\d{8}$/.test(s.replace(/[\s().-]/g, ''));
export const holdsPhone = (s) => /(^|\D)(254|0)[17]\d{8}(\D|$)/.test(String(s).replace(/[\s()-]/g, ''));
export const looksLikeCode = (s) => /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,39}$/u.test(s) && !isPhone(s);
export const looksLikeClick = (s) => /^[a-z0-9]{8,32}$/i.test(s) && !isPhone(s);

const splitLine = (l) => {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out.map((s) => s.trim());
};

// "Order ID" and "order_id" are the same heading.
const heading = (h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const COLUMNS = {
  order_ref: ['order_ref', 'order_id', 'order_number', 'order_no', 'mpesa_ref'],
  value: ['value', 'amount', 'total', 'value_kes', 'amount_kes', 'total_kes'],
  code: ['code', 'discount_code', 'coupon', 'coupon_code'],
  click_id: ['click_id', 'ma_click'],
  ordered_at: ['date', 'ordered_at', 'created_at', 'order_date'],
  status: ['status', 'result'],
  note: ['note', 'reason'],
};
const NO_HEADINGS = ['order_ref', 'value', 'code', 'click_id', 'date', 'status', 'note'];

// Returns {named, has, rows}: whether the first line names the columns, which columns there are, and the lines below it.
export function parseCsv(text) {
  const lines = String(text || '').split(/\r\n|\r|\n/).map((l, i) => ({ l, line: i + 1 })).filter((x) => x.l.trim());
  if (!lines.length) return { named: false, has: {}, rows: [] };
  let head = splitLine(lines[0].l).map(heading);
  const named = head.some((h) => COLUMNS.order_ref.includes(h));
  if (!named) head = NO_HEADINGS;
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1]));
  const rows = lines.slice(named ? 1 : 0).map(({ l, line }) => {
    const c = splitLine(l);
    return { line, ...Object.fromEntries(Object.entries(at).map(([k, i]) => [k, c[i] ?? ''])) };
  });
  return { named, has: Object.fromEntries(Object.entries(at).map(([k, i]) => [k, i >= 0])), rows };
}

const HOW = 'The first line must name the columns, separated by commas: order_ref and value, then code and date if you have them.';

// What several lines with one order number mean differs between shop exports, so the brand says which it is.
function mergeLines(rows, mode) {
  const first = (k) => rows.map((r) => r[k]).find((v) => v) || '';
  const differ = (k) => new Set(rows.map((r) => r[k].toLowerCase()).filter(Boolean)).size > 1;
  const order = { ...rows[0], code: first('code'), click_id: first('click_id'), ordered_at: first('ordered_at'), status: first('status'), note: first('note') };
  if (differ('code') || differ('click_id')) return { error: 'the lines of this order have different codes or click IDs' };
  // Part of an order returned: there is no partial return, and taking the whole sale back would be wrong. Lines without an amount only continue the order.
  const results = new Set(rows.filter((r) => r.value !== '').map((r) => resultOf(r.status)));
  if (results.size > 1 && [...results].some((x) => x && x !== 'paid')) return { error: 'only some lines of this order were cancelled or returned. Upload the order first, then one line with the status returned and the total amount returned' };
  const values = rows.map((r) => r.value).filter((v) => v !== '');
  if (values.length <= 1) return { order: { ...order, value: values[0] ?? '' } }; // the total is on one line only
  const amounts = values.map(parseAmount);
  if (amounts.includes(null)) return { error: 'an amount on one of its lines is not clear' };
  if (mode === 'products') return { order: { ...order, value: amounts.reduce((a, b) => a + Math.round(b * 100), 0) / 100 } };
  if (mode !== 'total') return { error: 'this order has several lines. Choose what they mean under “If an order has several lines” and upload the file again' };
  if (new Set(amounts).size > 1) return { error: 'the lines of this order have different amounts, so they do not all show the order total' };
  return { order: { ...order, value: amounts[0] } };
}

// Returns {error} when nothing in the file should be saved, else {orders, skipped: [{line, why}]}.
export function readOrders(text, mode) {
  const { named, has, rows } = parseCsv(text);
  if (!rows.length) return { error: 'No orders found in that file.' };
  if (!named && parseAmount(rows[0].value) === null) {
    return /receipt no/i.test(text) && /completion time|paid in/i.test(text)
      ? { error: 'This looks like an M-Pesa statement. It holds your customers’ names and phone numbers, so nothing was saved. Make a list with only these columns: order_ref (the M-Pesa reference), value, code, date.' }
      : { error: `We could not read this file, so nothing was saved. ${HOW}` };
  }
  if (named && !has.value && !has.status) return { error: `There is no value column, so nothing was saved. ${HOW}` };
  if (rows.length > MAX_LINES) return { error: `The file has more than ${num(MAX_LINES)} lines, so nothing was saved. Split it into smaller files.` };
  const groups = new Map(), skipped = [], orders = [];
  for (const r of rows) {
    if (!r.order_ref) skipped.push({ line: r.line, why: 'there is no order number' });
    else groups.set(r.order_ref, [...(groups.get(r.order_ref) || []), r]);
  }
  for (const g of groups.values()) {
    const { order, error } = g.length > 1 ? mergeLines(g, mode) : { order: g[0] };
    if (error) skipped.push({ line: g[0].line, why: error }); else orders.push(order);
  }
  return { orders, skipped };
}

// "Not saved: line 3 (why); ..." The first few, so the message stays readable.
export function skippedText(skipped) {
  if (!skipped.length) return '';
  const s = [...skipped].sort((a, b) => a.line - b.line);
  return `Not saved: ${s.slice(0, 5).map((x) => `line ${x.line} (${x.why})`).join('; ')}${s.length > 5 ? `; and ${num(s.length - 5)} more` : ''}. Correct these and upload the file again: orders already saved are not counted twice.`;
}
