{
const $ = id => document.getElementById(id), { naira } = Engine, KEY = 'shop-demo-v1';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const clone = x => JSON.parse(JSON.stringify(x));
let cfg, s, log, seen = 0, run = 0, paying = null;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, still ? ms / 3 : ms));

function load() { try { const c = JSON.parse(localStorage.getItem(KEY)); if (c && c.products.length && c.areas.length) return c; } catch (e) {} return clone(SHOPS.Fashion); }
function bot(msgs) { msgs.forEach(m => log.push({ who: 'b', ...clone(m) })); }
function customer(text) { log.push({ who: 'c', text }); bot(Engine.handle(s, cfg, text)); }
function start() {
  run++; s = Engine.create(cfg); log = []; seen = 0;
  customer('Good afternoon'); customer('How much is the ' + cfg.products[0].name + '?'); draw();
}
function tab(t) { document.body.dataset.tab = t; if (t === 'owner') seen = s.orders.length + s.alerts.length; if (t === 'setup') fill(cfg); draw(); }

function draw() {
  $('shop').textContent = cfg.name; $('face').textContent = cfg.name[0].toUpperCase();
  $('status').textContent = s.human ? 'Waiting for a person' : 'Assistant is online';
  $('log').replaceChildren(...log.map(m => {
    const d = el('div', 'm ' + m.who); if (m.who === 'o') d.append(el('small', '', 'Reply from the owner'));
    d.append(document.createTextNode(m.text));
    if (m.pay) { const live = s.pending && s.pending.ref === m.pay.ref, done = s.orders.some(o => o.ref === m.pay.ref), b = el('button', live ? 'main' : '', live ? 'Pay ' + naira(m.pay.total) : done ? 'Paid' : 'Link expired'); b.disabled = !live; b.onclick = () => openPay(m.pay); d.append(b); }
    return d;
  }));
  $('log').scrollTop = 1e6;
  const last = log[log.length - 1];
  $('quick').replaceChildren(...((last && last.who === 'b' && last.buttons) || []).map(t => { const b = el('button', '', t); b.onclick = () => { run++; customer(t); draw(); }; return b; }));

  const sales = s.orders.reduce((a, o) => a + o.total, 0);
  $('nums').replaceChildren(...[[naira(sales), 'Paid today'], [s.orders.length, 'Paid orders'], [s.orders.filter(o => o.status === 'paid').length, 'To send out']].map(([n, l]) => { const d = el('div'); d.append(el('b', '', n), el('span', '', l)); return d; }));
  const a = $('alert'), key = s.human ? 'on' + s.alerts.length : '';
  if (a.dataset.k !== key) { a.dataset.k = key; a.replaceChildren(); if (s.human) {
    const box = el('div', 'alert'), f = el('form'), i = el('input'), b = el('button', 'main', 'Reply'), h = el('button', '', 'Hand back to assistant');
    i.id = 'reply'; i.placeholder = 'Reply as the owner'; i.setAttribute('aria-label', 'Reply as the owner'); h.type = 'button';
    f.onsubmit = e => { e.preventDefault(); if (!i.value.trim()) return; log.push({ who: 'o', text: i.value.trim() }); i.value = ''; draw(); };
    h.onclick = () => { bot(Engine.handBack(s)); draw(); };
    f.append(i, b, h); box.append(el('b', '', 'A customer needs you'), el('p', '', '“' + s.alerts[0].text + '”'), f); a.append(box);
  } }
  $('orders').replaceChildren(...(s.orders.length ? s.orders.map(o => {
    const r = el('div', 'ord'), l = el('div'), m = el('div'); l.append(el('strong', '', o.name + ', ' + o.ref), el('p', '', Engine.lines(cfg, o.cart)), el('p', 'sub', o.address + ' (' + o.area + ')'));
    m.append(el('strong', '', naira(o.total)), el('br'));
    if (o.status === 'paid') { const b = el('button', 'main', 'Mark as sent'); b.onclick = () => { bot(Engine.dispatch(s, o.ref)); draw(); }; m.append(b); } else m.append(el('span', 'sub', 'Sent, customer told'));
    r.append(l, m); return r;
  }) : [el('p', 'sub', s.pending ? `${s.pending.ref} for ${naira(s.pending.total)} is waiting for payment. It appears here once paid.` : 'Paid orders appear here. Order something in the chat to see one.')]));
  $('stock').replaceChildren(...cfg.products.map((p, i) => { const r = el('div', 'stock' + (s.stock[i] <= 3 ? ' low' : '')), t = el('i'), f = el('b'); f.style.width = (p.stock ? s.stock[i] / p.stock * 100 : 0) + '%'; t.append(f); r.append(el('span', '', p.name), t, el('span', '', s.stock[i] ? s.stock[i] + ' left' : 'Sold out')); return r; }));
  const t = document.body.dataset.tab, n = s.orders.length + s.alerts.length; if (t === 'owner') seen = n;
  $('badge').hidden = n <= seen; $('badge').textContent = n - seen;
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t));
}

function openPay(p) { paying = p.ref; $('payfor').textContent = `${cfg.name}, order ${p.ref}`; $('paysum').textContent = naira(p.total); $('pay').showModal(); }
function settle(ok) { $('pay').close(); bot(ok ? Engine.paid(s, cfg, paying) : Engine.declined(s)); draw(); }
$('ok').onclick = () => settle(true); $('bad').onclick = () => settle(false); $('later').onclick = () => $('pay').close();

async function play() {
  tab('chat'); start(); const me = run;
  const has = i => cfg.products[i] && cfg.products[i].stock > 0, pick = [0, 1].filter(has), list = pick.length ? pick : [cfg.products.findIndex(p => p.stock > 0)];
  if (list[0] < 0) return;
  const steps = [...list.map(i => 'Add ' + cfg.products[i].name), 'Checkout', cfg.areas[0].name, 'Bola Ade, 12 Allen Avenue', 'I have paid'];
  for (const t of steps) { await wait(1500); if (me !== run) return; customer(t); draw(); }
  await wait(2200); if (me !== run || !s.pending) return; openPay(s.pending);
  await wait(1800); if (me !== run || !$('pay').open) return; settle(true);
  await wait(1800); if (me !== run) return; tab('owner');
}
$('play').onclick = play; $('reset').onclick = () => { start(); tab('chat'); };
$('edit').onclick = () => tab('setup'); $('close').onclick = () => tab('chat');
document.querySelectorAll('nav button').forEach(b => (b.onclick = () => tab(b.dataset.t)));
$('send').onsubmit = e => { e.preventDefault(); const t = $('msg').value.trim(); if (!t) return; run++; $('msg').value = ''; customer(t); draw(); };

const F = ['name', 'hours', 'location', 'returns', 'delivery'];
function fill(c) { F.forEach(k => ($('f-' + k).value = c[k])); $('f-products').value = c.products.map(p => `${p.name} | ${p.price} | ${p.stock}`).join('\n'); $('f-areas').value = c.areas.map(a => `${a.name} | ${a.fee}`).join('\n'); $('err').textContent = ''; }
$('presets').append(...Object.keys(SHOPS).map(k => { const b = el('button', '', k); b.type = 'button'; b.onclick = () => fill(SHOPS[k]); return b; }));
$('cfg').onsubmit = e => {
  e.preventDefault();
  const n = v => { const d = (v || '').replace(/[₦,\s]/g, ''); return /^\d+$/.test(d) ? +d : NaN; }, rows = id => $(id).value.split('\n').filter(l => l.trim()).map(l => l.split('|').map(x => x.trim()));
  const c = { products: rows('f-products').map(([name, p, q]) => ({ name, price: n(p), stock: q ? n(q) : 10 })), areas: rows('f-areas').map(([name, f]) => ({ name, fee: n(f) })) };
  F.forEach(k => (c[k] = $('f-' + k).value.trim()));
  const fail = t => { $('err').textContent = t; };
  if (!c.name) return fail('Add the shop name.');
  const badP = c.products.find(p => !p.name || !(p.price > 0) || isNaN(p.stock)); if (!c.products.length || badP) return fail(badP ? `Check this product line: ${badP.name || 'no name'}. It should look like Ankara | 18000 | 12.` : 'Add at least one product.');
  // Every product needs a word of its own, or the assistant can't tell them apart.
  const lost = c.products.find((p, i) => { const f = Engine.find(c, p.name).items; return f.length !== 1 || f[0].i !== i; }); if (lost) return fail(`Give "${lost.name}" a word that no other product uses, so the assistant can tell them apart.`);
  const badA = c.areas.find(a => !a.name || isNaN(a.fee)); if (!c.areas.length || badA) return fail(badA ? `Check this area line: ${badA.name || 'no name'}. It should look like Yaba | 2500.` : 'Add at least one delivery area.');
  cfg = c; try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {} start(); tab('chat');
};
cfg = load();
const hot = window.claude && window.claude.hot;
const boot = d => { if (d && d.s) { cfg = d.cfg; s = d.s; log = d.log; draw(); } else start(); };
if (hot && hot.snapshot) hot.snapshot(() => ({ cfg, s, log }));
if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
}
