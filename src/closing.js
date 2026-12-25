// Account deletion, asked for by the creator. The account stays open for DELETE_DAYS so sales, disputes and payments can
// be settled, and the creator can cancel until it is deleted. The daily run deletes it on the date shown, or, if
// something is still open that day, on the first run after everything is settled. Optional profile details go on the date
// shown either way, and from then on the creator can choose not to wait.
import { now, esc, kes, num, kenyaDate, redirect, form, str, audit, verifyPassword } from './lib.js';
import { table } from './views.js';
import { sendEmail } from './mail.js';
import { legalVisible } from './legal.js';
import { CUT, CUT_AT } from './rules.js';

export const DELETE_DAYS = 30;
const CHECK_DAYS = 14; // to dispute a rejected or refunded sale, or to notice that a statement marked paid was not
const STAFF_DAYS = 90; // after the request: staff look at accounts still waiting
const PER_RUN = 20; // one email each: keeps the daily run inside the Worker's limits
const DAY = 86400e3, NAIROBI = 3 * 3600e3;

// Midnight in Nairobi, so the daily run deletes the account on the date the creator was shown.
const deletionDate = (t) => Math.floor((t + NAIROBI) / DAY) * DAY - NAIROBI + DELETE_DAYS * DAY;

// Everything that keeps an account from being deleted, one row each. The only definition of "still open".
const openItems = (t) => `
  SELECT a.creator_id, o.workspace_id, a.commission AS amount,
      CASE WHEN o.status='awaiting' THEN 'awaiting' WHEN ${CUT()} AND o.dispute_note IS NOT NULL AND o.dispute_reply IS NULL THEN 'disputed'
        WHEN o.status='confirmed' AND a.statement_id IS NULL THEN 'unlocked' ELSE 'rejected' END AS kind
    FROM attributions a JOIN orders o ON o.id=a.order_id
   WHERE o.status='awaiting' OR (o.status='confirmed' AND a.statement_id IS NULL AND a.commission > 0)
      OR (${CUT()} AND o.dispute_reply IS NULL AND (o.dispute_note IS NOT NULL OR ${CUT_AT()} > ${t - CHECK_DAYS * DAY}))
  UNION ALL
  SELECT s.creator_id, s.workspace_id, s.amount, CASE s.status WHEN 'marked_paid' THEN 'paid' WHEN 'disputed' THEN 'statement' ELSE 'owed' END
    FROM statements s
   WHERE s.status='disputed' OR (s.status='owed' AND s.amount > 0) OR (s.status='marked_paid' AND s.paid_at > ${t - CHECK_DAYS * DAY})`;

const S = {
  en: {
    title: 'Delete your account', link: 'Delete my account', date: (d) => `Your account will be deleted on <b>${d}</b>, ${DELETE_DAYS} days from today.`,
    why: 'The wait gives you and the brands time to confirm sales, settle disputes and pay what you are owed. You can cancel until the account is deleted.',
    now: 'From today', nowList: ['Your links still open the brand’s page, but clicks and sales no longer count.', 'Sales dated up to today can still earn. Later sales do not.', 'You cannot join new campaigns.', 'You can still sign in to see your earnings and dispute sales.'],
    then: 'When the account is deleted', thenList: ['Your name, phone, email, password and profile are erased. This cannot be undone.', 'Your links stop working.', 'Records of sales, commission and statements are kept without your name or contacts for up to 7 years, for accounts and disputes. Click and activity records are also kept for a time. Past sales still show your old discount code, which can include your first name.'],
    open: 'Still open', openNote: 'If any of these are still open on the deletion date, we wait until they are settled, then delete the account.', none: 'Nothing is open right now.',
    noWait: 'Do not want to wait? Email', noWaitEnd: 'from the address on your account, or message us on WhatsApp from your number. You can also complain to the <a href="https://www.odpc.go.ke" rel="noopener">Office of the Data Protection Commissioner</a>.',
    early: 'Delete now without waiting', earlyNote: 'We erase your phone and email at once. The brand still owes what it owes you, but it will have no number to pay you on, and you can no longer dispute a sale here.', erased: 'Your county, niche and social handles are already erased.',
    password: 'Your password, to confirm', submit: 'Delete my account', wrong: 'That password is not right.', keep: 'Keep my account',
    cancel: 'Cancel deletion', cancelled: 'Deletion cancelled. Your links count again from now.', asked: 'We will delete your account. You can cancel until then.',
    banner: (d) => `Your account will be deleted on ${d}.`, waiting: 'Your account is waiting to be deleted. Some sales or payments are still open.', details: 'See details or cancel',
    noJoin: 'You asked to delete your account. Cancel that first to join a campaign.',
    kinds: { awaiting: 'Sales waiting for the brand to confirm', rejected: `Rejected or refunded sales you can still dispute (${CHECK_DAYS} days)`, disputed: 'Disputed sales waiting for the brand’s answer', unlocked: 'Confirmed commission not yet on a statement', owed: 'Statements not yet paid', statement: 'Disputed statements', paid: `Statements marked paid in the last ${CHECK_DAYS} days. Check the money arrived` },
    brand: 'Brand', item: 'What is open', amount: 'Commission',
    mailSubject: (d) => `Your MindAffiliate account will be deleted on ${d}`,
    mail: (d) => [`You asked us to delete your MindAffiliate account. We will delete it on ${d}.`, 'If a sale, dispute or payment is still open that day, we wait until it is settled.', 'We erase your name, phone, email, password and profile. We keep records of sales, commission and statements without your name or contacts for up to 7 years, for accounts and disputes.', 'To keep your account, sign in and choose Cancel deletion. If you did not ask for this, sign in, cancel it, then set a new password with “Forgot password?” on the sign-in page.'],
    mailButton: 'See details or cancel', doneSubject: 'Your MindAffiliate account is deleted',
    done: ['Your MindAffiliate account is deleted. Your name, phone, email, password and profile are erased.', 'Records of past sales and statements are kept without your name or contacts, for accounts and disputes.', 'Thank you for being a creator with us.'],
  },
  // First draft for native review, like the other Swahili text.
  sw: {
    title: 'Futa akaunti yako', link: 'Futa akaunti yangu', date: (d) => `Akaunti yako itafutwa tarehe <b>${d}</b>, siku ${DELETE_DAYS} kuanzia leo.`,
    why: 'Muda huu unakupa wewe na chapa nafasi ya kuthibitisha mauzo, kumaliza mapingamizi na kulipa unachodai. Unaweza kughairi hadi akaunti ifutwe.',
    now: 'Kuanzia leo', nowList: ['Viungo vyako bado vitafungua ukurasa wa chapa, lakini mibofyo na mauzo hayatahesabiwa.', 'Mauzo ya hadi leo bado yanaweza kukupa kamisheni. Mauzo ya baadaye hayatakupa.', 'Huwezi kujiunga na kampeni mpya.', 'Bado unaweza kuingia ili kuona mapato yako na kupinga mauzo yaliyokataliwa.'],
    then: 'Akaunti ikifutwa', thenList: ['Jina, simu, barua pepe, nenosiri na wasifu wako vitafutwa. Haviwezi kurejeshwa.', 'Viungo vyako vitaacha kufanya kazi.', 'Rekodi za mauzo, kamisheni na taarifa za malipo zitahifadhiwa bila jina wala mawasiliano yako kwa hadi miaka 7, kwa ajili ya hesabu na mapingamizi. Rekodi za mibofyo na shughuli pia zitahifadhiwa kwa muda. Mauzo ya awali bado yataonyesha nambari yako ya punguzo, ambayo inaweza kuwa na jina lako la kwanza.'],
    open: 'Bado haijakamilika', openNote: 'Ikiwa lolote kati ya haya bado halijakamilika tarehe ya kufuta, tutasubiri likamilike, kisha tufute akaunti.', none: 'Hakuna lililobaki kwa sasa.',
    noWait: 'Hutaki kusubiri? Tuma barua pepe kwa', noWaitEnd: 'kutoka kwa anwani iliyo kwenye akaunti yako, au tutumie WhatsApp kutoka kwa nambari yako. Unaweza pia kulalamika kwa <a href="https://www.odpc.go.ke" rel="noopener">Ofisi ya Kamishna wa Ulinzi wa Data</a>.',
    early: 'Futa sasa bila kusubiri', earlyNote: 'Tutafuta simu na barua pepe yako mara moja. Chapa bado itadaiwa kiasi inachokudai, lakini haitakuwa na nambari ya kukulipa, na hutaweza tena kupinga mauzo hapa.', erased: 'Kaunti, niche na akaunti zako za mitandao tayari zimefutwa.',
    password: 'Nenosiri lako, ili kuthibitisha', submit: 'Futa akaunti yangu', wrong: 'Nenosiri hilo si sahihi.', keep: 'Baki na akaunti yangu',
    cancel: 'Ghairi kufuta', cancelled: 'Umeghairi kufuta akaunti. Viungo vyako vinahesabiwa tena kuanzia sasa.', asked: 'Tutafuta akaunti yako. Unaweza kughairi hadi wakati huo.',
    banner: (d) => `Akaunti yako itafutwa tarehe ${d}.`, waiting: 'Akaunti yako inasubiri kufutwa. Baadhi ya mauzo au malipo bado hayajakamilika.', details: 'Tazama maelezo au ghairi',
    noJoin: 'Umeomba akaunti yako ifutwe. Ghairi ombi hilo kwanza ili ujiunge na kampeni.',
    kinds: { awaiting: 'Mauzo yanayosubiri chapa ithibitishe', rejected: `Mauzo yaliyokataliwa au kurejeshwa ambayo bado unaweza kupinga (siku ${CHECK_DAYS})`, disputed: 'Mauzo uliyopinga yanayosubiri jibu la chapa', unlocked: 'Kamisheni iliyothibitishwa ambayo bado haiko kwenye taarifa', owed: 'Taarifa ambazo bado hazijalipwa', statement: 'Taarifa ulizopinga', paid: `Taarifa zilizowekwa kuwa zimelipwa katika siku ${CHECK_DAYS} zilizopita. Hakikisha umepokea pesa` },
    brand: 'Chapa', item: 'Kilichobaki', amount: 'Kamisheni',
    mailSubject: (d) => `Akaunti yako ya MindAffiliate itafutwa tarehe ${d}`,
    mail: (d) => [`Umetuomba tufute akaunti yako ya MindAffiliate. Tutaifuta tarehe ${d}.`, 'Ikiwa kuna mauzo, pingamizi au malipo ambayo hayajakamilika siku hiyo, tutasubiri yakamilike.', 'Tutafuta jina, simu, barua pepe, nenosiri na wasifu wako. Tutahifadhi rekodi za mauzo, kamisheni na taarifa bila jina wala mawasiliano yako kwa hadi miaka 7, kwa ajili ya hesabu na mapingamizi.', 'Ili kubaki na akaunti yako, ingia kisha uchague Ghairi kufuta. Ikiwa si wewe uliyeomba, ingia, ghairi, kisha uweke nenosiri jipya kupitia “Forgot password?” kwenye ukurasa wa kuingia.'],
    mailButton: 'Tazama maelezo au ghairi', doneSubject: 'Akaunti yako ya MindAffiliate imefutwa',
    done: ['Akaunti yako ya MindAffiliate imefutwa. Jina, simu, barua pepe, nenosiri na wasifu wako vimefutwa.', 'Rekodi za mauzo na taarifa za awali zimehifadhiwa bila jina wala mawasiliano yako, kwa ajili ya hesabu na mapingamizi.', 'Asante kwa kuwa mbunifu pamoja nasi.'],
  },
};
const text = (u) => S[u.lang === 'sw' ? 'sw' : 'en'];

function email(lines, link, button) {
  const foot = 'MindAffiliate by Mindful Marketing, Nairobi';
  return {
    text: `${lines.join('\n\n')}${link ? `\n\n${button}:\n${link}` : ''}\n\n${foot}`,
    html: `<div style="font:16px/1.5 sans-serif;color:#1d2421;max-width:480px">${lines.map((l) => `<p>${esc(l)}</p>`).join('')}
${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#0f6b4f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(button)}</a></p>` : ''}
<p style="color:#5d6863;font-size:13px">${foot}</p></div>`,
  };
}

async function mail(env, user, subject, content) {
  if (!user.email) return;
  const failure = await sendEmail(env, { to: user.email, subject, ...content });
  if (failure) await audit(env, { id: user.id }, 'account.email_failed', { detail: failure });
}

// ---------------- Creator side ----------------
export const deleteLink = (user) => `<p class="hint"><a href="/creator/delete">${text(user).link}</a></p>`;
export const joinRefusal = (user) => (user.delete_at ? text(user).noJoin : null);

// Shown on every creator page while the account is waiting to be deleted.
export function deleteBanner(user, active) {
  if (!user.delete_at || active === '/creator/delete') return '';
  const s = text(user);
  return `<div class="flash warn">${user.delete_at > now() ? s.banner(kenyaDate(user.delete_at)) : s.waiting} <a href="/creator/delete">${s.details}</a></div>`;
}

export async function deletePage(env, user, err) {
  const s = text(user), t = now();
  const rows = (await env.DB.prepare(
    `SELECT w.name AS brand, i.kind, COUNT(*) n, SUM(i.amount) amount FROM (${openItems(t)}) i JOIN workspaces w ON w.id=i.workspace_id
      WHERE i.creator_id=? GROUP BY i.workspace_id, i.kind ORDER BY w.name`
  ).bind(user.id).all()).results;
  const list = (items) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
  const open = `<div class="card"><h3>${s.open}</h3>${rows.length ? `<p class="hint">${s.openNote}</p>` : ''}${table([
    { label: s.brand, get: (r) => r.brand }, { label: s.item, get: (r) => `${s.kinds[r.kind]} (${num(r.n)})` }, { label: s.amount, n: 1, get: (r) => kes(r.amount) },
  ], rows, s.none)}</div>`;
  const noWait = `<p class="hint">${s.noWait} <a href="mailto:info@mindfulmarketing.co.ke">info@mindfulmarketing.co.ke</a> ${s.noWaitEnd}</p>`;
  const after = `<h3>${s.then}</h3>${list(s.thenList)}`;
  const wrong = err ? `<div class="flash err">${s.wrong}</div>` : '';
  const password = `<label for="f-password">${s.password}</label><input id="f-password" name="password" type="password" required maxlength="200" autocomplete="current-password">`;
  if (user.delete_at) {
    const waiting = user.delete_at <= t;
    return { title: s.title, body: `<h1>${s.title}</h1>${wrong}<div class="card"><p><b>${waiting ? s.waiting : s.banner(kenyaDate(user.delete_at))}</b>${waiting ? ` ${s.erased}` : ''}</p>
      <form method="post" action="/creator/delete/cancel"><button style="margin-top:0">${s.cancel}</button></form></div>${open}
      ${waiting ? `<div class="card" style="max-width:420px"><h3>${s.early}</h3><p>${s.earlyNote}</p><form method="post" action="/creator/delete/now">${password}<button class="danger">${s.early}</button></form></div>` : ''}
      <div class="card">${after}${noWait}</div>` };
  }
  return { title: s.title, body: `<h1>${s.title}</h1>${wrong}
    <div class="card"><p>${s.date(kenyaDate(deletionDate(t)))}</p><p>${s.why}</p><h3>${s.now}</h3>${list(s.nowList)}${after}</div>${open}
    <div class="card" style="max-width:420px"><form method="post" action="/creator/delete">${password}
      <button class="danger">${s.submit}</button> <a class="btn ghost" href="/creator/profile">${s.keep}</a></form>${noWait}</div>` };
}

const passwordOk = async (req, user) => verifyPassword(str(await form(req), 'password', 200), user.password_hash);

// Both return null when the password is wrong, so the caller can show the page again.
export async function requestDeletion(req, env, user, ctx, origin) {
  if (!(await passwordOk(req, user))) return null;
  const s = text(user), t = now(), due = deletionDate(t);
  const r = await env.DB.prepare('UPDATE users SET delete_requested_at=?, delete_at=? WHERE id=? AND delete_at IS NULL').bind(t, due, user.id).run();
  if (r.meta.changes) {
    await audit(env, user, 'account.delete_requested', { date: kenyaDate(due) });
    ctx.waitUntil(mail(env, user, s.mailSubject(kenyaDate(due)), email(s.mail(kenyaDate(due)), `${origin}/creator/delete`, s.mailButton)));
  }
  return redirect('/creator/delete?ok=' + encodeURIComponent(s.asked));
}

// Once the date has passed, the creator may give up waiting for what is still open.
export async function deleteNow(req, env, user) {
  if (!(await passwordOk(req, user))) return null;
  return await deleteAccounts(env, now(), user.id) ? redirect('/creator/login?deleted=1') : redirect('/creator/delete');
}

export async function cancelDeletion(env, user) {
  const r = await env.DB.prepare('UPDATE users SET delete_requested_at=NULL, delete_at=NULL WHERE id=? AND delete_at IS NOT NULL AND deleted_at IS NULL').bind(user.id).run();
  if (r.meta.changes) await audit(env, user, 'account.delete_cancelled', null);
  return redirect('/creator/profile' + (r.meta.changes ? '?ok=' + encodeURIComponent(text(user).cancelled) : ''));
}

// ---------------- Brand and staff side ----------------
// `u` needs delete_at and deleted_at.
export function closingBadge(u) {
  if (!u.delete_at || u.deleted_at) return '';
  return ` <span class="badge warn">${u.delete_at > now() ? `leaving ${kenyaDate(u.delete_at)}` : 'leaving once settled'}</span>`;
}

// Accounts still waiting long after the request, for staff to look into.
export const overdueDeletions = async (env) => (await env.DB.prepare(
  "SELECT COUNT(*) n FROM users WHERE type='creator' AND deleted_at IS NULL AND delete_at <= ?1 AND delete_requested_at <= ?1 - ?2"
).bind(now(), STAFF_DAYS * DAY).first()).n;

export const staffClosingNote = (n) => (n ? `<div class="flash warn" style="margin-top:16px">${num(n)} creator account(s) asked to be deleted over ${STAFF_DAYS} days ago and are still waiting on a brand. <a href="/admin/creators">Creators</a></div>` : '');

const TODO = {
  awaiting: 'to confirm or reject', rejected: 'rejected or refunded, may still be disputed', disputed: 'disputed, needs your answer',
  unlocked: 'confirmed, needs a statement', owed: 'statement to pay', statement: 'disputed statement', paid: 'marked paid, creator is checking',
};

export async function closingCreators(env, workspaceId) {
  const rows = (await env.DB.prepare(
    `SELECT u.name, u.phone, u.email, u.delete_at, u.deleted_at, i.kind, COUNT(*) n, SUM(i.amount) amount FROM (${openItems(now())}) i JOIN users u ON u.id=i.creator_id
      WHERE i.workspace_id=? AND u.delete_at IS NOT NULL GROUP BY u.id, i.kind ORDER BY u.delete_at, u.name`
  ).bind(workspaceId).all()).results;
  if (!rows.length) return '';
  return `<div class="card"><h3>Creators deleting their accounts</h3><p class="hint">Settle these before the creator leaves. Their account, with the phone number you pay to, is deleted on the date shown, or once everything here is settled if that is later.</p>${table([
    { label: 'Creator', get: (r) => `${esc(r.name)}${closingBadge(r)}<div class="hint">${esc(r.phone || r.email || '')}</div>`, raw: true },
    { label: 'Still open', get: (r) => `${num(r.n)} ${TODO[r.kind]}` }, { label: 'Commission', n: 1, get: (r) => kes(r.amount) },
  ], rows)}</div>`;
}

// ---------------- Daily run ----------------
// Same steps as the staff procedure, https://claude.ai/artifact/8PCTsVxotaXq6nvYvXkawG: change both together.
// Any new table that holds a creator's personal details needs a line here.
// With `only`, deletes that one account even if something is open. Returns how many were deleted.
export async function deleteAccounts(env, t = now(), only = null) {
  const gone = 'IN (SELECT id FROM users WHERE deleted_at=?1)';
  // One transaction. The first step picks the accounts and rechecks that nothing is open, so a late sale, dispute or
  // cancellation keeps the account whole.
  const [picked] = await env.DB.batch([
    env.DB.prepare(`UPDATE users SET deleted_at=?1 WHERE id IN (SELECT id FROM users WHERE type='creator' AND delete_at <= ?1 AND deleted_at IS NULL
      AND (id = ?2 OR (?2 IS NULL AND id NOT IN (SELECT creator_id FROM (${openItems(t)})))) ORDER BY delete_at LIMIT ${PER_RUN}) RETURNING id, email, lang`).bind(t, only),
    env.DB.prepare(`DELETE FROM sessions WHERE user_id ${gone}`).bind(t),
    env.DB.prepare(`DELETE FROM password_resets WHERE user_id ${gone}`).bind(t),
    // Skipped while production hides the draft terms: nobody has accepted them, and the table may not exist yet.
    ...(legalVisible(env) ? [env.DB.prepare(`DELETE FROM legal_acceptances WHERE user_id ${gone}`).bind(t)] : []),
    env.DB.prepare('DELETE FROM creators WHERE user_id IN (SELECT id FROM users WHERE delete_at <= ?1)').bind(t), // waiting accounts too
    env.DB.prepare(`UPDATE memberships SET status='paused', paused_at=NULL, code='DEL-' || id, slug='del' || id WHERE creator_id ${gone}`).bind(t),
    env.DB.prepare("INSERT INTO audit_log (id,user_id,action,ts) SELECT lower(hex(randomblob(8))), id, 'account.erased', ?1 FROM users WHERE deleted_at=?1").bind(t),
    env.DB.prepare("UPDATE users SET name='Deleted account', email=NULL, phone=NULL, password_hash='deleted' WHERE deleted_at=?1").bind(t),
  ]);
  for (const u of picked.results) await mail(env, u, text(u).doneSubject, email(text(u).done));
  return picked.results.length;
}
