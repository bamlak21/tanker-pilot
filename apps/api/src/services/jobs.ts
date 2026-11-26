import crypto from 'node:crypto';
import type { Alert, JobRun, Order, TankForecastResult } from '@tankerpilot/shared';
import type { LocalStore } from '../store/db.js';
import { emitSseEvent } from '../store/db.js';
import { fetchWeatherForecast, forecastTankRunout } from '../engines/forecast.js';
import { getDistanceMatrix, getRouteGeometry } from '../engines/routingMatrix.js';
import { runPlannerInWorker } from '../engines/runPlanner.js';
import { computeTruckCostReports } from '../engines/cost.js';
import { calculatePayPeriod } from '../engines/pay.js';
import { explainPlan } from './ai.js';
import { createApprovalForPlan, sendEmailIdempotent } from './actions.js';

const LEASE_MINUTES = 15;

export async function runScheduledJob(
  store: LocalStore,
  name: 'daily' | 'weekly' | 'spare',
  config: { orsApiKey?: string; geminiApiKey?: string; resendApiKey?: string }
): Promise<JobRun> {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const lockKey = `${name}:${dateStr}`;

  // Check active lock
  const activeLock = store.data.jobRuns.find(
    (j) =>
      j.lockKey === lockKey &&
      j.state === 'running' &&
      new Date(j.leaseExpiresAt).getTime() > now.getTime()
  );
  if (activeLock) {
    return activeLock;
  }

  const jobRun: JobRun = {
    id: `job_${crypto.randomUUID().slice(0, 8)}`,
    name,
    date: dateStr,
    lockKey,
    leaseExpiresAt: new Date(now.getTime() + LEASE_MINUTES * 60_000).toISOString(),
    state: 'running',
    steps: [],
    startedAt: now.toISOString(),
  };
  store.data.jobRuns.unshift(jobRun);
  store.save();
  emitSseEvent('job_started', { jobId: jobRun.id, name });

  const runStep = async (stepName: string, fn: () => Promise<string>) => {
    const step = { name: stepName, status: 'running' as const, durationMs: 0, message: '' };
    jobRun.steps.push(step);
    const t0 = Date.now();
    try {
      const msg = await fn();
      (step as { status: string }).status = 'completed';
      step.message = msg;
      step.durationMs = Date.now() - t0;
    } catch (err) {
      (step as { status: string }).status = 'failed';
      step.message = err instanceof Error ? err.message : 'Step error';
      step.durationMs = Date.now() - t0;
    }
    store.save();
    emitSseEvent('job_step', { jobId: jobRun.id, step });
  };

  if (name === 'daily') {
    let forecasts: TankForecastResult[] = [];
    let createdOrders = 0;

    await runStep('1. Check stale tank sensors', async () => {
      let staleCount = 0;
      for (const tank of store.data.tanks) {
        const ageHours = (Date.now() - new Date(tank.lastReadingAt).getTime()) / 3600_000;
        if (ageHours > 24 || tank.sensorStale) {
          staleCount++;
          const exists = store.data.alerts.some(
            (a) => a.type === 'stale_sensor' && a.referenceId === tank.id && a.state === 'open'
          );
          if (!exists) {
            store.data.alerts.unshift({
              id: `alr_${crypto.randomUUID().slice(0, 8)}`,
              type: 'stale_sensor',
              severity: 'warning',
              referenceId: tank.id,
              title: `Stale sensor on ${tank.id}`,
              message: `No reading in ${Math.round(ageHours)}h. Using fallback estimate.`,
              state: 'open',
              createdAt: new Date().toISOString(),
            });
          }
        }
      }
      return `Checked ${store.data.tanks.length} tanks; ${staleCount} stale`;
    });

    let weatherDays: Array<{ date: string; avgTempF: number }> = [];
    await runStep('2. Fetch Open-Meteo weather forecast', async () => {
      const wx = await fetchWeatherForecast(
        store.data.depot.lat,
        store.data.depot.lng,
        store.data.coldSnapOffsetF
      );
      weatherDays = wx.days;
      return `${wx.live ? 'Live Open-Meteo' : 'Cached fallback'}: 7-day avg ${Math.round(
        weatherDays.reduce((s, d) => s + d.avgTempF, 0) / Math.max(1, weatherDays.length)
      )}°F`;
    });

    await runStep('3. Run tank run-out forecast', async () => {
      const sitesById = new Map(store.data.sites.map((s) => [s.id, s]));
      const custById = new Map(store.data.customers.map((c) => [c.id, c]));
      forecasts = store.data.tanks
        .map((tank) => {
          const site = sitesById.get(tank.siteId);
          const cust = site ? custById.get(site.customerId) : undefined;
          if (!site || !cust) return null;
          return forecastTankRunout(tank, site, cust, weatherDays);
        })
        .filter((x): x is TankForecastResult => x !== null);
      const lowCount = forecasts.filter((f) => f.needsOrder).length;
      return `Forecasted ${forecasts.length} tanks; ${lowCount} need refill`;
    });

    await runStep('4. Create/refresh idempotent draft refill orders & critical alerts', async () => {
      let criticalCount = 0;
      for (const f of forecasts) {
        if (f.isCritical) {
          criticalCount++;
          const exists = store.data.alerts.some(
            (a) => a.type === 'low_tank' && a.referenceId === f.tankId && a.state === 'open'
          );
          if (!exists) {
            const alert: Alert = {
              id: `alr_${crypto.randomUUID().slice(0, 8)}`,
              type: 'low_tank',
              severity: 'critical',
              referenceId: f.tankId,
              title: `Critical Tank: ${f.siteName}`,
              message: `${f.currentLevelGal} gal (${f.daysLeft}d left). Auto refill order queued.`,
              state: 'open',
              createdAt: new Date().toISOString(),
            };
            store.data.alerts.unshift(alert);
          }
        }

        if (f.needsOrder) {
          const idempKey = `refill:${f.tankId}:${dateStr}`;
          const existing = store.data.orders.find((o) => o.idempotencyKey === idempKey);
          const site = store.data.sites.find((s) => s.id === f.siteId)!;
          if (existing) {
            existing.quantityGal = f.suggestedOrderGal;
            existing.priority = f.isCritical ? 'urgent' : 'normal';
            existing.updatedAt = new Date().toISOString();
          } else {
            const order: Order = {
              id: `ord_refill_${crypto.randomUUID().slice(0, 6)}`,
              customerId: site.customerId,
              siteId: site.id,
              tankId: f.tankId,
              product: f.product,
              quantityGal: f.suggestedOrderGal,
              deadline: new Date(Date.now() + 36 * 3600_000).toISOString(),
              priority: f.isCritical ? 'urgent' : 'normal',
              source: 'auto',
              state: 'READY',
              idempotencyKey: idempKey,
              notes: `Auto-refill (${f.daysLeft}d left at ${f.predictedUsePerDay} gal/day)`,
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            store.data.orders.unshift(order);
            createdOrders++;
          }
        }
      }
      return `Created ${createdOrders} new refill orders, ${criticalCount} critical alerts`;
    });

    await runStep('5. Build draft route plan & approval request', async () => {
      const readyOrders = store.data.orders.filter((o) => o.state === 'READY');
      if (readyOrders.length === 0) return 'No READY orders to plan';
      const points = [store.data.depot, ...store.data.sites];
      const matrix = await getDistanceMatrix(points, config.orsApiKey);
      const planId = `plan_${crypto.randomUUID().slice(0, 8)}`;
      const plan = await runPlannerInWorker({
        planId,
        date: dateStr,
        depot: store.data.depot,
        orders: readyOrders,
        trucks: store.data.trucks,
        drivers: store.data.drivers,
        sites: store.data.sites,
        matrix,
        timeBudgetMs: 1200,
        seed: 42,
      });
      await Promise.all(
        plan.routes.map(async (r) => {
          const waypoints = [
            { lat: store.data.depot.lat, lng: store.data.depot.lng },
            ...r.stops.map((s) => ({ lat: s.lat, lng: s.lng })),
            { lat: store.data.depot.lat, lng: store.data.depot.lng },
          ];
          r.geometry = await getRouteGeometry(waypoints, config.orsApiKey);
        })
      );
      const exp = await explainPlan(plan, config.geminiApiKey);
      plan.explanation = exp.text;
      plan.explanationGrounded = exp.grounded;
      store.data.plans.unshift(plan);
      createApprovalForPlan(store, plan);
      await sendEmailIdempotent(store, {
        type: 'daily_summary',
        recipient: 'dispatcher@tankerpilot.local',
        subject: `Daily Refill & Route Plan Ready (${dateStr})`,
        body: `Daily job created ${createdOrders} refill orders and built plan ${plan.id} with ${plan.routes.length} routes (${plan.totalDistanceMiles} mi).`,
        idempotencyKey: `daily_summary:${dateStr}`,
        resendApiKey: config.resendApiKey,
      });
      return `Built plan ${plan.id} with ${plan.routes.length} routes`;
    });
  } else if (name === 'weekly') {
    await runStep('1. Build weekly driver pay draft', async () => {
      const end = new Date();
      const start = new Date(end.getTime() - 6 * 86400_000);
      const startStr = start.toISOString().slice(0, 10);
      const endStr = end.toISOString().slice(0, 10);

      const existingApproved = store.data.payPeriods.find(
        (p) => p.start === startStr && p.state === 'APPROVED'
      );
      if (existingApproved) {
        return `Pay period ${existingApproved.id} is already APPROVED and locked`;
      }

      const period = calculatePayPeriod(
        `pp_${startStr}`,
        startStr,
        endStr,
        store.data.drivers,
        store.data.shifts
      );

      const idx = store.data.payPeriods.findIndex((p) => p.id === period.id && p.state === 'DRAFT');
      if (idx >= 0) store.data.payPeriods[idx] = period;
      else store.data.payPeriods.unshift(period);

      const flagCount = period.lines.reduce((s, l) => s + l.flags.length, 0);
      return `Pay draft ${period.id}: ${period.lines.length} drivers, ${flagCount} flags`;
    });

    await runStep('2. Compute weekly fleet cost report & anomalies', async () => {
      const allRoutes = store.data.plans.flatMap((p) => p.routes);
      const reports = computeTruckCostReports(
        store.data.trucks,
        store.data.repairs,
        store.data.rentals,
        allRoutes,
        30
      );
      const flagged = reports.filter((r) => r.flags.length > 0).length;
      return `Analyzed ${reports.length} trucks; ${flagged} cost anomaly flags`;
    });
  } else if (name === 'spare') {
    await runStep('1. Expire stale pending approvals (>12h)', async () => {
      let expired = 0;
      for (const apr of store.data.approvals) {
        if (apr.state === 'pending' && new Date(apr.expiresAt).getTime() < Date.now()) {
          apr.state = 'expired';
          expired++;
        }
      }
      return `Expired ${expired} stale approval(s)`;
    });
  }

  const anyFailed = jobRun.steps.some((s) => s.status === 'failed');
  jobRun.state = anyFailed ? 'partial_failure' : 'completed';
  jobRun.finishedAt = new Date().toISOString();
  store.addAudit({
    actorType: 'job',
    actorId: `scheduler:${name}`,
    action: `JOB_${name.toUpperCase()}_${jobRun.state.toUpperCase()}`,
    entityType: 'job_run',
    entityId: jobRun.id,
    changeSummary: jobRun.steps.map((s) => `${s.name}: ${s.status}`).join(' | '),
    reason: 'Scheduled or manual job run',
  });

  emitSseEvent('job_finished', { jobId: jobRun.id, name, state: jobRun.state });
  return jobRun;
}
