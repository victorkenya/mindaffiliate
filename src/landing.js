// Public homepage and sign-in chooser. Brand-first; creators are routed to their own sign-up.
import { html, esc } from './lib.js';
import { layout, WHATSAPP } from './views.js';

// Hero photography (Higgsfield, AI-generated). Served from KV via /img/*. Never captioned or named.
const IMG = {
  desk: (w) => `/img/hero-desktop-${w}.webp`,
  mob: (w) => `/img/hero-mobile-${w}.webp`,
  alt: 'A content creator on a Nairobi rooftop films a short product video with her phone on a gimbal',
};

// Public address, also used on staging, so tracked links (?ref=, UTMs) count as one page and link previews find the picture.
const SITE = 'https://affiliate.mindfulmarketing.co.ke';

const CSS = `
.hero{position:relative;background:#0b1511;color:#fff;overflow:hidden}
.hero-media{position:absolute;top:0;bottom:0;right:0;left:34%}
.hero-media img{width:100%;height:100%;object-fit:cover;object-position:60% 35%;display:block}
.hero-media::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(11,21,17,1) 0%,rgba(11,21,17,.85) 12%,rgba(11,21,17,.45) 32%,rgba(11,21,17,.10) 60%,rgba(11,21,17,0) 100%)}
.hero-in{position:relative;max-width:1120px;margin:0 auto;padding:72px 16px 132px;min-height:min(640px,82vh);display:flex;flex-direction:column;justify-content:center}
.hero-copy{max-width:540px}
.eyebrow{display:inline-block;font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#f3c968;margin:0 0 14px}
.hero h1{font-size:clamp(32px,4.6vw,52px);line-height:1.06;letter-spacing:-.02em;margin:0 0 16px;color:#fff;text-wrap:balance}
.hero h1 span{display:inline-block}
.hero .sub{font-size:18px;line-height:1.55;color:#e4ece8;margin:0 0 24px;max-width:500px}
.cta-row{display:flex;flex-wrap:wrap;gap:14px;align-items:center}
.btn.big{font-size:17px;padding:14px 22px;margin:0;border-radius:10px;background:#f0b94a;color:#1a1405}
.btn.big:hover{background:#f6c965}
.creator-link{color:#fff;font-weight:600;text-decoration:underline;text-underline-offset:3px;padding:10px 4px}
.micro{font-size:14px;color:#cdd9d3;margin:14px 0 0}
.sample{position:relative;max-width:1120px;margin:-96px auto 0;padding:0 16px;z-index:2}
.sample .card{box-shadow:0 18px 50px rgba(8,20,15,.18);margin:0}
.sample-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.tag-sample{font-size:12px;font-weight:700;color:#7a5200;background:#fdf3dc;border:1px solid #f0d79b;border-radius:999px;padding:2px 10px}
.mini-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:12px}
.mini-kpis div{background:var(--bg);border-radius:10px;padding:10px}
.mini-kpis b{display:block;font-size:20px;font-variant-numeric:tabular-nums}
.mini-kpis span{font-size:12px;color:var(--muted)}
.proof{max-width:1120px;margin:28px auto 0;padding:0 16px;display:flex;flex-wrap:wrap;gap:8px 10px;justify-content:center}
.proof span{font-size:13px;font-weight:600;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:999px;padding:6px 12px}
.proof span.pre{background:var(--brand-soft);color:var(--brand);border-color:transparent}
.sec{max-width:1120px;margin:0 auto;padding:56px 16px 0}
.sec h2{font-size:clamp(24px,3vw,32px);letter-spacing:-.01em;margin:0 0 8px}
.sec .lead{color:var(--muted);font-size:17px;margin:0 0 22px;max-width:640px}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;counter-reset:s}
.steps .card{margin:0}
.steps .card::before{counter-increment:s;content:counter(s);display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:var(--brand);color:var(--brand-ink);font-weight:800;margin-bottom:10px}
.aud{display:grid;grid-template-columns:1.15fr 1fr;gap:14px}
.aud .card{margin:0;display:flex;flex-direction:column}
.aud h3{font-size:18px;line-height:1.3}
.aud .price{font-size:15px;margin:6px 0 10px}
.aud .price b{font-size:26px}
.aud ul{padding-left:18px;margin:0 0 14px;flex:1}
.aud li{margin:4px 0}
.aud .card.brand{border:2px solid var(--brand)}
.cmp td:first-child{font-weight:600}
.cmp td.us{color:var(--brand);font-weight:600}
.faq details{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin-bottom:10px}
.faq summary{font-weight:700;cursor:pointer}
.faq p{margin:10px 0 0;color:var(--ink)}
.band{max-width:1120px;margin:56px auto 64px;padding:0 16px}
.band .in{background:#0b1a14;color:#fff;border-radius:16px;padding:32px 24px;display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between}
.band h2{margin:0;font-size:24px}
.band p{margin:6px 0 0;color:#cfe0d7}
.band a.wa{color:#fff;font-weight:600}
@media (min-width:768px) and (max-width:1199px){.hero-media{left:44%}.hero-copy{max-width:470px}}
@media (max-width:767px){
  .hero{display:flex;flex-direction:column}
  .hero-in{order:1;min-height:0;padding:32px 16px 28px}
  .hero-media{order:2;position:relative;inset:auto;height:min(42vh,360px)}
  .hero-media img{object-position:50% 30%}
  .hero-media::after{background:linear-gradient(180deg,rgba(11,21,17,.85) 0%,rgba(11,21,17,0) 28%)}
  .hero .sub{font-size:16px}
  .btn.big{width:100%;text-align:center}
  .sample{margin-top:-40px}
  .mini-kpis{grid-template-columns:repeat(2,1fr)}
  .steps,.aud{grid-template-columns:1fr}
}
/* Sample table: fits phones from 360px. Below that it scrolls, so a cue says so. */
.sample-cue{display:none}
@media (max-width:560px){
  .sample th,.sample td{padding-left:3px;padding-right:3px}
  .sample th{letter-spacing:0;text-transform:none}
  .sample td:first-child{white-space:nowrap}
  .sample tr>:first-child{padding-left:0}
  .sample tr>:last-child{padding-right:0}
}
@media (max-width:389px){.sample table{font-size:13px}}
@media (max-width:359px){.sample-cue{display:block;margin:0 0 4px;font-size:12px;color:var(--muted)}}
`;

function sampleCard() {
  const rows = [
    ['Wanjiru K.', 'TikTok', 412, 9, 'KES 6,750'],
    ['Otieno M.', 'Instagram', 266, 5, 'KES 3,980'],
    ['Amina H.', 'WhatsApp', 98, 4, 'KES 2,900'],
  ];
  return `<section class="sample" aria-label="Sample dashboard"><div class="card">
  <div class="sample-head"><h3 style="margin:0">What your dashboard shows</h3><span class="tag-sample">Sample data · not real results</span></div>
  <div class="mini-kpis"><div><b>776</b><span>Valid clicks</span></div><div><b>41</b><span>WhatsApp taps</span></div><div><b>18</b><span>Confirmed sales</span></div><div><b>KES 13,630</b><span>Owed to creators</span></div></div>
  <p class="sample-cue">Swipe the table to see commission →</p>
  <div class="tw"><table><thead><tr><th>Creator</th><th>Top platform</th><th class="n">Clicks</th><th class="n">Sales</th><th class="n">Commission</th></tr></thead><tbody>
  ${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td class="n">${r[2]}</td><td class="n">${r[3]}</td><td class="n">${r[4]}</td></tr>`).join('')}
  </tbody></table></div></div></section>`;
}

export function landing(user) {
  const primary = user
    ? `<a class="btn big" href="${{ brand_user: '/brand', creator: '/creator', admin: '/admin' }[user.type]}">Open your portal</a>`
    : `<a class="btn big" href="/brand/signup">Start your free 3-month pilot</a><a class="creator-link" href="/creator/signup">I'm a creator. Join free</a>`;
  const head = `<link rel="preload" as="image" type="image/webp" fetchpriority="high" imagesrcset="${IMG.desk(1200)} 1200w, ${IMG.desk(1600)} 1600w, ${IMG.desk(2400)} 2400w" imagesizes="100vw" media="(min-width:768px)">
<link rel="preload" as="image" type="image/webp" fetchpriority="high" imagesrcset="${IMG.mob(600)} 600w, ${IMG.mob(900)} 900w" imagesizes="100vw" media="(max-width:767px)">
<link rel="canonical" href="${SITE}/"><meta property="og:title" content="MindAffiliate: creator sales tracking for Kenyan brands"><meta property="og:image" content="${SITE}${IMG.desk(1200)}"><style>${CSS}</style>`;

  const body = `
<section class="hero" aria-labelledby="h1">
  <div class="hero-media"><picture>
    <source media="(max-width:767px)" type="image/webp" srcset="${IMG.mob(600)} 600w, ${IMG.mob(900)} 900w" sizes="100vw">
    <source type="image/webp" srcset="${IMG.desk(1200)} 1200w, ${IMG.desk(1600)} 1600w, ${IMG.desk(2400)} 2400w" sizes="100vw">
    <img src="${IMG.desk(1600)}" alt="${esc(IMG.alt)}" width="1600" height="900" fetchpriority="high" decoding="async">
  </picture></div>
  <div class="hero-in"><div class="hero-copy">
    <p class="eyebrow">Creator sales tracking for Kenyan brands and agencies</p>
    <h1 id="h1"><span>Give creators a link.</span> <span>See who sells.</span></h1>
    <p class="sub">Each creator gets a link and a discount code. MindAffiliate counts clicks and WhatsApp taps, matches your orders to creators and totals what you owe. You pay them directly.</p>
    <div class="cta-row">${primary}</div>
    ${user ? '' : `<p class="micro">Free for 3 months, then from KES 70,000/month (excl. VAT) · No commission on your sales · No card needed</p>`}
  </div></div>
</section>
${sampleCard()}
<div class="proof" aria-label="About MindAffiliate">
  <span class="pre">Pre-launch: onboarding our founding brands now</span>
  <span>Built in Nairobi by Mindful Marketing Solutions</span>
  <span>Flat KES fees, no cut of your sales</span>
  <span>You pay creators directly, by M-Pesa or bank</span>
  <span>Creator portal in English na Kiswahili</span>
</div>

<section class="sec" id="how" aria-labelledby="how-h"><h2 id="how-h">How it works</h2>
  <p class="lead">Three steps from campaign to a statement you can pay from.</p>
  <div class="steps">
    <div class="card"><h3>Create a campaign</h3><p>Set the product, landing page and commission: a percentage of each sale or a flat KES amount. Share one join link with your creators.</p></div>
    <div class="card"><h3>Creators share their link and code</h3><p>Each approved creator gets a unique link, a discount code and a QR code. Clicks, WhatsApp taps and calls are counted by creator and platform.</p></div>
    <div class="card"><h3>Confirm sales, pay creators</h3><p>Upload orders by CSV, add an M-Pesa reference by hand, or connect your shop. Confirm the ones that were paid. Each month you get a statement per creator and pay them yourself.</p></div>
  </div>
</section>

<section class="sec" id="pricing" aria-labelledby="pr-h"><h2 id="pr-h">Who it's for</h2>
  <p class="lead">Brands and agencies pay a flat monthly fee. Creators never pay.</p>
  <div class="aud">
    <div class="card brand"><h3>For brands and agencies</h3>
      <p class="price"><b>Free for 3 months</b><br>then from KES 70,000/month (excl. VAT)</p>
      <ul><li>Links, codes and QR per creator, per campaign</li><li>Attribution by TikTok, Instagram, X, WhatsApp, YouTube and QR</li><li>Sales by CSV, M-Pesa reference or shop webhook</li><li>Monthly statements per creator, with the order list</li><li>Checks for bot clicks, duplicate clicks and leaked codes</li></ul>
      <a class="btn" href="/brand/signup" style="align-self:flex-start">Start your free 3-month pilot</a>
      <p class="hint">No card needed. We approve new brand accounts within 48 hours, and then your links start counting.</p></div>
    <div class="card"><h3>For creators</h3>
      <p class="price"><b>Free</b><br>for creators</p>
      <ul><li>Your links, discount codes and QR codes in one place</li><li>See clicks and sales on each platform</li><li>See what each brand owes you, and dispute it if it's wrong</li><li>English na Kiswahili</li></ul>
      <a class="btn ghost" href="/creator/signup" style="align-self:flex-start">Join free as a creator</a>
      <p class="hint">Got a join code from a brand? Sign up, then enter it. No code? Ask to join open campaigns.</p></div>
  </div>
</section>

<section class="sec" aria-labelledby="ke-h"><h2 id="ke-h">Built for how Kenya sells</h2>
  <p class="lead">Global affiliate networks are built around card payments and USD. Kenyan sales often close on WhatsApp and M-Pesa.</p>
  <div class="card tw"><table class="cmp"><thead><tr><th></th><th>Typical global networks</th><th>MindAffiliate</th></tr></thead><tbody>
    <tr><td>Creator payouts</td><td>Often routed through the network</td><td class="us">You pay creators directly</td></tr>
    <tr><td>Pricing</td><td>Often a share of sales, priced in USD</td><td class="us">Flat monthly fee in KES</td></tr>
    <tr><td>WhatsApp sales</td><td>Usually not tracked</td><td class="us">WhatsApp taps counted; discount codes credit chat sales</td></tr>
    <tr><td>M-Pesa till sales</td><td>Usually not supported</td><td class="us">Record the M-Pesa reference as the order ID</td></tr>
    <tr><td>Creator language</td><td>Usually English only</td><td class="us">English na Kiswahili</td></tr>
  </tbody></table></div>
</section>

<section class="sec faq" aria-labelledby="faq-h"><h2 id="faq-h">Questions brands ask</h2>
  <details><summary>Does MindAffiliate hold my money?</summary><p>No. MindAffiliate only records clicks and confirmed orders and works out what each creator is owed. You pay creators yourself, by M-Pesa or bank, and mark the statement as paid. We only bill our own monthly software fee.</p></details>
  <details><summary>What happens when a sale closes on WhatsApp?</summary><p>Every creator has their own discount code. Ask buyers for the code before they pay, and record the order with the M-Pesa reference. The sale is credited to that creator even if there was no tracked click, and counts once you confirm it was paid.</p></details>
  <details><summary>How do sales get into MindAffiliate?</summary><p>Upload a CSV of orders, add single sales by hand, or send them automatically from your shop through our signed webhook. Shopify and WooCommerce plugins are on the roadmap.</p></details>
  <details><summary>How are creators protected?</summary><p>Before a new campaign opens, the brand accepts clear rules on commission and on which creator gets credit for a sale. If a brand rejects a sale, the creator sees the reason and can question it once, within 14 days. The brand then checks again, and its answer is final. Sales a brand doesn't answer within 14 days are confirmed automatically.</p></details>
  <details><summary>What does the pilot include?</summary><p>Full use of the brand portal for 3 months, free, with no card needed. Mindful Marketing helps you set up your first campaign. After the pilot, plans start from KES 70,000 per month (excl. VAT).</p></details>
  <details><summary>Is it free for creators?</summary><p>Yes. Creators sign up free, join campaigns with a brand's join code or ask to join open ones, and see what each brand owes them.</p></details>
  <details><summary>Who pays creators?</summary><p>The brand does, directly, by M-Pesa or bank. MindAffiliate is only an intermediary: it tracks clicks and sales and shows what each brand owes. It never owes, holds or sends creators’ commission.</p></details>
</section>

<section class="band" aria-label="Get started"><div class="in">
  <div><h2>Run your next creator campaign with proof.</h2><p>Questions first? <a class="wa" href="${WHATSAPP}" rel="noopener">Talk to the team on WhatsApp</a></p></div>
  ${user ? '' : '<a class="btn big" href="/brand/signup">Start your free 3-month pilot</a>'}
</div></section>`;
  return html(layout({
    title: 'Creator sales tracking for Kenyan brands', user, body, head, wide: true,
    description: 'Know which creators drive your sales. Links, discount codes and WhatsApp-aware tracking for Kenyan brands. Flat KES fees; you pay creators directly.',
  }));
}

export function signinChooser(user) {
  const body = `<div class="auth" style="max-width:640px"><h1>Sign in</h1><p class="muted">Choose the account you use.</p>
  <div class="grid two">
    <a class="card" href="/brand/login" style="text-decoration:none;color:inherit"><h3>Brand or agency</h3><p class="muted">Campaigns, creators, sales and statements.</p><span class="btn sm">Brand sign in</span></a>
    <a class="card" href="/creator/login" style="text-decoration:none;color:inherit"><h3>Creator</h3><p class="muted">Your links, codes and what brands owe you.</p><span class="btn sm ghost">Creator sign in</span></a>
  </div>
  <p class="hint">New here? <a href="/brand/signup">Start a brand pilot</a> · <a href="/creator/signup">Join free as a creator</a></p></div>`;
  return html(layout({ title: 'Sign in', user, body }));
}

const IMG_TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' };

export async function serveImage(env, name) {
  if (!env.FILES || !/^[a-z0-9-]+\.(webp|jpg|png)$/.test(name)) return new Response('Not found', { status: 404 });
  const v = await env.FILES.get('img/' + name, 'arrayBuffer');
  if (!v) return new Response('Not found', { status: 404 });
  return new Response(v, {
    headers: { 'Content-Type': IMG_TYPES[name.split('.').pop()], 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  });
}
