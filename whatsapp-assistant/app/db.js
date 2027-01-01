const { DatabaseSync } = require('node:sqlite');

const SHOP = {
  name: 'My Shop', hours: 'We are open Monday to Saturday, 9am to 7pm. You can order here at any time.', location: 'Our shop is in Lagos. We also deliver.',
  returns: 'Tell us within 48 hours if anything is wrong with your order and we will sort it out.', delivery: 'Orders go out within one working day.',
  areas: [{ name: 'Ikeja', fee: 2000 }, { name: 'Yaba', fee: 2500 }, { name: 'Lekki', fee: 4000 }, { name: 'Outside Lagos', fee: 6500 }], faqs: [],
};

module.exports = function open(file) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL CHECK(price>0), stock INTEGER NOT NULL DEFAULT 0 CHECK(stock>=0));
  CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, user_id TEXT UNIQUE, phone TEXT UNIQUE, name TEXT, session TEXT, human TEXT, last_in INTEGER, test INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE, who TEXT NOT NULL, text TEXT NOT NULL, extra TEXT, wa_id TEXT UNIQUE, done INTEGER NOT NULL DEFAULT 1, error TEXT, at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS messages_customer ON messages(customer_id, id);
  CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, ref TEXT UNIQUE NOT NULL, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE, name TEXT, phone TEXT, address TEXT, area TEXT, fee INTEGER, lines TEXT NOT NULL, total INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', flag TEXT, url TEXT, test INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, paid_at INTEGER, sent_at INTEGER);
  CREATE TABLE IF NOT EXISTS payments(reference TEXT PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'pending', amount INTEGER, at INTEGER NOT NULL);`);
  const cache = new Map();
  const q = sql => { if (!cache.has(sql)) cache.set(sql, db.prepare(sql)); return cache.get(sql); };
  const api = {
    get: (sql, ...a) => q(sql).get(...a), all: (sql, ...a) => q(sql).all(...a), run: (sql, ...a) => q(sql).run(...a), close: () => db.close(),
    // Callers must not await inside fn, so nothing else can run in the middle.
    tx(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    setting(k, v) { if (v !== undefined) api.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v)); const r = api.get('SELECT value FROM settings WHERE key=?', k); return r && JSON.parse(r.value); },
    shop: () => ({ ...SHOP, ...(api.setting('shop') || {}) }),
  };
  return api;
};
