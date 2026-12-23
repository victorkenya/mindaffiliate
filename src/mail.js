// Transactional email through Resend.
const FROM = 'MindAffiliate <no-reply@mindfulmarketing.co.ke>';

// Returns null when Resend accepted the email, otherwise a short reason that is safe to log.
export async function sendEmail(env, { to, subject, text, html }) {
  if (!env.RESEND_API_KEY) return 'RESEND_API_KEY is not set';
  if (/@example\.(com|org|net)$/.test(to)) return 'demo address, not sent'; // would bounce and hurt our sender reputation
  try {
    const r = await fetch(env.RESEND_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'User-Agent': 'mindaffiliate/1.0' },
      body: JSON.stringify({ from: FROM, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(15e3),
    });
    return r.ok ? null : `Resend answered ${r.status}`;
  } catch (e) {
    return `Resend unreachable (${e.name})`;
  }
}
