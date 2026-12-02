// MindAffiliate Worker entry point.
// Hosts: affiliate.<domain> serves the portals; go.<domain> serves short links (/<slug>).
// Any host also serves short links at /r/<slug> (used on workers.dev staging).
import { html, redirect, json, esc } from './lib.js';
import { layout } from './views.js';
import {
  currentUser, logout, requireType, brandLoginPage, brandSignupPage, brandSignup, brandLogin,
  creatorLoginPage, creatorSignupPage, creatorSignup, creatorLogin, adminLoginPage, adminLogin, HOME,
} from './auth.js';
import { shortLink, intentEvent, snippet, webhook } from './track.js';
import { brandRoutes } from './brand.js';
import { creatorRoutes } from './creator.js';
import { adminRoutes } from './admin.js';

function landing(user) {
  const cta = user
    ? `<a class="btn" href="${HOME[user.type]}">Open your portal</a>`
    : `<a class="btn" href="/brand/signup">Start a brand pilot</a> <a class="btn ghost" href="/creator/signup">Join as a creator</a>`;
  const body = `</main><section class="hero"><p class="badge">Kenya's affiliate tracking that never touches money</p>
  <h1>Know exactly which creator drove which sale.</h1>
  <p>Give every creator a link and a discount code. MindAffiliate counts every click, WhatsApp tap and confirmed sale by creator and by platform, then gives you a locked statement of what you owe. You pay creators directly.</p>
  <p>${cta}</p></section><main>
  <div class="grid two">
    <div class="card"><h3>For brands and agencies</h3><ul><li>Links and codes per creator, per campaign</li><li>Attribution by TikTok, Instagram, X, WhatsApp, YouTube and QR</li><li>Sales by webhook, CSV or M-Pesa reference</li><li>Monthly statements with locked order lists</li><li>Bot, duplicate-click and code-leak checks</li></ul><a href="/brand/login">Brand sign in →</a></div>
    <div class="card"><h3>For creators</h3><ul><li>Free, always</li><li>Your links, codes and QR codes in one place</li><li>See clicks and sales per platform</li><li>See what each brand owes you, and dispute if it's wrong</li><li>English na Kiswahili</li></ul><a href="/creator/login">Creator sign in →</a></div>
  </div>
  <div class="card"><h3>How it works</h3><ol><li>The brand creates a campaign and shares a join link.</li><li>Creators join and get a unique link and code.</li><li>Shoppers click or use the code; the brand's site and sales feed tell MindAffiliate.</li><li>Each month the brand locks a statement per creator and pays them directly.</li></ol>
  <p class="hint">Flat monthly software fees in KES. No percentage of your sales, ever.</p></div>`;
  return html(layout({ title: 'Affiliate tracking for Kenyan brands and creators', user, body }));
}

function notFound(user) {
  return html(layout({ title: 'Not found', user, body: '<div class="card"><h1>Page not found</h1><p><a href="/">Go home</a></p></div>' }), 404);
}

function sameOrigin(req, url) {
  const o = req.headers.get('Origin');
  if (!o) return true; // older browsers; cookies are SameSite=Lax anyway
  return o === url.origin;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    const host = url.hostname;

    // ---- Short-link host ----
    if (host.startsWith('go.')) {
      if (p === '/' ) return Response.redirect(`https://${host.replace(/^go\./, 'affiliate.')}/`, 302);
      if (p === '/favicon.ico' || p === '/robots.txt') return new Response(p === '/robots.txt' ? 'User-agent: *\nDisallow: /\n' : '', { status: p === '/robots.txt' ? 200 : 404 });
      const slug = p.slice(1).split('/')[0];
      if (/^[a-z0-9]{4,16}$/i.test(slug)) return shortLink(req, env, ctx, slug);
      return new Response('Not found', { status: 404 });
    }
    let m;
    if ((m = p.match(/^\/r\/([a-z0-9]{4,16})$/i))) return shortLink(req, env, ctx, m[1]);

    // ---- Public machine endpoints ----
    if (p === '/e') return intentEvent(req, env);
    if (p === '/t.js') return snippet(env, url.origin);
    if (p === '/api/v1/orders') return webhook(req, env);
    if (p === '/health') return json({ ok: true, service: 'mindaffiliate', env: env.ENV_NAME || 'unknown' });
    if (p === '/robots.txt') return new Response('User-agent: *\nDisallow: /brand\nDisallow: /creator\nDisallow: /admin\n');

    if (req.method === 'POST' && !sameOrigin(req, url)) return new Response('Cross-site request blocked', { status: 403 });

    const user = await currentUser(req, env);

    if (p === '/' && req.method === 'GET') return landing(user);
    if (p === '/logout' && req.method === 'POST') return logout(req, env);

    // ---- Auth pages ----
    const authRoutes = {
      '/brand/login': [brandLoginPage, brandLogin, 'brand_user'],
      '/brand/signup': [(e, u) => brandSignupPage(e), brandSignup, 'brand_user'],
      '/creator/login': [creatorLoginPage, creatorLogin, 'creator'],
      '/creator/signup': [creatorSignupPage, creatorSignup, 'creator'],
      '/admin/login': [adminLoginPage, adminLogin, 'admin'],
    };
    if (authRoutes[p]) {
      const [show, submit, type] = authRoutes[p];
      if (user && user.type === type) return redirect(HOME[type]);
      return req.method === 'POST' ? submit(req, env, url) : show(env, url);
    }

    // Creator join links work before sign-in: send to sign-up, then back.
    if ((m = p.match(/^\/creator\/join\/([A-Za-z0-9]+)$/)) && !user) {
      return redirect('/creator/signup?next=' + encodeURIComponent(p));
    }

    // ---- Portals ----
    if (p === '/brand' || p.startsWith('/brand/')) {
      const deny = requireType(user, 'brand_user'); if (deny) return deny;
      return (await brandRoutes(req, env, user, url)) || notFound(user);
    }
    if (p === '/creator' || p.startsWith('/creator/')) {
      const deny = requireType(user, 'creator'); if (deny) return deny;
      return (await creatorRoutes(req, env, user, url)) || notFound(user);
    }
    if (p === '/admin' || p.startsWith('/admin/')) {
      const deny = requireType(user, 'admin'); if (deny) return deny;
      return (await adminRoutes(req, env, user, url)) || notFound(user);
    }
    return notFound(user);
  },

  // Daily housekeeping: drop expired sessions.
  async scheduled(event, env) {
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()).run();
  },
};
