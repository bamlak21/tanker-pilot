import crypto from 'node:crypto';
import type {
  Approval,
  Customer,
  Driver,
  Order,
  OutboundMessage,
  Plan,
  Site,
} from '@tankerpilot/shared';
import type { LocalStore } from '../store/db.js';

export function computePlanVersionHash(plan: Plan): string {
  const payload = JSON.stringify({
    id: plan.id,
    version: plan.version,
    totalDistanceMiles: plan.totalDistanceMiles,
    routes: plan.routes.map((r) => ({
      id: r.id,
      truckId: r.truckId,
      stops: r.stops.map((s) => s.orderId),
    })),
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

export async function sendEmailIdempotent(
  store: LocalStore,
  params: {
    type: OutboundMessage['type'];
    recipient: string;
    subject: string;
    body: string;
    idempotencyKey: string;
    resendApiKey?: string;
    emailFrom?: string;
  }
): Promise<OutboundMessage> {
  const existing = store.data.messages.find(
    (m) => m.idempotencyKey === params.idempotencyKey && m.state === 'sent'
  );
  if (existing) {
    return existing;
  }

  const msg: OutboundMessage = {
    id: `msg_${crypto.randomUUID().slice(0, 8)}`,
    type: params.type,
    channel: 'email',
    recipient: params.recipient,
    subject: params.subject,
    body: params.body,
    state: 'draft',
    idempotencyKey: params.idempotencyKey,
    createdAt: new Date().toISOString(),
  };

  if (params.resendApiKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: params.emailFrom ?? 'TankerPilot <onboarding@resend.dev>',
          to: [params.recipient],
          subject: params.subject,
          text: params.body,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { id?: string };
        msg.providerId = json.id;
        msg.state = 'sent';
        msg.sentAt = new Date().toISOString();
      } else {
        msg.state = 'failed';
      }
    } catch {
      msg.state = 'failed';
    }
  } else {
    // Local outbox mode (free-tier zero-config demo)
    msg.providerId = `local_${crypto.randomUUID().slice(0, 6)}`;
    msg.state = 'sent';
    msg.sentAt = new Date().toISOString();
  }

  store.data.messages.unshift(msg);
  store.save();
  return msg;
}

export function createCalendarEventIdempotent(
  store: LocalStore,
  params: {
    subject: string;
    body: string;
    startIso: string;
    endIso: string;
    idempotencyKey: string;
  }
): OutboundMessage {
  const existing = store.data.messages.find(
    (m) => m.idempotencyKey === params.idempotencyKey && m.channel === 'calendar'
  );
  if (existing) return existing;

  const ev: OutboundMessage = {
    id: `cal_${crypto.randomUUID().slice(0, 8)}`,
    type: 'driver_manifest',
    channel: 'calendar',
    recipient: 'Fleet Operations Calendar',
    subject: params.subject,
    body: params.body,
    state: 'sent',
    idempotencyKey: params.idempotencyKey,
    providerId: `gcal_local_${crypto.randomUUID().slice(0, 6)}`,
    createdAt: new Date().toISOString(),
    sentAt: new Date().toISOString(),
    calendarStart: params.startIso,
    calendarEnd: params.endIso,
  };
  store.data.messages.unshift(ev);
  store.save();
  return ev;
}

export async function dispatchApprovedPlan(
  store: LocalStore,
  plan: Plan,
  actorId: string,
  resendApiKey?: string
): Promise<{ emailsSent: number; calendarEventsCreated: number }> {
  const driversById = new Map<string, Driver>(store.data.drivers.map((d) => [d.id, d]));
  const ordersById = new Map<string, Order>(store.data.orders.map((o) => [o.id, o]));
  const sitesById = new Map<string, Site>(store.data.sites.map((s) => [s.id, s]));
  const customersById = new Map<string, Customer>(store.data.customers.map((c) => [c.id, c]));

  let emailsSent = 0;
  let calendarEventsCreated = 0;

  for (const route of plan.routes) {
    const truck = store.data.trucks.find((t) => t.id === route.truckId);
    if (truck) {
      if (truck.status === 'AVAILABLE') {
        truck.status = 'IN_ROUTE';
      }
      if (route.geometry.length >= 2) {
        const pt = route.geometry[Math.floor(route.geometry.length * 0.35)] ?? route.geometry[0];
        truck.lat = pt[0];
        truck.lng = pt[1];
      } else if (route.stops[0]) {
        truck.lat = (store.data.depot.lat + route.stops[0].lat) / 2;
        truck.lng = (store.data.depot.lng + route.stops[0].lng) / 2;
      }
    }
    const driver = driversById.get(route.driverId);
    if (driver) {
      const stopLines = route.stops
        .map(
          (s) =>
            `${s.sequence}. ${s.siteName} — ${s.quantityGal} gal ${s.product} (ETA ${s.eta.slice(
              11,
              16
            )} UTC)`
        )
        .join('\n');

      await sendEmailIdempotent(store, {
        type: 'driver_manifest',
        recipient: driver.email,
        subject: `Route Manifest ${plan.date} · ${route.truckName} (Trip ${route.tripNumber})`,
        body: `Hello ${driver.name},\n\nYour manifest for ${plan.date}:\n${stopLines}\n\nTotal distance: ${route.distanceMiles} mi`,
        idempotencyKey: `manifest:${plan.id}:${route.id}`,
        resendApiKey,
      });
      emailsSent++;
    }

    if (store.data.autonomy.calendarEventsAfterPlan === 'auto_act') {
      const firstEta = route.stops[0]?.eta ?? `${plan.date}T07:00:00.000Z`;
      const lastDep =
        route.stops[route.stops.length - 1]?.departureTime ?? `${plan.date}T15:00:00.000Z`;
      createCalendarEventIdempotent(store, {
        subject: `${route.truckName} Delivery Route (${route.stops.length} stops)`,
        body: `Driver: ${route.driverName} · ${route.gallonsDelivered} gal · ${route.distanceMiles} mi`,
        startIso: firstEta,
        endIso: lastDep,
        idempotencyKey: `cal:${plan.id}:${route.id}`,
      });
      calendarEventsCreated++;
    }

    for (const stop of route.stops) {
      const order = ordersById.get(stop.orderId);
      const site = sitesById.get(stop.siteId);
      const cust = site ? customersById.get(site.customerId) : undefined;
      if (order) {
        order.state = 'DISPATCHED';
        order.version += 1;
        order.updatedAt = new Date().toISOString();
      }
      if (cust && store.data.autonomy.customerEtaMessage !== 'suggest_only') {
        await sendEmailIdempotent(store, {
          type: 'customer_eta',
          recipient: cust.contactEmail,
          subject: `Delivery ETA for ${stop.siteName} (${plan.date})`,
          body: `Hello ${cust.contactName},\n\nYour delivery of ${stop.quantityGal} gal ${stop.product} to ${stop.siteName} is scheduled for ${stop.eta.slice(
            11,
            16
          )} UTC.`,
          idempotencyKey: `eta:${plan.id}:${stop.orderId}`,
          resendApiKey,
        });
        emailsSent++;
      }
    }
  }

  plan.state = 'DISPATCHED';
  plan.updatedAt = new Date().toISOString();
  store.addAudit({
    actorType: 'user',
    actorId,
    action: 'PLAN_DISPATCHED',
    entityType: 'plan',
    entityId: plan.id,
    changeSummary: `Dispatched ${plan.routes.length} routes, sent ${emailsSent} emails, created ${calendarEventsCreated} calendar events`,
    reason: 'Dispatcher approved plan',
  });

  return { emailsSent, calendarEventsCreated };
}

export function createApprovalForPlan(store: LocalStore, plan: Plan): Approval {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 12 * 3600_000).toISOString();
  const approval: Approval = {
    id: `apr_${crypto.randomUUID().slice(0, 8)}`,
    type: 'plan_dispatch',
    targetId: plan.id,
    title: `Approve Dispatch Plan (${plan.date})`,
    summary: `${plan.routes.length} routes · ${plan.totalDistanceMiles} mi · $${(
      plan.totalCostCents / 100
    ).toFixed(2)}`,
    payload: { planId: plan.id, version: plan.version },
    versionHash: computePlanVersionHash(plan),
    state: 'pending',
    requestedAt: now.toISOString(),
    expiresAt,
  };
  store.data.approvals.unshift(approval);
  plan.state = 'PENDING_APPROVAL';
  store.save();
  return approval;
}
