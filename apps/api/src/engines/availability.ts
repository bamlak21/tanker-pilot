import {
  formatLabel,
  type FuelProduct,
  type OrderAvailabilityPreview,
  type Plan,
  type PlannedRoute,
  type Site,
  type Truck,
} from '@tankerpilot/shared';
import { allocateCompartmentsForStops } from './planner.js';

export interface EvaluateAvailabilityInput {
  site?: Site | null;
  product?: FuelProduct | null;
  quantityGal?: number | null;
  deadlineIso?: string | null;
  trucks: Truck[];
  dispatchedPlans: Plan[];
  nowMs?: number;
}

function getTruckCompartmentCapacityGal(truck: Truck): number {
  return truck.compartments.reduce((sum, c) => sum + c.capacityGal, 0);
}

function getDispatchedRoutesForTruck(truckId: string, dispatchedPlans: Plan[]): PlannedRoute[] {
  const routes: PlannedRoute[] = [];
  for (const plan of dispatchedPlans) {
    if (plan.state !== 'DISPATCHED') continue;
    for (const route of plan.routes) {
      if (route.truckId === truckId) {
        routes.push(route);
      }
    }
  }
  return routes;
}

function getRouteWindowMs(route: PlannedRoute): { startMs: number; endMs: number } | null {
  if (route.stops.length === 0) return null;
  const first = route.stops[0];
  const last = route.stops[route.stops.length - 1];
  const startMs = new Date(first.eta).getTime() - first.driveMinutesFromPrev * 60_000;
  const endMs = new Date(last.departureTime).getTime() + 15 * 60_000;
  return { startMs, endMs };
}

/**
 * Evaluates whether the current fleet has compatible, available (or combinable IN_ROUTE)
 * truck capacity to fulfill a draft order right after parsing or editing.
 */
export function evaluateOrderAvailability(input: EvaluateAvailabilityInput): OrderAvailabilityPreview {
  const { site, product, quantityGal, deadlineIso, trucks, dispatchedPlans } = input;
  const nowMs = input.nowMs ?? Date.now();
  const reasons: string[] = [];

  if (!product || !quantityGal || quantityGal <= 0) {
    return {
      status: 'unavailable',
      summary: 'Enter fuel product and quantity to check fleet availability.',
      compatibleTruckCount: 0,
      availableTruckCount: 0,
      combinableInRouteCount: 0,
      maxSingleTruckCapacityGal: 0,
      totalAvailableCapacityGal: 0,
      reasons: ['Fuel product or quantity is still missing.'],
    };
  }

  if (deadlineIso) {
    const deadlineMs = new Date(deadlineIso).getTime();
    if (Number.isFinite(deadlineMs) && deadlineMs < nowMs - 3600_000) {
      reasons.push('Requested deadline is in the past — saving will place this order in Needs Info.');
    }
  }

  const productTrucks = trucks.filter((t) => t.allowedProducts.includes(product));
  if (productTrucks.length === 0) {
    return {
      status: 'unavailable',
      summary: `No trucks in fleet are certified to carry ${formatLabel(product)}.`,
      compatibleTruckCount: 0,
      availableTruckCount: 0,
      combinableInRouteCount: 0,
      maxSingleTruckCapacityGal: 0,
      totalAvailableCapacityGal: 0,
      reasons: [...reasons, `No truck allows ${formatLabel(product)}.`],
    };
  }

  const siteCompatibleTrucks = site
    ? productTrucks.filter((t) => t.maxLengthFt <= site.maxTruckLengthFt)
    : productTrucks;

  if (site && siteCompatibleTrucks.length === 0) {
    return {
      status: 'unavailable',
      summary: `No ${formatLabel(product)} truck fits ${site.name} (max length ${site.maxTruckLengthFt} ft).`,
      compatibleTruckCount: 0,
      availableTruckCount: 0,
      combinableInRouteCount: 0,
      maxSingleTruckCapacityGal: 0,
      totalAvailableCapacityGal: 0,
      reasons: [
        ...reasons,
        `${site.name} restricts truck length to ${site.maxTruckLengthFt} ft; all ${productTrucks.length} ${formatLabel(product)} truck(s) exceed it.`,
      ],
    };
  }

  const availableTrucks: Truck[] = [];
  const combinableInRouteTrucks: Array<{ truck: Truck; freeCapGal: number }> = [];
  let inMaintenanceCount = 0;
  let busyInRouteNonCombinable = 0;

  for (const truck of siteCompatibleTrucks) {
    if (truck.status === 'IN_REPAIR' || truck.status === 'OUT_OF_SERVICE') {
      inMaintenanceCount += 1;
      continue;
    }

    if (truck.status === 'AVAILABLE') {
      availableTrucks.push(truck);
      continue;
    }

    // Truck is IN_ROUTE: check if it has free compatible compartment capacity to combine
    const activeRoutes = getDispatchedRoutesForTruck(truck.id, dispatchedPlans);
    const activeStops = activeRoutes.flatMap((r) =>
      r.stops.map((s) => ({ product: s.product, quantityGal: s.quantityGal }))
    );

    const canFitCombined =
      allocateCompartmentsForStops(truck, [...activeStops, { product, quantityGal }]) !== null;

    if (canFitCombined) {
      const usedGal = activeStops.reduce((sum, s) => sum + s.quantityGal, 0);
      combinableInRouteTrucks.push({
        truck,
        freeCapGal: Math.max(0, getTruckCompartmentCapacityGal(truck) - usedGal),
      });
    } else {
      // Also check if the order deadline is after the truck's active route returns
      const deadlineMs = deadlineIso ? new Date(deadlineIso).getTime() : NaN;
      const latestEndMs = activeRoutes.reduce((max, r) => {
        const w = getRouteWindowMs(r);
        return w ? Math.max(max, w.endMs) : max;
      }, 0);

      if (Number.isFinite(deadlineMs) && latestEndMs > 0 && deadlineMs > latestEndMs + 30 * 60_000) {
        availableTrucks.push(truck);
      } else {
        busyInRouteNonCombinable += 1;
      }
    }
  }

  const usableCount = availableTrucks.length + combinableInRouteTrucks.length;
  const maxSingleTruckCapacityGal = Math.max(
    0,
    ...availableTrucks.map(getTruckCompartmentCapacityGal),
    ...combinableInRouteTrucks.map((c) => c.freeCapGal)
  );
  const totalAvailableCapacityGal =
    availableTrucks.reduce((sum, t) => sum + getTruckCompartmentCapacityGal(t), 0) +
    combinableInRouteTrucks.reduce((sum, c) => sum + c.freeCapGal, 0);

  if (usableCount === 0) {
    if (inMaintenanceCount > 0) {
      reasons.push(`${inMaintenanceCount} compatible truck(s) currently in repair or out of service.`);
    }
    if (busyInRouteNonCombinable > 0) {
      reasons.push(`${busyInRouteNonCombinable} compatible truck(s) currently in route with insufficient remaining capacity.`);
    }
    return {
      status: 'unavailable',
      summary: `No compatible ${formatLabel(product)} truck is available right now — saving will queue it in Ready for later dispatch.`,
      compatibleTruckCount: siteCompatibleTrucks.length,
      availableTruckCount: 0,
      combinableInRouteCount: 0,
      maxSingleTruckCapacityGal: 0,
      totalAvailableCapacityGal: 0,
      reasons,
    };
  }

  const singleTruckFits =
    availableTrucks.some((t) => allocateCompartmentsForStops(t, [{ product, quantityGal }]) !== null) ||
    combinableInRouteTrucks.length > 0;

  if (singleTruckFits) {
    const parts: string[] = [];
    if (availableTrucks.length > 0) {
      parts.push(`${availableTrucks.length} available truck(s)`);
    }
    if (combinableInRouteTrucks.length > 0) {
      parts.push(`${combinableInRouteTrucks.length} in-route truck(s) with combinable capacity`);
    }
    return {
      status: 'available',
      summary: `Ready to fulfill: ${parts.join(' and ')} can carry ${quantityGal.toLocaleString()} gal of ${formatLabel(product)}.`,
      compatibleTruckCount: siteCompatibleTrucks.length,
      availableTruckCount: availableTrucks.length,
      combinableInRouteCount: combinableInRouteTrucks.length,
      maxSingleTruckCapacityGal,
      totalAvailableCapacityGal,
      reasons,
    };
  }

  const estTrips = maxSingleTruckCapacityGal > 0 ? Math.ceil(quantityGal / maxSingleTruckCapacityGal) : 1;
  if (quantityGal > totalAvailableCapacityGal) {
    reasons.push(
      `Total current fleet capacity (${totalAvailableCapacityGal.toLocaleString()} gal) is less than ${quantityGal.toLocaleString()} gal — route builder will split across ~${estTrips} trips.`
    );
  } else {
    reasons.push(
      `Exceeds largest single truck (${maxSingleTruckCapacityGal.toLocaleString()} gal) — route builder will split across ~${estTrips} truck(s)/trip(s).`
    );
  }

  return {
    status: 'split_required',
    summary: `Split delivery required: ${quantityGal.toLocaleString()} gal exceeds largest single compatible truck (${maxSingleTruckCapacityGal.toLocaleString()} gal).`,
    compatibleTruckCount: siteCompatibleTrucks.length,
    availableTruckCount: availableTrucks.length,
    combinableInRouteCount: combinableInRouteTrucks.length,
    maxSingleTruckCapacityGal,
    totalAvailableCapacityGal,
    reasons,
  };
}
