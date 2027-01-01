# Setup guide

You need:

- A server with Docker, running Ubuntu. A small one (1 GB of memory) is enough.
- A domain or subdomain, such as `shop.example.com`.
- A Paystack account.
- A Meta developer account and a phone number for the assistant.

**Use a new phone number if you can.** A number that is active in the normal WhatsApp app can't simply be added here. Some providers can connect a number that stays in the WhatsApp Business app, but this guide does not cover that.

## 1. Put it on your server

1. At your domain provider, add an **A record** that points your subdomain to your server's IP address.
2. Open ports 80 and 443 in your server's firewall.
3. Copy this folder to the server, and inside it run:

   ```bash
   cp .env.example .env
   nano .env
   ```

4. Fill in `ADMIN_PASSWORD`, `DOMAIN` and `PUBLIC_URL`. Leave the rest for now.
5. Start it:

   ```bash
   docker compose up -d --build
   ```

6. Open your address in a browser and sign in. The padlock (HTTPS) is set up for you, and can take a minute the first time.

## 2. Fill in the shop

1. **Shop details:** name, delivery areas and fees, opening hours and your own answers. Save, even if you change only the name.
2. **Products:** give each one a word that no other product uses. "Red shoe" and "Blue shoe" work. "Shoe" and "Blue shoe" don't.
3. **Practice:** place an order as a customer would.

## 3. Connect Paystack

1. In Paystack, open **Settings → API Keys & Webhooks**.
2. Copy the **test secret key** into `PAYSTACK_SECRET_KEY`, and put your own email in `PAYSTACK_EMAIL`.
3. Set the **test webhook URL** to `https://YOUR-DOMAIN/webhooks/paystack`.
4. Run `docker compose up -d` to load the new settings.

## 4. Connect WhatsApp

Meta changes these screens from time to time. If a name differs, look for the closest match.

1. At [developers.facebook.com](https://developers.facebook.com), click **Create App**. Choose the use case **Connect with customers through WhatsApp**, then pick or create a business portfolio.
2. Open **API Setup**. Connect or create a WhatsApp Business account, then add and verify your phone number. To try things first, use the test number Meta gives you, and add your own phone as a recipient.
3. Copy the **Phone number ID** into `WHATSAPP_PHONE_NUMBER_ID`. It is not the phone number itself. Note the **WhatsApp Business account ID** too.
4. Open **App settings → Basic** and copy the **App secret** into `WHATSAPP_APP_SECRET`.
5. Create a token that doesn't expire. In **Business settings → System users**, add a user, then **Assign assets**: your app (Manage app) and your WhatsApp account (Manage WhatsApp Business accounts). Click **Generate token**, tick `whatsapp_business_messaging` and `whatsapp_business_management`, and copy it into `WHATSAPP_TOKEN`. The token on the API Setup page is only for short tests.
6. Make up a long word for `WHATSAPP_VERIFY_TOKEN`, then run `docker compose up -d`.
7. In your Meta app, open **Configuration**. Set the callback URL to `https://YOUR-DOMAIN/webhooks/whatsapp`, type the same verify token, save, and subscribe to the **messages** field.
8. Link the app to your WhatsApp account, so that messages reach it. Run this once, with your own values:

   ```bash
   curl -X POST "https://graph.facebook.com/v26.0/WHATSAPP_BUSINESS_ACCOUNT_ID/subscribed_apps" -H "Authorization: Bearer YOUR_TOKEN"
   ```

   It should answer `{"success":true}`.
9. If you added your own number and Meta shows it as not registered, run this once. Choose any 6-digit PIN and keep it safe:

   ```bash
   curl -X POST "https://graph.facebook.com/v26.0/PHONE_NUMBER_ID/register" -H "Authorization: Bearer YOUR_TOKEN" -H "Content-Type: application/json" -d '{"messaging_product":"whatsapp","pin":"123456"}'
   ```

10. Choose **Publish** in the app's menu. Meta asks for a privacy policy address: use `https://YOUR-DOMAIN/privacy`. The same page explains how customers can have their details deleted, which you do with **Delete** in their chat.

In the console, open **Setup** and click **Test the connections**. Then send "hello" to your number from another phone.

## 5. Go live

1. Place a full order with the Paystack **test** key and a [Paystack test card](https://paystack.com/docs/payments/test-payments/). Check that the order shows as paid.
2. Replace the test key with your **live** secret key, set the **live** webhook URL to the same address, and run `docker compose up -d`.
3. Place one small real order yourself, then refund it in Paystack.

## What you pay others

- **Meta** has charged businesses for replies since 1 October 2026. Each number gets 1,000 free replies a month. After that, each one costs about the same as a utility message, [reported as about ₦14 in Nigeria](https://www.legit.ng/business-economy/technology/1727481-whatsapp-charge-nigerian-businesses-message-october-1-what-companies-know/). Add a payment method in WhatsApp Manager, or replies can stop after the free ones. The assistant puts its answer in one message where it can, to keep this low. Check Meta's current rates.
- **Paystack** takes its normal fee from each payment.
- **Your server and domain** cost whatever your provider charges.

## Good to know

- WhatsApp lets you reply freely for 24 hours after a customer's last message. After that, only approved templates are allowed. If you often send orders out later than that, create a template in WhatsApp Manager and add its name to `WHATSAPP_SENT_TEMPLATE`.
- For phone alerts, install the [ntfy](https://ntfy.sh) app, subscribe to a topic name nobody could guess, and put it in `NTFY_TOPIC`. Alerts never include customer details.

## Back up, update, fix

- **Back up** the database to this folder. Do it often, and keep a copy off the server:

  ```bash
  docker compose exec app node -e "new (require('node:sqlite').DatabaseSync)('/app/data/shop.db').exec(\"VACUUM INTO '/app/data/backup.db'\")"
  docker compose cp app:/app/data/backup.db ./backup-$(date +%F).db
  docker compose exec app rm /app/data/backup.db
  ```

- **Update:** replace every file except `.env`, then run `docker compose up -d --build`. Your data is kept.
- **No reply on WhatsApp:** look at the customer's chat in the console. If their message is missing, repeat step 4, parts 7 and 8. If it's there with "Not delivered", the reason is shown under the reply.
- **See what the app is saying:** `docker compose logs app --tail 50`.
