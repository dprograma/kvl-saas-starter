// Conversation engine: no page code, no network. Runs in the browser and in Node.
(function (root) {
  const STOP = new Set('the and for with yards yard pack packs plate plates bottle bottles tray trays bowl bowls litre litres size set small big large each one two per our your fresh'.split(' '));
  const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const naira = n => '₦' + Number(n).toLocaleString('en-NG');
  const stem = w => (w.length > 3 ? w.replace(/s$/, '') : w);
  const words = t => (t.toLowerCase().match(/[a-z]+|\d+/g) || []).map(stem);
  const nameWords = n => words(n).filter(w => /^[a-z]{3,}$/.test(w) && !STOP.has(w));
  const num = w => (/^\d+$/.test(w) ? +w : WORDS[w]);

  const create = cfg => ({ step: 'idle', cart: {}, area: null, pending: null, human: false, orders: [], alerts: [], seq: 101, stock: cfg.products.map(p => p.stock) });

  // "6 yards" in a product's name is its size, not how many the customer wants.
  // Finds products in a message, with a quantity when the customer gave one.
  function find(cfg, text) {
    for (const p of cfg.products) for (const size of p.name.toLowerCase().match(/\d+\s*[a-z]+/g) || []) text = text.toLowerCase().split(size).join(' ');
    // Each clause keeps its own numbers, so "ankara 2, lace 3" is not misread.
    const items = new Map(), vague = new Set();
    for (const part of text.split(/[,;\n&+]|\b(?:and|plus)\b/i)) {
      const r = clause(cfg, part);
      r.items.forEach(({ i, q }) => items.set(i, items.get(i) || q)); r.vague.forEach(i => vague.add(i));
    }
    return { items: [...items].map(([i, q]) => ({ i, q })), vague: items.size ? [] : [...vague] };
  }
  function clause(cfg, text) {
    const toks = words(text), keys = cfg.products.map(p => nameWords(p.name)), out = new Map(), used = new Set(), vague = new Set();
    const owners = toks.map(t => keys.flatMap((k, i) => (k.includes(t) ? [i] : [])));
    owners.forEach((o, at) => {
      if (!o.length) return;
      if (o.length > 1) { o.forEach(i => vague.add(i)); return; }
      const i = o[0];
      let q = null;
      for (let b = at - 1; b >= 0 && b >= at - 4; b--) {
        if (owners[b].length && !owners[b].includes(i)) break;
        const n = num(toks[b]);
        if (n && n <= 500 && !used.has(b)) { q = n; used.add(b); break; }
      }
      if (q === null && !out.get(i)) {
        const f = toks[at + 1] === 'x' ? at + 2 : at + 1, n = num(toks[f] || '');
        // "ankara 2" counts, "ankara 1 lace" does not: that number belongs to the lace.
        if (n && n <= 500 && !used.has(f) && !(owners[f + 1] || []).length) { q = n; used.add(f); }
      }
      out.set(i, out.get(i) || q);
    });
    return { items: [...out].map(([i, q]) => ({ i, q })), vague: out.size ? [] : [...vague] };
  }

  const count = s => Object.values(s.cart).reduce((a, b) => a + b, 0);
  const subtotal = (cfg, cart) => Object.entries(cart).reduce((a, [i, q]) => a + cfg.products[i].price * q, 0);
  const lines = (cfg, cart) => Object.entries(cart).map(([i, q]) => `${q} × ${cfg.products[i].name}: ${naira(cfg.products[i].price * q)}`).join('\n');
  const msg = (text, buttons) => ({ text, buttons: buttons || [] });
  const menu = (s, cfg) => msg('Here is what we have today:\n\n' + cfg.products.map((p, i) => `${p.name}: ${naira(p.price)}${s.stock[i] ? '' : ' (sold out)'}`).join('\n') + '\n\nTell me what you want, for example "2 ' + nameWords(cfg.products[0].name)[0] + '".', cfg.products.map((p, i) => (s.stock[i] ? 'Add ' + p.name : null)).filter(Boolean).slice(0, 3));
  const askArea = cfg => msg('Where should we deliver?\n\n' + cfg.areas.map(a => `${a.name}: ${naira(a.fee)}`).join('\n'), cfg.areas.map(a => a.name));
  const askDetails = () => msg('Please send your name and full delivery address in one message, for example "Bola Ade, 12 Allen Avenue".');
  const cartMsg = (s, cfg, lead) => msg(`${lead}\n\n${lines(cfg, s.cart)}\n\nSubtotal: ${naira(subtotal(cfg, s.cart))}`, ['Checkout', 'Add something else', 'Cancel order']);

  function resume(s, cfg) {
    if (s.step === 'area') return [askArea(cfg)];
    if (s.step === 'details') return [askDetails()];
    if (s.step === 'pay') return [msg('Your payment link is still open. I will confirm here as soon as the payment arrives.')];
    return [];
  }
  function reopen(s) { s.pending = null; if (s.step !== 'idle') s.step = 'idle'; }

  function add(s, cfg, items) {
    const notes = [], added = [];
    for (const { i, q } of items) {
      const p = cfg.products[i], have = s.cart[i] || 0, room = s.stock[i] - have, take = Math.min(q || 1, room);
      if (take > 0) { s.cart[i] = have + take; added.push(`${take} × ${p.name}`); }
      if (take < (q || 1)) notes.push(s.stock[i] === 0 ? `Sorry, ${p.name} is sold out.` : `We only have ${s.stock[i]} of ${p.name} left.`);
    }
    if (added.length) reopen(s);
    if (!count(s)) return [msg(notes.join('\n'), ['See products'])];
    return [cartMsg(s, cfg, [...notes, added.length ? `Added ${added.join(' and ')}. Your order so far:` : 'Your order so far:'].join('\n'))];
  }

  function toHuman(s, cfg, text) {
    s.human = true;
    s.alerts.unshift({ text });
    return [msg(`I have alerted the team at ${cfg.name}. A person will reply to you here shortly.`)];
  }

  function handle(s, cfg, raw) {
    const text = raw.trim(), t = text.toLowerCase();
    if (!text || s.human) return [];
    const has = re => re.test(t);
    const question = has(/\?|^(how|what|where|when|do|does|can|is|are)\b/);

    if (has(/\b(human|person|agent|manager|owner|speak|talk to|call me|complain|complaint|refund|damaged|wrong item)\b/)) return toHuman(s, cfg, text);
    if (has(/\bcancel\b/)) {
      if (!count(s)) return [msg('You have no open order to cancel.', ['See products'])];
      s.cart = {}; reopen(s);
      return [msg('Done, I have cancelled that order. Nothing was charged.', ['See products'])];
    }
    if (has(/\b(i('ve| have)? paid|i don pay|(have|just) (paid|sent|transferred)|i sent|payment (made|done|sent)|transferred|receipt|screenshot|alert)\b/)) {
      if (s.step === 'pay') return [{ ...msg('Thank you. I can\'t see the payment yet, so I won\'t confirm the order until it arrives. A screenshot is not enough, but the confirmation is automatic once the money lands.'), pay: s.pending }];
      const last = s.orders[0];
      return [msg(last ? `Your payment for order ${last.ref} is confirmed.` : 'I don\'t have an unpaid order from you yet. What would you like to buy?', last ? [] : ['See products'])];
    }

    // Free-text steps, unless the customer is asking something.
    if (s.step === 'area') {
      const tw = words(t), a = cfg.areas.find(x => t.includes(x.name.toLowerCase())) || cfg.areas.find(x => nameWords(x.name).some(w => tw.includes(w)));
      if (a) { s.area = a; s.step = 'details'; return [msg(`Delivery to ${a.name} is ${naira(a.fee)}.`), askDetails()]; }
    }
    if (s.step === 'details' && !question) {
      const parts = text.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
      if (parts.length < 2 || text.length < 10) return [msg('I need both your name and your address so the rider can find you.'), askDetails()];
      const total = subtotal(cfg, s.cart) + s.area.fee;
      s.pending = { ref: 'ORD-' + s.seq++, name: parts[0], address: parts.slice(1).join(', '), area: s.area.name, fee: s.area.fee, cart: { ...s.cart }, total };
      s.step = 'pay';
      return [{ ...msg(`Thank you, ${parts[0].split(' ')[0]}. Here is your order ${s.pending.ref}:\n\n${lines(cfg, s.cart)}\nDelivery to ${s.area.name}: ${naira(s.area.fee)}\n\nTotal: ${naira(total)}\n\nPay by card or transfer with this secure link:`), pay: s.pending }];
    }

    const { items, vague } = find(cfg, text);
    const wants = has(/\b(want|wan|buy|order|take|add|give|send|need|get|include)\b/), asksPrice = has(/\b(how much|price|cost|available|do you have|you get|una get|still have|in stock)\b/);
    if (has(/\b(remove|without|minus|don'?t want)\b/) && items.length) {
      const gone = items.filter(x => s.cart[x.i]);
      if (!gone.length) return [msg('That item is not in your order.'), ...resume(s, cfg)];
      gone.forEach(x => delete s.cart[x.i]); reopen(s);
      return [count(s) ? cartMsg(s, cfg, 'Removed. Your order so far:') : msg('Removed. Your order is now empty.', ['See products'])];
    }
    if (has(/\b(last price|discount|reduce|cheaper|negotiat\w*|too (much|cost|expensive))\b/)) return [msg('Our prices are fixed so that every customer pays the same. I can ask the owner if you are buying in bulk.', ['Talk to a person', 'See products']), ...resume(s, cfg)];
    if (items.length && asksPrice && !wants) return [msg(items.map(({ i }) => `${cfg.products[i].name} is ${naira(cfg.products[i].price)}. ${s.stock[i] ? `We have ${s.stock[i]} in stock.` : 'It is sold out right now.'}`).join('\n'), items.filter(x => s.stock[x.i]).map(x => 'Add ' + cfg.products[x.i].name)), ...resume(s, cfg)];
    if (items.length) return add(s, cfg, items);
    if (vague.length) return [msg('Which one do you mean?', vague.slice(0, 3).map(i => 'Add ' + cfg.products[i].name))];

    if (has(/\b(check ?out|pay|done|that'?s all|na (im|all)|proceed)\b/) && !question) {
      if (!count(s)) return [msg('Your order is empty. What would you like?', ['See products'])];
      if (s.step === 'pay') return [{ ...msg('Here is your payment link again:'), pay: s.pending }];
      if (s.step === 'idle') s.step = 'area';
      return resume(s, cfg);
    }
    if (has(/\b(deliver\w*|shipping|waybill|dispatch)\b/)) return [msg('Delivery fees:\n\n' + cfg.areas.map(a => `${a.name}: ${naira(a.fee)}`).join('\n') + `\n\n${cfg.delivery}`), ...resume(s, cfg).slice(0, s.step === 'area' ? 0 : 1)];
    if (has(/\b(open|close|closing|hours?|sunday|saturday)\b/)) return [msg(cfg.hours), ...resume(s, cfg)];
    if (has(/\b(where|location|address|shop|pick ?up)\b/)) return [msg(cfg.location), ...resume(s, cfg)];
    if (has(/\b(return|exchange)\b/)) return [msg(cfg.returns), ...resume(s, cfg)];
    if (has(/\b(pay|payment|transfer|card|account)\b/)) return [msg('You can pay by card or bank transfer through a secure link that I send when you check out.'), ...resume(s, cfg)];
    if (has(/\b(product|menu|list|catalog\w*|sell|see|something else|have|available|price|order|buy|wan|want)\b/)) return [menu(s, cfg)];
    if (has(/\b(thank\w*|thanks|ok|okay|nice|great)\b/)) return [msg('You are welcome.'), ...resume(s, cfg)];
    if (has(/\b(hi|hello|hey|good (morning|afternoon|evening|day)|how far|abeg|start)\b/)) return [msg(`Hello, welcome to ${cfg.name}. I can take your order, answer questions and send your payment link. What can I do for you?`, ['See products', 'Delivery fees', 'Talk to a person']), ...resume(s, cfg)];
    if (s.step !== 'idle') return [msg('Sorry, I did not get that.'), ...resume(s, cfg)];
    return [msg('I am not sure about that one. I can show you our products, or ask a person to help.', ['See products', 'Talk to a person'])];
  }

  // What a verified Paystack webhook would trigger in the live product.
  function paid(s, cfg, ref) {
    const o = s.pending;
    if (!o || o.ref !== ref) return [msg('That payment link is no longer valid because the order changed. Nothing was charged.')];
    Object.entries(o.cart).forEach(([i, q]) => (s.stock[i] -= q));
    s.orders.unshift({ ...o, status: 'paid' });
    s.cart = {}; s.area = null; reopen(s);
    return [msg(`Payment of ${naira(o.total)} received. Order ${o.ref} is confirmed.\n\n${cfg.delivery} I will message you here when it leaves.`)];
  }
  function declined(s) { return [{ ...msg('That payment did not go through, and you have not been charged. You can try again with the same link.'), pay: s.pending }]; }
  function dispatch(s, ref) {
    const o = s.orders.find(x => x.ref === ref);
    if (!o || o.status !== 'paid') return [];
    o.status = 'sent';
    return [msg(`Good news, ${o.name.split(' ')[0]}. Order ${o.ref} is on its way to ${o.address}.`)];
  }
  function handBack(s) { s.human = false; s.alerts = []; return [msg('I am back to help with your order.', count(s) ? ['Checkout', 'See products'] : ['See products'])]; }

  const api = { create, handle, paid, declined, dispatch, handBack, naira, lines, find };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
