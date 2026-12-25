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
const COMPANY = 'Mindful Marketing Solutions Ltd';
const COMPANY_NO = gap('company registration number');
const ADDRESS = gap('physical or postal address');
// Fill in once registered with the Office of the Data Protection Commissioner. Left empty, the policy says nothing about it.
const ODPC_NO = '';

const CONTACT = '<a href="mailto:info@mindfulmarketing.co.ke">info@mindfulmarketing.co.ke</a>';
const PHONE = '+254 720 430 434';

const list = (items, tag = 'ul') => `<${tag}>${items.map((i) => `<li>${i}</li>`).join('')}</${tag}>`;
const grid = (head, rows) => `<div class="tw"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

const PRIVACY = `
<h2>1. Who we are</h2>
<p>MindAffiliate is run by ${COMPANY}, ${COMPANY_NO}, ${ADDRESS}, Nairobi, Kenya (“we”). Contact us about your data at ${CONTACT} or ${PHONE}.${ODPC_NO && ` Our ODPC registration number is ${ODPC_NO}.`}</p>
<p>We decide how account data is used, so we are the data controller for it. When we record clicks and sales for a brand’s campaign, we act for that brand as its data processor. The brand is responsible for its own shop and customers.</p>

<h2>2. What we collect</h2>
${grid(['Who', 'What', 'Is it required?'], [
    ['Brand and agency users', 'Name, work email, password (stored only as a hash), role, workspace name', 'Yes, to open an account'],
    ['Creators', 'Name, a phone number or email, password (stored only as a hash), language', 'Yes, to open an account'],
    ['Creators', 'County, niche, social media handles', 'No'],
    ['People who tap a creator’s link', 'Time, platform, device type, country, a click ID, and two scrambled (salted and hashed) codes: one made from the IP address, and one from the IP address together with the browser details the device sends. We do not store the IP address or the full browser details themselves', 'Collected automatically when a live link is used'],
    ['Shoppers on a brand’s site', 'The click ID, and whether WhatsApp, call, cart or enquiry buttons were tapped after that click', 'Collected if the brand uses our site code'],
    ['Sales sent to us by brands', 'Order or M-Pesa reference, amount, date, discount code, click ID, status. For a creator’s sale, also whether it was confirmed or rejected, who decided and when, the reason, and any dispute and answer', 'The brand decides to send it. Brands must not send us shoppers’ names, phone numbers or card details'],
    ['All account users', 'Records of important actions, such as approvals and statement changes. This includes which brand user accepted a campaign’s rules and when, and notes from a brand to a creator', 'Yes, for security and dispute handling'],
  ])}
<p>We do not ask for ID numbers, bank details or M-Pesa PINs. We never hold or move money: brands pay creators directly.</p>

<h2>3. Why we use it, and our legal basis</h2>
${grid(['Purpose', 'Legal basis (Data Protection Act, section 30)'], [
    ['Run accounts, campaigns, links, codes and statements', 'Performing our contract with you'],
    ['Match sales to creators and calculate commission', 'Contract with creators and brands; our and the brand’s legitimate interest in accurate tracking'],
    ['Spot bots, repeat clicks and fraud, using the IP address and browser details', 'Legitimate interest in fair results'],
    ['Keep records and answer lawful requests', 'Legal obligation'],
    ['Send you marketing', 'Only with your separate consent, which you can withdraw at any time'],
  ])}
<p>Commission is calculated automatically by fixed rules: discount code first, then click. A sale the brand does not answer within 14 days is confirmed automatically. These steps decide what you earn, so you can question any result, give your view, and have a person look at it (see the <a href="/terms">Terms</a>, section 7).</p>

<h2>4. Who sees it</h2>
${list([
    '<b>Brands</b> see the name, phone or email, county, niche, handles and results of creators who ask to join their campaigns.',
    '<b>Creators</b> see their own results and statements. If a brand turns on the leaderboard, other creators in that campaign see your first name and number of sales.',
    '<b>Our staff</b> see what they need to approve brands, prevent fraud and give support.',
    '<b>Cloudflare</b> hosts the service and runs the check that you are not a bot.',
    '<b>Resend</b> sends our emails: a welcome email to new brands, copied to our team, password resets, account deletion notices, and notices to a brand when a creator asks to join or is approved for its campaign. It receives the email address each one goes to and its contents, including the creator’s name in those notices.',
    '<b>Zoho</b> hosts our email inbox. It holds the emails you send us and our copies of welcome emails.',
    '<b>Authorities</b>, where the law requires it.',
  ])}
<p>We do not sell personal data.</p>

<h2>5. Storage outside Kenya</h2>
<p>Cloudflare, Resend and Zoho process data on servers outside Kenya, including in the United States. We send them only what the service needs. Section 48 of the Act allows this because it is necessary for our contract with you, and because our data processing agreements with them require them to protect the data ${gap('check that Cloudflare’s and Zoho’s agreements are accepted on our accounts, and where Zoho stores our email')}. Email us to ask about these safeguards.</p>

<h2>6. Cookies and site storage</h2>
${list([
    '<b>ma_sess</b> keeps you signed in for up to 14 days. It is needed for the service.',
    '<b>ma_click</b> and <b>ma_code</b> are saved on a brand’s own site after you tap a creator’s link. They last for that campaign’s tracking period, from 1 to 90 days, and tell the brand which creator to credit. The brand must explain this in its own privacy notice.',
    'Cloudflare’s bot check may use its own technical storage.',
  ])}
<p>We do not use advertising cookies. You can delete or block cookies in your browser, but you cannot stay signed in without <b>ma_sess</b>.</p>

<h2>7. How long we keep it</h2>
${grid(['Data', 'Kept for'], [
    ['Account and profile', 'While the account is open, then 90 days. If a creator asks us to delete it, 30 days after they ask, or later if something is still open'],
    ['Clicks and button taps', '13 months, then deleted or made anonymous'],
    ['Orders, commissions, statements', '7 years after the statement, for tax, accounting and legal claims'],
    ['Audit log', '24 months'],
    ['Sign-in sessions', 'Up to 14 days'],
  ])}
<p>Creators can ask for deletion in the portal, under Profile. We show the deletion date first, and you can cancel until then. We wait longer only while a sale, dispute or payment is still open, or for 14 days after a payment so you can check it arrived, and tell you which. Optional profile details go on the date shown whatever is open. During that time we use your data only to settle it. You can email us if you do not want to wait. After deletion we remove your name, contact details and profile. Sales and commission records stay for the periods above, without those details, except that an old discount code can include a first name.</p>

<h2>8. How we protect it</h2>
<p>Connections are encrypted. Passwords are hashed, and so are the IP addresses and browser details behind clicks. Each brand sees only its own workspace, and access depends on role. Sales sent automatically must carry a valid signature. Important actions are logged. If a breach creates a real risk of harm, we will tell the Data Commissioner within 72 hours of becoming aware of it, and tell affected people as soon as reasonably possible.</p>

<h2>9. Your rights</h2>
<p>You can ask to know how your data is used, see it, correct it, object to or restrict its use, have false or misleading data deleted, or receive a copy to move elsewhere. You can ask for erasure where the law allows, withdraw any consent at any time, and object to a decision made only by automated means. Requests are free, except that we may charge the reasonable cost of a copy to move elsewhere. If we refuse a request, we will tell you why in writing. Email ${CONTACT}; we may need to confirm it is you.</p>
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

<h2>3. Who pays creators: the brand, never us</h2>
<p><b>MindAffiliate is only an intermediary. Brands use it to track and manage creator activity. We do not owe creators commission, we do not hold money for brands, and we do not send brands’ money to creators.</b></p>
${list([
    'The brand alone owes the commission, and pays the creator directly, for example by M-Pesa or bank transfer.',
    'We never collect, hold, advance, guarantee or send commission, and we are not the payment agent of a brand or a creator.',
    'Amounts shown as “owed” are owed by the brand named beside them. Our statements are records of what the brand owes, not payments or promises to pay from us.',
    '“Marked paid” means the brand says it has paid; it is not proof from us.',
    'If a brand does not pay, the creator’s claim is against that brand, not us. We can share our records of the sales with both sides.',
    'Any fee a brand pays us is for using MindAffiliate. It is never commission, and no part of it is held for creators.',
    'Brands must pay a statement within 30 days of creating it, unless it is disputed.',
    'Brands and creators each handle their own taxes, including any withholding tax and invoices.',
  ])}

<h2>4. Brands and agencies</h2>
<p>You agree to:</p>
${list([
    'set clear commission rules, dates and a tracking period before creators join;',
    `report confirmed sales and refunds accurately and at least monthly;`,
    'not change a campaign’s rules for sales already made;',
    'have the rights and permissions needed for your products, claims and landing pages;',
    'tell your site visitors about the tracking code, and get consent where the law requires it;',
    'use creators’ details only for your campaigns, and not send us shoppers’ names, phone numbers or card details;',
    'keep your webhook signing secret private and replace it if it leaks;',
    'before a campaign opens, accept its commission, tracking period, crediting rules and the allowed reasons for rejecting a sale, and for website campaigns pass a test order;',
    'report the result of every sale a creator brings.',
  ])}
<p>We review new workspaces and may decline or suspend them. We may also pause the campaigns of a brand that does not follow these Terms, including the crediting rules in section 6. Creators see each brand’s confirmation rate and average time to decide before joining, once it has decided enough sales. While a brand is paused, its clicks do not count and creators cannot join, but it can still report and decide sales.</p>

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
    '<b>One credit per order.</b> An order reference counts once. Sending it again can report a return or add a missing code, but never earns twice.',
    '<b>Confirmation.</b> A sale matched to a creator earns commission only once it is confirmed. Orders a brand’s own system sends as already paid are confirmed at once. For all others, the brand confirms the sale, or rejects it with a reason. If it does neither within 14 days of the sale being recorded, the sale is confirmed automatically and can no longer be rejected. Only confirmed sales go on a statement.',
    '<b>Reasons for rejecting.</b> A brand may reject a creator’s sale only because it was cancelled or never paid; returned, refunded or charged back; a duplicate; not in its order records; a test, fake or fraudulent; or ordered by the creator. Once a sale is confirmed, only a cancellation or a return can reverse it. The creator sees the reason, and can question a rejection, refund or part return once, within 14 days.',
    '<b>Refunds.</b> An order refunded or charged back in full loses its commission. If only part of it is returned, percentage commission is worked out on what the buyer kept, and a fixed amount per sale does not change. If the statement is already locked, the brand adjusts the next one.',
    '<b>Paused creators.</b> If a brand pauses you in a campaign, sales dated up to the pause still earn. Later sales are not credited while the pause lasts.',
    '<b>Not counted:</b> bot traffic, and orders outside the campaign’s dates or tracking period. Repeat clicks within 30 minutes are recorded but left out of click totals.',
  ], 'ol')}

<h2>7. Attribution disputes</h2>
${list([
    'Raise it within 14 days of the statement date, using “Dispute” on your statement or by email. Give the order reference and why you disagree.',
    'The brand replies within 10 working days with its order records.',
    'If you still disagree, either side can ask us what the system recorded. We share the clicks, codes, orders and audit log entries for that sale in writing within 10 working days.',
    'We do not rule on disputes. The brand makes the final decision on whether a sale counts. It must decide in good faith, from its own order records and the crediting rules in section 6, and it remains responsible for paying the commission it owes. Both sides keep their legal rights.',
    'Undisputed amounts must still be paid on time.',
    '<b>Rejected or refunded sales.</b> A creator can dispute a rejection, refund or part return once, in the portal, within 14 days of it. The brand then confirms the sale or answers within 10 working days. After that, either side can ask us for the records, as in step 3. The brand’s decision is final under step 4.',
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
<p>We may pause links, leave out affected clicks, and suspend accounts while we check. We will tell you why, unless that would harm an investigation, and you can ask for a review. Sales gained by breaking these rules earn no commission.</p>

<h2>9. Fees</h2>
<p>Creators never pay us. Brands pay us a flat fee upfront to use MindAffiliate, not a share of sales. A pilot is free, but these Terms apply to it in full. We will give a brand at least 30 days’ notice before its first fee or a change in fees.</p>

<h2>10. Your content and ours</h2>
<p>You keep your content and brand assets. You let us show them as needed to run your campaigns. MindAffiliate’s software and name belong to us. Keep other people’s confidential information that you see here private.</p>

<h2>11. Data protection</h2>
<p>Our <a href="/privacy">Privacy Policy</a> explains how we use personal data. For click and sales data in a brand’s campaign, the brand is the controller and we are its processor. This section is the written contract that section 42 of the Data Protection Act requires between them.</p>
${grid(['About the processing', 'Details'], [
    ['Subject and purpose', 'Recording clicks and sales, crediting creators, calculating commission and spotting fraud'],
    ['How long', 'While the brand uses MindAffiliate, then the periods in the Privacy Policy'],
    ['Data', 'Click IDs, time, platform, device type, country, scrambled codes from IP address and browser details, button taps, and order reference, amount, date, code and status'],
    ['People', 'Creators, people who tap their links, and the brand’s shoppers'],
  ])}
<p>We will:</p>
${list([
    'use this data only on the brand’s instructions, which are these Terms and its campaign settings;',
    'make sure everyone who handles it for us is bound to keep it confidential;',
    'protect it as described in section 8 of the Privacy Policy;',
    'use only the providers named in the Privacy Policy, under written contracts with the same duties, and stay responsible for them. We give brands 14 days’ notice of a new provider, and a brand may object;',
    'tell the brand about a data breach without delay, and within 48 hours of becoming aware of it where practicable;',
    'help the brand answer people’s requests and meet its duties under the Act;',
    'give the brand the information it needs to check that we comply, and allow an audit once a year on 30 days’ notice, at the brand’s cost;',
    'delete or return the data when the service ends, as the brand chooses, unless the law requires us to keep it.',
  ])}
<p>The brand must have a lawful basis for the data it sends us, and must give its shoppers and site visitors their own privacy notice. For creators’ contact details it receives through MindAffiliate, the brand is a separate controller and must follow the Act.</p>

<h2>12. Ending an account</h2>
<p>You can close your account at any time by emailing us. Creators can also ask for deletion in the portal, under Profile. It takes effect 30 days after the request. From the request, your links stop earning. Sales dated before it still count. Deletion waits while a sale, dispute or payment is open. We can suspend or close an account that breaks these Terms, or end the service with 30 days’ notice. Commission already earned stays due from the brand, not from us. Records are kept as set out in the Privacy Policy.</p>

<h2>13. Our responsibility</h2>
<p>We work to keep the service accurate and available, but it may have errors or downtime. As far as the law allows, we are not liable for commission a brand has not paid, lost sales or indirect loss. Our total liability is limited to ${gap('the fees you paid us in the last 12 months, or a KES amount, whichever is higher: counsel to settle')}. If someone claims against us because you broke these Terms or the law, you will cover our reasonable costs. Neither side is responsible for delays caused by events outside its reasonable control. Nothing here limits liability that the law does not let us limit, including rights under consumer protection law.</p>

<h2>14. Changes, law and contact</h2>
<p>We will give at least 14 days’ notice of changes that affect you materially. Kenyan law applies. We will first try to settle disputes by discussion, then mediation in Nairobi, then the Kenyan courts. This does not stop you complaining to the Data Commissioner or asking a court for urgent help.</p>
<p>These Terms, the Privacy Policy and each campaign’s rules are the whole agreement between us. If they conflict on crediting or payment, these Terms come first. If one part is not valid, the rest still applies. You may not transfer your account without our agreement. We may transfer the service to another company if your rights stay the same, and we will tell you first. We send notices to the email on your account, or show them in the portal.</p>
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
    <span>${adult ? 'I am 18 or over. I understand that brands pay my commission, and MindAffiliate never holds or sends it. ' : ''}I accept the <a href="/terms" target="_blank" rel="noopener">Terms of Service</a> and have read the <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>`;
}

export const accepted = (env, f) => !legalVisible(env) || f.get('accept') === 'yes';

// Statements to run in the same batch as the new user, so no account exists without its acceptance.
export function acceptanceStmts(env, userId, { adult = false } = {}) {
  if (!legalVisible(env)) return [];
  return [env.DB.prepare('INSERT INTO legal_acceptances (id,user_id,version,adult_confirmed,accepted_at) VALUES (?,?,?,?,?)')
    .bind(rid(), userId, LEGAL_VERSION, adult ? 1 : 0, now())];
}
