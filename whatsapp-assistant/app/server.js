const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const Engine = require('./engine');
const PUBLIC = path.join(__dirname, '..', 'public'), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const SESSION = 12 * 3600e3;

// Settings that must be right before the app may start.
function problems(env) {
  const out = [];
  if ((env.ADMIN_PASSWORD || '').length < 12) out.push('ADMIN_PASSWORD must be at least 12 characters.');
  if (!/^https?:\/\/[^/]+$/.test(env.PUBLIC_URL || '')) out.push('PUBLIC_URL must look like https://shop.example.com, with no slash at the end.');
  if (env.PAYSTACK_SECRET_KEY && !/^\S+@\S+\.\S+$/.test(env.PAYSTACK_EMAIL || '')) out.push('PAYSTACK_EMAIL is needed with PAYSTACK_SECRET_KEY. Paystack sends payment receipts there.');
  return out;
}

function createServer({ db, wa, pay, flow, env, log = console.error, now = Date.now }) {
  const key = crypto.createHash('sha256').update('session:' + env.ADMIN_PASSWORD).digest();
  const sign = exp => `${exp}.${crypto.createHmac('sha256', key).update(String(exp)).digest('hex')}`;
  const equal = (a, b) => { const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest(); return crypto.timingSafeEqual(x, y); };
  const loggedIn = req => { const c = /(?:^|; )session=([^;]+)/.exec(req.headers.cookie || ''); return !!c && +c[1].split('.')[0] > now() && equal(c[1], sign(c[1].split('.')[0])); };
  const fails = new Map();
  const ip = req => (env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : '') || req.socket.remoteAddress;
  const cookie = (v, age) => `session=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${env.PUBLIC_URL.startsWith('https') ? '; Secure' : ''}`;

  const text = (v, max, label) => { const t = String(v ?? '').trim(); if (!t) throw new Bad(`${label} is missing.`); if (t.length > max) throw new Bad(`${label} is too long. Keep it under ${max} characters.`); return t; };
  const whole = (v, min, label) => { const n = Number(String(v ?? '').replace(/[₦,\s]/g, '') || NaN); if (!Number.isInteger(n) || n < min || n > 1e9) throw new Bad(`${label} must be a whole number${min ? ' above 0' : ''}.`); return n; };
  const orderRow = o => ({ ...o, lines: JSON.parse(o.lines) });

  function state() {
    const midnight = new Date(now()).setHours(0, 0, 0, 0);
    return {
      shop: db.shop(), products: db.all('SELECT * FROM products ORDER BY id'), paystackTest: pay.testMode,
      orders: db.all("SELECT * FROM orders WHERE test=0 AND (status IN ('pending','paid','sent') OR flag IS NOT NULL) ORDER BY (flag IS NOT NULL) DESC, (status='paid') DESC, id DESC LIMIT 100").map(orderRow),
      today: db.get("SELECT COALESCE(SUM(total),0) sales, COUNT(*) orders FROM orders WHERE test=0 AND paid_at>=?", midnight), toSend: db.get("SELECT COUNT(*) n FROM orders WHERE test=0 AND status='paid'").n,
      chats: db.all(`SELECT c.id, c.name, c.phone, c.human, c.last_in, m.text last, m.at FROM customers c JOIN messages m ON m.id=(SELECT MAX(id) FROM messages WHERE customer_id=c.id) WHERE c.test=0 ORDER BY (c.human IS NOT NULL) DESC, m.at DESC LIMIT 100`),
      setup: { whatsapp: wa.ready, paystack: pay.ready, products: db.get('SELECT COUNT(*) n FROM products').n, named: !!db.setting('shop'), url: env.PUBLIC_URL, alerts: !!env.NTFY_TOPIC },
    };
  }
  const chat = id => { const c = db.get('SELECT id, name, phone, human, last_in, test FROM customers WHERE id=?', id); if (!c) throw new Bad('That chat no longer exists.'); return { ...c, open: !!c.test || now() - (c.last_in || 0) < 864e5, pending: db.get("SELECT ref FROM orders WHERE customer_id=? AND status='pending' ORDER BY id DESC LIMIT 1", id)?.ref, messages: db.all('SELECT id, who, text, extra, error, at FROM messages WHERE customer_id=? ORDER BY id DESC LIMIT 200', id).reverse().map(m => ({ ...m, extra: JSON.parse(m.extra || '{}') })) }; };

  const post = {
    reply: async b => ({ error: await flow.reply(whole(b.id, 1, 'Chat'), text(b.text, 4000, 'The reply')) }),
    takeover: b => { flow.takeOver(whole(b.id, 1, 'Chat')); },
    forget: b => { flow.forget(whole(b.id, 1, 'Chat')); },
    handback: async b => { await flow.handBack(whole(b.id, 1, 'Chat')); },
    sent: async b => ({ error: await flow.markSent(text(b.ref, 40, 'Order')) }),
    resolve: b => { db.run('UPDATE orders SET flag=NULL WHERE ref=?', text(b.ref, 40, 'Order')); },
    product: b => {
      const p = { name: text(b.name, 60, 'The product name'), price: whole(b.price, 1, 'The price'), stock: whole(b.stock, 0, 'Stock') };
      const others = db.all('SELECT * FROM products').filter(x => x.id !== b.id), lost = Engine.confusing({ products: [...others, p] });
      if (lost) throw new Bad(`Give "${p.name}" a word that no other product uses, so the assistant can tell them apart.`);
      if (b.id) db.run('UPDATE products SET name=?, price=?, stock=? WHERE id=?', p.name, p.price, p.stock, whole(b.id, 1, 'Product')); else db.run('INSERT INTO products(name, price, stock) VALUES(?,?,?)', p.name, p.price, p.stock);
    },
    'product/delete': b => { db.run('DELETE FROM products WHERE id=?', whole(b.id, 1, 'Product')); },
    shop: b => {
      const areas = (b.areas || []).map(a => ({ name: text(a.name, 24, 'The area name'), fee: whole(a.fee, 0, `The fee for ${a.name}`) }));
      if (!areas.length || areas.length > 10) throw new Bad('Add between 1 and 10 delivery areas.');
      const faqs = (b.faqs || []).slice(0, 50).map(f => ({ words: text(f.words, 200, 'The words for an answer'), answer: text(f.answer, 900, 'The answer') }));
      db.setting('shop', { name: text(b.name, 60, 'The shop name'), hours: text(b.hours, 400, 'Opening hours'), location: text(b.location, 400, 'Location'), returns: text(b.returns, 400, 'Returns'), delivery: text(b.delivery, 400, 'When orders go out'), areas, faqs });
    },
    'test/say': async b => { await flow.test.say(text(b.text, 1000, 'The message')); return chat(flow.test.id()); },
    'test/pay': async b => { await flow.test.pay(text(b.ref, 40, 'Order')); return chat(flow.test.id()); },
    'test/reset': () => { flow.test.reset(); return chat(flow.test.id()); },
    check: async () => { const ask = async (on, f) => { if (!on) return { ok: false, text: 'Not set up yet' }; try { return { ok: true, text: await f() }; } catch (e) { return { ok: false, text: e.message }; } }; const [whatsapp, paystack] = await Promise.all([ask(wa.ready, wa.check), ask(pay.ready, pay.check)]); return { whatsapp, paystack }; },
  };
  const csv = () => { const cell = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; }; return '\ufeff' + [['Order', 'Date', 'Status', 'Customer', 'Phone', 'Address', 'Area', 'Items', 'Delivery', 'Total'], ...db.all("SELECT * FROM orders WHERE test=0 AND status IN ('paid','sent') ORDER BY id").map(o => [o.ref, new Date(o.paid_at).toISOString(), o.status, o.name, o.phone, o.address, o.area, JSON.parse(o.lines).map(l => `${l.qty} x ${l.name}`).join('; '), o.fee, o.total])].map(r => r.map(cell).join(',')).join('\r\n'); };

  const read = req => new Promise((ok, no) => { const parts = []; let n = 0; req.on('data', d => { n += d.length; if (n > 1e6) { no(new Bad('Too large', 413)); req.destroy(); } else parts.push(d); }); req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no); });
  const parse = raw => { try { const b = JSON.parse(raw); if (b && typeof b === 'object') return b; } catch (e) {} throw new Bad('Not valid JSON.'); };

  async function route(req, res) {
    const url = new URL(req.url, 'http://x'), p = url.pathname;
    const out = (code, body, type = 'text/plain; charset=utf-8', head = {}) => { res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'", ...head }); res.end(body); };
    const json = (code, b) => out(code, JSON.stringify(b ?? {}), 'application/json', { 'Cache-Control': 'no-store' });

    if (p === '/health') { db.get('SELECT 1'); return out(200, 'ok'); }
    if (p === '/webhooks/whatsapp' && req.method === 'GET') { const c = wa.challenge(url.searchParams); return c === null ? out(403, 'Wrong verify token') : out(200, c); }
    if (p === '/webhooks/whatsapp' && req.method === 'POST') {
      const raw = await read(req);
      if (!wa.signed(raw, req.headers['x-hub-signature-256'])) return out(401, 'Bad signature');
      const { messages, failed } = wa.parse(parse(raw));
      messages.forEach(flow.receive); failed.forEach(flow.failed);
      return out(200, 'ok');
    }
    if (p === '/webhooks/paystack' && req.method === 'POST') {
      const raw = await read(req);
      if (!pay.signed(raw, req.headers['x-paystack-signature'])) return out(401, 'Bad signature');
      const b = parse(raw); if (b.event === 'charge.success' && b.data?.reference) flow.paymentEvent(String(b.data.reference));
      return out(200, 'ok');
    }
    if (p === '/privacy') {
      const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), name = esc(db.shop().name), contact = env.PRIVACY_EMAIL ? `email ${esc(env.PRIVACY_EMAIL)}` : 'message us on WhatsApp';
      return out(200, `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy policy</title><link rel="stylesheet" href="/style.css"><body><main><h1>${name}: privacy policy</h1><p>When you message us on WhatsApp, we keep your name, phone number or WhatsApp user ID, your messages, and the delivery details you give us. We use them to answer you, deliver your orders and keep sales records.</p><p>Meta delivers the messages. Paystack handles payments, and we never see your card details. We do not sell your information.</p><h2>Delete your information</h2><p>To have your chat and personal details deleted, ${contact}. We keep a record of past sales without your name, number or address.</p></main></body></html>`, TYPES['.html']);
    }
    if (p === '/paid') { const r = url.searchParams.get('reference'); if (r) flow.paymentEvent(r); return out(200, fs.readFileSync(path.join(PUBLIC, 'paid.html')), TYPES['.html']); }

    if (p.startsWith('/api/')) {
      const name = p.slice(5);
      if (req.method === 'POST' && !/^application\/json/.test(req.headers['content-type'] || '')) return json(415, { error: 'Send JSON.' });
      if (name === 'login' && req.method === 'POST') {
        const who = ip(req), f = (fails.get(who) || []).filter(t => t > now() - 15 * 60e3);
        if (f.length >= 8) return json(429, { error: 'Too many wrong passwords. Try again in 15 minutes.' });
        if (!equal(String(parse(await read(req)).password || ''), env.ADMIN_PASSWORD)) { if (fails.size > 5000) fails.clear(); fails.set(who, [...f, now()]); return json(401, { error: 'That password is not right.' }); }
        fails.delete(who); res.setHeader('Set-Cookie', cookie(sign(now() + SESSION), SESSION / 1000)); return json(200);
      }
      if (!loggedIn(req)) return json(401, { error: 'Please sign in.' });
      if (req.method === 'GET') {
        if (name === 'state') return json(200, state());
        if (name === 'chat') return json(200, chat(url.searchParams.get('id') === 'test' ? flow.test.id() : whole(url.searchParams.get('id'), 1, 'Chat')));
        if (name === 'orders.csv') return out(200, csv(), 'text/csv; charset=utf-8', { 'Content-Disposition': 'attachment; filename="orders.csv"', 'Cache-Control': 'no-store' });
      } else if (req.method === 'POST') {
        if (name === 'logout') { res.setHeader('Set-Cookie', cookie('', 0)); return json(200); }
        if (Object.hasOwn(post, name)) return json(200, await post[name](parse(await read(req))));
      }
      return json(404, { error: 'Not found' });
    }
    const file = { '/': 'index.html', '/console.js': 'console.js', '/style.css': 'style.css', '/icon.svg': 'icon.svg' }[p];
    return file && req.method === 'GET' ? out(200, fs.readFileSync(path.join(PUBLIC, file)), TYPES[path.extname(file)], { 'Cache-Control': 'no-cache' }) : out(404, 'Not found');
  }
  return http.createServer((req, res) => route(req, res).catch(e => { if (!(e instanceof Bad)) log(e); if (!res.headersSent) { res.writeHead(e instanceof Bad ? e.code : 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e instanceof Bad ? e.message : 'Something went wrong. Check the server log.' })); } }));
}
class Bad extends Error { constructor(m, code = 400) { super(m); this.code = code; } }

function start(env = process.env) {
  const bad = problems(env);
  if (bad.length) { console.error('Fix these settings in .env, then start again:\n- ' + bad.join('\n- ')); process.exit(1); }
  const file = env.DATABASE_FILE || path.join(__dirname, '..', 'data', 'shop.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = require('./db')(file), wa = require('./whatsapp')(env), pay = require('./paystack')(env);
  // Phone alerts through ntfy.sh. They name no customer, because anyone who knows the topic can read them.
  const notify = async (title, body) => { if (env.NTFY_TOPIC) await fetch(`${env.NTFY_URL || 'https://ntfy.sh'}/${encodeURIComponent(env.NTFY_TOPIC)}`, { method: 'POST', headers: { Title: title }, body, signal: AbortSignal.timeout(10000) }).catch(e => console.error('Alert not sent:', e.message)); };
  const flow = require('./flow')({ db, wa, pay, env, notify });
  const server = createServer({ db, wa, pay, flow, env }), port = +env.PORT || 8080;
  server.listen(port, () => console.log(`Console at ${env.PUBLIC_URL} (port ${port}). WhatsApp ${wa.ready ? 'on' : 'not set up'}, Paystack ${pay.ready ? 'on' : 'not set up'}.`));
  flow.recover();
  let busy = false;
  const timer = setInterval(async () => { if (busy) return; busy = true; try { await flow.sweep(); } catch (e) { console.error(e); } busy = false; }, 5 * 60e3);
  const stop = () => { clearInterval(timer); server.close(); server.closeIdleConnections(); flow.idle().then(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 8000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
module.exports = { createServer, problems };
if (require.main === module) { const f = path.join(__dirname, '..', '.env'); if (fs.existsSync(f)) process.loadEnvFile(f); start(); }
