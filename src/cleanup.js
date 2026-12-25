// Daily housekeeping. The periods are promised in the Privacy Policy, section 7 (src/legal.js): change both together.
const CLICK_MONTHS = 13;
const AUDIT_MONTHS = 24;

export function monthsBefore(ts, months) {
  const d = new Date(ts), day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() - months);
  if (d.getUTCDate() !== day) d.setUTCDate(0); // no such day in that month: use its last day
  return d.getTime();
}

export async function cleanup(env, ts = Date.now()) {
  const clicks = monthsBefore(ts, CLICK_MONTHS);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(ts),
    env.DB.prepare('DELETE FROM password_resets WHERE created_at < ?').bind(ts - 2 * 86400e3),
    env.DB.prepare('DELETE FROM intent_events WHERE ts < ?').bind(clicks),
    env.DB.prepare('DELETE FROM clicks WHERE ts < ?').bind(clicks),
    env.DB.prepare('DELETE FROM audit_log WHERE ts < ?').bind(monthsBefore(ts, AUDIT_MONTHS)),
  ]);
}
