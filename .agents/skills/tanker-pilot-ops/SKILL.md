---
name: tanker-pilot-ops
description: >-
  Domain architecture, invariants, and development workflow for TankerPilot (AI Fleet Operations Agent for Fuel and Oil Distribution).
  Activate when modifying route planning, predictive refill, fleet cost/breakdown analysis, driver payroll, auth/RBAC, or the Leaflet map.
---

# TankerPilot Operations & Engineering Skill

TankerPilot is a TypeScript monorepo (`packages/shared`, `apps/api`, `apps/web`) for fuel and heating-oil fleet dispatch, predictive tank refill, fleet cost/breakdown decisions, and weekly driver pay preparation.

## Core Invariants (Never Violate)

1. **AI Proposes, Code Decides**: Gemini (`apps/api/src/services/ai.ts`) only parses untrusted text (orders/invoices) and writes grounded explanations. All hard constraints (compartment capacity, single product per compartment, allowed products, FMCSA 11h driving / 14h duty limits, site truck length, payroll math) are enforced by deterministic TypeScript engines and re-verified by `validatePlan` in `apps/api/src/engines/checker.ts`.
2. **Real Authentication & Strict RBAC**:
   - Every `/api/*` route (except `/api/auth/login`) requires a valid signed Bearer token (`Authorization: Bearer <token>`) or SSE query token.
   - Three roles with distinct views and API permissions:
     - `dispatcher`: Daily delivery ops — Live Map, Order Intake, Route Planning, Plan Approvals, Breakdown Workbench, Customer Refills. Blocked from Payroll and Autonomy Policy updates.
     - `manager`: Financial & Governance — Weekly Driver Pay (review, fix, approve, CSV export), Fleet Cost & Replacement Analytics, Autonomy Policy Matrix, Audit Trail, plus full operational oversight.
     - `viewer`: Read-only executive dashboard — KPI overview, Live Fleet Map, Refill & Cost summaries. No mutating actions and no payroll access.
3. **Real Road-Following Map Routes**:
   - Route polylines (`PlannedRoute.geometry`) must be fetched from a road-routing directions service (OpenRouteService Directions when `OPENROUTESERVICE_API_KEY` is set, or free OSRM `router.project-osrm.org` driving directions) and only fall back to waypoint lines if offline.
   - Map markers must distinguish Depot, Customer Sites (with tank fill % and critical state), Truck GPS positions, and numbered route stops (`1, 2, ...`).
4. **Whole-Cents Money & Idempotency**:
   - All financial and payroll calculations use integer cents (`Math.round`).
   - Scheduled jobs (`daily`, `weekly`, `spare`) use a distributed lock (`jobName:date`) and idempotency keys (`refill:tankId:date`, `manifest:planId:routeId`, `pay:periodId:driverId`).

## Verification Checklist

After any edit:
```bash
npm run typecheck && npm test && npm run build
```
