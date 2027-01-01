# WhatsApp sales assistant (demo stage)

A separate KVL product, kept on its own branch. It is not part of the SaaS starter kit and must not go into that kit's buyer zip.

- `demo/engine.js`: the conversation rules (products, cart, delivery, payment, handover). No network calls.
- `demo/shops.js`: sample shops. `demo/index.html` and `demo/app.js`: the demo screen.
- `tests/engine.test.js`: run with `node --test tests/engine.test.js`.

Simulated for now: WhatsApp messages and Paystack payments. Replies follow written rules, not an AI model.
