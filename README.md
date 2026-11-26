# TankerPilot

AI Fleet Operations Agent for Fuel and Oil Distribution.

## Monorepo Structure

- `packages/shared` — Shared TypeScript types, Zod schemas, and unit conversion helpers
- `apps/api` — Express + TypeScript backend, worker-thread route planner, constraint checker, HDD forecast engine, fleet cost & breakdown engine, driver pay engine, AI layer, and job runner
- `apps/web` — React 18 + Vite + Tailwind + TanStack Query + React-Leaflet + Recharts control center

## Quick Start

```bash
cp .env.example .env
npm install
npm run dev
```

- Frontend: http://localhost:5173
- API: http://localhost:4000 (`/healthz`, `/readyz`)

## Commands

- `npm run dev` — Run API and web frontend together
- `npm run build` — Build shared, API, and web packages
- `npm run typecheck` — Typecheck all workspaces
- `npm test` — Run unit, property-based (`fast-check`), and API integration tests (`supertest`)
- `npm run seed` — Reset and re-seed deterministic demo data
