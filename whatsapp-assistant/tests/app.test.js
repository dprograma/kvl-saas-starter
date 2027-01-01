// Drives the real server over HTTP, with stand-ins for WhatsApp and Paystack.
const test = require('node:test'), assert = require('node:assert'), crypto = require('node:crypto');
const open = require('../app/db'), { createServer, problems } = require('../app/server'), payloads = require('../app/whatsapp').payloads;
const ENV = { ADMIN_PASSWORD: 'correct horse battery', PUBLIC_URL: 'http://shop.test', PAYSTACK_SECRET_KEY: 'sk_test_x', PAYSTACK_EMAIL: 'o@shop.test', WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '55', WHATSAPP_APP_SECRET: 'sec', WHATSAPP_VERIFY_TOKEN: 'verify' };

async function app(t) {
  const x = { sent: [], paid: {}, down: false, waFail: null, clock: Date.now(), n: 0, logs: [] };
  const reply = (status, b) => ({ ok: status < 400, status, json: async () => b });
  const fetchFn = async (url, o = {}) => {
    const body = o.body && JSON.parse(o.body);
    if (url.includes('graph.facebook.com')) { if (x.waFail) return reply(400, { error: { message: x.waFail } }); x.sent.push(body); return reply(200, { messages: [{ id: 'out' + x.sent.length }] }); }
    if (x.down) throw new Error('network');
    if (url.endsWith('/initialize')) { x.init = body; return reply(200, { status: true, data: { authorization_url: 'https://checkout.paystack.com/' + body.reference } }); }
    const ref = url.split('/verify/')[1], p = x.paid[ref]; return p ? reply(200, { status: true, data: { status: 'success', currency: 'NGN', ...p } }) : reply(404, { status: false });
  };
  const now = () => x.clock, db = x.db = open(':memory:'), wa = require('../app/whatsapp')(ENV, fetchFn), pay = require('../app/paystack')(ENV, fetchFn);
  x.flow = require('../app/flow')({ db, wa, pay, env: ENV, now, log: (...a) => x.logs.push(a) });
  const server = createServer({ db, wa, pay, flow: x.flow, env: ENV, now, log: (...a) => x.logs.push(a) }); await new Promise(r => server.listen(0, r)); t.after(() => { server.close(); server.closeAllConnections(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  db.run("INSERT INTO products(name, price, stock) VALUES('Ankara, 6 yards', 18000, 12),('Gele headwrap', 9500, 3)");
  x.hook = async (path, body, sig) => { const raw = JSON.stringify(body), r = await fetch(base + path, { method: 'POST', body: raw, headers: path.includes('whatsapp') ? { 'x-hub-signature-256': sig ?? 'sha256=' + crypto.createHmac('sha256', 'sec').update(raw).digest('hex') } : { 'x-paystack-signature': sig ?? crypto.createHmac('sha512', 'sk_test_x').update(raw).digest('hex') } }); await x.flow.idle(); return r.status; };
  x.msg = (text, o = {}) => { const from = o.from === undefined ? '2348030000000' : o.from, uid = o.uid || 'NG.1'; return x.hook('/webhooks/whatsapp', { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '55' }, contacts: [{ profile: { name: 'Bola' }, wa_id: from, user_id: uid }], messages: [{ id: o.id || 'in' + ++x.n, from, from_user_id: uid, type: o.type || 'text', ...(o.type ? { [o.type]: {} } : { text: { body: text } }) }] } }] }] }, o.sig); };
  x.order = async (o, what = '2 ankara') => { await x.msg(what, o); await x.msg('checkout', o); await x.msg('Yaba', o); await x.msg('Bola Ade, 08030000000, 12 Allen Avenue', o); return x.init?.reference; };
  x.charge = (reference, sig) => x.hook('/webhooks/paystack', { event: 'charge.success', data: { reference } }, sig);
  x.last = () => { const m = x.sent.at(-1); return m.text?.body || m.interactive.body.text; };
  x.api = async (name, body, cookie = x.cookie) => { const r = await fetch(base + '/api/' + name, body ? { method: 'POST', headers: { 'content-type': 'application/json', cookie: cookie || '' }, body: JSON.stringify(body) } : { headers: { cookie: cookie || '' } }); if (name === 'login' && r.ok) x.cookie = r.headers.get('set-cookie').split(';')[0]; return { status: r.status, body: r.headers.get('content-type').includes('json') ? await r.json() : await r.text() }; };
  x.get = p => fetch(base + p); x.one = sql => db.get(sql);
  return x;
}

test('order, payment, stock and dispatch, end to end', async t => {
  const x = await app(t), ref = await x.order();
  assert.equal(x.init.amount, 3850000); assert.equal(x.sent.at(-1).interactive.type, 'cta_url'); assert.equal(x.sent.at(-1).to, '2348030000000');
  assert.equal(x.one('SELECT status FROM orders').status, 'pending');
  await x.charge(ref); assert.equal(x.one('SELECT status FROM orders').status, 'pending', 'a webhook alone is not proof');
  x.paid[ref] = { amount: 3850000 }; const before = x.sent.length;
  await x.charge(ref); await x.charge(ref);
  assert.equal(x.one('SELECT status FROM orders').status, 'paid'); assert.equal(x.one('SELECT stock FROM products').stock, 10); assert.equal(x.sent.length, before + 1); assert.match(x.last(), /confirmed/);
  await x.api('login', { password: ENV.ADMIN_PASSWORD }); const s = (await x.api('state')).body; assert.equal(s.today.sales, 38500);
  assert.equal((await x.api('sent', { ref: 'ORD-1001' })).body.error, null); assert.match(x.last(), /on its way/); assert.match((await x.api('sent', { ref: 'ORD-1001' })).body.error, /not waiting/);
});
test('forged webhooks are refused', async t => { const x = await app(t); assert.equal(await x.msg('hello', { sig: 'sha256=00' }), 401); assert.equal(await x.charge('a', 'bad'), 401); assert.equal(x.sent.length, 0); });
test('WhatsApp repeating a message does not repeat the reply', async t => { const x = await app(t); await x.msg('1 ankara', { id: 'same' }); await x.msg('1 ankara', { id: 'same' }); assert.equal(x.sent.length, 1); });
test('a screenshot or "I have paid" checks Paystack first', async t => {
  const x = await app(t), ref = await x.order(); await x.msg('', { type: 'image' }); assert.match(x.last(), /can't see the payment/);
  x.paid[ref] = { amount: 3850000 }; await x.msg('I have paid'); assert.match(x.last(), /confirmed/);
});
test('a payment with a lost webhook is found by the regular check', async t => { const x = await app(t), ref = await x.order(); x.paid[ref] = { amount: 3850000 }; await x.flow.sweep(); assert.equal(x.one('SELECT status FROM orders').status, 'paid'); });
test('too little money is flagged, not confirmed', async t => { const x = await app(t), ref = await x.order(); x.paid[ref] = { amount: 100 }; await x.charge(ref); assert.equal(x.one('SELECT status FROM orders').status, 'pending'); assert.match(x.one('SELECT flag FROM orders').flag, /not ₦38,500/); assert.ok(x.one('SELECT human FROM customers').human); });
test('paying for an order that was changed goes to a person', async t => { const x = await app(t), ref = await x.order(); await x.msg('cancel'); x.paid[ref] = { amount: 3850000 }; await x.charge(ref); assert.match(x.one('SELECT flag FROM orders').flag, /changed or cancelled/); assert.match(x.last(), /A person will confirm/); });
test('an unpaid order holds its stock for 30 minutes', async t => {
  const x = await app(t), b = { from: '2348111111111', uid: 'NG.2' }, ref = await x.order({}, '3 gele'); await x.msg('1 gele', b); assert.match(x.last(), /sold out/);
  x.clock += 31 * 60e3; await x.order(b, '3 gele'); const second = x.init.reference; x.paid[second] = { amount: 3100000 }; await x.charge(second);
  x.paid[ref] = { amount: 3100000 }; await x.charge(ref); assert.match(x.one('SELECT flag FROM orders WHERE id=1').flag, /Not enough Gele/); assert.equal(x.one('SELECT stock FROM products WHERE id=2').stock, 0);
});
test('Paystack down: the order is kept and a person is called', async t => { const x = await app(t); x.down = true; await x.order(); assert.match(x.last(), /can't create the payment link/); assert.match(x.one('SELECT human FROM customers').human, /Payment link failed/); });
test('a customer with no visible phone number can order', async t => {
  const x = await app(t), o = { from: null, uid: 'NG.9' }; await x.order(o); assert.equal(x.sent.at(-1).recipient, 'NG.9'); assert.equal(x.sent.at(-1).to, undefined); assert.equal(x.one('SELECT phone FROM orders').phone, '08030000000');
  await x.msg('hello', { from: '2348099999999', uid: 'NG.9' }); assert.equal(x.one('SELECT COUNT(*) n FROM customers').n, 1);
});
test('handover, reply and hand back', async t => {
  const x = await app(t); await x.api('login', { password: ENV.ADMIN_PASSWORD }); await x.msg('I want to speak to a person'); const n = x.sent.length; await x.msg('hello?'); assert.equal(x.sent.length, n);
  await x.api('reply', { id: 1, text: 'Hi, this is Ade' }); assert.equal(x.last(), 'Hi, this is Ade'); await x.api('handback', { id: 1 }); await x.msg('hello'); assert.match(x.last(), /welcome/);
  x.clock += 25 * 3600e3; await x.api('login', { password: ENV.ADMIN_PASSWORD }); assert.match((await x.api('reply', { id: 1, text: 'late' })).body.error, /24 hours/);
});
test('a failed WhatsApp send shows in the chat', async t => { const x = await app(t); x.waFail = 'Payment method missing'; await x.msg('hello'); assert.equal(x.one("SELECT error FROM messages WHERE who='bot'").error, 'Payment method missing'); });
test('messages saved before a crash are answered after restart', async t => { const x = await app(t); x.db.run("INSERT INTO customers(phone,last_in) VALUES('234',?)", x.clock); x.db.run("INSERT INTO messages(customer_id,who,text,done,at) VALUES(1,'customer','hello',0,1)"); await x.flow.recover(); await x.flow.recover(); assert.equal(x.sent.length, 1); });
test('the console needs the password and limits guesses', async t => {
  const x = await app(t); for (const p of ['state', 'chat?id=1', 'orders.csv']) assert.equal((await x.api(p)).status, 401); assert.equal((await x.api('reply', { id: 1, text: 'x' })).status, 401); assert.equal((await x.api('state', null, 'session=9999999999999.abc')).status, 401);
  for (let i = 0; i < 8; i++) assert.equal((await x.api('login', { password: 'no' })).status, 401); assert.equal((await x.api('login', { password: ENV.ADMIN_PASSWORD })).status, 429);
});
test('products and shop details are checked', async t => {
  const x = await app(t); await x.api('login', { password: ENV.ADMIN_PASSWORD }); assert.match((await x.api('product', { name: 'Ankara', price: 5, stock: 1 })).body.error, /no other product/); assert.match((await x.api('product', { name: 'Lace', price: 'abc', stock: 1 })).body.error, /whole number/);
  assert.equal((await x.api('product', { name: 'Lace', price: '₦45,000', stock: 0 })).status, 200); assert.equal((await x.api('shop', { name: 'A', areas: [] })).status, 400);
});
test('practice chat touches no stock, sales or WhatsApp', async t => {
  const x = await app(t); await x.api('login', { password: ENV.ADMIN_PASSWORD }); let r; for (const m of ['2 ankara', 'checkout', 'Yaba', 'Bola Ade, 12 Allen Avenue']) r = await x.api('test/say', { text: m });
  r = await x.api('test/pay', { ref: r.body.pending }); assert.match(r.body.messages.at(-1).text, /confirmed/); assert.equal(x.one('SELECT stock FROM products').stock, 12); assert.equal(x.sent.length, 0); assert.equal((await x.api('state')).body.orders.length, 0);
});
test('the order download neutralises spreadsheet formulas', async t => { const x = await app(t), ref = await x.order(); x.db.run("UPDATE orders SET name='=HYPERLINK(1)'"); x.paid[ref] = { amount: 3850000 }; await x.charge(ref); await x.api('login', { password: ENV.ADMIN_PASSWORD }); assert.match((await x.api('orders.csv')).body, /"'=HYPERLINK/); });
test('deleting a customer removes their details and keeps the sale', async t => {
  const x = await app(t), ref = await x.order(); x.paid[ref] = { amount: 3850000 }; await x.charge(ref); await x.api('login', { password: ENV.ADMIN_PASSWORD }); assert.equal((await x.api('forget', { id: 1 })).status, 200);
  assert.deepEqual({ ...x.one('SELECT name, phone, address, total FROM orders') }, { name: 'Deleted customer', phone: '', address: '', total: 38500 }); assert.equal(x.one('SELECT COUNT(*) n FROM messages').n, 0); await x.msg('hello'); assert.equal(x.one('SELECT COUNT(*) n FROM customers').n, 2);
  x.db.setting('shop', { name: '<script>' }); assert.ok(!(await (await x.get('/privacy')).text()).includes('<script>'));
});
test('webhook handshake and settings check', async t => { const x = await app(t); assert.equal(await (await x.get('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=42')).text(), '42'); assert.equal((await x.get('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42')).status, 403); assert.equal(problems({}).length, 2); assert.equal(problems(ENV).length, 0); });
test('messages fit WhatsApp limits', () => {
  for (const m of [{ text: 'x'.repeat(9000), buttons: ['a'] }, { text: 'hi', buttons: Array.from({ length: 12 }, (_, i) => 'Add a very long product name number ' + i) }, { text: 'hi', buttons: ['Add Very long name of red', 'Add Very long name of blue'] }, { text: 'y'.repeat(1500), payUrl: 'https://p.co', payLabel: 'Pay ₦1,000,000,000,000' }]) for (const p of payloads(m)) {
    if (p.text) { assert.ok(p.text.body.length <= 4096); continue; } const i = p.interactive; assert.ok(i.body.text.length <= 1024);
    const b = (i.action.buttons || []).map(b => b.reply); assert.ok(b.length <= 3 && b.every(z => z.title.length <= 20)); assert.equal(new Set(b.map(z => z.title)).size, b.length);
    const rows = i.action.sections?.[0].rows || []; assert.ok(rows.length <= 10 && rows.every(z => z.title.length <= 24 && (z.description || '').length <= 72)); assert.ok((i.action.parameters?.display_text || '').length <= 20);
  }
});
