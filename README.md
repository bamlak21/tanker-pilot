# TankerPilot

**AI Fleet Operations Agent for Fuel & Oil Distribution** — built around the core guardrail **"AI proposes, code decides."**

- **Live Demo:** https://tp.tigat.net
- **Full Specification:** [TankerPilot.md](./TankerPilot.md)
- **Flows & Test Cases:** [USER_FLOWS_AND_TEST_CASES.md](./USER_FLOWS_AND_TEST_CASES.md)

---

## Key Features

1. **AI Order Intake & Availability Pre-Check**
   - Extracts customer, site, fuel product, quantity (with unit conversion to gallons), deadline, and priority via **Gemini (`gemini-3.5-flash-lite`)** with deterministic fallback parsing and prompt-injection isolation.
   - Runs a live **Fleet Availability Pre-Check** right after parsing (and on draft edits) against truck certifications, `maxTruckLengthFt`, compartment capacity, and active `IN_ROUTE` combining.
   - Holds past-deadline orders as `NEEDS_INFO` and warns on duplicate orders.

2. **Route Optimization, Consolidation & Safety Checker**
   - Select specific `READY` orders via the **Select Orders to Route** modal, with automatic **same-site duplicate detection & one-click order consolidation**.
   - Multi-truck VRPTW solver runs in a worker thread with **OpenRouteService (`driving-hgv`)** road matrices/geometries (Haversine fallback if unset).
   - Independent deterministic checker validates compartment allocations, allowed fuels, site truck-length limits, FMCSA 11h driving / 14h duty hours, and overlapping `DISPATCHED` routes.
   - **Truck Assignment Modal** displays full truck details, capacities, compartments, and combinable active trips before dispatch.

3. **Live Operations Map**
   - Interactive Leaflet map showing the depot, customer tank levels, active `DISPATCHED` routes, stop sequences, and unstacked truck GPS markers.

4. **Predictive Refill & Weather Forecasting**
   - Uses **Open-Meteo** 7-day temperature forecasts and Heating Degree Day (HDD) consumption models to forecast tank run-out dates, raise low/critical alerts, and generate draft refill orders.

5. **Fleet Cost Analytics, AI Repair Invoices & Breakdown Decision**
   - Tracks owned, leased, and rented truck costs (fixed, repair, rental, cost/mile, cost/gallon) and flags repeat 90-day component failures, `>50%` vehicle value spend, and robust z-score outliers.
   - **AI Repair Invoice Reader** parses repair invoices with totals verification and one-click simulation in **Breakdown Decision (Repair vs. Rent vs. Reassign)**.

6. **Driver Payroll, RBAC & Audit Trail**
   - Calculates regular/overtime hours, trip & volume bonuses, night differentials, and CSV payroll exports.
   - HMAC-SHA256 authentication with role-based access (`dispatcher`, `manager`, `viewer`), approval gates, manual/scheduled jobs (`daily`, `weekly`, `spare`), and searchable audit trail.

---

## Monorepo Structure

- `packages/shared` — Shared TypeScript types, Zod schemas, and unit conversion helpers
- `apps/api` — Express + TypeScript API, static frontend server, worker-thread route planner, constraint checker, availability engine, HDD forecast engine, fleet cost & breakdown engine, pay engine, AI services, and local JSON store (`.data/tankerpilot.json`)
- `apps/web` — React 18 + Vite + Tailwind + TanStack Query + React-Leaflet + Recharts control center

---

## Demo Accounts

| Role | Email | Password |
| --- | --- | --- |
| **Dispatcher** | `dispatcher@tankerpilot.local` | `dispatch123` |
| **Manager** | `manager@tankerpilot.local` | `manager123` |
| **Viewer** | `viewer@tankerpilot.local` | `viewer123` |

---

## Quick Start (Local Development)

```bash
cp .env.example .env
npm install
npm run dev
```

- Frontend (Vite): `http://localhost:5173`
- API: `http://localhost:4000`

### Workspace Commands

- `npm run dev` — Run API (`tsx watch`) and Vite dev server concurrently
- `npm run build` — Build `shared`, `api`, and `web` for production
- `npm start` — Run production full-stack server (`NODE_ENV=production node apps/api/dist/index.js`)
- `npm run typecheck` — Typecheck all workspaces
- `npm test` — Run unit, property-based (`fast-check`), and API integration tests (`supertest`)
- `npm run seed` — Reset and re-seed deterministic demo data

---

## VPS Production Deployment (Single-Port + Caddy)

In production, Express serves both `/api/*` and the built React app (`apps/web/dist`) on a single port (`PORT`, default `4000`).

```bash
git clone git@github.com:bamlak21/tanker-pilot.git
cd tanker-pilot

cp .env.example .env
# Set PORT=4001, NODE_ENV=production, AUTH_SECRET, GEMINI_API_KEY, OPENROUTESERVICE_API_KEY

npm ci
npm run build

# Optional: reset/re-seed fresh demo data (first boot also auto-seeds if .data/ is empty)
node apps/api/dist/seedCli.js

# Start with PM2 (or systemd)
pm2 start npm --name tankerpilot -- start
pm2 save
```

Example Caddy configuration ([Caddyfile.example](./Caddyfile.example)):

```caddy
tp.tigat.net {
    reverse_proxy localhost:4001
}
```

Docker full-stack build is also supported via [Dockerfile](./Dockerfile):

```bash
docker build -t tankerpilot .
docker run -p 4001:4000 --env-file .env tankerpilot
```

---

## Environment & Integrations

- **AI (`GEMINI_API_KEY`)**: Uses `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`); falls back to deterministic parsing if unset.
- **Routing (`OPENROUTESERVICE_API_KEY`)**: Uses OpenRouteService `driving-hgv` matrix & geometry; falls back to Haversine 1.3x detour if unset.
- **Weather**: Live 7-day forecast from Open-Meteo (no API key required).
- **Persistence & Outbox**: Uses local JSON persistence (`apps/api/.data/tankerpilot.json`), local calendar outbox, and Resend (`RESEND_API_KEY`, or local email outbox if unset) so the entire app runs without GCP billing/Firestore/OAuth setup.
- **Scheduled Jobs**: Triggerable from the **Audit & Jobs** tab (`daily`, `weekly`, `spare`) or via `POST /jobs/:name` (using VPS `crontab` if automated scheduling is desired).
