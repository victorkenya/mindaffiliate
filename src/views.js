// Layout, styles and shared UI pieces. Server-rendered HTML, mobile-first.
import { esc } from './lib.js';

const CSS = `
:root{--bg:#f6f5f0;--card:#fff;--ink:#1d2421;--muted:#5d6863;--line:#e3e1d8;--brand:#0f6b4f;--brand-ink:#fff;--brand-soft:#e4f1ea;--accent:#e0a526;--danger:#b4352b;--danger-soft:#fbe9e7;--warn-soft:#fdf3dc;--radius:12px}
@media (prefers-color-scheme:dark){:root{--bg:#121614;--card:#1a201d;--ink:#e9eee9;--muted:#9aa7a0;--line:#2b3430;--brand:#3fb68b;--brand-ink:#08130e;--brand-soft:#1d3229;--accent:#f0b94a;--danger:#ef7b70;--danger-soft:#3a1f1c;--warn-soft:#3a3120}}
*{box-sizing:border-box}
html{scroll-padding-top:76px}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--brand)}
header.top{background:var(--card);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5}
header.top .in{max-width:1120px;margin:0 auto;padding:10px 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.logo{font-weight:800;letter-spacing:-.02em;text-decoration:none;color:var(--ink);font-size:18px}
.logo span{color:var(--brand)}
nav.tabs{display:flex;gap:4px;flex-wrap:wrap;flex:1}
nav.tabs a{padding:6px 10px;border-radius:8px;text-decoration:none;color:var(--muted);font-weight:600;font-size:14px}
nav.tabs a.on,nav.tabs a:hover{background:var(--brand-soft);color:var(--brand)}
.who{font-size:13px;color:var(--muted);display:flex;gap:10px;align-items:center}
main{display:block}
.wrap{max-width:1120px;margin:0 auto;padding:20px 16px 60px}
h1{font-size:24px;margin:4px 0 16px;letter-spacing:-.01em}
h2{font-size:18px;margin:24px 0 10px}
h3{font-size:15px;margin:0 0 8px}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:16px;margin-bottom:16px}
.grid{display:grid;gap:12px}
.kpis{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.two{grid-template-columns:repeat(auto-fit,minmax(300px,1fr))}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:14px}
.kpi .l{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.kpi .v{font-size:24px;font-weight:750;margin-top:2px;font-variant-numeric:tabular-nums}
.kpi .s{font-size:12px;color:var(--muted)}
.tw{overflow-x:auto;-webkit-overflow-scrolling:touch}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.03em;font-weight:600}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
label{display:block;font-weight:600;font-size:13px;margin:10px 0 4px}
input,select,textarea{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
textarea{min-height:90px}
.row{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}
.hint{font-size:12px;color:var(--muted);margin-top:4px}
button,.btn{display:inline-block;background:var(--brand);color:var(--brand-ink);border:0;border-radius:8px;padding:10px 16px;font:inherit;font-weight:650;cursor:pointer;text-decoration:none;margin-top:12px}
.btn.ghost,button.ghost{background:transparent;color:var(--brand);border:1px solid var(--brand)}
button.sm,.btn.sm{padding:5px 10px;font-size:13px;margin-top:0}
button.danger{background:var(--danger)}
form.inline{display:inline}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:650;background:var(--brand-soft);color:var(--brand)}
.badge.warn{background:var(--warn-soft);color:var(--accent)}
.badge.bad{background:var(--danger-soft);color:var(--danger)}
.badge.mute{background:var(--line);color:var(--muted)}
.flash{padding:10px 14px;border-radius:8px;margin-bottom:16px;background:var(--brand-soft);color:var(--brand);font-weight:600}
.flash.err{background:var(--danger-soft);color:var(--danger)}
.flash.warn{background:var(--warn-soft);color:var(--ink)}
code,.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}
pre{background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:12px;overflow-x:auto;font-size:12.5px}
.copy{display:flex;gap:6px;align-items:center}
.copy input{font-family:ui-monospace,monospace;font-size:13px}
.auth{max-width:420px;margin:30px auto}
.bars{display:flex;align-items:flex-end;gap:3px;height:120px;padding-top:8px}
.bars div{flex:1;background:var(--brand);border-radius:3px 3px 0 0;min-height:2px;position:relative}
.bars div:hover::after{content:attr(data-t);position:absolute;bottom:100%;left:50%;transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:2px 6px;border-radius:4px;font-size:11px;white-space:nowrap}
.muted{color:var(--muted)}
.right{float:right}
footer.foot{border-top:1px solid var(--line);background:var(--card);color:var(--muted);font-size:13px}
footer.foot .in{max-width:1120px;margin:0 auto;padding:20px 16px;display:grid;gap:6px}
footer.foot a{color:var(--brand);font-weight:600}
.legal{max-width:760px;margin:0 auto 16px}.legal li{margin:4px 0}
mark.gap{background:var(--accent);color:#1d2421;border-radius:4px;padding:0 4px}
label.check{display:flex;gap:10px;align-items:flex-start;font-weight:400;margin-top:14px}
label.check input{width:20px;height:20px;flex:none;margin:0;accent-color:var(--brand)}
.skip{position:absolute;left:-999px;top:0;background:var(--brand);color:var(--brand-ink);padding:8px 12px;z-index:20}
.skip:focus{left:8px;top:8px}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.util{background:#0b1a14;color:#d9e6df;font-size:13px}
.util .in{max-width:1120px;margin:0 auto;padding:0 16px;display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:34px}
.util a.util-back{color:#fff;text-decoration:none;font-weight:600;display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:0 2px}
.util a.util-back:hover{text-decoration:underline}
.util-note{color:#b8cbc1}
.logo{display:flex;flex-direction:column;line-height:1.05}
.logo .by{font-size:11px;font-weight:600;color:var(--muted);letter-spacing:.01em;margin:2px 0 0}
.logo .ptl{font-size:12px;font-weight:500;color:var(--muted)}
.cta-top{margin:0}
.qr{width:150px;height:150px;background:#fff;padding:8px;border-radius:8px}.qr svg{width:100%;height:100%}
@media (max-width:720px){html{scroll-padding-top:104px}header.top .in{gap:6px}nav.tabs{order:3;flex-basis:100%;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:0 16px}nav.tabs::-webkit-scrollbar{display:none}nav.tabs a{white-space:nowrap}.who{margin-left:auto}.logo .ptl{display:none}.util-note{display:none}.cta-top{margin-left:auto}}
`;

export const FLAGSHIP = 'https://mindfulmarketing.co.ke/';
export const EMAIL = 'info@mindfulmarketing.co.ke';
export const WHATSAPP = 'https://wa.me/254720430434?text=' + encodeURIComponent('Hi Mindful Marketing, I would like to know more about MindAffiliate.');

export const WHATSAPP_RESET = 'https://wa.me/254720430434?text=' + encodeURIComponent('Hi Mindful Marketing, I forgot my MindAffiliate password.');

let footerLegal = false; // set per request by prepareLegal() in legal.js
export function setFooterLegal(on) { footerLegal = on; }

const PUBLIC_NAV = [['/#how', 'How it works'], ['/#pricing', 'Pricing'], ['/signin', 'Sign in']];

export function layout({ title, user, nav = [], active = '', body, flash, lang = 'en', portal = '', head = '', wide = false, description = '' }) {
  const items = nav.length ? nav : user ? [] : PUBLIC_NAV;
  const navHtml = items
    .map(([href, label]) => `<a href="${href}" class="${active === href ? 'on' : ''}">${esc(label)}</a>`)
    .join('');
  const cta = !user && !nav.length ? `<a class="btn sm cta-top" href="/brand/signup">Start free pilot</a>` : '';
  const who = user
    ? `<div class="who"><span>${esc(user.name)}</span><form class="inline" method="post" action="/logout"><button class="sm ghost">${lang === 'sw' ? 'Toka' : 'Log out'}</button></form></div>`
    : '';
  const fl = flash ? `<div class="flash ${esc(flash.kind || '')}">${esc(flash.msg)}</div>` : '';
  const back = lang === 'sw' ? 'Rudi Mindful Marketing' : 'Mindful Marketing';
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · MindAffiliate</title>${description ? `<meta name="description" content="${esc(description)}">` : '<meta name="robots" content="noindex">'}
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%230f6b4f'/><text x='16' y='22' font-size='16' text-anchor='middle' fill='white' font-family='sans-serif' font-weight='bold'>M</text></svg>">
${head}<style>${CSS}</style></head><body>
<a class="skip" href="#main">Skip to content</a>
<div class="util"><div class="in"><a href="${FLAGSHIP}?ref=ma-util" class="util-back"><span aria-hidden="true">←</span> ${back}</a><span class="util-note">A Mindful Marketing Solutions product</span></div></div>
<header class="top"><div class="in"><a class="logo" href="/" aria-label="MindAffiliate home"><span class="logo-word">Mind<span>Affiliate</span></span><small class="by">by Mindful Marketing</small>${portal ? `<small class="ptl">${esc(portal)}</small>` : ''}</a><nav class="tabs" aria-label="Main">${navHtml}</nav>${cta}${who}</div></header>
<main id="main">${wide ? '' : `<div class="wrap">`}${fl}${body}${wide ? '' : '</div>'}</main>
<footer class="foot"><div class="in">
<div><b>MindAffiliate</b> is a <a href="${FLAGSHIP}?ref=ma-footer">Mindful Marketing Solutions</a> product · Nairobi, Kenya · <a href="${WHATSAPP}" rel="noopener">WhatsApp +254 720 430 434</a> · <a href="mailto:${EMAIL}">${EMAIL}</a></div>
<div>Tracking and reporting only. MindAffiliate never holds creator payouts or shoppers' money: brands pay creators directly.</div>
<div><a href="${FLAGSHIP}?ref=ma-footer">← Back to mindfulmarketing.co.ke</a></div>
${footerLegal ? '<div><a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a></div>' : ''}
</div></footer>
<script>
document.addEventListener('click',function(e){var b=e.target.closest('[data-copy]');if(!b)return;var i=document.getElementById(b.dataset.copy);i.select();navigator.clipboard&&navigator.clipboard.writeText(i.value);b.textContent='✓';setTimeout(function(){b.textContent=b.dataset.label||'Copy'},1200)});
document.addEventListener('submit',function(e){var m=e.target.dataset.confirm;if(m&&!confirm(m))e.preventDefault()});
</script>
</body></html>`;
}

export function copyField(id, value, label = 'Copy') {
  return `<div class="copy"><input id="${id}" readonly value="${esc(value)}"><button type="button" class="sm ghost" data-copy="${id}" data-label="${esc(label)}">${esc(label)}</button></div>`;
}

export function kpi(label, value, sub = '') {
  return `<div class="kpi"><div class="l">${esc(label)}</div><div class="v">${esc(value)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div>`;
}

export function table(cols, rows, empty = 'Nothing here yet.') {
  if (!rows.length) return `<p class="muted">${esc(empty)}</p>`;
  const head = cols.map((c) => `<th class="${c.n ? 'n' : ''}">${esc(c.label)}</th>`).join('');
  const body = rows
    .map((r) => `<tr>${cols.map((c) => `<td class="${c.n ? 'n' : ''}">${c.raw ? c.get(r) : esc(c.get(r))}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="tw"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function bars(series) {
  // series: [{label, value}]
  const max = Math.max(1, ...series.map((s) => s.value));
  return `<div class="bars" role="img" aria-label="Daily clicks">${series
    .map((s) => `<div style="height:${Math.round((s.value / max) * 100)}%" data-t="${esc(s.label)}: ${s.value}"></div>`)
    .join('')}</div>`;
}

export function statusBadge(s) {
  const map = {
    active: '', approved: '', confirmed: '', marked_paid: '',
    awaiting: 'warn', pending: 'warn', owed: 'warn', draft: 'warn', paused: 'mute', ended: 'mute', refunded: 'mute',
    suspended: 'bad', disputed: 'bad', rejected: 'bad',
  };
  const label = { marked_paid: 'marked paid', awaiting: 'awaiting confirmation', draft: 'not open yet' }[s] || s;
  return `<span class="badge ${map[s] ?? 'mute'}">${esc(label)}</span>`;
}

export function turnstile(env) {
  return env.TURNSTILE_SITEKEY
    ? `<div class="cf-turnstile" data-sitekey="${esc(env.TURNSTILE_SITEKEY)}" style="margin-top:12px"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`
    : '';
}

// Creator-facing strings (English / Kiswahili). Swahili is a first draft for native review.
export const T = {
  en: {
    campaigns: 'My campaigns', performance: 'Performance', earnings: 'Owed by brands', profile: 'Profile',
    join: 'Join a campaign', joinCode: 'Campaign join code', joinBtn: 'Join', link: 'Your link', code: 'Your discount code',
    clicks: 'Clicks', intents: 'Intent taps', sales: 'Confirmed sales', owed: 'Brands owe you', paid: 'Marked paid',
    pendingApproval: 'Waiting for brand approval', brief: 'Brief', disclosure: 'Disclosure rule',
    perPlatform: 'Links per platform', noCampaigns: 'You have not joined any campaigns yet. Browse the campaigns open to all creators, or enter a join code from a brand.',
    statements: 'Statements', dispute: 'Dispute', disputeNote: 'What is wrong with this statement?',
    payNote: 'Brands owe you this money and pay you directly (M-Pesa or bank). MindAffiliate only tracks clicks and sales. It never holds money, sends it or pays for a brand. If a payment is late, tell the brand with Dispute on the statement.',
    byPlatform: 'By platform', commission: 'Commission', leaderboard: 'Leaderboard', you: 'you',
    open: 'Find campaigns', request: 'Request to join', starts: 'Starts', ends: 'Ends',
    ofSale: 'of each confirmed sale', perSale: 'per confirmed sale',
    openIntro: 'Brands listed these campaigns for any creator. When you ask to join, the brand sees your name, contact and profile, then decides.',
    noOpen: 'No campaigns are open to all creators right now. If a brand gave you a join code, enter it under My campaigns.',
    declined: 'The brand did not accept your request.', inCampaign: 'You are already in this campaign. See My campaigns.',
    awaiting: 'Awaiting confirmation', unlocked: 'Confirmed, not yet on a statement', onStatements: 'on statements',
    salesReview: 'Sales waiting, rejected or refunded',
    salesNote: 'Brands check WhatsApp, M-Pesa and uploaded sales before you earn on them. If a brand does not answer in time, the sale is confirmed automatically. The brand has the final say on each sale.',
    byCode: 'Your code was used', byClick: 'Your link was tapped', wasAuto: 'Confirmed automatically: the brand did not answer in time.', partReturned: (back, all) => `The buyer returned ${back} of ${all}`,
    answerBy: 'It should answer by', questionBy: 'You can question this once, until', allSales: 'Every sale matched to you',
    allSalesNote: 'The last 100, with what matched each one: your code, or a tap on your link (Kenyan time).', noSales: 'No sales yet.',
    turnedDown: 'Sales turned down that you can still question', seeWhy: 'See why', rules: 'How sales are credited', record: 'Brand’s record',
    codesOnly: 'This brand sells on WhatsApp, by phone or in a shop, so buyers must give your code.',
    brandPaused: 'Mindful Marketing has paused this brand. Clicks on your link do not count for now, so hold your posts. Sales you already brought can still be confirmed.',
    noReview: 'No sales are waiting, rejected or refunded.', autoBy: 'Confirmed automatically after', reason: 'Reason',
    whyWrong: 'Why is this decision wrong?', disputed: 'You questioned this. Waiting for the brand.', brandReply: 'The brand checked again and kept its decision. This is final',
  },
  sw: {
    campaigns: 'Kampeni zangu', performance: 'Matokeo', earnings: 'Unachodai chapa', profile: 'Wasifu',
    join: 'Jiunge na kampeni', joinCode: 'Nambari ya kujiunga', joinBtn: 'Jiunge', link: 'Kiungo chako', code: 'Nambari yako ya punguzo',
    clicks: 'Mibofyo', intents: 'Nia (mibofyo ya WhatsApp n.k.)', sales: 'Mauzo yaliyothibitishwa', owed: 'Unazidai chapa', paid: 'Imelipwa',
    pendingApproval: 'Inasubiri idhini ya chapa', brief: 'Maelezo', disclosure: 'Sheria ya kutangaza',
    perPlatform: 'Viungo kwa kila jukwaa', noCampaigns: 'Bado hujajiunga na kampeni yoyote. Tazama kampeni zilizo wazi kwa wabunifu wote, au weka nambari ya kujiunga kutoka kwa chapa.',
    statements: 'Taarifa za malipo', dispute: 'Pinga', disputeNote: 'Kuna tatizo gani na taarifa hii?',
    payNote: 'Chapa ndizo zinazodaiwa pesa hizi, na hukulipa moja kwa moja (M-Pesa au benki). MindAffiliate hufuatilia mibofyo na mauzo tu. Haishiki pesa, haitumi pesa wala hailipi kwa niaba ya chapa. Malipo yakichelewa, tumia Pinga kwenye taarifa kuijulisha chapa.',
    byPlatform: 'Kwa jukwaa', commission: 'Kamisheni', leaderboard: 'Orodha ya washindi', you: 'wewe',
    open: 'Tafuta kampeni', request: 'Omba kujiunga', starts: 'Inaanza', ends: 'Inaisha',
    ofSale: 'ya kila mauzo yaliyothibitishwa', perSale: 'kwa kila mauzo yaliyothibitishwa',
    openIntro: 'Chapa zimeweka kampeni hizi wazi kwa mbunifu yeyote. Ukiomba kujiunga, chapa itaona jina, mawasiliano na wasifu wako, kisha itaamua.',
    noOpen: 'Hakuna kampeni zilizo wazi kwa wabunifu wote kwa sasa. Ikiwa chapa ilikupa nambari ya kujiunga, iweke kwenye Kampeni zangu.',
    declined: 'Chapa haikukubali ombi lako.', inCampaign: 'Tayari uko kwenye kampeni hii. Tazama Kampeni zangu.',
    awaiting: 'Yanasubiri uthibitisho', unlocked: 'Imethibitishwa, bado haiko kwenye taarifa', onStatements: 'kwenye taarifa',
    salesReview: 'Mauzo yanayosubiri, yaliyokataliwa au yaliyorudishwa',
    saleStatus: { awaiting: 'yanasubiri', confirmed: 'yamethibitishwa', rejected: 'yamekataliwa', refunded: 'yamerudishwa' },
    salesNote: 'Chapa hukagua mauzo ya WhatsApp, M-Pesa na yaliyopakiwa kabla ya kupata kamisheni. Chapa isipojibu kwa wakati, mauzo huthibitishwa yenyewe. Chapa ndiyo yenye uamuzi wa mwisho kwa kila mauzo.',
    byCode: 'Nambari yako ilitumika', byClick: 'Kiungo chako kilibofywa', wasAuto: 'Yalithibitishwa yenyewe: chapa haikujibu kwa wakati.', partReturned: (back, all) => `Mteja alirudisha ${back} kati ya ${all}`,
    answerBy: 'Inapaswa kujibu kufikia', questionBy: 'Unaweza kupinga uamuzi huu mara moja, hadi', allSales: 'Mauzo yote yaliyohusishwa nawe',
    allSalesNote: 'Mauzo 100 ya mwisho, pamoja na kilichoyahusisha nawe: nambari yako au mbofyo wa kiungo chako (saa za Kenya).', noSales: 'Bado hakuna mauzo.',
    turnedDown: 'Mauzo yaliyokataliwa ambayo bado unaweza kupinga', seeWhy: 'Tazama sababu', rules: 'Jinsi mauzo yanavyohesabiwa', record: 'Rekodi ya chapa',
    codesOnly: 'Chapa hii huuza kwa WhatsApp, simu au dukani, kwa hivyo ni lazima wanunuzi watoe nambari yako.',
    brandPaused: 'Mindful Marketing imesimamisha chapa hii kwa muda. Mibofyo ya kiungo chako haihesabiwi kwa sasa, kwa hivyo subiri kabla ya kuchapisha. Mauzo uliyokwisha kuleta bado yanaweza kuthibitishwa.',
    noReview: 'Hakuna mauzo yanayosubiri, yaliyokataliwa au yaliyorudishwa.', autoBy: 'Yatathibitishwa yenyewe baada ya', reason: 'Sababu',
    whyWrong: 'Kwa nini kukataliwa huku si sahihi?', disputed: 'Umepinga uamuzi huu. Subiri jibu la chapa.', brandReply: 'Chapa imekagua tena na haikubadilisha uamuzi. Huu ni uamuzi wa mwisho',
  },
};
