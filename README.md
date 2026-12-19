# OXIDLabs (`nub-stack` Dual-Mode Full-Stack)

Unified full-stack platform migrated from `url-shortner` and `url-shortener-ui` into the **`nub-stack`** (`ts-node`) architecture, expanded with **Telnyx Global Phone Number Purchasing** and **Bachs Naira Payments & Bank Payouts**.

## Architecture (`nub-stack` Dual-Mode)

- **Development (`npm run dev:full`)**:
  - Frontend (Vite + React 19 + TypeScript + Tailwind CSS v4) runs on `http://localhost:5173` and proxies `/api/*` directly to the backend (`http://localhost:9000`).
  - Backend (Express + TypeScript + Prisma + PostgreSQL) runs via `tsx watch src/index.ts`.
- **Production (`npm run build && npm start`)**:
  - `npm run build` type-checks the frontend, builds Vite into `./backend/public`, generates the Prisma client, and compiles the TypeScript backend into `./backend/dist`.
  - `npm start` launches `node dist/index.js` inside `backend/`, serving `/api/*`, static assets, and SPA client fallback.

## Features

1. **URL Shortener** (`/api/url/shorten`, `/api/url/:code`)
2. **Video & Audio Downloader** (`/api/video/info`, `/api/video/download` powered by `yt-dlp`)
3. **Google OAuth + JWT Auth** (`/api/auth/google`, `/api/auth/google/callback`, `/api/auth/me`)
4. **Global Phone Numbers via Telnyx** (`/api/numbers/*`):
   - Country coverage (`GET /v2/country_coverage`)
   - Live inventory search (`GET /v2/available_phone_numbers`) with Naira conversion
   - Regulatory requirement inspection (`GET /v2/phone_numbers/regulatory_requirements`) + inline Telnyx Address & Requirement Group creation
   - Optional 30-minute number reservations (`POST /v2/number_reservations`)
   - Order fulfillment (`POST /v2/number_orders`) + routing configuration (`PATCH /v2/phone_numbers/:id`)
5. **Naira Payments & Payouts via Bachs** (`/api/payments/*`):
   - Checkout Sessions (`POST /v1/checkout-sessions`) for Naira number purchases & wallet top-ups
   - Nigerian bank list (`GET /v1/reference/banks?country=NG`) & NUBAN account verification (`POST /v1/misc/bank-accounts/resolve`)
   - Payout destination registration (`POST /v1/payouts/destinations`) & NGN payouts (`POST /v1/payouts`)
   - HMAC-SHA256 webhook verification (`X-Bachs-Signature-V2`) with idempotent fulfillment and automatic wallet refunds on failed provisioning

## Setup

```bash
npm install
cp backend/.env.example backend/.env
# Fill DATABASE_URL, GOOGLE_*, JWT_SECRET, TELNYX_API_KEY, and BACHS_API_KEY in backend/.env
npm run db:generate
npm run db:push
npm run dev:full
```
