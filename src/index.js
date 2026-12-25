// MindAffiliate Worker entry point.
// Hosts: affiliate.<domain> serves the portals; go.<domain> serves short links (/<slug>).
// Any host also serves short links at /r/<slug> (used on workers.dev staging).
import { html, redirect, json, esc } from './lib.js';
import { layout } from './views.js';
import {
  currentUser, logout, requireType, brandLoginPage, brandSignupPage, brandSignup, brandLogin,
  creatorLoginPage, creatorSignupPage, creatorSignup, creatorLogin, adminLoginPage, adminLogin, HOME,
} from './auth.js';
import { autoConfirm } from './confirm.js';
import { deleteAccounts } from './closing.js';
import { alertStaff } from './trust.js';
import { shortLink, intentEvent, snippet, webhook } from './track.js';
import { brandRoutes } from './brand.js';
import { creatorRoutes } from './creator.js';
import { adminRoutes } from './admin.js';
import { resetPage, resetSubmit, forgotPage, forgotSubmit } from './reset.js';
import { landing, signinChooser, serveImage } from './landing.js';
import { prepareLegal, legalVisible, privacyPage, termsPage } from './legal.js';
import { cleanup } from './cleanup.js';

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
    prepareLegal(env);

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
    if ((m = p.match(/^\/img\/([a-z0-9.-]+)$/))) return serveImage(env, m[1]);
    if (p === '/e') return intentEvent(req, env);
    if (p === '/t.js') return snippet(env, url.origin);
    if (p === '/api/v1/orders') return webhook(req, env);
    if (p === '/health') return json({ ok: true, service: 'mindaffiliate', env: env.ENV_NAME || 'unknown' });
    if (p === '/robots.txt') return new Response('User-agent: *\nDisallow: /brand\nDisallow: /creator\nDisallow: /admin\n');

    if (req.method === 'POST' && !sameOrigin(req, url)) return new Response('Cross-site request blocked', { status: 403 });

    const user = await currentUser(req, env);

    if (p === '/' && req.method === 'GET') return landing(user);
    if (p === '/signin' && req.method === 'GET') return signinChooser(user);
    if (p === '/privacy' && req.method === 'GET' && legalVisible(env)) return privacyPage(user);
    if (p === '/terms' && req.method === 'GET' && legalVisible(env)) return termsPage(user);
    if (p === '/logout' && req.method === 'POST') return logout(req, env);

    // Before the auth pages: a reset link must open whoever is signed in on this device.
    if (p === '/reset') return req.method === 'POST' ? resetSubmit(req, env) : resetPage();
    if ((m = p.match(/^\/(brand|creator)\/forgot$/))) {
      const type = m[1] === 'brand' ? 'brand_user' : 'creator';
      return req.method === 'POST' ? forgotSubmit(req, env, ctx, url, type) : forgotPage(env, type);
    }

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
      return req.method === 'POST' ? submit(req, env, url, ctx) : show(env, url);
    }

    // Creator join links work before sign-in: send to sign-up, then back.
    if ((m = p.match(/^\/creator\/join\/([A-Za-z0-9]+)$/)) && !user) {
      return redirect('/creator/signup?next=' + encodeURIComponent(p));
    }

    // Links in emails to brands open the campaign after sign-in.
    if (/^\/brand\/campaigns\/\w+$/.test(p) && !user && req.method === 'GET') {
      return redirect('/brand/login?next=' + encodeURIComponent(p));
    }

    // ---- Portals ----
    if (p === '/brand' || p.startsWith('/brand/')) {
      const deny = requireType(user, 'brand_user'); if (deny) return deny;
      return (await brandRoutes(req, env, user, url, ctx)) || notFound(user);
    }
    if (p === '/creator' || p.startsWith('/creator/')) {
      const deny = requireType(user, 'creator'); if (deny) return deny;
      return (await creatorRoutes(req, env, user, url, ctx)) || notFound(user);
    }
    if (p === '/admin' || p.startsWith('/admin/')) {
      const deny = requireType(user, 'admin'); if (deny) return deny;
      return (await adminRoutes(req, env, user, url)) || notFound(user);
    }
    return notFound(user);
  },

  // Daily: confirm sales the brand left past the time limit, delete accounts that are due, delete data past its retention period, then tell staff about unusual brands.
  async scheduled(event, env) {
    await autoConfirm(env);
    await deleteAccounts(env);
    await cleanup(env);
    await alertStaff(env);
  },
};
