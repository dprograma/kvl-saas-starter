// Conversation rules. No network, no database: the live app and the demo page both use this file.
// Each call returns one message, because WhatsApp charges per message sent.
(function (root) {
  const STOP = new Set('the and for with yards yard pack packs plate plates bottle bottles tray trays bowl bowls litre litres size set small big large each one two per our your fresh'.split(' '));
  const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const naira = n => '₦' + Number(n).toLocaleString('en-NG');
  const stem = w => (w.length > 3 ? w.replace(/s$/, '') : w);
  const words = t => (t.toLowerCase().match(/[\p{L}\p{M}]+|\d+/gu) || []).map(stem);
  const nameWords = n => words(n).filter(w => /^[\p{L}\p{M}]{3,}$/u.test(w) && !STOP.has(w));
  const num = w => (/^\d+$/.test(w) ? +w : WORDS[w]);
  const create = () => ({ step: 'idle', cart: {}, area: null, pending: null });

  // Finds products in a message, with a quantity when the customer gave one.
  // "6 yards" in a product's name is its size, not how many the customer wants.
  function find(cfg, text) {
    for (const p of cfg.products) for (const size of p.name.toLowerCase().match(/\d+\s*[a-z]+/g) || []) text = text.toLowerCase().split(size).join(' ');
    // Each clause keeps its own numbers, so "ankara 2, lace 3" is not misread.
    const items = new Map(), vague = new Set();
    for (const part of text.split(/[,;\n&+]|\b(?:and|plus)\b/i)) {
      const r = clause(cfg, part);
      r.items.forEach(({ p, q }) => items.set(p, items.get(p) || q)); r.vague.forEach(p => vague.add(p));
    }
    return { items: [...items].map(([p, q]) => ({ p, q })), vague: items.size ? [] : [...vague] };
  }
  function clause(cfg, text) {
    const toks = words(text), out = new Map(), used = new Set(), vague = new Set();
    const keys = cfg.products.map(p => [p, nameWords(p.name)]);
    const owners = toks.map(t => keys.filter(([, k]) => k.includes(t)).map(([p]) => p));
    owners.forEach((o, at) => {
      if (!o.length) return;
      if (o.length > 1) { o.forEach(p => vague.add(p)); return; }
      const p = o[0];
      let q = null;
      for (let b = at - 1; b >= 0 && b >= at - 4; b--) {
        if (owners[b].length && !owners[b].includes(p)) break;
        const n = num(toks[b]);
        if (n && n <= 500 && !used.has(b)) { q = n; used.add(b); break; }
      }
      if (q === null && !out.get(p)) {
        const f = toks[at + 1] === 'x' ? at + 2 : at + 1, n = num(toks[f] || '');
        // "ankara 2" counts, "ankara 1 lace" does not: that number belongs to the lace.
        if (n && n <= 500 && !used.has(f) && !(owners[f + 1] || []).length) { q = n; used.add(f); }
      }
      out.set(p, out.get(p) || q);
    });
    return { items: [...out].map(([p, q]) => ({ p, q })), vague: out.size ? [] : [...vague] };
  }
  // A product the assistant could not pick out from the others by name, if any.
  const confusing = cfg => cfg.products.find(p => { const f = find(cfg, p.name).items; return f.length !== 1 || f[0].p !== p; });

  const lineText = l => l.map(x => `${x.qty} × ${x.name}: ${naira(x.price * x.qty)}`).join('\n');
  const cartLines = (s, cfg) => cfg.products.filter(p => s.cart[p.id]).map(p => ({ id: p.id, name: p.name, price: p.price, qty: s.cart[p.id] }));
  const sum = l => l.reduce((a, x) => a + x.price * x.qty, 0);
  const msg = (text, buttons, more) => ({ text, buttons: buttons || [], ...more });
  const after = (m, next) => (next ? { ...next, text: m.text + '\n\n' + next.text } : m);
  const reopen = s => { s.pending = null; s.step = 'idle'; };

  const askArea = cfg => msg('Where should we deliver?\n\n' + cfg.areas.map(a => `${a.name}: ${naira(a.fee)}`).join('\n'), cfg.areas.map(a => a.name));
  const askDetails = cfg => msg(cfg.needPhone ? 'Please send your name, phone number and full delivery address in one message, for example "Bola Ade, 08030000000, 12 Allen Avenue".' : 'Please send your name and full delivery address in one message, for example "Bola Ade, 12 Allen Avenue".');
  const cartMsg = (s, cfg, lead) => { const l = cartLines(s, cfg); return msg(`${lead}\n\n${lineText(l)}\n\nSubtotal: ${naira(sum(l))}`, ['Checkout', 'Add something else', 'Cancel order']); };
  const menu = cfg => cfg.products.length ? msg('Here is what we have today:\n\n' + cfg.products.map(p => `${p.name}: ${naira(p.price)}${p.stock > 0 ? '' : ' (sold out)'}`).join('\n') + '\n\nTell me what you want, for example "2 ' + nameWords(cfg.products[0].name)[0] + '".', cfg.products.filter(p => p.stock > 0).slice(0, 10).map(p => 'Add ' + p.name))
    : msg('We have nothing listed right now. I can ask a person to help you.', ['Talk to a person']);

  // What the customer still has to do, repeated after a question is answered.
  function resume(s, cfg) {
    if (s.step === 'area') return askArea(cfg);
    if (s.step === 'details') return askDetails(cfg);
    if (s.step === 'pay') return msg('Your order is still waiting for payment:', [], { pay: s.pending });
    return null;
  }

  // Someone else may have bought the last one, or the owner may have removed a product.
  function fit(s, cfg) {
    const notes = [];
    for (const id of Object.keys(s.cart)) {
      const p = cfg.products.find(x => String(x.id) === id);
      if (!p) { delete s.cart[id]; notes.push('One item in your order is no longer sold, so I removed it.'); }
      else if (p.stock < s.cart[id]) { notes.push(p.stock > 0 ? `We now have only ${p.stock} of ${p.name}.` : `Sorry, ${p.name} has just sold out.`); if (p.stock > 0) s.cart[id] = p.stock; else delete s.cart[id]; }
    }
    return notes.join('\n');
  }

  function add(s, cfg, items) {
    const notes = [], added = [];
    for (const { p, q } of items) {
      const have = s.cart[p.id] || 0, take = Math.min(q || 1, Math.max(0, p.stock - have));
      if (take > 0) { s.cart[p.id] = have + take; added.push(`${take} × ${p.name}`); }
      if (take < (q || 1)) notes.push(p.stock > 0 ? `We only have ${p.stock} of ${p.name} left.` : `Sorry, ${p.name} is sold out.`);
    }
    if (added.length) reopen(s);
    if (!Object.keys(s.cart).length) return msg(notes.join('\n'), ['See products']);
    return cartMsg(s, cfg, [...notes, added.length ? `Added ${added.join(' and ')}. Your order so far:` : 'Your order so far:'].join('\n'));
  }

  const CLAIM = /\b(i('ve| have)? paid|i don pay|(have|just) (paid|sent|transferred)|i sent|payment (made|done|sent)|transferred|receipt|screenshot|alert)\b/i;

  // Returns one message, or null when a person is handling the chat.
  // cfg: name, products [{id, name, price, stock}], areas, hours, location, returns, delivery,
  //      faqs [{words, answer}], nextRef(), lastOrder {ref, status}, needPhone
  function handle(s, cfg, raw) {
    const text = raw.trim(), t = text.toLowerCase();
    if (!text || s.human) return null;
    const has = re => re.test(t), full = () => Object.keys(s.cart).length > 0;
    const question = has(/\?|^(how|what|where|when|do|does|can|is|are)\b/);

    if (has(/\b(human|person|agent|manager|owner|speak|talk to|call me|complain|complaint|refund|damaged|wrong item)\b/)) {
      s.human = text;
      return msg(`I have alerted the team at ${cfg.name}. A person will reply to you here.`);
    }
    if (has(/\bcancel\b/)) {
      if (!full()) return msg('You have no open order to cancel.', ['See products']);
      s.cart = {}; reopen(s);
      return msg('Done, I have cancelled that order. Please do not use its payment link.', ['See products']);
    }
    if (CLAIM.test(t)) {
      if (s.step === 'pay') return msg('Thank you. I can\'t see the payment yet, so I won\'t confirm the order until it arrives. A screenshot is not enough, but the confirmation is automatic once the money lands.', [], { pay: s.pending });
      return cfg.lastOrder ? msg(`Your payment for order ${cfg.lastOrder.ref} is confirmed.`) : msg('I don\'t have an unpaid order from you. What would you like to buy?', ['See products']);
    }
    if (has(/\b(track|status)\b|\bmy (order|package|goods)\b/)) {
      if (s.step === 'pay') return resume(s, cfg);
      if (cfg.lastOrder) return msg(cfg.lastOrder.status === 'sent' ? `Order ${cfg.lastOrder.ref} has been sent out.` : `Order ${cfg.lastOrder.ref} is paid and being prepared. ${cfg.delivery}`, ['Talk to a person']);
    }

    if (s.step === 'area') {
      const tw = words(t), a = cfg.areas.find(x => t.includes(x.name.toLowerCase())) || cfg.areas.find(x => nameWords(x.name).some(w => tw.includes(w)));
      if (a) { s.area = a; s.step = 'details'; return after(msg(`Delivery to ${a.name} is ${naira(a.fee)}.`), askDetails(cfg)); }
    }
    if (s.step === 'details' && !question) {
      const phone = (text.match(/\+?\d[\d ]{8,}\d/) || [''])[0].trim();
      const parts = (phone ? text.replace(phone, '') : text).split(/[,\n]/).map(x => x.trim()).filter(Boolean);
      if (parts.length < 2 || text.length < 10 || (cfg.needPhone && !phone)) return after(msg('I need all the details so the rider can find you.'), askDetails(cfg));
      const note = fit(s, cfg);
      if (note) { s.step = 'idle'; return full() ? cartMsg(s, cfg, note + '\nYour order is now:') : msg(note, ['See products']); }
      const lines = cartLines(s, cfg), total = sum(lines) + s.area.fee;
      s.pending = { ref: cfg.nextRef(), name: parts[0], phone, address: parts.slice(1).join(', '), area: s.area.name, fee: s.area.fee, lines, total };
      s.step = 'pay';
      return msg(`Thank you, ${parts[0].split(' ')[0]}. Here is your order ${s.pending.ref}:\n\n${lineText(lines)}\nDelivery to ${s.area.name}: ${naira(s.area.fee)}\n\nTotal: ${naira(total)}\n\nPay by card or transfer with this secure link:`, [], { pay: s.pending });
    }

    const { items, vague } = find(cfg, text);
    const wants = has(/\b(want|wan|buy|order|take|add|give|send|need|get|include)\b/), asksPrice = has(/\b(how much|price|cost|available|do you have|you get|una get|still have|in stock)\b/);
    if (has(/\b(remove|without|minus|don'?t want)\b/) && items.length) {
      const gone = items.filter(x => s.cart[x.p.id]);
      if (!gone.length) return after(msg('That item is not in your order.'), resume(s, cfg));
      gone.forEach(x => delete s.cart[x.p.id]); reopen(s);
      return full() ? cartMsg(s, cfg, 'Removed. Your order so far:') : msg('Removed. Your order is now empty.', ['See products']);
    }
    const faq = !wants && (cfg.faqs || []).find(f => f.words.split(',').map(w => w.trim().toLowerCase()).some(w => w && (' ' + words(t).join(' ') + ' ').includes(' ' + words(w).join(' ') + ' ')));
    if (faq) return after(msg(faq.answer), resume(s, cfg));
    if (has(/\b(last price|discount|reduce|cheaper|negotiat\w*|too (much|cost|expensive))\b/)) return after(msg('Our prices are fixed so that every customer pays the same. I can ask the owner if you are buying in bulk.', ['Talk to a person', 'See products']), resume(s, cfg));
    if (items.length && asksPrice && !wants) return after(msg(items.map(({ p }) => `${p.name} is ${naira(p.price)}. ${p.stock > 0 ? `We have ${p.stock} in stock.` : 'It is sold out right now.'}`).join('\n'), items.filter(x => x.p.stock > 0).map(x => 'Add ' + x.p.name)), resume(s, cfg));
    if (items.length) return add(s, cfg, items);
    if (vague.length) return msg('Which one do you mean?', vague.slice(0, 10).map(p => 'Add ' + p.name));

    if (has(/\b(check ?out|pay|done|that'?s all|na (im|all)|proceed)\b/) && !question) {
      if (!full()) return msg('Your order is empty. What would you like?', ['See products']);
      if (s.step === 'pay') return msg('Here is your payment link again:', [], { pay: s.pending });
      if (s.step === 'idle') {
        const note = fit(s, cfg);
        if (note) return full() ? cartMsg(s, cfg, note + '\nYour order is now:') : msg(note, ['See products']);
        s.step = 'area';
      }
      return resume(s, cfg);
    }
    if (has(/\b(deliver\w*|shipping|waybill|dispatch)\b/)) {
      const m = msg('Delivery fees:\n\n' + cfg.areas.map(a => `${a.name}: ${naira(a.fee)}`).join('\n') + `\n\n${cfg.delivery}`);
      return s.step === 'area' ? { ...m, buttons: askArea(cfg).buttons } : after(m, resume(s, cfg));
    }
    if (has(/\b(open|close|closing|hours?|sunday|saturday)\b/)) return after(msg(cfg.hours), resume(s, cfg));
    if (has(/\b(where|location|address|shop|pick ?up)\b/)) return after(msg(cfg.location), resume(s, cfg));
    if (has(/\b(return|exchange)\b/)) return after(msg(cfg.returns), resume(s, cfg));
    if (has(/\b(pay|payment|transfer|card|account)\b/)) return after(msg('You can pay by card or bank transfer through a secure link that I send when you check out.'), resume(s, cfg));
    if (has(/\b(products?|menu|list|catalog\w*|sell|see|something else|have|available|price|order|buy|wan|want)\b/)) return menu(cfg);
    if (has(/\b(thank\w*|ok|okay|nice|great)\b/)) return after(msg('You are welcome.'), resume(s, cfg));
    if (has(/\b(hi|hello|hey|good (morning|afternoon|evening|day)|how far|abeg|start)\b/)) return after(msg(`Hello, welcome to ${cfg.name}. I can take your order, answer questions and send your payment link. What can I do for you?`, ['See products', 'Delivery fees', 'Talk to a person']), resume(s, cfg));
    if (s.step !== 'idle') return after(msg('Sorry, I did not get that.'), resume(s, cfg));
    return msg('I am not sure about that one. I can show you our products, or ask a person to help.', ['See products', 'Talk to a person']);
  }

  const say = {
    paid: (o, cfg) => msg(`Payment of ${naira(o.total)} received. Order ${o.ref} is confirmed.\n\n${cfg.delivery} I will message you here when it leaves.`),
    review: o => msg(`We have received your payment of ${naira(o.total)} for order ${o.ref}. A person will confirm the details with you here.`),
    sent: o => msg(`Good news, ${o.name.split(' ')[0]}. Order ${o.ref} is on its way to ${o.address}.`),
    back: s => msg('I am back to help with your order.', Object.keys(s.cart).length ? ['Checkout', 'See products'] : ['See products']),
    declined: o => msg('That payment did not go through, and you have not been charged. You can try again with the same link.', [], { pay: o }),
  };
  const done = s => { s.cart = {}; s.area = null; reopen(s); };

  const api = { create, handle, find, confusing, say, done, naira, lineText, CLAIM };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
