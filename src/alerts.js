// Emails to a brand about its creators: one when a creator asks to join, one when the brand approves them.
import { esc, now, audit } from './lib.js';
import { sendEmail } from './mail.js';

// Per workspace, for each kind of email. All mail shares one Resend quota, so a busy campaign must not block password resets.
export const ALERTS_A_DAY = 10;

// Creators choose their own name, so keep it to one short line that mail apps cannot turn into a link.
const plain = (s) => String(s || '').replace(/[\s<>/\\]+/g, ' ').replace(/\.(?=\S)/g, '. ').trim().slice(0, 60);

const COPY = {
  request: (creator, campaign) => ({
    subject: `${creator} has requested to join ${campaign}`,
    lines: [`Congratulations! Creator ${creator} has requested to join your campaign, ${campaign}.`, 'Log on to approve their participation.'],
    button: 'Review the request',
  }),
  approved: (creator, campaign) => ({
    subject: `${creator} has been approved for ${campaign}`,
    lines: [
      `Creator ${creator} has been approved by your admin for ${campaign}.`,
      'Please make sure to brief them on how they should use the various social media links in your campaign. Help them draft the copy for their posts, and support their posts where necessary with the partnership options available on the respective social media platforms.',
      'Looking forward to a great campaign!',
    ],
    button: 'Open the campaign',
  }),
};

export function alertEmail(kind, creator, campaign, link) {
  const c = COPY[kind](plain(creator), plain(campaign));
  const why = 'You get this email because you manage campaigns for your brand on MindAffiliate by Mindful Marketing, Nairobi.';
  return {
    subject: c.subject,
    text: `${c.lines.join('\n\n')}\n\n${c.button}:\n${link}\n\n${why}`,
    html: `<div style="font:16px/1.5 sans-serif;color:#1d2421;max-width:480px">${c.lines.map((l) => `<p>${esc(l)}</p>`).join('')}
<p><a href="${esc(link)}" style="display:inline-block;background:#0f6b4f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${c.button}</a></p>
<p style="color:#5d6863;font-size:13px">${why}</p></div>`,
  };
}

// Emails everyone who can approve creators. Run it with ctx.waitUntil: a failure is logged, never shown to the person who clicked.
export async function alertBrand(env, origin, kind, campaignId, creatorId, actor) {
  const c = await env.DB.prepare(
    `SELECT c.name, c.workspace_id, u.name AS creator FROM campaigns c JOIN workspaces w ON w.id=c.workspace_id JOIN users u ON u.id=?
      WHERE c.id=? AND w.status<>'suspended'`
  ).bind(creatorId, campaignId).first();
  if (!c) return;
  const who = { id: actor.id, workspace_id: c.workspace_id };
  const sent = await env.DB.prepare('SELECT COUNT(*) n FROM audit_log WHERE workspace_id=? AND action=? AND ts>?')
    .bind(c.workspace_id, `alert.${kind}`, now() - 86400e3).first();
  if (sent.n >= ALERTS_A_DAY) return audit(env, who, 'alert.skipped', { kind, campaign: campaignId, reason: 'daily limit' });
  await audit(env, who, `alert.${kind}`, { campaign: campaignId, creator: creatorId });
  const people = (await env.DB.prepare(
    "SELECT email FROM users WHERE type='brand_user' AND workspace_id=? AND role IN ('owner','marketer') AND email IS NOT NULL ORDER BY created_at LIMIT 5"
  ).bind(c.workspace_id).all()).results;
  const mail = alertEmail(kind, c.creator, c.name, `${origin}/brand/campaigns/${campaignId}`);
  for (const p of people) {
    const failure = await sendEmail(env, { to: p.email, ...mail });
    if (failure) await audit(env, who, 'alert.failed', { kind, campaign: campaignId, detail: failure });
  }
}
