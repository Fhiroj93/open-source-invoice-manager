# Open Source Invoice Manager

**Invoices, quotations, payments and reports for freelancers and small businesses. Runs on your own computer or server, with your data in one file.**

**[Use it online](https://open-source-invoice-manager.vercel.app)**. No account needed: everything is saved in your browser only, so keep a backup. For shared links, automatic emails and more than one device, run your own copy as described below.

No subscription, no client limit, no watermark. Built with Indian GST and UPI in mind, and works anywhere with VAT, sales tax or no tax at all.

![Home](docs/home.png)

<img src="docs/invoice.png" width="420" alt="A generated tax invoice PDF with a UPI QR code">

## What it does

| | |
|---|---|
| **Invoices and quotations** | Live totals, discounts, saved items, notes and references. Clients accept a quotation online, then it becomes an invoice in one click. |
| **GST done properly** | CGST + SGST inside your state, IGST outside it, chosen automatically. HSN/SAC codes, GSTIN check, place of supply, amount in words. |
| **UPI QR on every invoice** | Clients scan and pay the exact balance straight to you. No gateway and no fee from this app. |
| **Getting paid** | Part payments, a "Follow up" list of late invoices, and ready-written reminders for WhatsApp or email. |
| **Share links** | A private page for each invoice with PDF download. You see when the client opened it. |
| **Repeating invoices** | Weekly to yearly. Missed dates are caught up if the server was off. |
| **Expenses and reports** | Revenue by month, unpaid by age, tax summary by rate, top clients. CSV for your accountant. |
| **Several businesses** | Each with its own logo, tax setup and numbering. 30 currencies. |

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
npm install
npm run build
npm start
```

Open http://localhost:4000 and create your account. The first account closes sign-ups.

Want to look around first? Run `npm run demo` before `npm start`, then sign in with `demo@example.com` and `demo-password`. Don't do this on a server other people can reach.

**Docker:** `docker compose up -d`

**Development:** `npm run dev` starts the server and the interface with live reload at http://localhost:5173.

### The online version

`npm run build:online` makes a version for hosts without a disk, such as Vercel. The same server code then runs in a service worker in the visitor's browser, with SQLite compiled to WebAssembly. `vercel.json` has the settings, so importing the repository is enough.

### Put it online

Share links only work for clients if your server is reachable.

1. Run it on any small server.
2. Put a proxy with HTTPS in front. With [Caddy](https://caddyserver.com) that is one line: `reverse_proxy localhost:4000`.
3. Set `PUBLIC_URL=https://your-address` and `TRUST_PROXY=true` in `.env`.

Create your account before you make it public. Settings are explained in [`.env.example`](.env.example).

### Back it up

Everything is in `data/invoices.db`. Copy it while the app is stopped, or use `sqlite3 data/invoices.db ".backup copy.db"` while it runs. To restore, put the file back. **Settings → Download data** gives you a readable JSON export.

Forgot your password? `npm run reset-password -- you@example.com new-password`

## Details that matter

- **Money is never a floating point number.** Amounts are whole paise or cents, and a test checks that totals add up over 3,000 random invoices.
- **Numbers have no gaps.** A draft gets its number when you issue it. Issued invoices are voided, not deleted.
- **Issued invoices stay as they were.** Changing your address or a client's name later doesn't rewrite old ones. Edits after issue are logged.
- **Security:** scrypt passwords, hashed session tokens, login throttling, same-origin checks and a strict content policy. Every request checks that the business is yours.

## Project layout

```
shared/   Totals, money, dates, GST and numbering. Used by both sides.
server/   Hono API, SQLite, PDF and email.
web/      React interface.
tests/    npm test
```

## Limits

- It doesn't take card payments itself. Add your Razorpay, Stripe or PayPal link in Settings.
- A UPI payment isn't detected automatically. Record it when the money arrives.
- It doesn't file GST returns or create e-invoices (IRN).
- Reports show one currency at a time and never convert.
- Tax rules change. Check your invoices with an accountant before relying on them.

## License

[MIT](LICENSE). Noto Sans is under the [SIL Open Font License](server/assets/README.md).
