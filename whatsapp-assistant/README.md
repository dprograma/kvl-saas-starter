# KVL Sales Assistant for WhatsApp

Takes orders in your shop's WhatsApp chat, sends a Paystack payment link, and confirms the order only after Paystack says the money has arrived.

**Start here: [docs/SETUP.md](docs/SETUP.md).** To look around first, without WhatsApp or Paystack:

```bash
cp .env.example .env     # set ADMIN_PASSWORD, and PUBLIC_URL=http://localhost:8080
npm start                # needs Node.js 22.13 or newer. There is nothing to install.
```

Open http://localhost:8080, add a few products, then use the **Practice** tab.

## What it does

- Understands orders such as "2 ankara and 1 lace" or "abeg I wan buy three gele", and answers questions about prices, stock, delivery, opening hours and returns.
- Adds your own answers, triggered by words you choose.
- Checks with Paystack before confirming. "I have paid" or a screenshot is never enough.
- Holds stock for 30 minutes while a customer pays.
- Hands the chat to you when a customer asks for a person, and waits until you hand it back.
- Console for orders, chats, products, shop details and a practice chat. Works on a phone.

Replies follow written rules, not an AI model, so it never invents a price. It understands English and common Pidgin phrases. It does not read voice notes or pictures.

## What happens when something goes wrong

| Problem | What the app does |
| --- | --- |
| Paystack's webhook never arrives | Unconfirmed payments are checked again every 5 minutes, for 3 days |
| The customer pays too little, pays twice, or pays for an order they changed | The order is flagged, the chat is passed to you, and nothing is confirmed by itself |
| Two customers want the last item | The first to check out holds it for 30 minutes. A later payment for sold-out stock is flagged |
| WhatsApp sends the same message twice | It is answered once |
| The server restarts | Messages already received are answered when it comes back |
| A reply can't be delivered | The chat shows the reason |

The app never refunds by itself. Refund from your Paystack dashboard.

## Files

- `app/engine.js`: the conversation rules. Change wording here.
- `app/flow.js`: orders, stock and payments. `app/whatsapp.js` and `app/paystack.js`: the two services.
- `app/server.js`: web server, console API and webhooks. `app/db.js`: the SQLite database.
- `public/`: the console. `tests/`: run with `npm test`.

Run one copy of the app per shop, because the database is a single file.

## Licence

Commercial software by KVL Systems and Solutions Limited. See [LICENSE](LICENSE). Not affiliated with Meta, WhatsApp or Paystack.
