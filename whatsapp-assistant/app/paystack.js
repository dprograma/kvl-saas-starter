// Paystack: https://paystack.com/docs/api/transaction/ (amounts are in kobo).
const crypto = require('node:crypto');

module.exports = function paystack(env, fetchFn = fetch) {
  const key = env.PAYSTACK_SECRET_KEY || '';
  async function call(method, path, json) {
    const r = await fetchFn('https://api.paystack.co' + path, { method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: json && JSON.stringify(json), signal: AbortSignal.timeout(20000) });
    return { code: r.status, body: await r.json().catch(() => ({})) };
  }
  return {
    ready: !!key, testMode: key.startsWith('sk_test_'),
    async link({ reference, total, ref }) {
      const { code, body } = await call('POST', '/transaction/initialize', { reference, email: env.PAYSTACK_EMAIL, amount: total * 100, currency: 'NGN', callback_url: env.PUBLIC_URL + '/paid', metadata: { order: ref } });
      if (code !== 200 || !body.status) throw new Error(body.message || `Paystack error ${code}`);
      return body.data.authorization_url;
    },
    // { status: success | failed | pending, amount, currency }. Throws when Paystack can't be asked.
    async verify(reference) {
      const { code, body } = await call('GET', '/transaction/verify/' + encodeURIComponent(reference));
      if (code === 404 || code === 400) return { status: 'pending' };
      if (code !== 200 || !body.status) throw new Error(body.message || `Paystack error ${code}`);
      const d = body.data;
      return { status: d.status === 'success' ? 'success' : d.status === 'failed' ? 'failed' : 'pending', amount: Number(d.amount), currency: d.currency };
    },
    async check() { const { code, body } = await call('GET', '/transaction?perPage=1'); if (code !== 200) throw new Error(body.message || `Paystack error ${code}`); return key.startsWith('sk_test_') ? 'Connected in test mode' : 'Connected in live mode'; },
    signed(raw, header) {
      const a = Buffer.from(crypto.createHmac('sha512', key).update(raw).digest('hex')), b = Buffer.from(String(header || ''));
      return !!key && a.length === b.length && crypto.timingSafeEqual(a, b);
    },
  };
};
