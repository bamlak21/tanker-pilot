import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pino from 'pino';
import {
  ApprovalDecisionSchema,
  BreakdownOptionsRequestSchema,
  CheckOrderAvailabilityRequestSchema,
  CreateDriverRequestSchema,
  CreateOrderRequestSchema,
  CreatePlanRequestSchema,
  CreateRepairRequestSchema,
  CreateSiteRequestSchema,
  ParseOrderRequestSchema,
  ParseRepairRequestSchema,
  PatchAlertRequestSchema,
  PatchPlanRequestSchema,
  TelemetryIngestSchema,
  TruckEventRequestSchema,
  UpdateCustomerRequestSchema,
  UpdateDriverRequestSchema,
  type Order,
  type Repair,
  type UserRole,
} from '@tankerpilot/shared';
import { LocalStore, emitSseEvent, sseEmitter } from './store/db.js';
import { createSeededState } from './seed.js';
import { getDistanceMatrix, getRouteGeometry } from './engines/routingMatrix.js';
import { runPlannerInWorker } from './engines/runPlanner.js';
import { allocateCompartmentsForStops } from './engines/planner.js';
import { validatePlan } from './engines/checker.js';
import { evaluateOrderAvailability } from './engines/availability.js';
import { fetchWeatherForecast, forecastTankRunout } from './engines/forecast.js';
import { compareBreakdownOptions, computeTruckCostReports } from './engines/cost.js';
import { calculatePayPeriod, generatePayCsv } from './engines/pay.js';
import {
  explainBreakdownComparison,
  explainPlan,
  parseCustomerOrder,
  parseRepairInvoice,
} from './services/ai.js';
import {
  computePlanVersionHash,
  createApprovalForPlan,
  createCalendarEventIdempotent,
  dispatchApprovedPlan,
  sendEmailIdempotent,
} from './services/actions.js';
import { runScheduledJob } from './services/jobs.js';
import { authenticateUser, signAuthToken, verifyAuthToken } from './services/auth.js';

export interface AppConfig {
  corsOrigin?: string;
  geminiApiKey?: string;
  orsApiKey?: string;
  resendApiKey?: string;
  telemetryApiKey?: string;
  demoAuthEnabled?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      userRole?: UserRole;
      userId?: string;
    }
  }
}

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: ['req.headers.authorization', 'req.headers["x-api-key"]'],
});

export function createApp(store: LocalStore, config: AppConfig = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: config.corsOrigin ?? '*',
      credentials: true,
    })
  );
  app.use(express.json({ limit: '10mb' }));

  const limiter = rateLimit({
    windowMs: 60_000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', limiter);

  // Health endpoints
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  app.get('/readyz', (_req, res) => {
    res.json({
      status: 'ready',
      trucks: store.data.trucks.length,
      sites: store.data.sites.length,
    });
  });

  // Public Auth endpoints
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }
    const user = authenticateUser(email, password);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    const token = signAuthToken(user);
    res.json({ token, user });
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Auth middleware for all protected /api routes
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    const token = bearer ?? queryToken;

    if (token) {
      const user = verifyAuthToken(token);
      if (!user) {
        res.status(401).json({ error: 'Invalid or expired session token' });
        return;
      }
      req.userRole = user.role;
      req.userId = user.id;
      next();
      return;
    }

    res.status(401).json({ error: 'Authentication required. Please sign in.' });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    res.json({ user: { id: req.userId, role: req.userRole } });
  });

  const requireRole =
    (...roles: UserRole[]) =>
    (req: Request, res: Response, next: NextFunction) => {
      if (!req.userRole || !roles.includes(req.userRole)) {
        res.status(403).json({ error: `Forbidden: requires role ${roles.join(' or ')}` });
        return;
      }
      next();
    };

  // SSE stream
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const onEvent = (payload: { event: string; data: unknown }) => {
      res.write(`event: ${payload.event}\ndata: ${JSON.stringify(payload.data)}\n\n`);
    };
    sseEmitter.on('sse', onEvent);

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseEmitter.off('sse', onEvent);
    });
  });

  // Dashboard snapshot
  app.get('/api/dashboard', (_req, res) => {
    res.json({
      depot: store.data.depot,
      trucks: store.data.trucks,
      sites: store.data.sites,
      customers: store.data.customers,
      tanks: store.data.tanks,
      drivers: store.data.drivers.map(({ id, name, status, weeklyHourLimit, hoursWorkedThisWeek, licenseExpiry }) => ({
        id,
        name,
        status,
        weeklyHourLimit,
        hoursWorkedThisWeek,
        licenseExpiry,
      })),
      orders: store.data.orders,
      plans: store.data.plans,
      approvals: store.data.approvals,
      alerts: store.data.alerts,
      messages: store.data.messages.slice(0, 50),
      autonomy: store.data.autonomy,
      coldSnapOffsetF: store.data.coldSnapOffsetF,
    });
  });

  // Orders
  app.get('/api/orders', (req, res) => {
    const stateFilter = req.query.state as string | undefined;
    let items = store.data.orders;
    if (stateFilter) {
      items = items.filter((o) => o.state === stateFilter);
    }
    res.json({ orders: items });
  });

  app.post('/api/orders/parse', requireRole('dispatcher', 'manager'), async (req, res) => {
    const parsed = ParseOrderRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const normalized = parsed.data.rawText.trim().toLowerCase().replace(/\s+/g, ' ');
    const duplicate = store.data.orders.find(
      (o) => o.rawText && o.rawText.trim().toLowerCase().replace(/\s+/g, ' ') === normalized
    );

    const draft = await parseCustomerOrder(
      parsed.data.rawText,
      store.data.customers,
      store.data.sites,
      config.geminiApiKey
    );

    if (draft.promptInjectionFlagged) {
      store.data.alerts.unshift({
        id: `alr_${crypto.randomUUID().slice(0, 8)}`,
        type: 'prompt_injection',
        severity: 'warning',
        referenceId: 'order_parse',
        title: 'Prompt injection pattern flagged in customer email',
        message: 'Customer text contained instruction-like text and was isolated as data.',
        state: 'open',
        createdAt: new Date().toISOString(),
      });
      store.save();
    }

    const site = draft.siteId ? store.data.sites.find((s) => s.id === draft.siteId) ?? null : null;
    const availabilityPreview = evaluateOrderAvailability({
      site,
      product: draft.product,
      quantityGal: draft.quantityGal,
      deadlineIso: draft.deadlineIso,
      trucks: store.data.trucks,
      dispatchedPlans: store.data.plans.filter((p) => p.state === 'DISPATCHED'),
    });

    res.json({
      draft,
      duplicateWarning: duplicate ? 'A similar order was already submitted recently.' : null,
      availabilityPreview,
    });
  });

  app.post('/api/orders/check-availability', requireRole('dispatcher', 'manager'), (req, res) => {
    const parsed = CheckOrderAvailabilityRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const site = parsed.data.siteId
      ? store.data.sites.find((s) => s.id === parsed.data.siteId) ?? null
      : null;

    const availabilityPreview = evaluateOrderAvailability({
      site,
      product: parsed.data.product ?? null,
      quantityGal: parsed.data.quantityGal ?? null,
      deadlineIso: parsed.data.deadline ?? null,
      trucks: store.data.trucks,
      dispatchedPlans: store.data.plans.filter((p) => p.state === 'DISPATCHED'),
    });

    res.json({ availabilityPreview });
  });

  app.post('/api/orders', requireRole('dispatcher', 'manager'), (req, res) => {
    const parsed = CreateOrderRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const deadlineMs = new Date(parsed.data.deadline).getTime();
    const isPast = Number.isNaN(deadlineMs) || deadlineMs < Date.now() - 3600_000;
    const state: Order['state'] = isPast ? 'NEEDS_INFO' : 'READY';

    const order: Order = {
      id: `ord_${crypto.randomUUID().slice(0, 8)}`,
      customerId: parsed.data.customerId,
      siteId: parsed.data.siteId,
      tankId: parsed.data.tankId,
      product: parsed.data.product,
      quantityGal: parsed.data.quantityGal,
      originalQuantityText: parsed.data.originalQuantityText,
      deadline: parsed.data.deadline,
      priority: parsed.data.priority,
      source: parsed.data.source,
      state,
      rawText: parsed.data.rawText,
      notes: parsed.data.notes,
      promptInjectionFlagged: parsed.data.promptInjectionFlagged,
      missingFields: isPast ? ['deadline'] : [],
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    store.data.orders.unshift(order);
    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'ORDER_CREATED',
      entityType: 'order',
      entityId: order.id,
      changeSummary: `${order.quantityGal} gal ${order.product} for site ${order.siteId} (${order.state})`,
      reason: 'Dispatcher confirmed order',
    });

    res.status(201).json({ order });
  });

  app.post('/api/orders/:id/deliver', requireRole('dispatcher', 'manager'), (req, res) => {
    const order = store.data.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    order.state = 'DELIVERED';
    order.version += 1;
    order.updatedAt = new Date().toISOString();

    if (order.tankId) {
      const tank = store.data.tanks.find((t) => t.id === order.tankId);
      if (tank) {
        tank.lastLevelGal = Math.min(tank.capacityGal, tank.lastLevelGal + order.quantityGal);
        tank.lastReadingAt = order.updatedAt;
      }
    }

    // If all orders on the dispatched truck's route are now delivered, return truck to AVAILABLE
    const dispatchedPlans = store.data.plans.filter((p) => p.state === 'DISPATCHED');
    for (const dp of dispatchedPlans) {
      for (const r of dp.routes) {
        if (r.stops.some((s) => s.orderId === order.id)) {
          const allDone = r.stops.every((s) => {
            const o = store.data.orders.find((x) => x.id === s.orderId);
            return o?.state === 'DELIVERED' || o?.state === 'CANCELLED';
          });
          if (allDone) {
            const trk = store.data.trucks.find((t) => t.id === r.truckId);
            if (trk && trk.status === 'IN_ROUTE') {
              trk.status = 'AVAILABLE';
            }
          }
        }
      }
    }

    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'ORDER_DELIVERED',
      entityType: 'order',
      entityId: order.id,
      changeSummary: `Marked ${order.quantityGal} gal ${order.product} delivered`,
      reason: 'Delivery confirmed',
    });
    res.json({ order });
  });

  app.post('/api/orders/:id/cancel', requireRole('dispatcher', 'manager'), (req, res) => {
    const order = store.data.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    order.state = 'CANCELLED';
    order.version += 1;
    order.updatedAt = new Date().toISOString();
    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'ORDER_CANCELLED',
      entityType: 'order',
      entityId: order.id,
      changeSummary: `Cancelled order ${order.id}`,
      reason: 'Operator cancelled order',
    });
    res.json({ order });
  });

  app.post('/api/orders/consolidate', requireRole('dispatcher', 'manager'), (req, res) => {
    const ids = Array.isArray(req.body?.orderIds) ? (req.body.orderIds as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    if (ids.length < 2) {
      res.status(400).json({ error: 'Select at least 2 Ready orders to consolidate.' });
      return;
    }

    const targets = ids
      .map((id) => store.data.orders.find((o) => o.id === id))
      .filter((o): o is Order => Boolean(o));

    if (targets.length !== ids.length || targets.some((o) => o.state !== 'READY')) {
      res.status(400).json({ error: 'All orders to consolidate must exist and be in READY state.' });
      return;
    }

    const { siteId, product } = targets[0];
    if (targets.some((o) => o.siteId !== siteId || o.product !== product)) {
      res.status(400).json({ error: 'Orders must share the same site and fuel product to consolidate.' });
      return;
    }

    const sorted = [...targets].sort(
      (a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime()
    );
    const primary = sorted[0];
    const others = sorted.slice(1);
    const nowIso = new Date().toISOString();

    primary.quantityGal = sorted.reduce((sum, o) => sum + o.quantityGal, 0);
    primary.version += 1;
    primary.updatedAt = nowIso;
    primary.notes = [primary.notes, `Consolidated ${sorted.length} same-site orders.`]
      .filter(Boolean)
      .join(' ');

    for (const o of others) {
      o.state = 'CANCELLED';
      o.version += 1;
      o.updatedAt = nowIso;
    }

    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'ORDERS_CONSOLIDATED',
      entityType: 'order',
      entityId: primary.id,
      changeSummary: `Consolidated ${sorted.length} ${product} orders for ${siteId} into ${primary.quantityGal} gal`,
      reason: 'Avoid duplicate stop & service time',
    });

    res.json({ order: primary, mergedIds: others.map((o) => o.id) });
  });

  // Plans
  app.get('/api/plans', (_req, res) => {
    res.json({ plans: store.data.plans });
  });

  app.get('/api/plans/:id', (req, res) => {
    const plan = store.data.plans.find((p) => p.id === req.params.id);
    if (!plan) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }
    res.json({ plan });
  });

  function getActiveDispatchedRoutes(date: string, excludePlanId?: string) {
    const ordersById = new Map(store.data.orders.map((o) => [o.id, o]));
    return store.data.plans
      .filter((p) => p.state === 'DISPATCHED' && p.date === date && p.id !== excludePlanId)
      .flatMap((p) => p.routes)
      .filter((r) =>
        r.stops.some((s) => {
          const st = ordersById.get(s.orderId)?.state;
          return st !== 'DELIVERED' && st !== 'CANCELLED';
        })
      );
  }

  app.post('/api/plans', requireRole('dispatcher', 'manager'), async (req, res) => {
    const parsed = CreatePlanRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const readyOrders = store.data.orders.filter((o) => {
      if (o.state !== 'READY') return false;
      if (parsed.data.orderIds && parsed.data.orderIds.length > 0) {
        return parsed.data.orderIds.includes(o.id);
      }
      return true;
    });

    const planId = `plan_${crypto.randomUUID().slice(0, 8)}`;
    emitSseEvent('plan_progress', { planId, stage: 'matrix' });

    const points = [store.data.depot, ...store.data.sites];
    const matrix = await getDistanceMatrix(points, config.orsApiKey);

    emitSseEvent('plan_progress', { planId, stage: 'solving' });
    const plan = await runPlannerInWorker({
      planId,
      date: parsed.data.date,
      depot: store.data.depot,
      orders: readyOrders,
      trucks: store.data.trucks,
      drivers: store.data.drivers,
      sites: store.data.sites,
      matrix,
      timeBudgetMs: 1500,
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

    for (const r of plan.routes) {
      for (const stop of r.stops) {
        const ord = store.data.orders.find((o) => o.id === stop.orderId);
        if (ord) {
          ord.state = 'PLANNED';
          ord.version += 1;
          ord.updatedAt = new Date().toISOString();
        }
      }
    }

    const approval = plan.routes.length > 0 ? createApprovalForPlan(store, plan) : null;

    if (approval && store.data.autonomy.approveAndSendPlan === 'auto_act' && plan.validationResult.valid) {
      approval.state = 'approved';
      approval.decidedBy = 'autonomy_policy';
      approval.decidedAt = new Date().toISOString();
      approval.reason = 'Auto-approved by Autonomy Policy';
      plan.state = 'APPROVED';
      await dispatchApprovedPlan(store, plan, req.userId!, config.resendApiKey);
    }

    store.addAudit({
      actorType: 'agent',
      actorId: 'route_planner',
      action: 'PLAN_CREATED',
      entityType: 'plan',
      entityId: plan.id,
      changeSummary: `${plan.routes.length} routes, ${plan.totalDistanceMiles} mi, ${plan.unassignedOrders.length} unassigned`,
      reason: 'Planner run requested by dispatcher',
    });

    emitSseEvent('plan_progress', { planId, stage: 'done' });
    res.status(201).json({ plan, approval });
  });

  app.patch('/api/plans/:id', requireRole('dispatcher', 'manager'), (req, res) => {
    const plan = store.data.plans.find((p) => p.id === req.params.id);
    if (!plan) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }

    const parsed = PatchPlanRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    if (parsed.data.version !== plan.version) {
      res.status(409).json({
        error: 'Optimistic lock conflict: plan was modified by another user. Refresh and retry.',
      });
      return;
    }

    if (parsed.data.reassignTruck) {
      const route = plan.routes.find((r) => r.id === parsed.data.reassignTruck!.routeId);
      const newTruck = store.data.trucks.find((t) => t.id === parsed.data.reassignTruck!.newTruckId);
      if (route && newTruck) {
        route.truckId = newTruck.id;
        route.truckName = newTruck.name;
        const newAllocs = allocateCompartmentsForStops(
          newTruck,
          route.stops.map((s) => ({ product: s.product, quantityGal: s.quantityGal }))
        );
        if (newAllocs) {
          route.stops.forEach((s, idx) => {
            s.allocations = newAllocs[idx];
          });
        }
      }
    }

    if (parsed.data.moveStop) {
      const { orderId, fromRouteId, toRouteId, toIndex } = parsed.data.moveStop;
      const fromRoute = plan.routes.find((r) => r.id === fromRouteId);
      const toRoute = plan.routes.find((r) => r.id === toRouteId);
      if (fromRoute && toRoute) {
        const stopIdx = fromRoute.stops.findIndex((s) => s.orderId === orderId);
        if (stopIdx >= 0) {
          const [moved] = fromRoute.stops.splice(stopIdx, 1);
          const boundedIdx = Math.max(0, Math.min(toIndex, toRoute.stops.length));
          toRoute.stops.splice(boundedIdx, 0, moved);
          fromRoute.stops.forEach((s, i) => { s.sequence = i + 1; });
          toRoute.stops.forEach((s, i) => { s.sequence = i + 1; });
          fromRoute.gallonsDelivered = fromRoute.stops.reduce((sum, s) => sum + s.quantityGal, 0);
          toRoute.gallonsDelivered = toRoute.stops.reduce((sum, s) => sum + s.quantityGal, 0);
        }
      }
    }

    const sameDateDispatchedRoutes = getActiveDispatchedRoutes(plan.date, plan.id);

    plan.validationResult = validatePlan({
      routes: plan.routes,
      trucksById: new Map(store.data.trucks.map((t) => [t.id, t])),
      driversById: new Map(store.data.drivers.map((d) => [d.id, d])),
      sitesById: new Map(store.data.sites.map((s) => [s.id, s])),
      ordersById: new Map(store.data.orders.map((o) => [o.id, o])),
      dispatchedRoutes: sameDateDispatchedRoutes,
    });

    plan.version += 1;
    plan.updatedAt = new Date().toISOString();

    const pendingApr = store.data.approvals.find(
      (a) => a.targetId === plan.id && a.state === 'pending'
    );
    if (pendingApr) {
      pendingApr.versionHash = computePlanVersionHash(plan);
      pendingApr.payload = { planId: plan.id, version: plan.version };
    }

    store.save();

    res.json({ plan });
  });

  // Approvals
  app.get('/api/approvals', (_req, res) => {
    res.json({ approvals: store.data.approvals });
  });

  app.post('/api/approvals/:id/approve', requireRole('dispatcher', 'manager'), async (req, res) => {
    const approval = store.data.approvals.find((a) => a.id === req.params.id);
    if (!approval) {
      res.status(404).json({ error: 'Approval not found' });
      return;
    }

    if (approval.state !== 'pending') {
      res.status(409).json({ error: `Approval is already ${approval.state}` });
      return;
    }

    if (new Date(approval.expiresAt).getTime() < Date.now()) {
      approval.state = 'expired';
      store.save();
      res.status(409).json({ error: 'Approval expired (>12h). Please rebuild plan.' });
      return;
    }

    const parsed = ApprovalDecisionSchema.safeParse(req.body ?? {});
    const reason = parsed.success ? parsed.data.reason : undefined;

    if (approval.type === 'plan_dispatch') {
      const plan = store.data.plans.find((p) => p.id === approval.targetId);
      if (!plan) {
        res.status(404).json({ error: 'Target plan not found' });
        return;
      }

      const currentHash = computePlanVersionHash(plan);
      if (currentHash !== approval.versionHash) {
        approval.state = 'expired';
        store.save();
        res.status(409).json({ error: 'Plan data changed since approval was requested. Review new plan.' });
        return;
      }

      const sameDateDispatchedRoutes = getActiveDispatchedRoutes(plan.date, plan.id);

      const validation = validatePlan({
        routes: plan.routes,
        trucksById: new Map(store.data.trucks.map((t) => [t.id, t])),
        driversById: new Map(store.data.drivers.map((d) => [d.id, d])),
        sitesById: new Map(store.data.sites.map((s) => [s.id, s])),
        ordersById: new Map(store.data.orders.map((o) => [o.id, o])),
        dispatchedRoutes: sameDateDispatchedRoutes,
      });

      if (!validation.valid) {
        res.status(422).json({ error: 'Plan failed constraint re-check', violations: validation.violations });
        return;
      }

      approval.state = 'approved';
      approval.decidedBy = req.userId;
      approval.decidedAt = new Date().toISOString();
      approval.reason = reason ?? 'Approved by dispatcher';
      plan.state = 'APPROVED';

      const dispatchResult = await dispatchApprovedPlan(
        store,
        plan,
        req.userId!,
        config.resendApiKey
      );
      res.json({ approval, plan, dispatchResult });
      return;
    }

    approval.state = 'approved';
    approval.decidedBy = req.userId;
    approval.decidedAt = new Date().toISOString();
    approval.reason = reason ?? 'Approved';
    store.save();
    res.json({ approval });
  });

  app.post('/api/approvals/:id/reject', requireRole('dispatcher', 'manager'), (req, res) => {
    const approval = store.data.approvals.find((a) => a.id === req.params.id);
    if (!approval) {
      res.status(404).json({ error: 'Approval not found' });
      return;
    }
    const parsed = ApprovalDecisionSchema.safeParse(req.body ?? {});
    approval.state = 'rejected';
    approval.decidedBy = req.userId;
    approval.decidedAt = new Date().toISOString();
    approval.reason = (parsed.success && parsed.data.reason) || 'Rejected by user';

    if (approval.type === 'plan_dispatch') {
      const plan = store.data.plans.find((p) => p.id === approval.targetId);
      if (plan) {
        plan.state = 'REJECTED';
        // Reset PLANNED orders back to READY so they are never stranded
        for (const r of plan.routes) {
          for (const stop of r.stops) {
            const ord = store.data.orders.find((o) => o.id === stop.orderId);
            if (ord && ord.state === 'PLANNED') {
              ord.state = 'READY';
              ord.version += 1;
              ord.updatedAt = new Date().toISOString();
            }
          }
        }
      }
    }

    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'APPROVAL_REJECTED',
      entityType: 'approval',
      entityId: approval.id,
      changeSummary: `Rejected ${approval.title}`,
      reason: approval.reason,
    });
    res.json({ approval });
  });

  // Create Customer + Site + Tank (for unknown addresses)
  app.post('/api/sites', requireRole('dispatcher', 'manager'), (req, res) => {
    const parsed = CreateSiteRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const existingCust = store.data.customers.find(
      (c) => c.name.toLowerCase() === parsed.data.customerName.trim().toLowerCase()
    );
    const customerId = existingCust?.id ?? `cust_${crypto.randomUUID().slice(0, 6)}`;
    if (!existingCust) {
      store.data.customers.push({
        id: customerId,
        name: parsed.data.customerName.trim(),
        contactName: parsed.data.contactName?.trim() || 'Site Dispatch',
        contactEmail:
          parsed.data.contactEmail?.trim() ||
          `orders@${parsed.data.customerName.toLowerCase().replace(/[^a-z0-9]/g, '')}.example.com`,
        contactPhone: '555-0199',
        billingTerms: 'Net 30',
      });
    }

    const siteId = `site_${crypto.randomUUID().slice(0, 6)}`;
    const lat = parsed.data.lat ?? store.data.depot.lat + (Math.random() - 0.5) * 0.08;
    const lng = parsed.data.lng ?? store.data.depot.lng + (Math.random() - 0.5) * 0.08;
    const site = {
      id: siteId,
      customerId,
      name: parsed.data.siteName.trim(),
      address: parsed.data.address.trim(),
      lat: Math.round(lat * 10000) / 10000,
      lng: Math.round(lng * 10000) / 10000,
      accessWindowStart: '06:00',
      accessWindowEnd: '18:00',
      maxTruckLengthFt: 45,
    };
    store.data.sites.push(site);

    const tank = {
      id: `tank_${crypto.randomUUID().slice(0, 6)}`,
      siteId,
      product: parsed.data.product,
      capacityGal: parsed.data.tankCapacityGal,
      reserveGal: Math.round(parsed.data.tankCapacityGal * 0.15),
      lastLevelGal: Math.round(parsed.data.tankCapacityGal * 0.3),
      lastReadingAt: new Date().toISOString(),
      baseUseGalPerDay: 30,
      kFactor: 2.5,
      residualP80: 15,
      confidence: 'low' as const,
    };
    store.data.tanks.push(tank);

    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'SITE_CREATED',
      entityType: 'site',
      entityId: siteId,
      changeSummary: `Created site ${site.name} (${parsed.data.customerName})`,
      reason: 'New customer/site added during order intake',
    });

    res.status(201).json({ site, tank });
  });

  // Directory: Customers & Drivers (real names & emails for manifests, ETAs, and pay summaries)
  app.get('/api/directory', requireRole('dispatcher', 'manager', 'viewer'), (_req, res) => {
    res.json({
      customers: store.data.customers,
      sites: store.data.sites,
      drivers: store.data.drivers.map(({ id, name, email, status, weeklyHourLimit, hoursWorkedThisWeek, licenseExpiry }) => ({
        id,
        name,
        email,
        status,
        weeklyHourLimit,
        hoursWorkedThisWeek,
        licenseExpiry,
      })),
    });
  });

  app.patch('/api/customers/:id', requireRole('dispatcher', 'manager'), (req, res) => {
    const customer = store.data.customers.find((c) => c.id === req.params.id);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const parsed = UpdateCustomerRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    Object.assign(customer, parsed.data);
    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'CUSTOMER_UPDATED',
      entityType: 'customer',
      entityId: customer.id,
      changeSummary: `Updated contact for ${customer.name} (${customer.contactName} <${customer.contactEmail}>)`,
      reason: 'Directory contact update',
    });
    res.json({ customer });
  });

  app.post('/api/drivers', requireRole('manager'), (req, res) => {
    const parsed = CreateDriverRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const driver = {
      id: `drv_${crypto.randomUUID().slice(0, 6)}`,
      name: parsed.data.name.trim(),
      email: parsed.data.email.trim(),
      payRules: {
        hourlyRateCents: Math.round(parsed.data.hourlyRateDollars * 100),
        overtimeMultiplier: 1.5,
        tripBonusCents: 1200,
        volumeBonusCentsPer1000Gal: 500,
        nightDiffCentsPerHour: 250,
        minShiftPayCents: 10000,
        validFrom: new Date().toISOString().slice(0, 10),
      },
      weeklyHourLimit: parsed.data.weeklyHourLimit,
      hoursWorkedThisWeek: 0,
      drivingHoursToday: 0,
      dutyHoursToday: 0,
      licenseExpiry: parsed.data.licenseExpiry,
      status: 'ACTIVE' as const,
      avg8WeekOvertimeHours: 2,
    };
    store.data.drivers.push(driver);
    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'DRIVER_CREATED',
      entityType: 'driver',
      entityId: driver.id,
      changeSummary: `Added driver ${driver.name} <${driver.email}>`,
      reason: 'Manager added driver to directory',
    });
    res.status(201).json({ driver });
  });

  app.patch('/api/drivers/:id', requireRole('dispatcher', 'manager'), (req, res) => {
    const driver = store.data.drivers.find((d) => d.id === req.params.id);
    if (!driver) {
      res.status(404).json({ error: 'Driver not found' });
      return;
    }
    const parsed = UpdateDriverRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    Object.assign(driver, parsed.data);
    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'DRIVER_UPDATED',
      entityType: 'driver',
      entityId: driver.id,
      changeSummary: `Updated driver ${driver.name} <${driver.email}>`,
      reason: 'Directory driver update',
    });
    res.json({ driver });
  });

  // Alert state updates
  app.patch('/api/alerts/:id', requireRole('dispatcher', 'manager'), (req, res) => {
    const alert = store.data.alerts.find((a) => a.id === req.params.id);
    if (!alert) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }
    const parsed = PatchAlertRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    alert.state = parsed.data.state;
    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'ALERT_UPDATED',
      entityType: 'alert',
      entityId: alert.id,
      changeSummary: `Alert ${alert.title} marked ${alert.state}`,
      reason: 'Operator reviewed alert',
    });
    res.json({ alert });
  });

  // Predictive Refill & Customers
  app.get('/api/forecast', async (_req, res) => {
    const wx = await fetchWeatherForecast(
      store.data.depot.lat,
      store.data.depot.lng,
      store.data.coldSnapOffsetF
    );
    const sitesById = new Map(store.data.sites.map((s) => [s.id, s]));
    const custById = new Map(store.data.customers.map((c) => [c.id, c]));

    const forecasts = store.data.tanks
      .map((t) => {
        const site = sitesById.get(t.siteId);
        const cust = site ? custById.get(site.customerId) : undefined;
        if (!site || !cust) return null;
        return forecastTankRunout(t, site, cust, wx.days);
      })
      .filter((x) => x !== null)
      .sort((a, b) => a!.daysLeft - b!.daysLeft);

    res.json({ weather: wx, forecasts });
  });

  app.get('/api/customers/:id/forecast', async (req, res) => {
    const customer = store.data.customers.find((c) => c.id === req.params.id);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const wx = await fetchWeatherForecast(
      store.data.depot.lat,
      store.data.depot.lng,
      store.data.coldSnapOffsetF
    );
    const sites = store.data.sites.filter((s) => s.customerId === customer.id);
    const tanks = store.data.tanks.filter((t) => sites.some((s) => s.id === t.siteId));
    const forecasts = tanks.map((t) => {
      const site = sites.find((s) => s.id === t.siteId)!;
      const history = store.data.tankReadings
        .filter((r) => r.tankId === t.id)
        .slice(0, 30)
        .reverse();
      return {
        ...forecastTankRunout(t, site, customer, wx.days),
        history,
      };
    });
    res.json({ customer, forecasts });
  });

  // Fleet costs, breakdowns & repair invoices
  app.get('/api/fleet/costs', (_req, res) => {
    const allRoutes = store.data.plans.flatMap((p) => p.routes);
    const reports = computeTruckCostReports(
      store.data.trucks,
      store.data.repairs,
      store.data.rentals,
      allRoutes,
      30
    );
    res.json({
      reports,
      repairs: store.data.repairs,
      rentals: store.data.rentals,
    });
  });

  app.post('/api/trucks/:id/events', requireRole('dispatcher', 'manager'), (req, res) => {
    const truck = store.data.trucks.find((t) => t.id === req.params.id);
    if (!truck) {
      res.status(404).json({ error: 'Truck not found' });
      return;
    }
    const parsed = TruckEventRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prevStatus = truck.status;
    truck.status = parsed.data.status;
    if (parsed.data.estimatedDowntimeDays) {
      truck.returnDate = new Date(
        Date.now() + parsed.data.estimatedDowntimeDays * 86400_000
      )
        .toISOString()
        .slice(0, 10);
    }

    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'TRUCK_STATUS_CHANGED',
      entityType: 'truck',
      entityId: truck.id,
      changeSummary: `${truck.name}: ${prevStatus} -> ${truck.status}`,
      reason: parsed.data.reason,
    });

    res.json({ truck });
  });

  app.post('/api/trucks/:id/options', requireRole('dispatcher', 'manager'), async (req, res) => {
    const truck = store.data.trucks.find((t) => t.id === req.params.id);
    if (!truck) {
      res.status(404).json({ error: 'Truck not found' });
      return;
    }
    const parsed = BreakdownOptionsRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const activeOrders = store.data.orders.filter(
      (o) => o.state === 'READY' || o.state === 'PLANNED' || o.state === 'PENDING_APPROVAL'
    );
    const matrix = await getDistanceMatrix(
      [store.data.depot, ...store.data.sites],
      config.orsApiKey
    );

    const options = compareBreakdownOptions({
      brokenTruck: truck,
      date: new Date().toISOString().slice(0, 10),
      depot: store.data.depot,
      orders: activeOrders,
      trucks: store.data.trucks,
      drivers: store.data.drivers,
      sites: store.data.sites,
      matrix,
      ...parsed.data,
    });

    const recommendation = explainBreakdownComparison(options);
    res.json({ truck, options, recommendation });
  });

  app.post('/api/trucks/:id/breakdown-act', requireRole('dispatcher', 'manager'), async (req, res) => {
    const truck = store.data.trucks.find((t) => t.id === req.params.id);
    if (!truck) {
      res.status(404).json({ error: 'Truck not found' });
      return;
    }
    const { chosenOption, downtimeDays = 4 } = req.body as {
      chosenOption: 'repair' | 'rent' | 'reassign';
      downtimeDays?: number;
    };

    truck.status = 'IN_REPAIR';
    truck.returnDate = new Date(Date.now() + downtimeDays * 86400_000).toISOString().slice(0, 10);

    if (chosenOption === 'rent') {
      const today = new Date().toISOString().slice(0, 10);
      const endDay = new Date(Date.now() + downtimeDays * 86400_000).toISOString().slice(0, 10);
      store.data.rentals.unshift({
        id: `ren_${crypto.randomUUID().slice(0, 6)}`,
        truckId: truck.id,
        vendor: 'Summit Fleet Rentals',
        dailyRateCents: 35000,
        deliveryFeeCents: 15000,
        pickupFeeCents: 15000,
        leadTimeDays: 1,
        start: today,
        end: endDay,
        status: 'active',
      });

      await sendEmailIdempotent(store, {
        type: 'rental_request',
        recipient: 'dispatch@summitfleetrentals.example.com',
        subject: `Urgent Tanker Rental Request — Replacing ${truck.name} (${downtimeDays}d)`,
        body: `Please dispatch a ${truck.compartments.reduce((s, c) => s + c.capacityGal, 0)} gal replacement tanker for ${downtimeDays} days.`,
        idempotencyKey: `rental:${truck.id}:${today}`,
        resendApiKey: config.resendApiKey,
      });
    }

    createCalendarEventIdempotent(store, {
      subject: `Repair Booking: ${truck.name} (${chosenOption})`,
      body: `Estimated return: ${truck.returnDate}`,
      startIso: new Date().toISOString(),
      endIso: new Date(Date.now() + downtimeDays * 86400_000).toISOString(),
      idempotencyKey: `repair_cal:${truck.id}:${new Date().toISOString().slice(0, 10)}`,
    });

    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'BREAKDOWN_OPTION_EXECUTED',
      entityType: 'truck',
      entityId: truck.id,
      changeSummary: `Executed ${chosenOption} for ${truck.name} (${downtimeDays}d downtime)`,
      reason: 'Dispatcher approved breakdown response',
    });

    // Automatically re-run planner for open READY orders after taking truck out of service
    let replannedPlan = null;
    const openReadyOrders = store.data.orders.filter((o) => o.state === 'READY');
    if (openReadyOrders.length > 0) {
      const replanId = `plan_${crypto.randomUUID().slice(0, 8)}`;
      const matrix = await getDistanceMatrix(
        [store.data.depot, ...store.data.sites],
        config.orsApiKey
      );
      replannedPlan = await runPlannerInWorker({
        planId: replanId,
        date: new Date().toISOString().slice(0, 10),
        depot: store.data.depot,
        orders: openReadyOrders,
        trucks: store.data.trucks,
        drivers: store.data.drivers,
        sites: store.data.sites,
        matrix,
        timeBudgetMs: 1200,
        seed: 42,
      });
      await Promise.all(
        replannedPlan.routes.map(async (r) => {
          const waypoints = [
            { lat: store.data.depot.lat, lng: store.data.depot.lng },
            ...r.stops.map((s) => ({ lat: s.lat, lng: s.lng })),
            { lat: store.data.depot.lat, lng: store.data.depot.lng },
          ];
          r.geometry = await getRouteGeometry(waypoints, config.orsApiKey);
        })
      );
      const exp = await explainPlan(replannedPlan, config.geminiApiKey);
      replannedPlan.explanation = exp.text;
      replannedPlan.explanationGrounded = exp.grounded;
      store.data.plans.unshift(replannedPlan);
      for (const r of replannedPlan.routes) {
        for (const stop of r.stops) {
          const ord = store.data.orders.find((o) => o.id === stop.orderId);
          if (ord) {
            ord.state = 'PLANNED';
            ord.version += 1;
            ord.updatedAt = new Date().toISOString();
          }
        }
      }
      if (replannedPlan.routes.length > 0) {
        createApprovalForPlan(store, replannedPlan);
      }
      store.save();
    }

    res.json({ truck, executed: chosenOption, replannedPlan });
  });

  app.post('/api/repairs/parse', requireRole('dispatcher', 'manager'), async (req, res) => {
    const parsed = ParseRepairRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const draft = await parseRepairInvoice(
      parsed.data.rawText ?? '',
      store.data.trucks,
      config.geminiApiKey,
      {
        fileBase64: parsed.data.fileBase64,
        mimeType: parsed.data.mimeType,
        fileName: parsed.data.fileName,
      }
    );
    res.json({ draft });
  });

  app.post('/api/repairs', requireRole('dispatcher', 'manager'), (req, res) => {
    const parsed = CreateRepairRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const dup = store.data.repairs.find(
      (r) =>
        r.truckId === parsed.data.truckId &&
        r.invoiceNumber === parsed.data.invoiceNumber &&
        r.totalCents === parsed.data.totalCents
    );
    if (dup) {
      res.status(409).json({ error: 'Duplicate repair invoice detected' });
      return;
    }

    const truck = store.data.trucks.find((t) => t.id === parsed.data.truckId);
    const odometerBackward = truck ? parsed.data.odometer < truck.odometer : false;

    const repair: Repair = {
      id: `rep_${crypto.randomUUID().slice(0, 8)}`,
      ...parsed.data,
      flaggedAnomaly: odometerBackward,
    };

    if (truck && !odometerBackward && parsed.data.odometer > truck.odometer) {
      truck.odometer = parsed.data.odometer;
    }

    store.data.repairs.unshift(repair);
    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'REPAIR_RECORDED',
      entityType: 'repair',
      entityId: repair.id,
      changeSummary: `Repair ${repair.invoiceNumber} on ${repair.truckId}: $${(
        repair.totalCents / 100
      ).toFixed(2)}`,
      reason: odometerBackward ? 'Flagged: odometer below last valid value' : 'Repair invoice saved',
    });

    res.status(201).json({ repair });
  });

  // Driver Pay (Manager ONLY)
  app.get('/api/pay/periods', requireRole('manager'), (_req, res) => {
    if (store.data.payPeriods.length === 0) {
      const end = new Date();
      const start = new Date(end.getTime() - 6 * 86400_000);
      const draft = calculatePayPeriod(
        `pp_${start.toISOString().slice(0, 10)}`,
        start.toISOString().slice(0, 10),
        end.toISOString().slice(0, 10),
        store.data.drivers,
        store.data.shifts
      );
      store.data.payPeriods.unshift(draft);
      store.save();
    }
    res.json({ periods: store.data.payPeriods });
  });

  app.get('/api/pay/periods/:id', requireRole('manager'), (req, res) => {
    const period = store.data.payPeriods.find((p) => p.id === req.params.id);
    if (!period) {
      res.status(404).json({ error: 'Pay period not found' });
      return;
    }
    res.json({ period });
  });

  app.post('/api/pay/periods/:id/approve', requireRole('manager'), async (req, res) => {
    const period = store.data.payPeriods.find((p) => p.id === req.params.id);
    if (!period) {
      res.status(404).json({ error: 'Pay period not found' });
      return;
    }
    if (period.state === 'APPROVED') {
      res.json({ period, alreadyApproved: true });
      return;
    }

    const hasMissingEnd = period.lines.some((l) =>
      l.flags.some((f) => f.toLowerCase().includes('missing end time'))
    );
    if (hasMissingEnd) {
      res.status(422).json({
        error: 'Cannot approve pay period while a shift has a missing end time. Fix flagged shifts first.',
      });
      return;
    }

    period.state = 'APPROVED';
    period.approvedBy = req.userId;
    period.approvedAt = new Date().toISOString();

    for (const line of period.lines) {
      const driver = store.data.drivers.find((d) => d.id === line.driverId);
      if (driver) {
        await sendEmailIdempotent(store, {
          type: 'pay_summary',
          recipient: driver.email,
          subject: `Pay Summary (${period.start} to ${period.end})`,
          body: `Hello ${driver.name},\n\nRegular: ${line.regularHours}h\nOvertime: ${line.overtimeHours}h\nTrips: ${line.trips}\nVolume: ${line.gallons} gal\nGross Pay: $${(
            line.grossPayCents / 100
          ).toFixed(2)}`,
          idempotencyKey: `pay:${period.id}:${driver.id}`,
          resendApiKey: config.resendApiKey,
        });
      }
    }

    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'PAY_PERIOD_APPROVED',
      entityType: 'pay_period',
      entityId: period.id,
      changeSummary: `Locked pay period ${period.id}, total $${(period.totalGrossCents / 100).toFixed(2)}`,
      reason: 'Manager approved weekly payroll',
    });

    res.json({ period });
  });

  app.get('/api/pay/periods/:id/export.csv', requireRole('manager'), (req, res) => {
    const period = store.data.payPeriods.find((p) => p.id === req.params.id);
    if (!period) {
      res.status(404).json({ error: 'Pay period not found' });
      return;
    }
    const csv = generatePayCsv(period);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="tankerpilot-pay-${period.id}.csv"`);
    res.send(csv);
  });

  // Audit & Jobs
  app.get('/api/audit', requireRole('manager', 'dispatcher', 'viewer'), (req, res) => {
    const q = ((req.query.q as string | undefined) ?? '').toLowerCase();
    const items = q
      ? store.data.auditLog.filter(
          (a) =>
            a.action.toLowerCase().includes(q) ||
            a.changeSummary.toLowerCase().includes(q) ||
            a.actorId.toLowerCase().includes(q)
        )
      : store.data.auditLog;
    res.json({ auditLog: items, jobRuns: store.data.jobRuns });
  });

  app.post('/api/jobs/run/:name', requireRole('dispatcher', 'manager'), async (req, res) => {
    const name = req.params.name;
    if (name !== 'daily' && name !== 'weekly' && name !== 'spare') {
      res.status(400).json({ error: 'Unknown job name' });
      return;
    }
    const run = await runScheduledJob(store, name, config);
    res.json({ jobRun: run });
  });

  app.patch('/api/settings/autonomy', requireRole('manager'), (req, res) => {
    store.data.autonomy = {
      ...store.data.autonomy,
      ...req.body,
      payFileAndEmails: 'approve_then_act', // Never auto
    };
    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'AUTONOMY_UPDATED',
      entityType: 'settings',
      entityId: 'autonomy',
      changeSummary: 'Updated autonomy policy levels',
      reason: 'Manager configuration change',
    });
    res.json({ autonomy: store.data.autonomy });
  });

  // Demo Simulator Controls
  app.post('/api/simulator/cold-snap', requireRole('dispatcher', 'manager'), (req, res) => {
    store.data.coldSnapOffsetF = store.data.coldSnapOffsetF === 0 ? -24 : 0;
    store.addAudit({
      actorType: 'user',
      actorId: req.userId!,
      action: 'SIMULATOR_COLD_SNAP',
      entityType: 'simulator',
      entityId: 'weather',
      changeSummary: `Cold snap temperature offset set to ${store.data.coldSnapOffsetF}°F`,
      reason: 'Demo scenario simulation',
    });
    res.json({ coldSnapOffsetF: store.data.coldSnapOffsetF });
  });

  app.post('/api/simulator/fix-shifts', requireRole('manager'), (_req, res) => {
    for (const sh of store.data.shifts) {
      if (!sh.end) {
        sh.end = new Date(new Date(sh.start).getTime() + 8.5 * 3600_000).toISOString();
      }
      if (Math.abs(sh.gpsHours - (new Date(sh.end).getTime() - new Date(sh.start).getTime()) / 3600_000) > 1) {
        sh.gpsHours = (new Date(sh.end).getTime() - new Date(sh.start).getTime()) / 3600_000;
      }
    }
    const end = new Date();
    const start = new Date(end.getTime() - 6 * 86400_000);
    const recalculated = calculatePayPeriod(
      `pp_${start.toISOString().slice(0, 10)}`,
      start.toISOString().slice(0, 10),
      end.toISOString().slice(0, 10),
      store.data.drivers,
      store.data.shifts
    );
    const idx = store.data.payPeriods.findIndex((p) => p.state === 'DRAFT');
    if (idx >= 0) store.data.payPeriods[idx] = recalculated;
    else store.data.payPeriods.unshift(recalculated);
    store.save();
    res.json({ period: recalculated });
  });

  app.post('/api/simulator/reset', requireRole('dispatcher', 'manager'), (_req, res) => {
    store.replaceAll(createSeededState(2026));
    res.json({ reset: true });
  });

  // Machine endpoints (telemetry & Cloud Scheduler)
  app.post('/ingest/telemetry', (req, res) => {
    const expectedKey = config.telemetryApiKey ?? 'tankerpilot-sim-key';
    const provided = req.headers['x-api-key'];
    if (provided !== expectedKey) {
      res.status(401).json({ error: 'Invalid telemetry API key' });
      return;
    }
    const parsed = TelemetryIngestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    let updatedReadings = 0;
    for (const r of parsed.data.readings ?? []) {
      const tank = store.data.tanks.find((t) => t.id === r.tankId);
      if (!tank) continue;
      // Reject impossible readings (< 0 or > capacity)
      if (r.levelGal < 0 || r.levelGal > tank.capacityGal) continue;
      const isDelivery = r.levelGal - tank.lastLevelGal > 0.1 * tank.capacityGal;
      tank.lastLevelGal = r.levelGal;
      tank.lastReadingAt = r.time ?? new Date().toISOString();
      tank.sensorStale = false;
      store.data.tankReadings.unshift({
        id: `rd_${crypto.randomUUID().slice(0, 8)}`,
        tankId: tank.id,
        time: tank.lastReadingAt,
        levelGal: r.levelGal,
        source: 'simulator',
        isDelivery,
      });
      updatedReadings++;
    }

    for (const pos of parsed.data.truckPositions ?? []) {
      const truck = store.data.trucks.find((t) => t.id === pos.truckId);
      if (truck) {
        truck.lat = pos.lat;
        truck.lng = pos.lng;
        if (pos.odometer && pos.odometer >= truck.odometer) {
          truck.odometer = pos.odometer;
        }
      }
    }

    store.save();
    res.json({ ok: true, updatedReadings });
  });

  app.post('/jobs/:name', async (req, res) => {
    const name = req.params.name;
    if (name !== 'daily' && name !== 'weekly' && name !== 'spare') {
      res.status(404).json({ error: 'Unknown job' });
      return;
    }
    if (process.env.NODE_ENV === 'production' && !req.headers.authorization?.startsWith('Bearer ')) {
      res.status(403).json({ error: 'Missing OIDC Bearer token' });
      return;
    }
    const run = await runScheduledJob(store, name, config);
    res.json({ jobRun: run });
  });

  // Serve built React frontend when apps/web/dist is present (single-port production / VPS / Docker)
  const webDistDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../web/dist'
  );
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/api') ||
        req.path.startsWith('/ingest') ||
        req.path.startsWith('/jobs')
      ) {
        next();
        return;
      }
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err }, 'Unhandled API error');
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
