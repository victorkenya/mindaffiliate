// Transactional email through Resend.
import { esc } from './lib.js';

export const INFO = 'info@mindfulmarketing.co.ke';
const FROM = 'MindAffiliate <no-reply@mindfulmarketing.co.ke>';

const isDemo = (address) => /@example\.(com|org|net)$/.test(address);

// Names come from sign-up forms, so keep them to one short line that mail apps cannot turn into a link.
export const plain = (s) => String(s || '').replace(/[\s<>/\\]+/g, ' ').replace(/\.(?=\S)/g, '. ').trim().slice(0, 60);

// The text and HTML of a short email: paragraphs, one button, and a small line saying why it was sent.
export function letter({ lines, button, link, why }) {
  return {
    text: `${lines.join('\n\n')}\n\n${button}:\n${link}\n\n${why}`,
    html: `<div style="font:16px/1.5 sans-serif;color:#1d2421;max-width:480px">${lines.map((l) => `<p>${esc(l)}</p>`).join('')}
<p><a href="${esc(link)}" style="display:inline-block;background:#0f6b4f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${button}</a></p>
<p style="color:#5d6863;font-size:13px">${why}</p></div>`,
  };
}

// Returns null when Resend accepted the email, otherwise a short reason that is safe to log.
export async function sendEmail(env, { to, bcc = [], replyTo, subject, text, html }) {
  if (!env.RESEND_API_KEY) return 'RESEND_API_KEY is not set';
  if (isDemo(to)) return 'demo address, not sent'; // would bounce and hurt our sender reputation
  const copies = bcc.filter((a) => a !== to && !isDemo(a));
  try {
    const r = await fetch(env.RESEND_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'User-Agent': 'mindaffiliate/1.0' },
      body: JSON.stringify({ from: FROM, to: [to], ...(copies.length && { bcc: copies }), ...(replyTo && { reply_to: replyTo }), subject, text, html }),
      signal: AbortSignal.timeout(15e3),
    });
    return r.ok ? null : `Resend answered ${r.status}`;
  } catch (e) {
    return `Resend unreachable (${e.name})`;
  }
}
