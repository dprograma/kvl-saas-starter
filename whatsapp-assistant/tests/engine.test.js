const test = require('node:test'), assert = require('node:assert');
const E = require('../app/engine.js'), SHOPS = require('./shops.js');
const shop = (n = 'Fashion') => { const cfg = structuredClone(SHOPS[n]); cfg.products.forEach((p, i) => (p.id = i)); let k = 101; cfg.nextRef = () => 'ORD-' + k++; cfg.faqs = [{ words: 'wholesale, bulk order', answer: 'Wholesale starts at 10 pieces.' }]; const s = E.create(); return { cfg, s, say: t => E.handle(s, cfg, t)?.text ?? null }; };
const order = x => { x.say('2 ankara and 1 lace'); x.say('checkout'); x.say('Yaba'); return x.say('Bola Ade, 12 Herbert Macaulay Way'); };

test('reads quantities in several word orders', () => {
  const x = shop(), q = t => E.find(x.cfg, t).items.map(i => [i.p.id, i.q]);
  for (const [t, want] of [['2 ankara and 1 lace', [[0, 2], [1, 1]]], ['ankara 2, lace 3', [[0, 2], [1, 3]]], ['abeg I wan buy three gele', [[3, 3]]], ['ankara x2', [[0, 2]]], ['cord lace', [[1, null]]], ['Add Ankara, 6 yards', [[0, null]]], ['2 ankara 1 lace', [[0, 2], [1, 1]]]]) assert.deepEqual(q(t), want, t);
});
test('a full order has the right total', () => { const x = shop(); assert.match(order(x), /₦83,500/); assert.equal(x.s.pending.total, 83500); });
test('a claimed payment never confirms an order', () => { const x = shop(); order(x); for (const t of ['I have paid', 'i don pay', 'see my receipt', 'I sent the money']) assert.match(x.say(t), /can't see the payment/); });
test('changing an order closes its payment', () => { const x = shop(); order(x); x.say('add 1 gele'); assert.equal(x.s.pending, null); x.say('checkout'); x.say('Lekki'); x.say('Bola Ade, 1 Admiralty Way'); assert.equal(x.s.pending.ref, 'ORD-102'); });
test('stock limits', () => { const x = shop(); assert.match(x.say('5 gele'), /only have 3/); x.say('1 more gele'); assert.equal(x.s.cart[3], 3); });
test('stock that sells out before checkout is caught', () => { const x = shop(); x.say('3 gele'); x.say('checkout'); x.say('Yaba'); x.cfg.products[3].stock = 1; assert.match(x.say('Bola Ade, 12 Allen Avenue'), /only 1/); assert.equal(x.s.pending, null); });
test('a product removed by the owner leaves the order', () => { const x = shop(); x.say('3 gele'); x.cfg.products.pop(); assert.match(x.say('checkout'), /no longer sold/); });
test('questions, including mid-checkout', () => {
  const x = shop(); assert.match(x.say('how much is the ankara?'), /₦18,000/); assert.deepEqual(x.s.cart, {});
  assert.match(x.say('do you deliver to Lekki?'), /₦4,000/); assert.match(x.say('what time do you close'), /7pm/); assert.match(x.say('do you do wholesale?'), /10 pieces/);
  x.say('1 lace'); x.say('checkout'); x.say('ikeja'); assert.match(x.say('do you open on sunday?'), /Monday[\s\S]*name and full/); assert.equal(x.s.step, 'details'); assert.match(x.say('last price?'), /fixed/);
});
test('asks for a phone number only when WhatsApp hides it', () => { const x = shop(); x.cfg.needPhone = true; x.say('1 lace'); x.say('checkout'); x.say('yaba'); assert.match(x.say('Bola Ade, 12 Allen Avenue'), /all the details/); x.say('Bola Ade, 0803 000 0000, 12 Allen Avenue'); assert.deepEqual([x.s.pending.phone, x.s.pending.address], ['0803 000 0000', '12 Allen Avenue']); });
test('handover pauses the assistant', () => { const x = shop(); x.say('I want to speak to a person'); assert.ok(x.s.human); assert.equal(x.say('hello'), null); });
test('remove and cancel', () => { const x = shop(); x.say('2 ankara and 1 lace'); x.say('remove lace'); assert.deepEqual(x.s.cart, { 0: 2 }); x.say('cancel'); assert.deepEqual(x.s.cart, {}); });
test('every product button adds exactly one of that product', () => { for (const n in SHOPS) SHOPS[n].products.forEach((p, i) => { const x = shop(n); x.say('Add ' + p.name); assert.deepEqual(x.s.cart, { [i]: 1 }, p.name); }); });
test('spots product names it could not tell apart', () => { assert.equal(E.confusing({ products: [{ name: 'Red shoe' }, { name: 'Blue shoe' }] }), undefined); assert.ok(E.confusing({ products: [{ name: 'Shoe' }, { name: 'Blue shoe' }] })); assert.ok(E.confusing({ products: [{ name: '6 x 4' }] })); });
