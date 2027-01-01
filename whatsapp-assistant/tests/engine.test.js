const test = require('node:test'), assert = require('node:assert');
const E = require('../demo/engine.js'), SHOPS = require('../demo/shops.js');
const shop = (n = 'Fashion') => { const cfg = SHOPS[n], s = E.create(cfg); return { cfg, s, say: t => E.handle(s, cfg, t).map(m => m.text).join('\n') }; };
const order = x => { x.say('2 ankara and 1 lace'); x.say('checkout'); x.say('Yaba'); return x.say('Bola Ade, 12 Herbert Macaulay Way'); };

test('reads quantities in several word orders', () => {
  const q = t => E.find(SHOPS.Fashion, t).items.map(x => [x.i, x.q]);
  assert.deepEqual(q('2 ankara and 1 lace'), [[0, 2], [1, 1]]);
  assert.deepEqual(q('ankara 2, lace 3'), [[0, 2], [1, 3]]);
  assert.deepEqual(q('abeg I wan buy three gele'), [[3, 3]]);
  assert.deepEqual(q('ankara x2'), [[0, 2]]);
  assert.deepEqual(q('cord lace'), [[1, null]]);
  assert.deepEqual(q('Add Ankara, 6 yards'), [[0, null]].map(([i]) => [i, null]));
});
test('full order: total, payment, stock, dispatch', () => {
  const x = shop(); assert.match(order(x), /₦83,500/);
  assert.equal(x.s.orders.length, 0);
  assert.match(E.paid(x.s, x.cfg, 'ORD-101')[0].text, /confirmed/);
  assert.deepEqual(x.s.stock, [10, 5, 8, 3]); assert.equal(x.s.orders[0].total, 83500);
  assert.match(E.dispatch(x.s, 'ORD-101')[0].text, /on its way/); assert.equal(E.dispatch(x.s, 'ORD-101').length, 0);
});
test('a claimed payment never confirms an order', () => {
  const x = shop(); order(x);
  for (const t of ['I have paid', 'i don pay', 'see my receipt', 'I sent the money']) assert.match(x.say(t), /can't see the payment/);
  assert.equal(x.s.orders.length, 0);
});
test('paying twice or on a changed order does nothing', () => {
  const x = shop(); order(x); x.say('add 1 gele');
  assert.match(E.paid(x.s, x.cfg, 'ORD-101')[0].text, /no longer valid/); assert.equal(x.s.orders.length, 0);
  x.say('checkout'); x.say('Lekki'); x.say('Bola Ade, 1 Admiralty Way'); E.paid(x.s, x.cfg, 'ORD-102');
  E.paid(x.s, x.cfg, 'ORD-102'); assert.equal(x.s.orders.length, 1);
});
test('stock limits', () => {
  const x = shop(); assert.match(x.say('5 gele'), /only have 3/); assert.equal(x.s.cart[3], 3);
  x.say('1 more gele'); assert.equal(x.s.cart[3], 3);
});
test('questions, including mid-checkout', () => {
  const x = shop();
  assert.match(x.say('how much is the ankara?'), /₦18,000/); assert.deepEqual(x.s.cart, {});
  assert.match(x.say('do you deliver to Lekki?'), /₦4,000/); assert.match(x.say('what time do you close'), /7pm/);
  x.say('1 lace'); x.say('checkout'); x.say('ikeja');
  assert.match(x.say('do you open on sunday?'), /Monday[\s\S]*name and full/); assert.equal(x.s.step, 'details');
  assert.match(x.say('last price?'), /fixed/);
});
test('handover pauses the assistant until handed back', () => {
  const x = shop(); x.say('I want to speak to a person'); assert.equal(x.s.alerts.length, 1);
  assert.equal(x.say('hello'), ''); E.handBack(x.s); assert.match(x.say('hello'), /welcome/i);
});
test('remove and cancel', () => {
  const x = shop(); x.say('2 ankara and 1 lace'); x.say('remove lace'); assert.deepEqual(x.s.cart, { 0: 2 });
  x.say('cancel'); assert.deepEqual(x.s.cart, {});
});
test('every shop: product buttons add exactly one of that product', () => {
  for (const n in SHOPS) SHOPS[n].products.forEach((p, i) => { const x = shop(n); x.say('Add ' + p.name); assert.deepEqual(x.s.cart, { [i]: 1 }, p.name); });
});
