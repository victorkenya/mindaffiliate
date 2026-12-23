// Shared helpers: ids, crypto, cookies, escaping, responses.

const ALPHA = 'abcdefghijkmnpqrstuvwxyz23456789';

export function rid(len = 12) {
  const b = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (const x of b) s += ALPHA[x % ALPHA.length];
  return s;
}

export function upperCode(len = 4) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (const x of b) s += A[x % A.length];
  return s;
}

export const now = () => Date.now();

export function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function kes(n) {
  const v = Number(n || 0);
  return 'KES ' + v.toLocaleString('en-KE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function num(n) {
  return Number(n || 0).toLocaleString('en-KE');
}

export function fmtDate(ts) {
  if (!ts) return '';
  return new Date(ts).toISOString().slice(0, 10);
}

// Campaign dates are Kenyan calendar days: the start is stored as midnight in Nairobi, still the day before in UTC.
export function kenyaDate(ts) {
  return ts ? fmtDate(ts + 3 * 3600e3) : '';
}

export function kenyaTime(ts) {
  return new Date(ts + 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
}

const enc = new TextEncoder();

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function unhex(h) {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

export function randomHex(bytes) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256(s) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

export async function hmacHex(secret, body) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const PBKDF2_ITER = 100000;

export async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, key, 256);
  return `pbkdf2$${PBKDF2_ITER}$${hex(salt)}$${hex(bits)}`;
}

export async function verifyPassword(pw, stored) {
  const [alg, iter, saltHex, hashHex] = String(stored || '').split('$');
  if (alg !== 'pbkdf2') return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: Number(iter) },
    key,
    256
  );
  return safeEqual(hex(bits), hashHex);
}

export function parseCookies(req) {
  const out = {};
  const h = req.headers.get('Cookie') || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function html(body, status = 200, headers = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

export function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export function redirect(to, headers = {}) {
  return new Response(null, { status: 303, headers: { Location: to, ...headers } });
}

export async function form(req) {
  const ct = req.headers.get('Content-Type') || '';
  if (ct.includes('multipart/form-data') || ct.includes('application/x-www-form-urlencoded')) {
    return await req.formData();
  }
  return new FormData();
}

export function str(f, k, max = 500) {
  const v = f.get(k);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function normPhone(p) {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (!d) return '';
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('0') && d.length === 10) d = '254' + d.slice(1);
  if ((d.startsWith('7') || d.startsWith('1')) && d.length === 9) d = '254' + d;
  return /^\d{10,15}$/.test(d) ? '+' + d : '';
}

export function normEmail(e) {
  const v = String(e || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : '';
}

export function validUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.toString() : '';
  } catch {
    return '';
  }
}

export async function audit(env, user, action, detail) {
  await env.DB.prepare('INSERT INTO audit_log (id,user_id,workspace_id,action,detail,ts) VALUES (?,?,?,?,?,?)')
    .bind(rid(), user?.id || null, user?.workspace_id || null, action, detail ? JSON.stringify(detail) : null, now())
    .run();
}

// One row per detail, in a single query.
export async function auditMany(env, user, action, details) {
  if (!details.length) return;
  await env.DB.prepare('INSERT INTO audit_log (id,user_id,workspace_id,action,detail,ts) SELECT lower(hex(randomblob(8))),?,?,?,value,? FROM json_each(?)')
    .bind(user?.id || null, user?.workspace_id || null, action, now(), JSON.stringify(details)).run();
}

// Period helpers ("YYYY-MM")
export function periodEnd(period) {
  const [y, m] = period.split('-').map(Number);
  return Date.UTC(y, m, 1) - 1; // last ms of the month
}

export function currentPeriod() {
  return new Date().toISOString().slice(0, 7);
}
