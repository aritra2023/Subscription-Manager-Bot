# TG Subscription Bot

Telegram bot jo paid channel ka subscription manage karta hai — plans, Razorpay payments, aur auto-kick on expiry.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Bot: node-telegram-bot-api (webhook mode)
- Payments: Razorpay (subscriptions + autopay)
- Scheduler: node-cron (expiry check hourly)
- Build: esbuild (CJS bundle)

## Where things live

- `lib/db/src/schema/subscriptions.ts` — DB schema (users, subscriptions, payment_logs)
- `artifacts/api-server/src/bot/` — Telegram bot logic (commands, handlers, messages)
- `artifacts/api-server/src/services/` — razorpay.ts, channel.ts, scheduler.ts
- `artifacts/api-server/src/routes/telegram.ts` — Telegram webhook route
- `artifacts/api-server/src/routes/razorpay.ts` — Razorpay webhook route
- `artifacts/api-server/src/bot/messages.ts` — Plans config + all message templates

## Webhook URLs

```
Telegram: https://<domain>/api/telegram/webhook
Razorpay: https://<domain>/api/razorpay/webhook
```

Setup endpoint: `GET /api/telegram/setup-webhook` (auto-runs on start)

## Plans

| Plan | Duration | Price | Autopay |
|------|----------|-------|---------|
| Trial | 7 din | ₹99 | Yes |
| Monthly | 30 din | ₹499 | Yes |
| Quarterly | 90 din | ₹1299 | Yes |
| Yearly | 365 din | ₹3999 | Yes |

## Architecture decisions

- Webhook mode (not polling) — production-ready, Replit pe stable
- Razorpay Subscriptions API for autopay — not one-time orders
- Scheduler runs hourly for expiry check, daily for 3-day warnings
- Channel invite links are one-time-use, expire in 1 hour (security)
- User kicked + immediately unbanned so they can rejoin after paying again

## Product

Bot flow: /start → Plan choose → Razorpay payment link → Payment → Channel join link milta hai → Expiry pe auto-kick

## Gotchas

- Razorpay plan prices change karne ke liye `messages.ts` mein `PLANS` object update karo
- DB schema change karne ke baad `pnpm --filter @workspace/db run push` zaroor chalao
- Webhook auto-set hota hai startup pe via `REPLIT_DEV_DOMAIN`
- `TELEGRAM_CHANNEL_ID` negative number hoga (e.g. -1001234567890)
- Bot ko channel ka **Administrator** banana padega invite links banane ke liye

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
