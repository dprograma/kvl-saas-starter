// WhatsApp Cloud API: https://developers.facebook.com/documentation/business-messaging/whatsapp/
const crypto = require('node:crypto');
const cut = (t, n) => (t.length <= n ? t : t.slice(0, n - 1).trimEnd() + '…');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Turns one assistant message into WhatsApp payloads, within WhatsApp's length limits.
function payloads(m) {
  const buttons = m.buttons || [], out = [];
  let body = m.text;
  const plain = text => out.push({ type: 'text', text: { body: text, preview_url: false } });
  for (; body.length > 4000; body = body.slice(4000)) plain(body.slice(0, 4000));
  if (!m.payUrl && !buttons.length) { plain(body); return out; }
  if (body.length > 1024) { plain(body); body = m.payUrl ? 'Pay with this secure link:' : 'Choose an option:'; }
  if (m.payUrl) out.push({ type: 'interactive', interactive: { type: 'cta_url', body: { text: body }, action: { name: 'cta_url', parameters: { display_text: cut(m.payLabel || 'Pay now', 20), url: m.payUrl } } } });
  else if (buttons.length <= 3) {
    const titles = new Set();
    out.push({ type: 'interactive', interactive: { type: 'button', body: { text: body }, action: { buttons: buttons.map((b, i) => { let t = cut(b, 20); if (titles.has(t)) t = `${i + 1}. ${cut(b, 17)}`; titles.add(t); return { type: 'reply', reply: { id: cut(b, 256), title: t } }; }) } } });
  } else out.push({ type: 'interactive', interactive: { type: 'list', body: { text: body }, action: { button: 'Choose', sections: [{ rows: buttons.slice(0, 10).map(b => ({ id: cut(b, 200), title: cut(b, 24), ...(b.length > 24 ? { description: cut(b, 72) } : {}) })) }] } } });
  return out;
}

// Customers with a WhatsApp username may have no phone number, only a user id.
const address = c => (c.phone ? { to: c.phone } : { recipient: c.user_id });

module.exports = function whatsapp(env, fetchFn = fetch) {
  const base = `https://graph.facebook.com/${env.WHATSAPP_API_VERSION || 'v26.0'}/${env.WHATSAPP_PHONE_NUMBER_ID}`;
  const ready = !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN);
  const auth = { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` };
  async function post(payload, tries = 2) {
    let r, body;
    try {
      r = await fetchFn(base + '/messages', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }), signal: AbortSignal.timeout(15000) });
      body = await r.json().catch(() => ({}));
    } catch (e) { throw new Error('Could not reach WhatsApp. The message may not have been sent.'); }
    if (r.ok) return body.messages?.[0]?.id;
    // Only retry when WhatsApp clearly refused, so a customer never gets the same message twice.
    if (r.status === 429 && tries > 1) { await new Promise(x => setTimeout(x, 1000)); return post(payload, tries - 1); }
    throw new Error(body.error?.error_data?.details || body.error?.message || `WhatsApp error ${r.status}`);
  }
  return {
    ready, payloads,
    async send(c, m) { let id; for (const p of payloads(m)) id = await post({ ...address(c), ...p }); return id; },
    template: (c, name, lang, params) => post({ ...address(c), type: 'template', template: { name, language: { code: lang }, components: [{ type: 'body', parameters: params.map(text => ({ type: 'text', text: String(text) })) }] } }),
    async check() { const r = await fetchFn(base + '?fields=display_phone_number,verified_name', { headers: auth, signal: AbortSignal.timeout(15000) }), b = await r.json(); if (!r.ok) throw new Error(b.error?.message || `WhatsApp error ${r.status}`); return `${b.verified_name || ''} ${b.display_phone_number || ''}`.trim(); },
    signed: (raw, header) => !!env.WHATSAPP_APP_SECRET && same('sha256=' + crypto.createHmac('sha256', env.WHATSAPP_APP_SECRET).update(raw).digest('hex'), String(header || '')),
    challenge: p => (env.WHATSAPP_VERIFY_TOKEN && p.get('hub.mode') === 'subscribe' && same(env.WHATSAPP_VERIFY_TOKEN, p.get('hub.verify_token') || '') ? p.get('hub.challenge') : null),
    // Pulls customer messages and failed deliveries out of a webhook.
    parse(body) {
      const messages = [], failed = [];
      for (const e of body.entry || []) for (const { field, value: v } of e.changes || []) {
        if (field !== 'messages' || !v || String(v.metadata?.phone_number_id) !== String(env.WHATSAPP_PHONE_NUMBER_ID)) continue;
        for (const s of v.statuses || []) if (s.status === 'failed') failed.push({ id: s.id, error: s.errors?.[0]?.error_data?.details || s.errors?.[0]?.title || 'Not delivered' });
        for (const m of v.messages || []) {
          if (['reaction', 'system', 'unsupported'].includes(m.type)) continue;
          const c = (v.contacts || []).find(x => (m.from_user_id && x.user_id === m.from_user_id) || (m.from && x.wa_id === m.from)) || {};
          const text = m.text?.body || m.button?.text || m.interactive?.button_reply?.id || m.interactive?.list_reply?.id || m[m.type]?.caption || '';
          const phone = m.from || c.wa_id || null, userId = m.from_user_id || c.user_id || null;
          if (m.id && (phone || userId)) messages.push({ id: m.id, phone, userId, name: c.profile?.name || '', type: m.type, text: String(text).slice(0, 2000) });
        }
      }
      return { messages, failed };
    },
  };
};
module.exports.payloads = payloads;
