// Joins the conversation rules to the database, WhatsApp and Paystack.
const crypto = require('node:crypto');
const Engine = require('./engine');
const HOUR = 3600e3, HOLD = 30 * 60e3, DAY = 24 * HOUR;

module.exports = function flow({ db, wa, pay, env, now = Date.now, log = console.error, notify = async () => {} }) {
  const queues = new Map();
  // One customer's events run one at a time, in order.
  function queue(id, fn) {
    const p = (queues.get(id) || Promise.resolve()).then(fn).catch(e => log('Customer', id, e));
    queues.set(id, p); p.then(() => { if (queues.get(id) === p) queues.delete(id); });
    return p;
  }
  const customer = id => db.get('SELECT * FROM customers WHERE id=?', id);
  const session = c => ({ ...Engine.create(), ...JSON.parse(c.session || '{}') });
  const save = (c, s) => db.run('UPDATE customers SET session=?, human=? WHERE id=?', JSON.stringify({ ...s, human: undefined }), s.human || null, c.id);

  // Stock that other customers' unpaid orders are holding is not offered, for 30 minutes.
  function config(c) {
    const held = {};
    for (const o of db.all("SELECT lines FROM orders WHERE status='pending' AND test=0 AND customer_id<>? AND at>?", c.id, now() - HOLD)) for (const l of JSON.parse(o.lines)) held[l.id] = (held[l.id] || 0) + l.qty;
    return {
      ...db.shop(), products: db.all('SELECT * FROM products ORDER BY id').map(p => ({ ...p, stock: Math.max(0, p.stock - (held[p.id] || 0)) })),
      needPhone: !c.phone && !c.test, lastOrder: db.get("SELECT ref, status FROM orders WHERE customer_id=? AND status IN ('paid','sent') ORDER BY id DESC LIMIT 1", c.id),
      nextRef: () => { const n = (db.setting('seq') || 1000) + 1; db.setting('seq', n); return 'ORD-' + n; },
    };
  }

  async function send(c, m, who = 'bot') {
    if (!m) return null;
    const { lastInsertRowid: id } = db.run('INSERT INTO messages(customer_id, who, text, extra, at) VALUES(?,?,?,?,?)', c.id, who, m.text, JSON.stringify({ buttons: m.buttons, pay: m.pay && m.pay.ref, url: m.payUrl }), now());
    if (c.test) return null;
    try {
      if (!wa.ready) throw new Error('WhatsApp is not connected yet.');
      if (now() - (customer(c.id).last_in || 0) > DAY) throw new Error('WhatsApp only allows this within 24 hours of the customer\'s last message.');
      db.run('UPDATE messages SET wa_id=? WHERE id=?', await wa.send(c, m) || null, id);
      return null;
    } catch (e) { db.run('UPDATE messages SET error=? WHERE id=?', e.message, id); return e.message; }
  }
  function needPerson(c, why) { db.run('UPDATE customers SET human=? WHERE id=?', why, c.id); if (!c.test) notify('A customer needs you', 'Open the console to reply.'); }

  // Returns the customer's row, linking a phone number and a WhatsApp user id when both are known.
  function who({ userId, phone, name }) {
    return db.tx(() => {
      const a = userId && db.get('SELECT * FROM customers WHERE user_id=?', userId), b = phone && db.get('SELECT * FROM customers WHERE phone=?', phone);
      let c = a || b;
      const moved = b && userId && b.user_id && b.user_id !== userId; // The number now belongs to someone else.
      if (moved) db.run('UPDATE customers SET phone=NULL WHERE id=?', b.id);
      if (moved && !a) c = null;
      if (a && b && a.id !== b.id && !moved) { // The same person, seen first by id and then by number.
        for (const t of ['messages', 'orders']) db.run(`UPDATE ${t} SET customer_id=? WHERE customer_id=?`, a.id, b.id);
        db.run('DELETE FROM customers WHERE id=?', b.id);
      }
      if (!c) c = { id: db.run('INSERT INTO customers(user_id, phone, name) VALUES(?,?,?)', userId || null, phone || null, name || '').lastInsertRowid };
      db.run('UPDATE customers SET user_id=COALESCE(?,user_id), phone=COALESCE(?,phone), name=COALESCE(NULLIF(?,\'\'),name) WHERE id=?', userId || null, phone || null, name || '', c.id);
      return customer(c.id);
    });
  }

  // Saves the message before the webhook is answered, so a restart can't lose it.
  function receive(m) {
    if (db.get('SELECT 1 FROM messages WHERE wa_id=?', m.id)) return null;
    const c = who(m), media = !['text', 'button', 'interactive'].includes(m.type);
    const text = m.text || (media ? `[${m.type}]` : '');
    const id = db.run('INSERT INTO messages(customer_id, who, text, extra, wa_id, done, at) VALUES(?,?,?,?,?,0,?)', c.id, 'customer', text, JSON.stringify({ type: m.type }), m.id, now()).lastInsertRowid;
    db.run('UPDATE customers SET last_in=? WHERE id=?', now(), c.id);
    return queue(c.id, () => answer(id));
  }
  async function answer(messageId) {
    const m = db.get('SELECT * FROM messages WHERE id=?', messageId);
    if (!m || m.done) return;
    db.run('UPDATE messages SET done=1 WHERE id=?', m.id);
    await respond(customer(m.customer_id), m.text, JSON.parse(m.extra || '{}').type);
  }

  async function respond(c, text, type = 'text') {
    if (c.human) return;
    const s = session(c);
    let order = s.pending && db.get('SELECT * FROM orders WHERE ref=?', s.pending.ref);
    if (s.pending && (!order || order.status !== 'pending')) { s.pending = null; s.step = 'idle'; order = null; }
    const image = type === 'image' || type === 'document';
    if (!['text', 'button', 'interactive'].includes(type) && !(image && order)) {
      if (text.startsWith('[')) return void await send(c, { text: 'I can only read text messages. Please type what you need, or ask for a person.', buttons: ['See products', 'Talk to a person'] });
    } else if (image && order) text = 'receipt'; // A payment screenshot is a claim, not proof.
    if (order && !c.test && Engine.CLAIM.test(text) && await checkOrder(order)) return;

    const cfg = config(c), before = s.pending && s.pending.ref, m = Engine.handle(s, cfg, text);
    if (!m) return;
    const after = s.pending && s.pending.ref;
    db.tx(() => {
      if (before && before !== after) db.run("UPDATE orders SET status='changed' WHERE ref=? AND status='pending'", before);
      if (after && after !== before) { const p = s.pending; db.run('INSERT INTO orders(ref, customer_id, name, phone, address, area, fee, lines, total, test, at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', p.ref, c.id, p.name, p.phone || c.phone || '', p.address, p.area, p.fee, JSON.stringify(p.lines), p.total, c.test, now()); }
      save(c, s);
    });
    if (s.human && !c.test) notify('A customer needs you', 'Open the console to reply.');
    if (m.pay && !c.test) {
      try { m.payUrl = await linkFor(m.pay.ref); m.payLabel = 'Pay ' + Engine.naira(m.pay.total); } catch (e) {
        log('Payment link', m.pay.ref, e.message);
        needPerson(c, `Payment link failed for ${m.pay.ref}: ${e.message}`);
        return void await send(c, { text: `I have saved your order ${m.pay.ref}, but I can't create the payment link right now. I have alerted the team and a person will reply to you here.` });
      }
    }
    await send(c, m);
  }

  async function linkFor(ref) {
    const o = db.get('SELECT * FROM orders WHERE ref=?', ref);
    if (o.url) return o.url;
    if (!pay.ready) throw new Error('Paystack is not connected yet.');
    const reference = `${ref}-${crypto.randomBytes(8).toString('hex')}`;
    db.run('INSERT INTO payments(reference, order_id, at) VALUES(?,?,?)', reference, o.id, now());
    const url = await pay.link({ reference, total: o.total, ref });
    db.run('UPDATE orders SET url=? WHERE id=?', url, o.id);
    return url;
  }

  // The only place an order becomes paid. Needs Paystack's own answer, never a customer's word.
  async function settle(reference, result) {
    const done = db.tx(() => {
      const p = db.get('SELECT * FROM payments WHERE reference=?', reference);
      if (!p || p.status !== 'pending' || result.status !== 'success') return null;
      const o = db.get('SELECT * FROM orders WHERE id=?', p.order_id), flags = [];
      if (result.currency !== 'NGN' || result.amount < o.total * 100) {
        db.run("UPDATE payments SET status='wrong', amount=? WHERE reference=?", result.amount, reference);
        db.run('UPDATE orders SET flag=? WHERE id=?', `Paystack received ${result.currency} ${result.amount / 100}, not ${Engine.naira(o.total)}.`, o.id);
        return { o, review: true };
      }
      db.run("UPDATE payments SET status='paid', amount=? WHERE reference=?", result.amount, reference);
      if (o.status === 'paid' || o.status === 'sent') { db.run('UPDATE orders SET flag=? WHERE id=?', 'The customer paid twice. Refund one payment in Paystack.', o.id); return { o, review: true }; }
      if (o.status === 'changed') flags.push('The customer changed or cancelled this order before paying. Check what they want.');
      if (!o.test) for (const l of JSON.parse(o.lines)) {
        const item = db.get('SELECT * FROM products WHERE id=?', l.id);
        if (!item || item.stock < l.qty) flags.push(`Not enough ${l.name} in stock.`);
        if (item) db.run('UPDATE products SET stock=? WHERE id=?', Math.max(0, item.stock - l.qty), l.id);
      }
      db.run("UPDATE orders SET status='paid', paid_at=?, flag=? WHERE id=?", now(), flags.join(' ') || null, o.id);
      const c = customer(o.customer_id), s = session(c);
      if (s.pending && s.pending.ref === o.ref) { Engine.done(s); s.human = c.human; save(c, s); }
      return { o, review: flags.length > 0 };
    });
    if (!done) return false;
    const c = customer(done.o.customer_id);
    if (done.review) needPerson(c, `Check order ${done.o.ref}`);
    else if (!c.test) notify('New paid order', `${done.o.ref}, ${Engine.naira(done.o.total)}`);
    await send(c, done.review ? Engine.say.review(done.o) : Engine.say.paid(done.o, db.shop()));
    return true;
  }
  async function verify(reference) { try { return await settle(reference, await pay.verify(reference)); } catch (e) { log('Verify', reference, e.message); return false; } }
  async function checkOrder(o) { let hit = false; for (const p of db.all("SELECT reference FROM payments WHERE order_id=? AND status='pending'", o.id)) hit = await verify(p.reference) || hit; return hit; }
  const paymentEvent = reference => { const r = db.get('SELECT o.customer_id id FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.reference=?', reference); return r ? queue(r.id, () => verify(reference)) : null; };

  // Catches payments whose webhook never arrived, and lets go of old unpaid orders.
  async function sweep() {
    for (const p of db.all("SELECT p.reference FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.status='pending' AND o.test=0 AND p.at>?", now() - 3 * DAY)) await paymentEvent(p.reference);
    db.run("UPDATE orders SET status='expired' WHERE status='pending' AND at<?", now() - DAY);
  }
  const recover = () => Promise.all(db.all('SELECT id, customer_id FROM messages WHERE done=0 ORDER BY id').map(m => queue(m.customer_id, () => answer(m.id))));

  async function markSent(ref) {
    const o = db.get('SELECT * FROM orders WHERE ref=?', ref);
    if (!o || db.run("UPDATE orders SET status='sent', sent_at=? WHERE id=? AND status='paid'", now(), o.id).changes !== 1) return 'That order is not waiting to be sent.';
    const c = customer(o.customer_id);
    if (!c.test && env.WHATSAPP_SENT_TEMPLATE && now() - (c.last_in || 0) > DAY) {
      const text = Engine.say.sent(o).text;
      try { const id = await wa.template(c, env.WHATSAPP_SENT_TEMPLATE, env.WHATSAPP_TEMPLATE_LANGUAGE || 'en', [o.name.split(' ')[0], o.ref, o.address]); db.run('INSERT INTO messages(customer_id, who, text, wa_id, at) VALUES(?,?,?,?,?)', c.id, 'bot', text, id || null, now()); return null; } catch (e) { return `Marked as sent, but the customer was not told: ${e.message}`; }
    }
    const error = await send(c, Engine.say.sent(o));
    return error && `Marked as sent, but the customer was not told: ${error}`;
  }
  const reply = (id, text) => send(customer(id), { text }, 'owner');
  const takeOver = id => db.run('UPDATE customers SET human=? WHERE id=? AND human IS NULL', 'You took over this chat', id);
  function handBack(id) { return queue(id, async () => { const c = customer(id); if (!c || !c.human) return; db.run('UPDATE customers SET human=NULL WHERE id=?', id); await send(c, Engine.say.back(session(c))); }); }

  // Removes a person's details and keeps the sale itself, for the shop's records.
  const forget = id => db.tx(() => {
    db.run('DELETE FROM messages WHERE customer_id=?', id);
    db.run("UPDATE orders SET name='Deleted customer', phone='', address='' WHERE customer_id=?", id);
    db.run("UPDATE customers SET user_id=NULL, phone=NULL, name='Deleted customer', session=NULL, human=NULL WHERE id=?", id);
  });

  // The console's practice chat: same rules, no WhatsApp, no real money, no stock change.
  const tester = () => db.get('SELECT * FROM customers WHERE test=1') || (db.run("INSERT INTO customers(name, test) VALUES('Practice chat', 1)"), db.get('SELECT * FROM customers WHERE test=1'));
  const test = {
    id: () => tester().id,
    say: text => { const c = tester(); db.run('INSERT INTO messages(customer_id, who, text, at) VALUES(?,?,?,?)', c.id, 'customer', text, now()); return queue(c.id, () => respond(customer(c.id), text)); },
    pay: ref => { const o = db.get('SELECT * FROM orders WHERE ref=? AND test=1 AND status=\'pending\'', ref); if (!o) return null; const r = 'practice-' + ref; db.run('INSERT OR IGNORE INTO payments(reference, order_id, at) VALUES(?,?,?)', r, o.id, now()); return queue(o.customer_id, () => settle(r, { status: 'success', amount: o.total * 100, currency: 'NGN' })); },
    reset: () => db.run('DELETE FROM customers WHERE test=1'),
  };
  return { receive, paymentEvent, sweep, recover, markSent, reply, takeOver, handBack, forget, test, failed: f => db.run('UPDATE messages SET error=? WHERE wa_id=?', f.error, f.id), idle: () => Promise.all(queues.values()) };
};
