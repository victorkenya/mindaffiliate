// Creator portal (creator login). Mobile-first, English / Kiswahili.
import { rid, now, esc, kes, num, fmtDate, html, redirect, form, str, upperCode, audit } from './lib.js';
import { layout, copyField, kpi, table, statusBadge, T } from './views.js';
import { statementDetail } from './brand.js';


function nav(t) {
  return [['/creator', t.campaigns], ['/creator/performance', t.performance], ['/creator/earnings', t.earnings], ['/creator/profile', t.profile]];
}

function page(user, active, title, body, flash) {
  const lang = user.lang === 'sw' ? 'sw' : 'en';
  const t = T[lang];
  const toggle = `<form method="post" action="/creator/lang" style="text-align:right;margin:-8px 0 8px"><input type="hidden" name="lang" value="${lang === 'sw' ? 'en' : 'sw'}"><button class="sm ghost">${lang === 'sw' ? 'English' : 'Kiswahili'}</button></form>`;
  return html(layout({ title, user, nav: nav(t), active, body: toggle + body, flash, lang, portal: 'Creator' }));
}

function flashFrom(url) {
  const ok = url.searchParams.get('ok'), err = url.searchParams.get('err');
  return ok ? { msg: ok } : err ? { msg: err, kind: 'err' } : null;
}

const QR_JS = `<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js" onerror="document.querySelectorAll('.qrwrap').forEach(function(e){e.style.display='none'})"></script><script>document.querySelectorAll('[data-qr]').forEach(function(el){try{var q=qrcode(0,'M');q.addData(el.dataset.qr);q.make();el.innerHTML=q.createSvgTag({cellSize:4,margin:0,scalable:true})}catch(e){el.parentNode.style.display='none'}})</script>`;

const goBase = (env, url) => env.GO_BASE || `${url.origin}/r`;

async function home(env, user, url) {
  const t = T[user.lang === 'sw' ? 'sw' : 'en'];
  const rows = (await env.DB.prepare(
    `SELECT m.*, c.name AS cname, c.product, c.brief, c.disclosure, c.rule_type, c.rule_value, c.status AS cstatus, c.ends_at, w.name AS brand
       FROM memberships m JOIN campaigns c ON c.id=m.campaign_id JOIN workspaces w ON w.id=c.workspace_id
      WHERE m.creator_id=? ORDER BY m.created_at DESC`
  ).bind(user.id).all()).results;
  const base = goBase(env, url);
  const cards = rows.map((m, i) => {
    const link = `${base}/${m.slug}`;
    const rule = m.rule_type === 'percent' ? `${m.rule_value}%` : kes(m.rule_value);
    if (m.status !== 'approved') {
      return `<div class="card"><h3>${esc(m.cname)} · ${esc(m.brand)} ${statusBadge(m.status)}</h3><p class="muted">${m.status === 'pending' ? t.pendingApproval : ''}</p></div>`;
    }
    const plat = ['tiktok', 'instagram', 'whatsapp', 'x', 'youtube'].map((p) => `<tr><td>${p}</td><td>${copyField(`l${i}${p}`, `${link}?p=${p}`)}</td></tr>`).join('');
    return `<div class="card"><h3>${esc(m.cname)} · ${esc(m.brand)} ${m.cstatus !== 'active' ? statusBadge(m.cstatus) : ''}</h3>
      <p class="hint">${esc(m.product || '')} · ${t.commission}: <b>${esc(rule)}</b>${m.ends_at ? ' · ends ' + fmtDate(m.ends_at) : ''}</p>
      <div class="grid two"><div>
        <label>${t.link}</label>${copyField('l' + i, link)}
        <label>${t.code}</label>${copyField('c' + i, m.code)}
        <details style="margin-top:10px"><summary>${t.perPlatform}</summary><table>${plat}</table></details>
      </div><div class="qrwrap" style="text-align:center"><div class="qr" data-qr="${esc(link + '?p=qr')}" style="margin:8px auto"></div><div class="hint">QR for posters and packaging</div></div></div>
      ${m.brief ? `<details style="margin-top:10px"><summary>${t.brief}</summary><p style="white-space:pre-wrap">${esc(m.brief)}</p></details>` : ''}
      ${m.disclosure ? `<p class="hint"><b>${t.disclosure}:</b> ${esc(m.disclosure)}</p>` : ''}</div>`;
  }).join('');
  const join = `<div class="card"><h3>${t.join}</h3><form method="post" action="/creator/join" class="row" style="align-items:end">
    <div><label>${t.joinCode}</label><input name="code" required maxlength="12" style="text-transform:uppercase"></div><div><button style="margin-top:0">${t.joinBtn}</button></div></form></div>`;
  return page(user, '/creator', t.campaigns, `<h1>${t.campaigns}</h1>${rows.length ? '' : `<p class="muted">${t.noCampaigns}</p>`}${join}${cards}${QR_JS}`, flashFrom(url));
}

async function joinPreview(env, user, url, code) {
  const c = await env.DB.prepare(
    `SELECT c.*, w.name AS brand FROM campaigns c JOIN workspaces w ON w.id=c.workspace_id WHERE c.join_code=? AND c.status='active'`
  ).bind(code.toUpperCase()).first();
  const t = T[user.lang === 'sw' ? 'sw' : 'en'];
  if (!c) return page(user, '/creator', 'Not found', `<div class="card"><h1>Campaign not found</h1><p>This join link is closed or wrong.</p></div>`);
  const body = `<div class="card" style="max-width:560px"><h1>${esc(c.name)}</h1><p><b>${esc(c.brand)}</b> · ${esc(c.product || '')}</p>
    <p>${t.commission}: <b>${c.rule_type === 'percent' ? c.rule_value + '% of each confirmed sale' : kes(c.rule_value) + ' per confirmed sale'}</b></p>
    ${c.brief ? `<p style="white-space:pre-wrap">${esc(c.brief)}</p>` : ''}${c.disclosure ? `<p class="hint">${t.disclosure}: ${esc(c.disclosure)}</p>` : ''}
    <form method="post" action="/creator/join"><input type="hidden" name="code" value="${esc(c.join_code)}"><button>${t.joinBtn}</button></form></div>`;
  return page(user, '/creator', c.name, body);
}

async function uniqueCode(env, workspaceId, prefix, name) {
  const nm = (name.split(/\s+/)[0] || 'C').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'C';
  for (let i = 0; i < 6; i++) {
    const code = `${prefix}-${nm}-${upperCode(4)}`;
    const hit = await env.DB.prepare(
      'SELECT 1 FROM memberships m JOIN campaigns c ON c.id=m.campaign_id WHERE c.workspace_id=? AND upper(m.code)=?'
    ).bind(workspaceId, code).first();
    if (!hit) return code;
  }
  return `${prefix}-${upperCode(8)}`;
}

async function join(req, env, user) {
  const f = await form(req);
  const code = str(f, 'code', 12).toUpperCase();
  const c = await env.DB.prepare("SELECT * FROM campaigns WHERE join_code=? AND status='active'").bind(code).first();
  if (!c) return redirect('/creator?err=' + encodeURIComponent(user.lang === 'sw' ? 'Nambari hiyo haipo.' : 'That join code does not match an open campaign.'));
  const exists = await env.DB.prepare('SELECT 1 FROM memberships WHERE campaign_id=? AND creator_id=?').bind(c.id, user.id).first();
  if (!exists) {
    await env.DB.prepare('INSERT INTO memberships (id,campaign_id,creator_id,slug,code,status,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(rid(), c.id, user.id, rid(7), await uniqueCode(env, c.workspace_id, c.code_prefix, user.name), 'pending', now()).run();
    await audit(env, user, 'membership.requested', { campaign: c.id });
  }
  return redirect('/creator?ok=' + encodeURIComponent(user.lang === 'sw' ? 'Ombi limetumwa. Subiri idhini ya chapa.' : 'Request sent. The brand will approve you shortly.'));
}

async function performance(env, user, url) {
  const t = T[user.lang === 'sw' ? 'sw' : 'en'];
  const [tot, intents, sales, byPlat, byCamp] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) n FROM clicks k JOIN memberships m ON m.id=k.membership_id WHERE m.creator_id=? AND k.is_bot=0 AND k.is_duplicate=0').bind(user.id).first(),
    env.DB.prepare('SELECT COUNT(*) n FROM intent_events i JOIN memberships m ON m.id=i.membership_id WHERE m.creator_id=?').bind(user.id).first(),
    env.DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(a.commission),0) com FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.creator_id=? AND o.status='confirmed'").bind(user.id).first(),
    env.DB.prepare('SELECT k.platform, COUNT(*) n FROM clicks k JOIN memberships m ON m.id=k.membership_id WHERE m.creator_id=? AND k.is_bot=0 AND k.is_duplicate=0 GROUP BY k.platform ORDER BY n DESC').bind(user.id).all(),
    env.DB.prepare(`SELECT c.id, c.name, c.leaderboard, w.name AS brand, m.id AS mid,
        (SELECT COUNT(*) FROM clicks k WHERE k.membership_id=m.id AND k.is_bot=0 AND k.is_duplicate=0) clicks,
        (SELECT COUNT(*) FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.membership_id=m.id AND o.status='confirmed') sales,
        (SELECT COALESCE(SUM(a.commission),0) FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.membership_id=m.id AND o.status='confirmed') com
      FROM memberships m JOIN campaigns c ON c.id=m.campaign_id JOIN workspaces w ON w.id=c.workspace_id WHERE m.creator_id=? AND m.status='approved'`).bind(user.id).all(),
  ]);
  let boards = '';
  for (const c of byCamp.results.filter((c) => c.leaderboard)) {
    const lb = (await env.DB.prepare(
      `SELECT u.name, m.id, (SELECT COUNT(*) FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.membership_id=m.id AND o.status='confirmed') sales
         FROM memberships m JOIN users u ON u.id=m.creator_id WHERE m.campaign_id=? AND m.status='approved' ORDER BY sales DESC LIMIT 10`
    ).bind(c.id).all()).results;
    boards += `<div class="card"><h3>${t.leaderboard}: ${esc(c.name)}</h3>${table([
      { label: '#', get: (r) => String(lb.indexOf(r) + 1) },
      { label: '', get: (r) => (r.id === c.mid ? `<b>${esc(r.name)} (${t.you})</b>` : esc(r.name.split(' ')[0])), raw: true },
      { label: t.sales, n: 1, get: (r) => num(r.sales) }], lb)}</div>`;
  }
  const body = `<h1>${t.performance}</h1><div class="grid kpis">${kpi(t.clicks, num(tot.n))}${kpi(t.intents, num(intents.n))}${kpi(t.sales, num(sales.n))}${kpi(t.commission, kes(sales.com))}</div>
    <div class="grid two" style="margin-top:16px"><div class="card"><h3>${t.byPlatform}</h3>${table([{ label: '', get: (r) => r.platform }, { label: t.clicks, n: 1, get: (r) => num(r.n) }], byPlat.results)}</div>
    <div class="card"><h3>${t.campaigns}</h3>${table([{ label: '', get: (r) => `${r.name} · ${r.brand}` }, { label: t.clicks, n: 1, get: (r) => num(r.clicks) }, { label: t.sales, n: 1, get: (r) => num(r.sales) }, { label: t.commission, n: 1, get: (r) => kes(r.com) }], byCamp.results)}</div></div>${boards}`;
  return page(user, '/creator/performance', t.performance, body, flashFrom(url));
}

async function earnings(env, user, url) {
  const t = T[user.lang === 'sw' ? 'sw' : 'en'];
  const rows = (await env.DB.prepare(
    'SELECT s.*, w.name AS brand FROM statements s JOIN workspaces w ON w.id=s.workspace_id WHERE s.creator_id=? ORDER BY s.created_at DESC'
  ).bind(user.id).all()).results;
  const pending = await env.DB.prepare(
    "SELECT COALESCE(SUM(a.commission),0) amt FROM attributions a JOIN orders o ON o.id=a.order_id WHERE a.creator_id=? AND a.statement_id IS NULL AND o.status='confirmed'"
  ).bind(user.id).first();
  const owed = rows.filter((r) => r.status !== 'marked_paid').reduce((s, r) => s + r.amount, 0);
  const paid = rows.filter((r) => r.status === 'marked_paid').reduce((s, r) => s + r.amount, 0);
  const body = `<h1>${t.earnings}</h1><div class="flash warn">${t.payNote}</div>
    <div class="grid kpis">${kpi(t.owed, kes(owed), 'on statements')}${kpi('Not yet on a statement', kes(pending.amt))}${kpi(t.paid, kes(paid))}</div>
    <div class="card" style="margin-top:16px"><h3>${t.statements}</h3>${table([
      { label: '', get: (s) => `<a href="/creator/statements/${s.id}">${esc(s.period)}</a> · ${esc(s.brand)}`, raw: true },
      { label: '', n: 1, get: (s) => kes(s.amount) }, { label: '', get: (s) => statusBadge(s.status), raw: true },
      { label: '', get: (s) => s.status === 'owed' ? `<form method="post" action="/creator/statements/${s.id}/dispute" class="row" style="gap:6px;align-items:end"><input name="note" placeholder="${esc(t.disputeNote)}" required maxlength="300"><button class="sm danger" style="margin:0">${t.dispute}</button></form>` : '', raw: true },
    ], rows)}</div>`;
  return page(user, '/creator/earnings', t.earnings, body, flashFrom(url));
}

async function dispute(req, env, user, id) {
  const f = await form(req);
  const note = str(f, 'note', 300);
  if (!note) return redirect('/creator/earnings');
  await env.DB.prepare("UPDATE statements SET status='disputed', dispute_note=? WHERE id=? AND creator_id=? AND status='owed'").bind(note, id, user.id).run();
  await audit(env, user, 'statement.disputed', { id, note });
  return redirect('/creator/earnings?ok=' + encodeURIComponent('Dispute sent to the brand.'));
}

async function profile(env, user, url) {
  const t = T[user.lang === 'sw' ? 'sw' : 'en'];
  const c = (await env.DB.prepare('SELECT * FROM creators WHERE user_id=?').bind(user.id).first()) || {};
  const f = (k, label, ph = '') => `<div><label>${label}</label><input name="${k}" value="${esc(c[k] || '')}" maxlength="80" placeholder="${ph}"></div>`;
  const body = `<h1>${t.profile}</h1><div class="card"><form method="post" action="/creator/profile">
    <p class="hint">${esc(user.name)} · ${esc(user.phone || '')} ${esc(user.email || '')}</p>
    <div class="row">${f('county', 'County', 'Nairobi')}${f('niche', 'Niche')}</div>
    <div class="row">${f('tiktok', 'TikTok', '@')}${f('instagram', 'Instagram', '@')}${f('x', 'X', '@')}${f('youtube', 'YouTube')}${f('whatsapp', 'WhatsApp channel')}</div>
    <button>Save</button></form></div>`;
  return page(user, '/creator/profile', t.profile, body, flashFrom(url));
}

async function profileSave(req, env, user) {
  const f = await form(req);
  const v = (k) => str(f, k, 80);
  await env.DB.prepare(`INSERT INTO creators (user_id,county,niche,tiktok,instagram,x,youtube,whatsapp) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET county=excluded.county,niche=excluded.niche,tiktok=excluded.tiktok,instagram=excluded.instagram,x=excluded.x,youtube=excluded.youtube,whatsapp=excluded.whatsapp`)
    .bind(user.id, v('county'), v('niche'), v('tiktok'), v('instagram'), v('x'), v('youtube'), v('whatsapp')).run();
  return redirect('/creator/profile?ok=' + encodeURIComponent('Saved.'));
}

export async function creatorRoutes(req, env, user, url) {
  const p = url.pathname, M = req.method;
  let m;
  if (p === '/creator' && M === 'GET') return home(env, user, url);
  if (p === '/creator/join' && M === 'POST') return join(req, env, user);
  if ((m = p.match(/^\/creator\/join\/([A-Za-z0-9]+)$/)) && M === 'GET') return joinPreview(env, user, url, m[1]);
  if (p === '/creator/performance') return performance(env, user, url);
  if (p === '/creator/earnings') return earnings(env, user, url);
  if ((m = p.match(/^\/creator\/statements\/(\w+)$/)) && M === 'GET') {
    const d = await statementDetail(env, user, m[1], { creator_id: user.id });
    if (!d) return page(user, '/creator/earnings', 'Not found', '<div class="card"><h1>Not found</h1></div>');
    return page(user, '/creator/earnings', 'Statement', `<p><a href="/creator/earnings">←</a></p>${d.html}`);
  }
  if ((m = p.match(/^\/creator\/statements\/(\w+)\/dispute$/)) && M === 'POST') return dispute(req, env, user, m[1]);
  if (p === '/creator/profile' && M === 'GET') return profile(env, user, url);
  if (p === '/creator/profile' && M === 'POST') return profileSave(req, env, user);
  if (p === '/creator/lang' && M === 'POST') {
    const f = await form(req);
    await env.DB.prepare('UPDATE users SET lang=? WHERE id=?').bind(str(f, 'lang') === 'sw' ? 'sw' : 'en', user.id).run();
    return redirect(req.headers.get('Referer')?.startsWith(url.origin) ? req.headers.get('Referer') : '/creator');
  }
  return null;
}
