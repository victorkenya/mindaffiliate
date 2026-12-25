// Shared by the end-to-end tests.
export const newClient = (BASE) => {
  const jar = {};
  return async function req(path, { method = 'GET', form, body, headers = {}, follow = true } = {}) {
    const h = { ...headers, Origin: BASE, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let b = body;
    if (form) { b = new URLSearchParams(form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
    const r = await fetch(BASE + path, { method, headers: h, body: b, redirect: 'manual' });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    if (follow && [301, 302, 303].includes(r.status)) {
      const loc = r.headers.get('Location');
      if (loc.startsWith('/') || loc.startsWith(BASE)) return req(loc.replace(BASE, ''), {});
    }
    return { status: r.status, loc: r.headers.get('Location'), text: await r.text() };
  };
};

// Takes the page shown after a campaign was created, does the steps a brand that sells by code needs, and returns the open campaign.
export async function openCampaign(who, created) {
  const id = created.text.match(/action="\/brand\/campaigns\/(\w+)\/rules"/)[1];
  const post = (step, form) => who(`/brand/campaigns/${id}/${step}`, { method: 'POST', form });
  const picked = (name) => created.text.match(new RegExp(`name="${name}"[^>]* value="([^"]*)"`))[1];
  await post('rules', { rule_type: /value="flat" selected/.test(created.text) ? 'flat' : 'percent', rule_value: picked('rule_value'), window_days: picked('window_days'), accept: 'yes' });
  await post('channel', { channel: 'codes' });
  return post('status', { status: 'active' });
}

// Staff put a brand on a plan. `more` can hold extra_campaigns, fee, fee_months, plan_until, rate_lock_until and reason.
export async function setPlan(admin, wid, plan, more = {}) {
  const page = await admin(`/admin/workspaces/${wid}/plan`);
  const seen = page.text.match(/name="seen" value="([^"]*)"/)[1].replaceAll('&quot;', '"');
  return admin(`/admin/workspaces/${wid}/plan`, { method: 'POST', form: { seen, plan, extra_campaigns: '0', reason: 'Test setup', ...more } });
}
