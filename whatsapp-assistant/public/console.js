const $ = id => document.getElementById(id), naira = n => '₦' + Number(n).toLocaleString('en-NG');
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null && k !== false)); return e; };
const btn = (text, onclick, cls = '', type = 'button') => el('button', { textContent: text, onclick, className: cls, type });
const when = t => new Date(t).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const TABS = { orders: 'Orders', chats: 'Chats', products: 'Products', details: 'Shop details', practice: 'Practice', setup: 'Setup' };
let state, tab = 'orders', chatId = null, editing = null, known = null;

async function api(name, body) {
  let r, b;
  try { r = await fetch('/api/' + name, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); b = await r.json(); } catch (e) { throw new Error('Could not reach the server. Check your connection.'); }
  if (r.status === 401 && name !== 'login') { signedOut(); throw new Error('Please sign in again.'); }
  if (!r.ok) throw new Error(b.error || 'Something went wrong.');
  return b;
}
function notice(t) { $('notice').hidden = !t; $('notice').textContent = t || ''; }
// Runs a button's action once, shows any problem, then refreshes.
const act = fn => async e => { const b = e && e.currentTarget; if (b) b.disabled = true; try { const r = await fn(); notice(r && r.error); await refresh(); } catch (x) { notice(x.message); } if (b) b.disabled = false; };
const signedOut = () => { $('app').hidden = true; $('login').hidden = false; $('password').focus(); };

async function refresh() {
  state = await api('state'); $('login').hidden = true; $('app').hidden = false;
  $('shop').textContent = state.shop.name; drawNav(); drawOrders(); drawChats(); drawProducts(); drawSetup();
  if (chatId && tab === 'chats') await drawChat($('chat'), chatId);
  const waiting = state.chats.filter(c => c.human).length + state.toSend; document.title = (waiting ? `(${waiting}) ` : '') + state.shop.name;
}
function drawNav() {
  const n = { orders: state.toSend, chats: state.chats.filter(c => c.human).length, setup: state.setup.whatsapp && state.setup.paystack ? 0 : '!' };
  $('nav').replaceChildren(...Object.entries(TABS).map(([k, v]) => { const b = btn(v, () => show(k)); if (n[k]) b.append(el('b', { textContent: n[k] })); if (k === tab) b.setAttribute('aria-current', 'page'); return b; }));
  for (const k in TABS) $(k).hidden = k !== tab;
}
function show(k) { tab = k; notice(''); drawNav(); if (k === 'details') fillShop(); if (k === 'practice') drawChat($('test'), 'test').catch(e => notice(e.message)); if (k === 'chats') refresh().catch(e => notice(e.message)); }

function drawOrders() {
  $('nums').replaceChildren(...[[naira(state.today.sales), 'Paid today'], [state.today.orders, 'Orders paid today'], [state.toSend, 'To send out']].map(([n, l]) => el('div', {}, el('b', { textContent: n }), el('span', { textContent: l }))));
  const label = { pending: 'Waiting for payment', paid: 'Paid', sent: 'Sent', changed: 'Changed by customer', expired: 'Expired' };
  $('order-list').replaceChildren(...(state.orders.length ? state.orders.map(o => el('div', { className: 'row' },
    el('div', {}, el('strong', { textContent: `${o.name}, ${o.ref}` }), ' ', el('span', { className: 'tag' + (o.status === 'paid' ? ' hot' : ''), textContent: label[o.status] }),
      el('p', { textContent: o.lines.map(l => `${l.qty} × ${l.name}`).join('\n') }), el('p', { className: 'sub', textContent: [o.address, o.area, o.phone && '+' + o.phone.replace(/^\+/, ''), when(o.paid_at || o.at)].filter(Boolean).join(' · ') }),
      o.flag && el('p', { className: 'flag', textContent: o.flag })),
    el('div', { className: 'acts' }, el('strong', { textContent: naira(o.total) }), btn('Open chat', () => openChat(o.customer_id)), o.flag && btn('Sorted', act(() => api('resolve', { ref: o.ref }))), o.status === 'paid' && btn('Mark as sent', act(() => api('sent', { ref: o.ref })), 'main')))) : [el('p', { className: 'sub', textContent: 'No orders yet. Try one in the Practice tab to see how customers will order.' })]));
}
function openChat(id) { chatId = id; show('chats'); }
function drawChats() {
  document.querySelector('.split').classList.toggle('open', !!chatId); $('chat').hidden = !chatId;
  $('chat-list').replaceChildren(...(state.chats.length ? state.chats.map(c => { const b = btn('', () => openChat(c.id)); b.append(el('strong', { textContent: c.name || c.phone || 'Customer' }), ' ', c.human ? el('span', { className: 'tag hot', textContent: 'Needs you' }) : '', el('p', { textContent: c.last })); if (c.id === chatId) b.setAttribute('aria-current', 'true'); return b; }) : [el('p', { className: 'sub', textContent: 'Chats appear here when customers message your WhatsApp number.' })]));
}

async function drawChat(box, id) {
  const c = await api('chat?id=' + id), test = id === 'test', key = JSON.stringify(c);
  if (!test && id !== chatId) return;
  if (box.dataset.key === key) return;
  const typed = box.querySelector('input')?.value || '', focused = box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
  box.dataset.key = key;
  const last = c.messages[c.messages.length - 1];
  const tell = test ? t => api('test/say', { text: t }) : t => api('reply', { id, text: t });
  const go = fn => act(async () => { const r = await fn(); await drawChat(box, id); return r; });
  const log = el('div', { className: 'log' }, ...(c.messages.length ? c.messages.map(m => el('div', { className: 'm ' + m.who }, m.who === 'owner' && el('small', { textContent: 'You' }), m.text, test && m.extra.pay && btn(m.extra.pay === c.pending ? 'Pretend to pay' : 'Link closed', go(() => api('test/pay', { ref: m.extra.pay })), 'main'), m.error && el('p', { className: 'err', textContent: 'Not delivered: ' + m.error }))) : [el('p', { className: 'sub', textContent: 'Say hello, or ask for a product.' })]));
  log.querySelectorAll('.m button').forEach(b => (b.disabled = b.textContent === 'Link closed'));
  const input = el('input', { value: typed, placeholder: test ? 'Type as the customer' : 'Reply as the shop', autocomplete: 'off' }); input.setAttribute('aria-label', input.placeholder);
  const form = el('form', { className: 'send', onsubmit: async e => { e.preventDefault(); const t = input.value.trim(); if (!t) return; const b = form.querySelector('button'); b.disabled = true; try { const r = await tell(t); input.value = ''; notice(r.error && 'Not delivered: ' + r.error); await drawChat(box, id); } catch (x) { notice(x.message); } b.disabled = false; box.querySelector('input')?.focus(); } }, input, btn('Send', null, 'main', 'submit'));
  const reset = btn('Start again', go(() => api('test/reset', {}))), back = btn('All chats', () => { chatId = null; drawChats(); });
  const hand = c.human ? btn('Hand back to assistant', go(() => api('handback', { id: c.id })), 'main') : test ? null : btn('Take over', go(() => api('takeover', { id })));
  const sub = c.human ? `Assistant paused: “${c.human}”` : !c.open ? 'You can reply once the customer writes again' : test ? 'Assistant is online' : 'The assistant is answering';
  box.replaceChildren(el('div', { className: 'bar' }, el('div', {}, el('strong', { textContent: test ? state.shop.name : c.name || c.phone || 'Customer' }), el('p', { textContent: sub })), el('div', {}, test ? reset : back, ' ', hand, ' ', !test && btn('Delete', function () { if (this.dataset.sure) return act(async () => { await api('forget', { id }); chatId = null; })({ currentTarget: this }); this.dataset.sure = 1; this.textContent = 'Delete this person\'s details?'; }))), log,
    el('div', { className: 'quick' }, ...(test && last && last.who === 'bot' && !c.human ? (last.extra.buttons || []).map(t => btn(t, go(() => tell(t)))) : [])), form);
  log.scrollTop = log.scrollHeight; if (focused) input.focus();
}

function drawProducts() {
  $('product-list').replaceChildren(...(state.products.length ? state.products.map(p => el('div', { className: 'row' }, el('div', {}, el('strong', { textContent: p.name }), el('p', { className: 'sub', textContent: `${naira(p.price)} · ${p.stock ? p.stock + ' in stock' : 'Sold out'}` })),
    el('div', { className: 'acts' }, btn('Edit', () => edit(p)), btn('Delete', function () { if (this.dataset.sure) return act(() => api('product/delete', { id: p.id }))({ currentTarget: this }); this.dataset.sure = 1; this.textContent = 'Delete for good?'; })))) : [el('p', { className: 'sub', textContent: 'Add your first product above.' })]));
}
function edit(p) { editing = p ? p.id : null; $('p-name').value = p ? p.name : ''; $('p-price').value = p ? p.price : ''; $('p-stock').value = p ? p.stock : ''; $('p-save').textContent = p ? 'Save changes' : 'Add product'; $('p-cancel').hidden = !p; $('p-err').textContent = ''; $('p-name').focus(); }
$('p-cancel').onclick = () => edit(null);
$('f-product').onsubmit = async e => { e.preventDefault(); try { await api('product', { id: editing || undefined, name: $('p-name').value, price: $('p-price').value, stock: $('p-stock').value }); edit(null); await refresh(); } catch (x) { $('p-err').textContent = x.message; } };

function fillShop() {
  const s = state.shop, f = $('f-shop'), area = (k, l, v) => el('label', {}, l, el('textarea', { id: 's-' + k, value: v }));
  const rows = (cls, a, b, pa, pb) => { const box = el('div'); const add = (x = '', y = '') => { const r = el('div', { className: 'pair ' + cls }, el('input', { value: x, placeholder: pa, ariaLabel: pa }), el('input', { value: y, placeholder: pb, ariaLabel: pb }), btn('Remove', () => r.remove())); box.append(r); }; box.add = add; box.read = (k1, k2) => [...box.children].map(r => ({ [k1]: r.children[0].value, [k2]: r.children[1].value })).filter(x => x[k1].trim() || x[k2].trim()); a.forEach(x => add(...b(x))); return box; };
  const areas = rows('', s.areas, x => [x.name, x.fee], 'Area', 'Fee in naira'), faqs = rows('faq', s.faqs, x => [x.words, x.answer], 'Words to look for, such as wholesale, bulk', 'Answer');
  const err = el('p', { className: 'err' }); err.setAttribute('role', 'alert');
  f.replaceChildren(el('label', {}, 'Shop name', el('input', { id: 's-name', value: s.name, maxLength: 60 })), area('hours', 'Opening hours', s.hours), area('location', 'Location', s.location), area('delivery', 'When orders go out', s.delivery), area('returns', 'Returns', s.returns),
    el('fieldset', {}, el('legend', { textContent: 'Delivery areas and fees' }), areas, el('p', {}, btn('Add area', () => areas.add()))), el('fieldset', {}, el('legend', { textContent: 'Your own answers' }), el('span', { className: 'sub', textContent: 'When a customer uses one of the words, the assistant sends the answer.' }), faqs, el('p', {}, btn('Add answer', () => faqs.add()))), err, btn('Save shop details', null, 'main', 'submit'));
  f.onsubmit = async e => { e.preventDefault(); err.textContent = ''; try { await api('shop', { ...Object.fromEntries(['name', 'hours', 'location', 'delivery', 'returns'].map(k => [k, $('s-' + k).value])), areas: areas.read('name', 'fee'), faqs: faqs.read('words', 'answer') }); await refresh(); fillShop(); notice('Saved. The assistant uses the new details from now on.'); } catch (x) { err.textContent = x.message; } };
}

function drawSetup() {
  const s = state.setup, key = JSON.stringify(s) + state.paystackTest; if (key === known) return; known = key;
  const row = (ok, title, text, ...more) => el('div', { className: 'row' }, el('div', {}, el('strong', { textContent: title }), el('p', { className: 'sub', textContent: text }), ...more), el('span', { className: 'tag' + (ok ? '' : ' hot'), textContent: ok ? 'Done' : 'To do' }));
  $('setup-list').replaceChildren(row(s.named, 'Shop details', 'Fill in your shop name, delivery areas and answers.'), row(s.products > 0, 'Products', s.products ? `${s.products} added.` : 'Add at least one product.'),
    row(s.paystack, 'Paystack', s.paystack ? (state.paystackTest ? 'Using your test key. No real money moves until you switch to the live key.' : 'Using your live key.') : 'Add your Paystack key to the .env file. The setup guide shows where to find it.', el('p', {}, 'Webhook address: ', el('code', { textContent: s.url + '/webhooks/paystack' }))),
    row(s.whatsapp, 'WhatsApp', s.whatsapp ? 'All four WhatsApp settings are filled in.' : 'Add the four WhatsApp settings to the .env file. The setup guide shows where to find them.', el('p', {}, 'Webhook address: ', el('code', { textContent: s.url + '/webhooks/whatsapp' }))),
    row(s.alerts, 'Phone alerts (optional)', 'Get a notification on your phone for each paid order, and when a customer asks for a person.'));
}
$('check').onclick = act(async () => { const r = await api('check', {}); $('check-out').replaceChildren(...[['WhatsApp', r.whatsapp], ['Paystack', r.paystack]].map(([n, x]) => el('p', { className: x.ok ? '' : 'err', textContent: `${n}: ${x.text}` }))); });
$('f-login').onsubmit = async e => { e.preventDefault(); $('login-err').textContent = ''; try { await api('login', { password: $('password').value }); $('password').value = ''; await refresh(); if (!state.setup.named) show('setup'); } catch (x) { $('login-err').textContent = x.message; } };
$('logout').onclick = async () => { await api('logout', {}).catch(() => {}); signedOut(); };
refresh().catch(e => { if (!$('login').hidden) return; signedOut(); $('login-err').textContent = e.message; });
setInterval(() => { if (!$('app').hidden && !document.hidden && !document.querySelector('[data-sure]')) refresh().catch(() => {}); }, 5000);
