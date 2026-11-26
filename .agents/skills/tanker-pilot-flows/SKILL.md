---
name: tanker-pilot-flows
description: >-
  End-to-end operational flow invariants, state transitions, and edge-case rules for TankerPilot.
  Activate when auditing, debugging, or modifying Order-to-Route, Predictive Refill, Fleet Breakdown, Driver Pay, or Autonomy Policy flows.
---

# TankerPilot End-to-End Flow Checklist

Every workflow in TankerPilot must preserve state consistency across entities, approvals, emails, and the audit log.

## 1. Order-to-Route Flow
- **Parse**: `POST /api/orders/parse` returns `siteId: null`, `product: null`, `quantityGal: null` when missing — never silently default to an existing site or product.
- **Create**: `POST /api/orders` creates `READY` (or `NEEDS_INFO` if deadline is in the past).
- **Plan**: `POST /api/plans` plans `READY` orders, transitions them to `PLANNED`, and creates a `plan_dispatch` approval (or auto-dispatches if `autonomy.approveAndSendPlan === 'auto_act'`).
- **Approve**: `POST /api/approvals/:id/approve` verifies `versionHash`, re-runs `validatePlan`, sends driver manifests & customer ETAs (if `customerEtaMessage !== 'suggest_only'`), creates calendar events, and transitions orders to `DISPATCHED`.
- **Reject**: `POST /api/approvals/:id/reject` marks the plan `REJECTED` AND resets its `PLANNED` orders back to `READY` so they are never stranded.
- **Deliver / Cancel**: `POST /api/orders/:id/deliver` marks `DELIVERED` (and updates linked tank level if `tankId` is set); `POST /api/orders/:id/cancel` marks `CANCELLED`.

## 2. Predictive Refill Flow
- Daily job checks stale sensors (>24h), fetches Open-Meteo 7-day temps, computes `HDD = max(0, 65 - T_avg)`, and creates idempotent draft orders (`refill:tankId:date`).

## 3. Fleet Breakdown & Cost Flow
- `POST /api/trucks/:id/options` runs the real `planRoutes` solver for `repair`, `rent`, and `reassign`.
- `POST /api/trucks/:id/breakdown-act` sets truck status to `IN_REPAIR`, creates a `Rental` record when `chosenOption === 'rent'`, sends rental email / calendar booking, and logs to audit.

## 4. Driver Pay Flow
- Manager-only (`403` for Dispatcher/Viewer).
- Cannot approve a pay period while any shift has a missing end time.
- Approval locks the period (`APPROVED`), enables CSV export, and emails pay summaries idempotently.
