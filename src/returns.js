// Part returns: the buyer sent back some of an order and kept the rest. The sale stands, its value drops to what the buyer
// kept, and percentage commission is worked out again on that. A fixed amount per sale does not change.
// The amount reported is always the total returned so far, never an extra one, so sending it twice changes nothing.
import { now, auditMany } from './lib.js';
import { VERSIONS, applyRules } from './rules.js';
import { commissionFor, storedTime } from './track.js';
import { parseAmount } from './upload.js';

const cents = (n) => Math.round(n * 100) / 100;

// What a reported return means for an order: {full}, {amount} for a part return, {same} if already recorded, or {error}.
// No amount, 0, or the whole order value or more is a full return. Shops often send refunds as a negative amount.
export function readReturn(raw, order) {
  const s = String(raw ?? '').trim().replace(/^-\s*/, '');
  if (!s) return { full: true };
  const amount = parseAmount(s);
  if (amount === null) return { error: 'the amount returned is not clear' };
  if (!amount || amount >= cents(order.value + order.returned_value)) return { full: true };
  if (amount === order.returned_value) return { same: true };
  if (amount < order.returned_value) return { error: 'a larger return is already recorded. Give the total returned so far' };
  return { amount };
}

// Sets the total returned on each sale: [{id, amount, note}]. 0 undoes a part return. Returns the sales that changed.
export async function setReturned(env, actor, items) {
  if (!items.length) return [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.value, o.returned_value, o.ordered_at, a.order_id AS matched, c.rule_type, c.rule_value, c.window_days, ${VERSIONS}
       FROM orders o LEFT JOIN attributions a ON a.order_id=o.id LEFT JOIN campaigns c ON c.id=a.campaign_id
      WHERE o.workspace_id=? AND o.status IN ('awaiting','confirmed') AND o.id IN (SELECT value FROM json_each(?))`
  ).bind(actor.workspace_id, JSON.stringify([...byId.keys()])).all();
  const rows = JSON.stringify(results.filter((o) => o.returned_value !== byId.get(o.id).amount).map((o) => {
    const { amount, note } = byId.get(o.id), value = cents(o.value + o.returned_value - amount);
    return { id: o.id, was: o.returned_value, returned: amount, value, note: note || null, commission: o.matched ? commissionFor(applyRules(o, storedTime(o.ordered_at)), value) : 0 };
  }));
  const [changed] = await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET value=j.value->>'value', returned_value=j.value->>'returned', returned_at=?1, reason_code='returned', reject_reason=j.value->>'note',
        dispute_note=NULL, disputed_at=NULL, dispute_reply=NULL
       FROM json_each(?2) j WHERE orders.id=j.value->>'id' AND workspace_id=?3 AND status IN ('awaiting','confirmed') AND returned_value=j.value->>'was'
      RETURNING id, order_ref, value, returned_value`).bind(now(), rows, actor.workspace_id),
    env.DB.prepare(`UPDATE attributions SET commission=j.value->>'commission' FROM json_each(?1) j WHERE order_id=j.value->>'id'
        AND EXISTS (SELECT 1 FROM orders o WHERE o.id=order_id AND o.workspace_id=?2 AND o.value=j.value->>'value' AND o.returned_value=j.value->>'returned')`).bind(rows, actor.workspace_id),
  ]);
  await auditMany(env, actor, 'order.part_returned', changed.results.map((o) => ({ order_ref: o.order_ref, returned: o.returned_value, value: o.value, note: byId.get(o.id).note || undefined })));
  return changed.results;
}
