import {
  formatLabel,
  type CompartmentAllocation,
  type Depot,
  type Driver,
  type Order,
  type Plan,
  type PlannedRoute,
  type RouteStop,
  type Site,
  type Truck,
  type UnassignedOrder,
} from '@tankerpilot/shared';
import type { DistanceMatrix } from './routingMatrix.js';
import { validatePlan } from './checker.js';

export interface PlannerInput {
  planId: string;
  date: string; // YYYY-MM-DD
  depot: Depot;
  orders: Order[];
  trucks: Truck[];
  drivers: Driver[];
  sites: Site[];
  matrix: DistanceMatrix;
  timeBudgetMs?: number;
  seed?: number;
}

const FIXED_SERVICE_MIN = 10;
const PUMP_RATE_GAL_PER_MIN = 150;
const RELOAD_MINUTES = 30;
const DRIVER_HOURLY_CENTS = 2500;
const PENALTY_LATE_PER_MIN_CENTS = 500;
const PENALTY_UNASSIGNED_CENTS = 500_000;
const MAX_DRIVING_MIN = 11 * 60;
const MAX_DUTY_MIN = 14 * 60;

interface SplitOrder {
  order: Order;
  site: Site;
  quantityGal: number;
  deadlineMinutesFromStart: number;
  accessStartMin: number;
  accessEndMin: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function minutesToIso(dateStr: string, minutesFromMidnight: number): string {
  const base = new Date(`${dateStr}T00:00:00.000Z`);
  base.setUTCMinutes(Math.round(minutesFromMidnight));
  return base.toISOString();
}

function getMatrixDistTime(
  matrix: DistanceMatrix,
  fromId: string,
  toId: string
): { miles: number; minutes: number } {
  const i = matrix.indexById.get(fromId);
  const j = matrix.indexById.get(toId);
  if (i === undefined || j === undefined) {
    return { miles: 10, minutes: 20 };
  }
  return {
    miles: matrix.distancesMiles[i][j],
    minutes: matrix.durationsMinutes[i][j],
  };
}

export function allocateCompartmentsForStops(
  truck: Truck,
  stops: Array<{ product: Order['product']; quantityGal: number }>
): CompartmentAllocation[][] | null {
  const remainingCap = truck.compartments.map((c) => ({
    id: c.id,
    product: null as Order['product'] | null,
    free: c.capacityGal,
  }));

  const result: CompartmentAllocation[][] = [];

  for (const stop of stops) {
    if (!truck.allowedProducts.includes(stop.product)) return null;
    let needed = stop.quantityGal;
    const stopAllocs: CompartmentAllocation[] = [];

    // First use compartments already carrying the same product
    for (const comp of remainingCap) {
      if (needed <= 0.01) break;
      if (comp.product === stop.product && comp.free > 0.01) {
        const take = Math.min(needed, comp.free);
        comp.free -= take;
        needed -= take;
        stopAllocs.push({ compartmentId: comp.id, product: stop.product, gallons: Math.round(take * 100) / 100 });
      }
    }

    // If a single empty compartment can hold the entire remaining load, use the smallest one that fits (best-fit)
    const emptyComps = remainingCap.filter((c) => c.product === null && c.free > 0.01);
    const singleFit = emptyComps
      .filter((c) => c.free + 0.01 >= needed)
      .sort((a, b) => a.free - b.free)[0];

    if (singleFit) {
      singleFit.product = stop.product;
      singleFit.free -= needed;
      stopAllocs.push({
        compartmentId: singleFit.id,
        product: stop.product,
        gallons: Math.round(needed * 100) / 100,
      });
      needed = 0;
    } else {
      // Otherwise fill empty compartments (smallest-fit first)
      emptyComps.sort((a, b) => a.free - b.free);
      for (const comp of emptyComps) {
        if (needed <= 0.01) break;
        const take = Math.min(needed, comp.free);
        comp.product = stop.product;
        comp.free -= take;
        needed -= take;
        stopAllocs.push({ compartmentId: comp.id, product: stop.product, gallons: Math.round(take * 100) / 100 });
      }
    }

    if (needed > 0.1) return null;
    result.push(stopAllocs);
  }

  return result;
}

interface BuiltRouteEvaluation {
  feasible: boolean;
  stops: RouteStop[];
  geometry: [number, number][];
  distanceMiles: number;
  durationMinutes: number;
  drivingMinutes: number;
  dutyMinutes: number;
  costCents: number;
  latePenaltyCents: number;
  gallonsDelivered: number;
}

function evaluateRouteSequence(
  depot: Depot,
  truck: Truck,
  tripStartMin: number,
  sequence: SplitOrder[],
  matrix: DistanceMatrix,
  dateStr: string
): BuiltRouteEvaluation {
  if (sequence.length === 0) {
    return {
      feasible: true,
      stops: [],
      geometry: [[depot.lat, depot.lng]],
      distanceMiles: 0,
      durationMinutes: 0,
      drivingMinutes: 0,
      dutyMinutes: 0,
      costCents: 0,
      latePenaltyCents: 0,
      gallonsDelivered: 0,
    };
  }

  // Check site truck length limits
  for (const item of sequence) {
    if (truck.maxLengthFt > item.site.maxTruckLengthFt) {
      return {
        feasible: false,
        stops: [],
        geometry: [],
        distanceMiles: 0,
        durationMinutes: 0,
        drivingMinutes: 0,
        dutyMinutes: 0,
        costCents: Infinity,
        latePenaltyCents: 0,
        gallonsDelivered: 0,
      };
    }
  }

  const allocations = allocateCompartmentsForStops(
    truck,
    sequence.map((s) => ({ product: s.order.product, quantityGal: s.quantityGal }))
  );
  if (!allocations) {
    return {
      feasible: false,
      stops: [],
      geometry: [],
      distanceMiles: 0,
      durationMinutes: 0,
      drivingMinutes: 0,
      dutyMinutes: 0,
      costCents: Infinity,
      latePenaltyCents: 0,
      gallonsDelivered: 0,
    };
  }

  let currentMin = tripStartMin;
  let prevId = depot.id;
  let totalDistance = 0;
  let totalDriving = 0;
  let totalLatePenalty = 0;
  let gallonsDelivered = 0;
  const stops: RouteStop[] = [];
  const geometry: [number, number][] = [[depot.lat, depot.lng]];

  for (let idx = 0; idx < sequence.length; idx++) {
    const item = sequence[idx];
    const leg = getMatrixDistTime(matrix, prevId, item.site.id);
    totalDistance += leg.miles;
    totalDriving += leg.minutes;
    currentMin += leg.minutes;

    // Wait for site access window open if arriving early
    if (currentMin < item.accessStartMin) {
      currentMin = item.accessStartMin;
    }

    // Must be inside access window
    if (currentMin > item.accessEndMin) {
      if (item.order.priority === 'urgent') {
        return {
          feasible: false,
          stops: [],
          geometry: [],
          distanceMiles: 0,
          durationMinutes: 0,
          drivingMinutes: 0,
          dutyMinutes: 0,
          costCents: Infinity,
          latePenaltyCents: 0,
          gallonsDelivered: 0,
        };
      }
    }

    const lateMinutes = Math.max(0, Math.round(currentMin - item.deadlineMinutesFromStart));
    if (item.order.priority === 'urgent' && lateMinutes > 0) {
      return {
        feasible: false,
        stops: [],
        geometry: [],
        distanceMiles: 0,
        durationMinutes: 0,
        drivingMinutes: 0,
        dutyMinutes: 0,
        costCents: Infinity,
        latePenaltyCents: 0,
        gallonsDelivered: 0,
      };
    }

    totalLatePenalty += lateMinutes * PENALTY_LATE_PER_MIN_CENTS;

    const serviceMinutes = Math.round(FIXED_SERVICE_MIN + item.quantityGal / PUMP_RATE_GAL_PER_MIN);
    const eta = minutesToIso(dateStr, currentMin);
    currentMin += serviceMinutes;
    const departureTime = minutesToIso(dateStr, currentMin);

    stops.push({
      sequence: idx + 1,
      orderId: item.order.id,
      siteId: item.site.id,
      siteName: item.site.name,
      lat: item.site.lat,
      lng: item.site.lng,
      product: item.order.product,
      quantityGal: item.quantityGal,
      allocations: allocations[idx],
      eta,
      departureTime,
      serviceMinutes,
      lateMinutes,
      distanceFromPrevMiles: leg.miles,
      driveMinutesFromPrev: leg.minutes,
    });
    geometry.push([item.site.lat, item.site.lng]);
    gallonsDelivered += item.quantityGal;
    prevId = item.site.id;
  }

  // Return to depot
  const returnLeg = getMatrixDistTime(matrix, prevId, depot.id);
  totalDistance += returnLeg.miles;
  totalDriving += returnLeg.minutes;
  currentMin += returnLeg.minutes;
  geometry.push([depot.lat, depot.lng]);

  // Mandatory 30-min break if driving > 8 hours
  const breakMin = totalDriving > 8 * 60 ? 30 : 0;
  const dutyMinutes = Math.round(currentMin - tripStartMin + breakMin);
  const drivingMinutes = Math.round(totalDriving);

  if (drivingMinutes > MAX_DRIVING_MIN || dutyMinutes > MAX_DUTY_MIN) {
    return {
      feasible: false,
      stops: [],
      geometry: [],
      distanceMiles: 0,
      durationMinutes: 0,
      drivingMinutes: 0,
      dutyMinutes: 0,
      costCents: Infinity,
      latePenaltyCents: 0,
      gallonsDelivered: 0,
    };
  }

  const variableCostCents = Math.round(
    totalDistance * truck.costPerMileCents + (dutyMinutes / 60) * DRIVER_HOURLY_CENTS
  );

  return {
    feasible: true,
    stops,
    geometry,
    distanceMiles: Math.round(totalDistance * 100) / 100,
    durationMinutes: dutyMinutes,
    drivingMinutes,
    dutyMinutes,
    costCents: variableCostCents,
    latePenaltyCents: totalLatePenalty,
    gallonsDelivered: Math.round(gallonsDelivered * 100) / 100,
  };
}

interface RouteSlot {
  truck: Truck;
  driver: Driver;
  tripNumber: 1 | 2;
  startMin: number;
  orders: SplitOrder[];
  eval: BuiltRouteEvaluation;
}

function computeTotalObjective(slots: RouteSlot[], unassignedCount: number): number {
  const usedTrucks = new Set<string>();
  let total = 0;

  for (const slot of slots) {
    if (slot.orders.length === 0) continue;
    if (!usedTrucks.has(slot.truck.id)) {
      usedTrucks.add(slot.truck.id);
      total += slot.truck.fixedDailyCostCents;
    }
    total += slot.eval.costCents + slot.eval.latePenaltyCents;
  }

  total += unassignedCount * PENALTY_UNASSIGNED_CENTS;
  return Math.round(total);
}

function computeNearestNeighborBaseline(
  input: PlannerInput,
  splitOrders: SplitOrder[]
): { distanceMiles: number; costCents: number } {
  const activeTrucks = input.trucks.filter(
    (t) => t.status !== 'IN_REPAIR' && t.status !== 'OUT_OF_SERVICE'
  );
  if (activeTrucks.length === 0 || splitOrders.length === 0) {
    return { distanceMiles: 0, costCents: 0 };
  }

  const remaining = [...splitOrders];
  let totalDist = 0;
  let totalCost = 0;
  let truckIdx = 0;

  while (remaining.length > 0 && truckIdx < activeTrucks.length) {
    const truck = activeTrucks[truckIdx++];
    const cap = truck.compartments.reduce((s, c) => s + c.capacityGal, 0);
    let load = 0;
    let currId = input.depot.id;
    let routeDist = 0;

    while (remaining.length > 0) {
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const o = remaining[i];
        if (!truck.allowedProducts.includes(o.order.product)) continue;
        if (load + o.quantityGal > cap) continue;
        const d = getMatrixDistTime(input.matrix, currId, o.site.id).miles;
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      const chosen = remaining.splice(bestIdx, 1)[0];
      routeDist += bestDist;
      load += chosen.quantityGal;
      currId = chosen.site.id;
    }

    if (routeDist > 0) {
      routeDist += getMatrixDistTime(input.matrix, currId, input.depot.id).miles;
      totalDist += routeDist;
      totalCost += truck.fixedDailyCostCents + Math.round(routeDist * truck.costPerMileCents);
    }
  }

  return {
    distanceMiles: Math.round(totalDist * 100) / 100,
    costCents: Math.round(totalCost),
  };
}

export function planRoutes(input: PlannerInput): Plan {
  const startTime = Date.now();
  const timeBudgetMs = input.timeBudgetMs ?? 2000;
  const rng = mulberry32(input.seed ?? 42);
  const sitesById = new Map(input.sites.map((s) => [s.id, s]));
  const ordersById = new Map(input.orders.map((o) => [o.id, o]));
  const driversById = new Map(input.drivers.map((d) => [d.id, d]));

  const ownershipRank: Record<Truck['ownership'], number> = {
    owned: 0,
    leased: 1,
    rented: 2,
  };

  const eligibleTrucks = input.trucks
    .filter((t) => t.status === 'AVAILABLE')
    .sort((a, b) => ownershipRank[a.ownership] - ownershipRank[b.ownership]);

  const activeDrivers = input.drivers.filter((d) => d.status === 'ACTIVE');

  const maxTruckCap = Math.max(
    1,
    ...eligibleTrucks.map((t) => t.compartments.reduce((s, c) => s + c.capacityGal, 0))
  );

  // Split orders larger than largest truck
  const splitOrders: SplitOrder[] = [];
  const unassigned: UnassignedOrder[] = [];

  for (const order of input.orders) {
    const site = sitesById.get(order.siteId);
    if (!site) {
      unassigned.push({ orderId: order.id, reason: 'Unknown customer site' });
      continue;
    }

    const dayStartMs = new Date(`${input.date}T00:00:00.000Z`).getTime();
    const deadlineMs = new Date(order.deadline).getTime();
    const deadlineMinutesFromStart = Math.max(60, Math.round((deadlineMs - dayStartMs) / 60000));
    const accessStartMin = hhmmToMinutes(site.accessWindowStart);
    const accessEndMin = hhmmToMinutes(site.accessWindowEnd);

    let rem = order.quantityGal;
    while (rem > 0.01) {
      const chunk = Math.min(rem, maxTruckCap);
      splitOrders.push({
        order,
        site,
        quantityGal: Math.round(chunk * 100) / 100,
        deadlineMinutesFromStart,
        accessStartMin,
        accessEndMin,
      });
      rem -= chunk;
    }
  }

  // Sort by priority (urgent first), then earliest deadline
  const priorityRank = { urgent: 0, normal: 1, low: 2 };
  splitOrders.sort((a, b) => {
    const pDiff = priorityRank[a.order.priority] - priorityRank[b.order.priority];
    if (pDiff !== 0) return pDiff;
    return a.deadlineMinutesFromStart - b.deadlineMinutesFromStart;
  });

  // Create route slots (up to 2 trips per truck, paired with active drivers)
  const slots: RouteSlot[] = [];
  for (let i = 0; i < eligibleTrucks.length; i++) {
    const truck = eligibleTrucks[i];
    const driver = activeDrivers[i % Math.max(1, activeDrivers.length)];
    if (!driver) continue;

    slots.push({
      truck,
      driver,
      tripNumber: 1,
      startMin: 7 * 60, // 07:00
      orders: [],
      eval: evaluateRouteSequence(input.depot, truck, 7 * 60, [], input.matrix, input.date),
    });
  }

  // Constructive cheapest-insertion
  const assignedSplits = new Set<SplitOrder>();
  const unassignedGalByOrder = new Map<string, { order: Order; site: Site; gallons: number }>();

  for (const item of splitOrders) {
    let bestSlot: RouteSlot | null = null;
    let bestPos = 0;
    let bestDelta = Infinity;
    let bestEval: BuiltRouteEvaluation | null = null;

    // Try existing slots first, or add trip 2 for a truck if trip 1 has orders
    const candidateSlots = [...slots];
    for (const s of slots) {
      if (s.tripNumber === 1 && s.orders.length > 0) {
        const hasTrip2 = slots.some((x) => x.truck.id === s.truck.id && x.tripNumber === 2);
        if (!hasTrip2) {
          const trip2Start = 7 * 60 + s.eval.dutyMinutes + RELOAD_MINUTES;
          candidateSlots.push({
            truck: s.truck,
            driver: s.driver,
            tripNumber: 2,
            startMin: trip2Start,
            orders: [],
            eval: evaluateRouteSequence(input.depot, s.truck, trip2Start, [], input.matrix, input.date),
          });
        }
      }
    }

    for (const slot of candidateSlots) {
      // Check driver combined hours if trip 2
      const otherTrip = slots.find(
        (x) => x.driver.id === slot.driver.id && x !== slot && x.orders.length > 0
      );

      for (let pos = 0; pos <= slot.orders.length; pos++) {
        const candidateSeq = [
          ...slot.orders.slice(0, pos),
          item,
          ...slot.orders.slice(pos),
        ];
        const ev = evaluateRouteSequence(
          input.depot,
          slot.truck,
          slot.startMin,
          candidateSeq,
          input.matrix,
          input.date
        );
        if (!ev.feasible) continue;

        if (otherTrip) {
          if (
            otherTrip.eval.drivingMinutes + ev.drivingMinutes > MAX_DRIVING_MIN ||
            otherTrip.eval.dutyMinutes + ev.dutyMinutes > MAX_DUTY_MIN
          ) {
            continue;
          }
        }

        const fixedAdd = slot.orders.length === 0 ? slot.truck.fixedDailyCostCents : 0;
        const delta =
          fixedAdd +
          (ev.costCents + ev.latePenaltyCents) -
          (slot.eval.costCents + slot.eval.latePenaltyCents);

        if (delta < bestDelta) {
          bestDelta = delta;
          bestSlot = slot;
          bestPos = pos;
          bestEval = ev;
        }
      }
    }

    if (bestSlot && bestEval) {
      if (!slots.includes(bestSlot)) {
        slots.push(bestSlot);
      }
      bestSlot.orders.splice(bestPos, 0, item);
      bestSlot.eval = bestEval;
      assignedSplits.add(item);
    } else {
      const prev = unassignedGalByOrder.get(item.order.id);
      unassignedGalByOrder.set(item.order.id, {
        order: item.order,
        site: item.site,
        gallons: Math.round(((prev?.gallons ?? 0) + item.quantityGal) * 100) / 100,
      });
    }
  }

  for (const { order, site, gallons } of unassignedGalByOrder.values()) {
    unassigned.push({
      orderId: order.id,
      reason: `${site.name} (${gallons.toLocaleString()} gal ${formatLabel(order.product)}): exceeds remaining fleet capacity or driver hours today.`,
    });
  }

  // Local search improvement (2-opt + relocate) within time budget
  const nonEmptySlots = () => slots.filter((s) => s.orders.length > 0);
  let iterations = 0;
  while (Date.now() - startTime < timeBudgetMs && iterations < 250) {
    iterations++;
    const active = nonEmptySlots();
    if (active.length === 0) break;

    const moveType = rng();
    if (moveType < 0.35) {
      // 2-opt inside a random route
      const slot = active[Math.floor(rng() * active.length)];
      if (slot.orders.length < 3) continue;
      const i = Math.floor(rng() * (slot.orders.length - 1));
      const j = i + 1 + Math.floor(rng() * (slot.orders.length - i - 1));
      const candidateSeq = [
        ...slot.orders.slice(0, i),
        ...slot.orders.slice(i, j + 1).reverse(),
        ...slot.orders.slice(j + 1),
      ];
      const ev = evaluateRouteSequence(
        input.depot,
        slot.truck,
        slot.startMin,
        candidateSeq,
        input.matrix,
        input.date
      );
      if (ev.feasible && ev.costCents + ev.latePenaltyCents < slot.eval.costCents + slot.eval.latePenaltyCents) {
        slot.orders = candidateSeq;
        slot.eval = ev;
      }
    } else if (moveType < 0.7 && active.length >= 2) {
      // Relocate a stop from one route to another
      const from = active[Math.floor(rng() * active.length)];
      const to = active[Math.floor(rng() * active.length)];
      if (from === to || from.orders.length === 0) continue;
      const idx = Math.floor(rng() * from.orders.length);
      const item = from.orders[idx];

      const fromSeq = [...from.orders.slice(0, idx), ...from.orders.slice(idx + 1)];
      const toPos = Math.floor(rng() * (to.orders.length + 1));
      const toSeq = [...to.orders.slice(0, toPos), item, ...to.orders.slice(toPos)];

      const fromEv = evaluateRouteSequence(input.depot, from.truck, from.startMin, fromSeq, input.matrix, input.date);
      const toEv = evaluateRouteSequence(input.depot, to.truck, to.startMin, toSeq, input.matrix, input.date);
      if (!fromEv.feasible || !toEv.feasible) continue;

      const before = from.eval.costCents + from.eval.latePenaltyCents + to.eval.costCents + to.eval.latePenaltyCents;
      const after = fromEv.costCents + fromEv.latePenaltyCents + toEv.costCents + toEv.latePenaltyCents;
      if (after < before) {
        from.orders = fromSeq;
        from.eval = fromEv;
        to.orders = toSeq;
        to.eval = toEv;
      }
    } else if (active.length >= 2) {
      // Swap two stops between different routes
      const rA = active[Math.floor(rng() * active.length)];
      const rB = active[Math.floor(rng() * active.length)];
      if (rA === rB || rA.orders.length === 0 || rB.orders.length === 0) continue;
      const idxA = Math.floor(rng() * rA.orders.length);
      const idxB = Math.floor(rng() * rB.orders.length);

      const seqA = [...rA.orders];
      const seqB = [...rB.orders];
      const temp = seqA[idxA];
      seqA[idxA] = seqB[idxB];
      seqB[idxB] = temp;

      const evA = evaluateRouteSequence(input.depot, rA.truck, rA.startMin, seqA, input.matrix, input.date);
      const evB = evaluateRouteSequence(input.depot, rB.truck, rB.startMin, seqB, input.matrix, input.date);
      if (!evA.feasible || !evB.feasible) continue;

      const before = rA.eval.costCents + rA.eval.latePenaltyCents + rB.eval.costCents + rB.eval.latePenaltyCents;
      const after = evA.costCents + evA.latePenaltyCents + evB.costCents + evB.latePenaltyCents;
      if (after < before) {
        rA.orders = seqA;
        rA.eval = evA;
        rB.orders = seqB;
        rB.eval = evB;
      }
    }
  }

  // Materialize PlannedRoutes
  const routes: PlannedRoute[] = [];
  for (const slot of nonEmptySlots()) {
    routes.push({
      id: `route_${input.planId}_${slot.truck.id}_t${slot.tripNumber}`,
      planId: input.planId,
      tripNumber: slot.tripNumber,
      truckId: slot.truck.id,
      truckName: slot.truck.name,
      driverId: slot.driver.id,
      driverName: slot.driver.name,
      stops: slot.eval.stops,
      geometry: slot.eval.geometry,
      distanceMiles: slot.eval.distanceMiles,
      durationMinutes: slot.eval.durationMinutes,
      drivingMinutes: slot.eval.drivingMinutes,
      dutyMinutes: slot.eval.dutyMinutes,
      costCents: slot.eval.costCents + (slot.tripNumber === 1 ? slot.truck.fixedDailyCostCents : 0),
      gallonsDelivered: slot.eval.gallonsDelivered,
    });
  }

  const validationResult = validatePlan({
    routes,
    trucksById: new Map(input.trucks.map((t) => [t.id, t])),
    driversById,
    sitesById,
    ordersById,
  });

  const totalDistanceMiles = Math.round(routes.reduce((s, r) => s + r.distanceMiles, 0) * 100) / 100;
  const totalCostCents = routes.reduce((s, r) => s + r.costCents, 0);
  const objectiveValue = computeTotalObjective(slots, unassigned.length);
  const baseline = computeNearestNeighborBaseline(input, splitOrders);

  const now = new Date().toISOString();
  return {
    id: input.planId,
    date: input.date,
    objectiveValue,
    baselineDistanceMiles: baseline.distanceMiles,
    baselineCostCents: baseline.costCents,
    totalDistanceMiles,
    totalCostCents,
    routes,
    unassignedOrders: unassigned,
    explanation: '',
    explanationGrounded: true,
    approximateMatrix: input.matrix.approximate,
    validationResult,
    state: 'DRAFT',
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
}
