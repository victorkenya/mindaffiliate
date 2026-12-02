// Tracking: short links, click logging, intent events, site snippet, order intake, attribution.
import { rid, now, sha256, hmacHex, safeEqual, json, html, esc, audit } from './lib.js';

export const PLATFORMS = ['tiktok', 'instagram', 'x', 'whatsapp', 'youtube', 'facebook', 'qr', 'sms', 'other'];

const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|telegrambot|skypeuripreview|curl|wget|python-requests|httpclient|headless|lighthouse|embedly|discordbot|linkedinbot|pinterest|bingpreview/i;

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
            c.name AS cname, c.ends_at, w.status AS wstatus
       FROM memberships m JOIN campaigns c ON c.id = m.campaign_id JOIN workspaces w ON w.id = c.workspace_id
      WHERE m.slug = ?`
  ).bind(slug.toLowerCase()).first();
  if (!row) {
    return html(`<!doctype html><meta name=viewport content="width=device-width"><title>Link not found</title>
      <body style="font:16px system-ui;padding:40px;text-align:center"><h1>Link not found</h1><p>This MindAffiliate link does not exist or has been removed.</p></body>`, 404);
  }
  const dest = new URL(row.landing_url);
  const live = row.mstatus === 'approved' && row.cstatus === 'active' && row.wstatus === 'active' && (!row.ends_at || row.ends_at > now());
  if (!live) return Response.redirect(dest.toString(), 302); // never break a creator's link; just don't count it

  const ua = req.headers.get('User-Agent') || '';
  const platform = inferPlatform(req, (url.searchParams.get('p') || '').toLowerCase());
  const ip = req.headers.get('CF-Connecting-IP') || '';
  const ipHash = await sha256(ip + '|' + (env.IP_SALT || 'mindaffiliate'));
  const isBot = BOT_RE.test(ua) || !ua ? 1 : 0;
  const clickId = rid(16);
  const ts = now();

  ctx.waitUntil((async () => {
    const dup = await env.DB.prepare('SELECT 1 FROM clicks WHERE membership_id=? AND ip_hash=? AND ts > ? LIMIT 1')
      .bind(row.mid, ipHash, ts - 30 * 60e3).first();
    await env.DB.prepare(
      'INSERT INTO clicks (id,membership_id,campaign_id,platform,device,country,ip_hash,is_bot,is_duplicate,ts) VALUES (?,?,?,?,?,?,?,?,?,?)'
    ).bind(clickId, row.mid, row.cid, platform, device(ua), req.cf?.country || null, ipHash, isBot, dup ? 1 : 0, ts).run();
  })());

  dest.searchParams.set('ma_click', clickId);
  dest.searchParams.set('ma_code', row.code);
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
  const js = `/* MindAffiliate site snippet v1 */
(function(){var K='ma_click',C='ma_code',E=${JSON.stringify(origin + '/e')};
function q(n){try{return new URLSearchParams(location.search).get(n)}catch(e){return null}}
function save(k,v){try{localStorage.setItem(k,JSON.stringify({v:v,t:Date.now()}))}catch(e){}document.cookie=k+'='+encodeURIComponent(v)+';path=/;max-age=5184000;samesite=lax'}
function load(k){try{var o=JSON.parse(localStorage.getItem(k)||'null');if(o&&o.v)return o.v}catch(e){}var m=document.cookie.match(new RegExp('(?:^|; )'+k+'=([^;]*)'));return m?decodeURIComponent(m[1]):null}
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

async function findByCode(env, workspaceId, code) {
  return env.DB.prepare(
    `SELECT m.id AS mid, m.creator_id, c.* FROM memberships m JOIN campaigns c ON c.id = m.campaign_id
      WHERE c.workspace_id = ? AND upper(m.code) = upper(?) AND m.status = 'approved' LIMIT 1`
  ).bind(workspaceId, code).first();
}

async function findByClick(env, workspaceId, clickId, orderedAt) {
  return env.DB.prepare(
    `SELECT m.id AS mid, m.creator_id, k.ts AS click_ts, c.* FROM clicks k
       JOIN memberships m ON m.id = k.membership_id JOIN campaigns c ON c.id = m.campaign_id
      WHERE k.id = ? AND c.workspace_id = ? AND k.is_bot = 0 AND m.status = 'approved'`
  ).bind(clickId, workspaceId).first().then((r) => {
    if (!r) return null;
    const ageDays = (orderedAt - r.click_ts) / 86400e3;
    return ageDays >= -1 / 24 && ageDays <= r.window_days ? r : null;
  });
}

// Ingest one order. Returns {status, attributed, creator?}
export async function ingestOrder(env, workspaceId, o, source, actor) {
  const ref = String(o.order_ref || '').trim().slice(0, 120);
  if (!ref) return { status: 'error', error: 'order_ref is required' };
  const value = Math.max(0, Number(o.value) || 0);
  const code = o.code ? String(o.code).trim().slice(0, 40) : null;
  const clickId = o.click_id ? String(o.click_id).trim().slice(0, 40) : null;
  let orderedAt = o.ordered_at ? Date.parse(o.ordered_at) : NaN;
  if (Number.isNaN(orderedAt)) orderedAt = now();
  const status = o.status === 'refunded' ? 'refunded' : 'confirmed';

  const existing = await env.DB.prepare('SELECT * FROM orders WHERE workspace_id=? AND order_ref=?').bind(workspaceId, ref).first();
  if (existing) {
    if (status === 'refunded' && existing.status !== 'refunded') {
      await env.DB.prepare("UPDATE orders SET status='refunded' WHERE id=?").bind(existing.id).run();
      const att = await env.DB.prepare('SELECT * FROM attributions WHERE order_id=?').bind(existing.id).first();
      if (att && !att.statement_id) {
        await env.DB.prepare('DELETE FROM attributions WHERE order_id=?').bind(existing.id).run();
        return { status: 'refunded', attributed: false };
      }
      if (att) await audit(env, actor, 'order.refund_after_lock', { order_ref: ref, statement_id: att.statement_id });
      return { status: 'refunded', attributed: !!att, note: att ? 'already on a locked statement; adjust in the next statement' : undefined };
    }
    return { status: 'duplicate', attributed: false };
  }

  let match = null, method = null;
  if (code) { match = await findByCode(env, workspaceId, code); if (match) method = 'code'; }
  if (!match && clickId) { match = await findByClick(env, workspaceId, clickId, orderedAt); if (match) method = 'click'; }

  const oid = rid();
  const stmts = [
    env.DB.prepare('INSERT INTO orders (id,workspace_id,campaign_id,order_ref,code,click_id,value,status,source,ordered_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(oid, workspaceId, match?.id || null, ref, code, clickId, value, status, source, orderedAt, now()),
  ];
  if (match && status === 'confirmed') {
    stmts.push(env.DB.prepare('INSERT INTO attributions (order_id,membership_id,campaign_id,creator_id,method,commission) VALUES (?,?,?,?,?,?)')
      .bind(oid, match.mid, match.id, match.creator_id, method, commissionFor(match, value)));
  }
  await env.DB.batch(stmts);
  return { status: 'created', attributed: !!(match && status === 'confirmed'), method };
}

// Signed webhook: POST /api/v1/orders
// Headers: X-MA-Workspace: <workspace id>, X-MA-Signature: hex(HMAC-SHA256(webhook_secret, raw body))
// Body: {"order_ref":"1001","value":4999,"code":"ANNA-7KQ2","click_id":"...","ordered_at":"2026-12-01T10:00:00Z","status":"confirmed"}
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
  if (ws.status !== 'active') return json({ error: 'workspace not active' }, 403);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: 'invalid JSON' }, 400); }
  const list = Array.isArray(body.orders) ? body.orders.slice(0, 100) : [body];
  const results = [];
  for (const o of list) results.push({ order_ref: o.order_ref, ...(await ingestOrder(env, ws.id, o, 'webhook', { workspace_id: ws.id })) });
  return json({ ok: true, results });
}

// CSV: order_ref,value,code,click_id,date[,status]
export function parseCsv(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  const split = (l) => {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur); return out.map((s) => s.trim());
  };
  let head = split(lines[0]).map((h) => h.toLowerCase());
  let start = 1;
  if (!head.includes('order_ref') && !head.includes('order_id')) { head = ['order_ref', 'value', 'code', 'click_id', 'date', 'status']; start = 0; }
  const idx = (names) => names.map((n) => head.indexOf(n)).find((i) => i >= 0);
  const iRef = idx(['order_ref', 'order_id', 'mpesa_ref']), iVal = idx(['value', 'amount', 'total']), iCode = idx(['code', 'discount_code', 'coupon']);
  const iClick = idx(['click_id', 'ma_click']), iDate = idx(['date', 'ordered_at', 'created_at']), iStatus = idx(['status']);
  return lines.slice(start, start + 5000).map((l) => {
    const c = split(l);
    return {
      order_ref: c[iRef], value: String(c[iVal] ?? '').replace(/[^\d.]/g, ''), code: iCode >= 0 ? c[iCode] : '',
      click_id: iClick >= 0 ? c[iClick] : '', ordered_at: iDate >= 0 ? c[iDate] : '', status: iStatus >= 0 ? (c[iStatus] || '').toLowerCase() : '',
    };
  });
}
