// Tracking: short links, click logging, intent events, site snippet, order intake, attribution.
import { rid, now, sha256, hmacHex, safeEqual, json, html, esc, audit } from './lib.js';
import { confirmSales, declineSales, resultOf } from './confirm.js';
import { VERSIONS, applyRules, siteTest } from './rules.js';
import { readReturn, setReturned } from './returns.js';
import { parseAmount, looksLikeCode, looksLikeClick, holdsPhone } from './upload.js';

export const PLATFORMS = ['tiktok', 'instagram', 'x', 'whatsapp', 'youtube', 'facebook', 'qr', 'sms', 'other'];

const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|telegrambot|skypeuripreview|curl|wget|python-requests|httpclient|headless|lighthouse|embedly|discordbot|linkedinbot|pinterest|bingpreview/i;

const REPEAT_WINDOW = 30 * 60e3;

function inferPlatform(req, p) {
  if (p && PLATFORMS.includes(p)) return p;
  const ua = req.headers.get('User-Agent') || '';
  const ref = (req.headers.get('Referer') || '').toLowerCase();
  if (/musical_ly|bytedancewebview|tiktok/i.test(ua) || ref.includes('tiktok')) return 'tiktok';
  if (/instagram/i.test(ua) || ref.includes('instagram')) return 'instagram';
  if (/FBAN|FBAV|FB_IAB/i.test(ua) || ref.includes('facebook')) return 'facebook';
  if (/twitter/i.test(ua) || ref.includes('t.co') || ref.includes('x.com') || ref.includes('twitter')) return 'x';
  if (ref.includes('youtube') || ref.includes('youtu.be')) return 'youtube';
  if (ref.includes('whatsapp') || ref.includes('wa.me')) return 'whatsapp';
  return 'direct';
}

function device(ua) {
  if (/iphone|ipad|ios/i.test(ua)) return 'ios';
  if (/android/i.test(ua)) return 'android';
  if (/windows|macintosh|linux/i.test(ua)) return 'desktop';
  return 'other';
}

export async function shortLink(req, env, ctx, slug) {
  const url = new URL(req.url);
  const row = await env.DB.prepare(
    `SELECT m.id AS mid, m.status AS mstatus, m.code, m.creator_id, c.id AS cid, c.landing_url, c.status AS cstatus,
            c.name AS cname, c.starts_at, c.ends_at, c.window_days, w.status AS wstatus, u.delete_at
       FROM memberships m JOIN campaigns c ON c.id = m.campaign_id JOIN workspaces w ON w.id = c.workspace_id JOIN users u ON u.id = m.creator_id
      WHERE m.slug = ?`
  ).bind(slug.toLowerCase()).first();
  if (!row) {
    return html(`<!doctype html><meta name=viewport content="width=device-width"><title>Link not found</title>
      <body style="font:16px system-ui;padding:40px;text-align:center"><h1>Link not found</h1><p>This MindAffiliate link does not exist or has been removed.</p></body>`, 404);
  }
  const dest = new URL(row.landing_url);
  const live = row.mstatus === 'approved' && !row.delete_at && row.cstatus === 'active' && row.wstatus === 'active' && (!row.starts_at || row.starts_at <= now()) && (!row.ends_at || row.ends_at > now());
  if (!live) return Response.redirect(dest.toString(), 302); // never break a creator's link; just don't count it

  const ua = req.headers.get('User-Agent') || '';
  const platform = inferPlatform(req, (url.searchParams.get('p') || '').toLowerCase());
  const ip = req.headers.get('CF-Connecting-IP') || '';
  const ipHash = await sha256(ip + '|' + (env.IP_SALT || 'mindaffiliate'));
  const visitorHash = await sha256(ip + '|' + ua + '|' + (env.IP_SALT || 'mindaffiliate'));
  const isBot = BOT_RE.test(ua) || !ua ? 1 : 0;
  const clickId = rid(16);
  const ts = now();

  // A repeat is the same browser on the same connection opening this link again within 30 minutes. Automated
  // visits are flagged as bots only: a link preview must not make the person's own visit look like a repeat.
  ctx.waitUntil(env.DB.prepare(
    `INSERT INTO clicks (id,membership_id,campaign_id,platform,device,country,ip_hash,visitor_hash,is_bot,is_duplicate,ts)
     SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,
       ?9 = 0 AND EXISTS (SELECT 1 FROM clicks WHERE membership_id = ?2 AND visitor_hash = ?8 AND is_bot = 0 AND ts > ?10 - ${REPEAT_WINDOW}), ?10`
  ).bind(clickId, row.mid, row.cid, platform, device(ua), req.cf?.country || null, ipHash, visitorHash, isBot, ts).run());

  dest.searchParams.set('ma_click', clickId);
  dest.searchParams.set('ma_code', row.code);
  dest.searchParams.set('ma_days', String(row.window_days)); // tells the site snippet when to forget this click
  if (!dest.searchParams.has('utm_source')) dest.searchParams.set('utm_source', platform);
  if (!dest.searchParams.has('utm_medium')) dest.searchParams.set('utm_medium', 'affiliate');
  if (!dest.searchParams.has('utm_campaign')) dest.searchParams.set('utm_campaign', row.cname.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
  if (!dest.searchParams.has('utm_content')) dest.searchParams.set('utm_content', row.code);
  return new Response(null, {
    status: 302,
    headers: { Location: dest.toString(), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };

const INTENT_KINDS = ['whatsapp_tap', 'call_tap', 'add_to_cart', 'lead', 'checkout_start', 'custom'];

export async function intentEvent(req, env) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  const url = new URL(req.url);
  let c = url.searchParams.get('c'), k = url.searchParams.get('k');
  if (req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    c = b.c || c; k = b.k || k;
  }
  k = INTENT_KINDS.includes(k) ? k : 'custom';
  if (!c || !/^[a-z0-9]{8,32}$/.test(c)) return json({ ok: false }, 400, CORS);
  const click = await env.DB.prepare('SELECT id, membership_id, campaign_id FROM clicks WHERE id=? AND is_bot=0').bind(c).first();
  if (!click) return json({ ok: false }, 404, CORS);
  const dup = await env.DB.prepare('SELECT 1 FROM intent_events WHERE click_id=? AND kind=? AND ts > ?').bind(c, k, now() - 10 * 60e3).first();
  if (!dup) {
    await env.DB.prepare('INSERT INTO intent_events (id,click_id,membership_id,campaign_id,kind,ts) VALUES (?,?,?,?,?,?)')
      .bind(rid(), c, click.membership_id, click.campaign_id, k, now()).run();
  }
  return json({ ok: true }, 200, CORS);
}

export function snippet(env, origin) {
  const js = `/* MindAffiliate site snippet v2 */
(function(){var K='ma_click',C='ma_code',E=${JSON.stringify(origin + '/e')};
function q(n){try{return new URLSearchParams(location.search).get(n)}catch(e){return null}}
var D=parseInt(q('ma_days'),10);if(!(D>=1&&D<=90))D=30;
function save(k,v){try{localStorage.setItem(k,JSON.stringify({v:v,x:Date.now()+D*864e5}))}catch(e){}document.cookie=k+'='+encodeURIComponent(v)+';path=/;max-age='+D*86400+';samesite=lax'}
function load(k){try{var o=JSON.parse(localStorage.getItem(k)||'null');if(o&&o.v){if(o.x>Date.now())return o.v;localStorage.removeItem(k)}}catch(e){}var m=document.cookie.match(new RegExp('(?:^|; )'+k+'=([^;]*)'));return m?decodeURIComponent(m[1]):null}
var c=q(K),d=q(C);if(c)save(K,c);if(d)save(C,d);
function fill(){var cl=load(K),cd=load(C);document.querySelectorAll('input[name="ma_click"]').forEach(function(i){if(cl&&!i.value)i.value=cl});document.querySelectorAll('input[name="ma_code"],input[data-ma-code]').forEach(function(i){if(cd&&!i.value)i.value=cd})}
function track(kind){var cl=load(K);if(!cl)return;var u=E+'?c='+encodeURIComponent(cl)+'&k='+encodeURIComponent(kind);if(navigator.sendBeacon){navigator.sendBeacon(u)}else{fetch(u,{method:'POST',keepalive:true,mode:'cors'})}}
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a,[data-ma-intent]');if(!a)return;var t=a.getAttribute('data-ma-intent');if(t)return track(t);var h=(a.getAttribute('href')||'').toLowerCase();if(h.indexOf('wa.me')>-1||h.indexOf('whatsapp.com')>-1||h.indexOf('whatsapp:')===0)track('whatsapp_tap');else if(h.indexOf('tel:')===0)track('call_tap')},true);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',fill);else fill();
window.MindAffiliate={clickId:function(){return load(K)},code:function(){return load(C)},track:track};})();`;
  return new Response(js, { headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...CORS } });
}

// ---------- Orders and attribution ----------

export function commissionFor(campaign, value) {
  if (campaign.rule_type === 'percent') return Math.round(value * campaign.rule_value) / 100;
  return Number(campaign.rule_value) || 0;
}

// When an order happened, as a range: a bare date could be any time that day in Kenya (UTC+3).
// `at` is what gets stored; `from` and `to` are what the campaign rules are checked against.
// `unclear` means a date was given but could not be read, and the time now is used instead.
const DAY = 86400e3;
export function orderTime(raw) {
  let s = String(raw || '').trim();
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)(.*)$/); // Kenyan day-first dates, not US month-first
  if (dmy) s = `${dmy[3].padStart(4, '20')}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}${dmy[4]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const from = Date.parse(s + 'T00:00:00+03:00');
    if (!Number.isNaN(from)) return { at: Date.parse(s), from, to: from + DAY - 1 };
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s = s.replace(' ', 'T') + '+03:00'; // no time zone given: Kenyan time
  const t = s ? Date.parse(s) : NaN;
  const at = Number.isNaN(t) ? now() : t;
  return { at, from: at, to: at, unclear: !!s && Number.isNaN(t) };
}

// The same range, from what was stored: a bare date is stored as midnight UTC.
export const storedTime = (at) => orderTime(at % DAY ? new Date(at).toISOString() : new Date(at).toISOString().slice(0, 10));

// A paused creator still earns on sales made up to the pause. A sale with only a date counts on the day of the pause.
const afterPause = (r, when) => r.mstatus === 'paused' && !(r.paused_at && when.from <= r.paused_at);

const clickInWindow = (clickTs, windowDays, when) => when.to >= clickTs - 3600e3 && when.from <= clickTs + windowDays * DAY;

// Both finders return {match} when the creator earns, or {reason} when a rule rules them out.
// Code sales: the order must fall inside the campaign dates. If the order also carries this creator's
// own click, that click must still be inside the attribution window.
async function findByCode(env, workspaceId, code, clickId, when) {
  let r = await env.DB.prepare(
    `SELECT m.id AS mid, m.creator_id, m.status AS mstatus, m.paused_at, k.ts AS click_ts, c.*, ${VERSIONS} FROM memberships m JOIN campaigns c ON c.id = m.campaign_id
       LEFT JOIN clicks k ON k.id = ? AND k.membership_id = m.id
      WHERE c.workspace_id = ? AND upper(m.code) = upper(?) AND m.status IN ('approved','paused') ORDER BY m.status LIMIT 1`
  ).bind(clickId || '', workspaceId, code).first();
  if (!r) return {};
  if (afterPause(r, when)) return { reason: 'creator_paused' };
  r = applyRules(r, when);
  if (r.starts_at && when.to < r.starts_at) return { reason: 'before_campaign_start' };
  if (r.ends_at && when.from > r.ends_at) return { reason: 'after_campaign_end' };
  if (r.click_ts && !clickInWindow(r.click_ts, r.window_days, when)) return { reason: 'outside_attribution_window' };
  return { match: r };
}

// Click sales: the click must fall inside the campaign dates and the order inside the attribution window.
// An order placed after the end date still counts if its click came before the end.
async function findByClick(env, workspaceId, clickId, when) {
  let r = await env.DB.prepare(
    `SELECT m.id AS mid, m.creator_id, m.status AS mstatus, m.paused_at, k.ts AS click_ts, c.*, ${VERSIONS} FROM clicks k
       JOIN memberships m ON m.id = k.membership_id JOIN campaigns c ON c.id = m.campaign_id
      WHERE k.id = ? AND c.workspace_id = ? AND k.is_bot = 0 AND m.status IN ('approved','paused')`
  ).bind(clickId, workspaceId).first();
  if (!r) return {};
  if (afterPause(r, when)) return { reason: 'creator_paused' };
  r = applyRules(r, when);
  if (r.starts_at && r.click_ts < r.starts_at) return { reason: 'before_campaign_start' };
  if (r.ends_at && r.click_ts > r.ends_at) return { reason: 'after_campaign_end' };
  if (!clickInWindow(r.click_ts, r.window_days, when)) return { reason: 'outside_attribution_window' };
  return { match: r };
}

export const REASONS = {
  before_campaign_start: 'the sale is dated before the campaign started',
  after_campaign_end: 'the sale is dated after the campaign ended',
  creator_leaving: 'the creator had already asked to delete their account',
  creator_paused: 'the sale is dated after you paused the creator',
  outside_attribution_window: "the creator's click is outside the attribution window",
};

// Sales after a creator asks to delete their account do not earn, so the account can be settled and closed.
async function isLeaving(env, match, when) {
  const u = await env.DB.prepare('SELECT delete_requested_at AS asked FROM users WHERE id=?').bind(match.creator_id).first();
  return !!u.asked && when.from > u.asked;
}

// A person gives the right code for a sale that no creator was credited for, by hand or by uploading the order again.
// Never moves a sale from one creator to another. The order keeps its date, so the campaign's rules apply as usual, and
// the brand's time to answer starts now, when the creator's sale first reached us.
export async function fixCode(env, actor, order, code, value = order.value) {
  if (!looksLikeCode(code)) return { error: 'That is not a discount code.' };
  const when = storedTime(order.ordered_at);
  const { match, reason } = await findByCode(env, actor.workspace_id, code, order.click_id, when);
  if (!match) return { reason, codeUnknown: !reason };
  if (await isLeaving(env, match, when)) return { reason: 'creator_leaving' };
  const [fixed] = await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET code=?, value=?, campaign_id=?, status='awaiting', created_at=?, decided_at=NULL, decided_by=NULL
      WHERE id=? AND workspace_id=? AND status='confirmed' AND NOT EXISTS (SELECT 1 FROM attributions WHERE order_id=orders.id)`)
      .bind(code, value, match.id, now(), order.id, actor.workspace_id),
    env.DB.prepare(`INSERT INTO attributions (order_id,membership_id,campaign_id,creator_id,method,commission)
      SELECT id,?,?,?,'code',? FROM orders WHERE id=? AND workspace_id=? AND status='awaiting' ON CONFLICT(order_id) DO NOTHING`)
      .bind(match.mid, match.id, match.creator_id, commissionFor(match, value), order.id, actor.workspace_id),
  ]);
  if (!fixed.meta.changes) return { error: 'That sale already has a creator, or was cancelled.' };
  await audit(env, actor, 'order.code_fixed', { order_ref: order.order_ref, from: order.code, to: code, value });
  return { match };
}

// Ingest one order. Returns {status, attributed, awaiting?, method?, reason?, code_unknown?}
// A creator's sale waits for the brand to confirm it, unless the brand's own system sent it as already paid.
export async function ingestOrder(env, workspaceId, o, source, actor) {
  const ref = String(o.order_ref || '').trim().slice(0, 120);
  if (!ref) return { status: 'error', error: 'order_ref is required' };
  const byHand = source !== 'webhook';
  if (byHand && holdsPhone(ref)) return { status: 'error', error: 'the order number holds a phone number' };
  const blank = o.value === undefined || o.value === null || String(o.value).trim() === '';
  const amount = parseAmount(o.value);
  let code = o.code ? String(o.code).trim() : null;
  let clickId = o.click_id ? String(o.click_id).trim() : null;
  // Whatever is not shaped like a code may be a buyer's name or phone number, so it is never stored.
  if (code && !looksLikeCode(code)) { if (byHand) return { status: 'error', error: 'the code column holds something that is not a discount code' }; code = null; }
  if (clickId && !looksLikeClick(clickId)) { if (byHand) return { status: 'error', error: 'the click ID is not one of ours' }; clickId = null; }
  const when = orderTime(o.ordered_at);
  const result = resultOf(o.status);
  const paid = source === 'webhook' && result === 'paid';
  const declined = result && result !== 'paid' ? { code: result, note: String(o.reason || o.note || '').trim().slice(0, 300) } : null;

  if (byHand && when.unclear) return { status: 'error', error: 'the date is not clear. Write it as 2026-12-31 or 31/12/2026' };

  const existing = await env.DB.prepare('SELECT o.*, a.order_id AS matched, a.statement_id FROM orders o LEFT JOIN attributions a ON a.order_id=o.id WHERE o.workspace_id=? AND o.order_ref=?').bind(workspaceId, ref).first();
  if (existing) {
    if (declined?.code === 'returned' && ['awaiting', 'confirmed'].includes(existing.status)) {
      const back = readReturn(o.value, existing);
      if (back.error) return { status: 'error', error: back.error };
      if (back.amount && (await setReturned(env, actor, [{ id: existing.id, amount: back.amount, note: declined.note }])).length) {
        return { status: 'part_returned', attributed: !!existing.matched, note: existing.statement_id ? 'already on a locked statement; adjust in the next statement' : undefined };
      }
      if (!back.full) return { status: 'duplicate', attributed: false };
    }
    // Kept with its reason, so the creator sees why and can question it once.
    if (declined && (await declineSales(env, actor, [{ id: existing.id, ...declined }])).length) {
      return { status: 'refunded', attributed: !!existing.statement_id, note: existing.statement_id ? 'already on a locked statement; adjust in the next statement' : undefined };
    }
    if (paid && (await confirmSales(env, actor, [existing.id], ['awaiting'])).length) return { status: 'confirmed', attributed: !!existing.matched };
    if (byHand && !declined && code && !existing.matched && existing.status === 'confirmed' && code.toUpperCase() !== (existing.code || '').toUpperCase()) {
      if (!blank && amount === null) return { status: 'error', error: 'the amount is not clear' };
      const r = await fixCode(env, actor, existing, code, blank ? existing.value : Math.max(0, amount - existing.returned_value));
      return r.match ? { status: 'corrected', attributed: true, awaiting: true } : { status: 'duplicate', attributed: false, reason: r.reason, code_unknown: r.codeUnknown || undefined };
    }
    return { status: 'duplicate', attributed: false };
  }
  // An order reported as cancelled may come without an amount. A shop may also send a sale without one, but not one we cannot read.
  if (amount === null && !declined && (byHand || !blank)) return { status: 'error', error: blank ? 'there is no amount' : 'the amount is not clear' };
  const value = amount ?? 0;

  let match = null, method = null, reason;
  if (code) {
    const r = await findByCode(env, workspaceId, code, clickId, when);
    if (r.match) { match = r.match; method = 'code'; } else reason = r.reason;
  }
  if (!match && clickId) {
    const r = await findByClick(env, workspaceId, clickId, when);
    if (r.match) { match = r.match; method = 'click'; } else reason = reason || r.reason;
  }

  if (match && await isLeaving(env, match, when)) { match = null; method = null; reason = 'creator_leaving'; }

  // First reported as cancelled or returned: kept as a rejection the creator can see.
  const status = declined ? (match ? 'rejected' : 'refunded') : match && !paid ? 'awaiting' : 'confirmed';
  const oid = rid();
  const stmts = [
    env.DB.prepare(`INSERT INTO orders (id,workspace_id,campaign_id,order_ref,code,click_id,value,status,source,ordered_at,created_at,decided_at,decided_by,reason_code,reject_reason)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(oid, workspaceId, match?.id || null, ref, code, clickId, value, status, source, when.at, now(),
        declined ? now() : null, declined ? actor?.id || source : null, declined?.code || null, declined?.note || null),
  ];
  if (match) {
    stmts.push(env.DB.prepare('INSERT INTO attributions (order_id,membership_id,campaign_id,creator_id,method,commission) VALUES (?,?,?,?,?,?)')
      .bind(oid, match.mid, match.id, match.creator_id, method, commissionFor(match, value)));
  }
  await env.DB.batch(stmts);
  return { status: 'created', attributed: !!match && !declined, awaiting: status === 'awaiting' || undefined, method, reason: match ? undefined : reason, code_unknown: (code && !match && !reason) || undefined };
}

// Signed webhook: POST /api/v1/orders
// Headers: X-MA-Workspace: <workspace id>, X-MA-Signature: hex(HMAC-SHA256(webhook_secret, raw body))
// Body: {"order_ref":"1001","value":4999,"code":"ANNA-7KQ2","click_id":"...","ordered_at":"2026-12-01T10:00:00Z","status":"paid"}
// status "paid" confirms the sale at once, or later for an order sent before. Without it the brand confirms the sale.
// "cancelled", "returned" or "refunded" turns it down, with an optional "reason" the creator sees. "returned" or "refunded"
// with a "value" below the order's is a part return: the value is the total returned so far.
//   or {"orders":[...]} for up to 100 orders.
export async function webhook(req, env) {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const wid = req.headers.get('X-MA-Workspace') || '';
  const sig = (req.headers.get('X-MA-Signature') || '').toLowerCase();
  const raw = await req.text();
  if (raw.length > 200000) return json({ error: 'payload too large' }, 413);
  const ws = await env.DB.prepare('SELECT * FROM workspaces WHERE id=?').bind(wid).first();
  if (!ws) return json({ error: 'unknown workspace' }, 401);
  const expect = await hmacHex(ws.webhook_secret, raw);
  if (!safeEqual(expect, sig)) return json({ error: 'bad signature' }, 401);
  if (ws.status === 'suspended') return json({ error: 'workspace not active' }, 403);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: 'invalid JSON' }, 400); }
  const list = Array.isArray(body.orders) ? body.orders.slice(0, 100) : [body];
  const open = ws.status !== 'pending'; // a pending workspace can only send its test order; a paused one still reports sales
  const results = [];
  for (const o of list) {
    const res = await siteTest(env, ws.id, o) || (open ? await ingestOrder(env, ws.id, o, 'webhook', { workspace_id: ws.id }) : { status: 'error', error: 'workspace not active' });
    results.push({ order_ref: o?.order_ref, ...res });
  }
  if (!open && !results.some((x) => x.status === 'test')) return json({ error: 'workspace not active' }, 403);
  return json({ ok: true, results });
}
