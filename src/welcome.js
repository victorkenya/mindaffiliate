// The email a brand gets when it creates a workspace, with a blind copy to the team.
import { now, audit } from './lib.js';
import { sendEmail, letter, plain, INFO } from './mail.js';

// Across all brands. Every copy counts toward the one Resend quota, so a burst of sign-ups must not block password resets.
export const WELCOMES_A_DAY = 15;

export function welcomeEmail({ name, brand, kind, email }, link) {
  return {
    subject: `Welcome to MindAffiliate, ${plain(brand)}`,
    ...letter({
      lines: [
        `Hello ${plain(name)},`,
        `Thank you for signing up. We have received your MindAffiliate workspace for ${plain(brand)}.`,
        'What happens next: Mindful Marketing reviews every new workspace. Until yours is approved, creator links work but their clicks do not count.',
        'You do not have to wait to get started. Sign in to create your first campaign, accept its rules and choose how sales reach you.',
        `Your sign-up details: ${plain(brand)} (${kind}), ${plain(name)}, ${email}.`,
        `Questions? Reply to this email or write to ${INFO}.`,
      ],
      button: 'Open your workspace',
      link,
      why: `You get this email because this address was used to sign up for MindAffiliate by Mindful Marketing, Nairobi. If that was not you, tell us at ${INFO}.`,
    }),
  };
}

// Run it with ctx.waitUntil: a failure is logged, never shown to the person signing up.
export async function welcomeBrand(env, origin, user) {
  const sent = await env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='welcome.sent' AND ts>?").bind(now() - 86400e3).first();
  if (sent.n >= WELCOMES_A_DAY) return audit(env, user, 'welcome.skipped', { reason: 'daily limit' });
  const team = [INFO, ...String(env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)];
  const failure = await sendEmail(env, {
    to: user.email,
    bcc: user.email.endsWith('@resend.dev') ? [] : [...new Set(team)], // tests on staging must not fill the team's inbox
    replyTo: INFO,
    ...welcomeEmail(user, `${origin}/brand`),
  });
  await audit(env, user, failure ? 'welcome.failed' : 'welcome.sent', failure ? { detail: failure } : null);
}
