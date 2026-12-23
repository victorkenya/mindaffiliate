// Privacy Policy (/privacy) and Terms of Service (/terms), and the sign-up acceptance record.
// Source text: https://claude.ai/artifact/V5MGdEGTfY1aihWQTgM6CX
//
// Anything still undecided is a gap(). While one gap remains the texts are a draft: staging shows them with the
// gaps highlighted, and production hides the pages, the footer links and the sign-up box. To publish, replace
// every gap() with the real text, set EFFECTIVE and VERSION, and check the wording with counsel.
import { esc, rid, now, html } from './lib.js';
import { layout, setFooterLegal } from './views.js';

const gap = (what) => `<mark class="gap">[${esc(what)}]</mark>`;

const VERSION = '1.0';
const EFFECTIVE = gap('effective date');
const COMPANY = gap('exact registered company name');
const COMPANY_NO = gap('company registration number');
const ADDRESS = gap('physical or postal address');
const ODPC_NO = gap('ODPC registration number, or exemption');

const CONTACT = '<a href="mailto:info@mindfulmarketing.co.ke">info@mindfulmarketing.co.ke</a>';
const PHONE = '+254 720 430 434';

const list = (items, tag = 'ul') => `<${tag}>${items.map((i) => `<li>${i}</li>`).join('')}</${tag}>`;
const grid = (head, rows) => `<div class="tw"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

const PRIVACY = `
<h2>1. Who we are</h2>
<p>MindAffiliate is run by ${COMPANY}, ${COMPANY_NO}, ${ADDRESS}, Nairobi, Kenya (“we”). Contact us about your data at ${CONTACT} or ${PHONE}. Our ODPC registration number is ${ODPC_NO}.</p>
<p>We decide how account data is used, so we are the data controller for it. When we record clicks and sales for a brand’s campaign, we act for that brand as its data processor. The brand is responsible for its own shop and customers.</p>

<h2>2. What we collect</h2>
${grid(['Who', 'What', 'Is it required?'], [
    ['Brand and agency users', 'Name, work email, password (stored only as a hash), role, workspace name', 'Yes, to open an account'],
    ['Creators', 'Name, a phone number or email, password (stored only as a hash), language', 'Yes, to open an account'],
    ['Creators', 'County, niche, social media handles', 'No'],
    ['People who tap a creator’s link', 'Time, platform, device type, country, a click ID, and two scrambled (salted and hashed) codes: one made from the IP address, and one from the IP address together with the browser details the device sends. We do not store the IP address or the full browser details themselves', 'Collected automatically when a live link is used'],
    ['Shoppers on a brand’s site', 'The click ID, and whether WhatsApp, call, cart or enquiry buttons were tapped after that click', 'Collected if the brand uses our site code'],
    ['Sales sent to us by brands', 'Order or M-Pesa reference, amount, date, discount code, click ID, status. ' + gap('Only once the sale confirmation step is live: For a creator’s sale, also whether it was confirmed or rejected, who decided and when, the reason, and any dispute and answer'), 'The brand decides to send it. Brands must not send us shoppers’ names, phone numbers or card details'],
    ['All account users', 'Records of important actions, such as approvals and statement changes', 'Yes, for security and dispute handling'],
  ])}
<p>We do not ask for ID numbers, bank details or M-Pesa PINs. We never hold or move money.</p>

<h2>3. Why we use it, and our legal basis</h2>
${grid(['Purpose', 'Legal basis (Data Protection Act, section 30)'], [
    ['Run accounts, campaigns, links, codes and statements', 'Performing our contract with you'],
    ['Match sales to creators and calculate commission', 'Contract with creators and brands; our and the brand’s legitimate interest in accurate tracking'],
    ['Spot bots, repeat clicks and fraud, using the IP address and browser details', 'Legitimate interest in fair results'],
    ['Keep records and answer lawful requests', 'Legal obligation'],
    ['Send you marketing', 'Only with your separate consent, which you can withdraw at any time'],
  ])}
<p>Commission is calculated by fixed rules: discount code first, then click. You can ask a person to review any result (see the <a href="/terms">Terms</a>, section 7).</p>

<h2>4. Who sees it</h2>
${list([
    '<b>Brands</b> see the name, phone or email, county, niche, handles and results of creators who ask to join their campaigns.',
    '<b>Creators</b> see their own results and statements. If a brand turns on the leaderboard, other creators in that campaign see your first name and number of sales.',
    '<b>Our staff</b> see what they need to approve brands, prevent fraud and give support.',
    '<b>Cloudflare</b> hosts the service and runs the check that you are not a bot.',
    '<b>Resend</b> sends our emails: password resets, and notices to a brand when a creator asks to join or is approved for its campaign. It receives the email address each one goes to and its contents, including the creator’s name in those notices.',
    '<b>Authorities</b>, where the law requires it.',
  ])}
<p>We do not sell personal data.</p>

<h2>5. Storage outside Kenya</h2>
<p>Cloudflare and Resend may process data on servers outside Kenya. We rely on ${gap('the transfer being necessary for our contract with you, and safeguards in our agreements with them, under section 48 of the Act: counsel to confirm')}.</p>

<h2>6. Cookies and site storage</h2>
${list([
    '<b>ma_sess</b> keeps you signed in for up to 14 days. It is needed for the service.',
    '<b>ma_click</b> and <b>ma_code</b> are saved on a brand’s own site after you tap a creator’s link. They last for that campaign’s tracking period, from 1 to 90 days, and tell the brand which creator to credit. The brand must explain this in its own privacy notice.',
    'Cloudflare’s bot check may use its own technical storage.',
  ])}

<h2>7. How long we keep it</h2>
${grid(['Data', 'Kept for'], [
    ['Account and profile', 'While the account is open, then 90 days'],
    ['Clicks and button taps', '13 months, then deleted or made anonymous'],
    ['Orders, commissions, statements', '7 years after the statement, for accounting and disputes'],
    ['Audit log', '24 months'],
    ['Sign-in sessions', 'Up to 14 days'],
  ])}

<h2>8. How we protect it</h2>
<p>Connections are encrypted. Passwords are hashed, and so are the IP addresses and browser details behind clicks. Each brand sees only its own workspace, and access depends on role. Sales sent automatically must carry a valid signature. Important actions are logged. If a breach creates a real risk of harm, we will tell the Data Commissioner within 72 hours of becoming aware of it, and tell affected people as soon as reasonably possible.</p>

<h2>9. Your rights</h2>
<p>You can ask to know how your data is used, see it, correct it, object to its use, have false or misleading data deleted, or receive a copy to move elsewhere. You can also ask for erasure where the law allows. It is free to object. Email ${CONTACT}; we may need to confirm it is you.</p>
${grid(['Request', 'We respond within'], [
    ['Access', '7 days'],
    ['Correction, objection, restriction, erasure', '14 days'],
    ['Copy to move elsewhere', '30 days'],
  ])}
<p>If your request is about data we hold for a brand, we will pass it to that brand and help it answer. If you are not satisfied, you can complain to the <a href="https://www.odpc.go.ke" rel="noopener">Office of the Data Protection Commissioner</a>.</p>

<h2>10. If you do not give us data</h2>
<p>Without the required details we cannot open an account. Leaving optional fields empty does not affect your commission.</p>

<h2>11. Children</h2>
<p>MindAffiliate is for people aged 18 and over. We close accounts we learn belong to a child and delete the data.</p>

<h2>12. Changes</h2>
<p>We will post changes here with a new version and date. We will tell account holders before a change that affects them materially.</p>`;

const TERMS = `
<h2>1. The agreement</h2>
<p>These Terms are between you and ${COMPANY} (“we”). You accept them when you create an account. If you sign up for a company, you confirm you may act for it. You must be 18 or over.</p>

<h2>2. What MindAffiliate does</h2>
<p>We give brands and agencies tools to run creator campaigns. We give creators a link, a QR code and a discount code for each campaign. We record clicks and the sales brands report, and calculate the commission due. We are not a party to the deal between a brand and a creator. We do not promise sales, clicks or income.</p>

<h2>3. Payouts: we never hold money</h2>
${list([
    'Brands pay creators directly, for example by M-Pesa or bank transfer.',
    'We do not collect, hold, guarantee or send commission. Our statements are records, not payments.',
    'The brand owes the commission. “Marked paid” means the brand says it has paid; it is not proof from us.',
    `Brands must pay a statement within ${gap('30 days, to confirm')} of creating it, unless it is disputed.`,
    'Brands and creators each handle their own taxes, including any withholding tax and invoices.',
  ])}

<h2>4. Brands and agencies</h2>
<p>You agree to:</p>
${list([
    'set clear commission rules, dates and a tracking period before creators join;',
    `report confirmed sales and refunds accurately and at least ${gap('monthly, to confirm')};`,
    'not change a campaign’s rules for sales already made;',
    'have the rights and permissions needed for your products, claims and landing pages;',
    'tell your site visitors about the tracking code, and get consent where the law requires it;',
    'use creators’ details only for your campaigns, and not send us shoppers’ names, phone numbers or card details;',
    'keep your webhook signing secret private and replace it if it leaks.',
  ])}
<p>We review new workspaces and may decline or suspend them.</p>

<h2>5. Creators</h2>
<p>You agree to:</p>
${list([
    'give correct details and keep one account;',
    'say clearly in every post that you earn a commission, for example with #ad, and follow the campaign brief;',
    'make only honest claims about products;',
    'follow the rules of the platforms you post on.',
  ])}
<p>Joining is free. You are independent, not an employee or agent of ours or of the brand.</p>

<h2>6. How sales are credited</h2>
${list([
    '<b>Discount code first.</b> If an order carries an approved creator’s code and is dated within the campaign, that creator is credited, even if another creator’s link was tapped.',
    '<b>Then the click.</b> If no code applies, the order goes to the creator whose click ID it carries. The click must fall within the campaign dates, and the order within the tracking period.',
    '<b>One credit per order.</b> An order reference counts once. Repeats are ignored.',
    gap('Only once the sale confirmation step is live: Confirmation. A sale matched to a creator earns commission only once it is confirmed. Orders a brand’s own system sends as already paid are confirmed at once. For all others, the brand confirms the sale, or rejects it with a reason. If it does neither within 14 days of the sale being recorded, the sale is confirmed automatically and can no longer be rejected. Only confirmed sales go on a statement.'),
    '<b>Refunds.</b> A refunded or charged-back order loses its commission. If the statement is already locked, the brand adjusts the next one.',
    '<b>Not counted:</b> bot traffic, and orders outside the campaign’s dates or tracking period. Repeat clicks within 30 minutes are recorded but left out of click totals.',
  ], 'ol')}

<h2>7. Attribution disputes</h2>
${list([
    'Raise it within 14 days of the statement date, using “Dispute” on your statement or by email. Give the order reference and why you disagree.',
    'The brand replies within 10 working days with its order records.',
    'If you still disagree, either side can ask us what the system recorded. We share the clicks, codes, orders and audit log entries for that sale in writing within 10 working days.',
    'We do not rule on disputes. The brand makes the final decision on whether a sale counts, and remains responsible for paying the commission it owes. Both sides keep their legal rights.',
    'Undisputed amounts must still be paid on time.',
    gap('Only once the sale confirmation step is live: Rejected sales. A creator can dispute a rejection once, in the portal, within 14 days of it (time limit to confirm). The brand then confirms the sale or answers within 10 working days (time limit to confirm). After that, either side can ask us for the records, as in step 3. The brand’s decision is final under step 4.'),
  ], 'ol')}

<h2>8. Traffic that is not allowed</h2>
<p>You must not:</p>
${list([
    'use bots, click farms, paid-to-click schemes or automatic page loads;',
    'place orders yourself, or through others, to earn commission;',
    'send spam by SMS, WhatsApp, email or comments;',
    'post codes on coupon sites, or bid on the brand’s name in search ads, unless the brand agrees in writing;',
    'pretend to be the brand, or use fake shops, giveaways or pages;',
    'hide where traffic comes from, or tamper with click IDs, codes or webhooks;',
    'promote through content that is illegal, hateful, sexual or aimed at children.',
  ])}
<p>We may pause links, leave out affected clicks, and suspend accounts while we check. We will tell you why, unless that would harm an investigation, and you can ask for a review.</p>

<h2>9. Fees</h2>
<p>Creators never pay. The pilot is free for brands. We will give brands at least ${gap('30 days’, to confirm')} notice before any fee applies.</p>

<h2>10. Your content and ours</h2>
<p>You keep your content and brand assets. You let us show them as needed to run your campaigns. MindAffiliate’s software and name belong to us.</p>

<h2>11. Data protection</h2>
<p>Our <a href="/privacy">Privacy Policy</a> explains how we use personal data. For click and sales data in a brand’s campaign, the brand is the controller and we are its processor. We act on the brand’s instructions, keep the data secure and confidential, help with people’s requests, tell the brand about breaches without delay, and delete or return the data when the service ends, unless the law requires us to keep it. ${gap('counsel to confirm whether a separate data processing agreement is needed')}</p>

<h2>12. Ending an account</h2>
<p>You can close your account at any time by emailing us. We can suspend or close an account that breaks these Terms, or end the service with ${gap('30 days’, to confirm')} notice. Commission already earned stays due from the brand. Records are kept as set out in the Privacy Policy.</p>

<h2>13. Our responsibility</h2>
<p>We work to keep the service accurate and available, but it may have errors or downtime. As far as the law allows, we are not liable for unpaid commission, lost sales or indirect loss. Our total liability is limited to ${gap('the fees you paid us in the last 12 months, or a KES amount, whichever is higher: counsel to settle')}. Nothing here limits liability that the law does not let us limit, including rights under consumer protection law.</p>

<h2>14. Changes, law and contact</h2>
<p>We will give at least 14 days’ notice of changes that affect you materially. Kenyan law applies. We will first try to settle disputes by discussion, then ${gap('mediation in Nairobi: counsel to settle')}, then the Kenyan courts.</p>
<p>Contact: ${CONTACT}, ${PHONE}.</p>`;

const GAPS = (EFFECTIVE + PRIVACY + TERMS).split('class="gap"').length - 1;
export const LEGAL_DRAFT = GAPS > 0;
// Stored with each acceptance, so sign-ups made against a draft can be told apart from real ones.
export const LEGAL_VERSION = VERSION + (LEGAL_DRAFT ? '-draft' : '');

export const legalVisible = (env) => !LEGAL_DRAFT || env.ENV_NAME !== 'production';

// The footer has no access to env, so index.js calls this on each request.
export function prepareLegal(env) {
  setFooterLegal(legalVisible(env));
}

function legalPage(user, title, text, description) {
  const banner = LEGAL_DRAFT
    ? '<div class="flash warn">Draft for review, not in force. Highlighted words in [square brackets] still need a fact or a decision.</div>'
    : '';
  const body = `${banner}<article class="card legal"><h1>${title}</h1>
  <p class="muted">Version ${VERSION}${LEGAL_DRAFT ? ' (draft)' : ''}. Effective ${EFFECTIVE}.</p>${text}</article>`;
  return html(layout({ title, user, body, description: LEGAL_DRAFT ? '' : description }));
}

export const privacyPage = (user) => legalPage(user, 'Privacy Policy', PRIVACY, 'How MindAffiliate collects, uses, shares and protects personal data.');
export const termsPage = (user) => legalPage(user, 'Terms of Service', TERMS, 'The terms for brands, agencies and creators using MindAffiliate.');

// ---------- Sign-up acceptance ----------
export function acceptField(env, { adult = false } = {}) {
  if (!legalVisible(env)) return '';
  return `<label class="check" for="f-accept"><input id="f-accept" name="accept" type="checkbox" value="yes" required>
    <span>${adult ? 'I am 18 or over. ' : ''}I accept the <a href="/terms" target="_blank" rel="noopener">Terms of Service</a> and have read the <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>`;
}

export const accepted = (env, f) => !legalVisible(env) || f.get('accept') === 'yes';

// Statements to run in the same batch as the new user, so no account exists without its acceptance.
export function acceptanceStmts(env, userId, { adult = false } = {}) {
  if (!legalVisible(env)) return [];
  return [env.DB.prepare('INSERT INTO legal_acceptances (id,user_id,version,adult_confirmed,accepted_at) VALUES (?,?,?,?,?)')
    .bind(rid(), userId, LEGAL_VERSION, adult ? 1 : 0, now())];
}
