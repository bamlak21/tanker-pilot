import {
  formatLabel,
  type Driver,
  type Order,
  type PlannedRoute,
  type Site,
  type Truck,
  type ValidationResult,
} from '@tankerpilot/shared';
import { allocateCompartmentsForStops } from './planner.js';

export interface CheckerInput {
  routes: PlannedRoute[];
  trucksById: Map<string, Truck>;
  driversById: Map<string, Driver>;
  sitesById: Map<string, Site>;
  ordersById: Map<string, Order>;
  dispatchedRoutes?: PlannedRoute[];
}

function getRouteWindowMs(route: PlannedRoute): { startMs: number; endMs: number } | null {
  if (route.stops.length === 0) return null;
  const first = route.stops[0];
  const last = route.stops[route.stops.length - 1];
  const startMs = new Date(first.eta).getTime() - first.driveMinutesFromPrev * 60_000;
  const endMs = new Date(last.departureTime).getTime() + 15 * 60_000; // include return buffer
  return { startMs, endMs };
}

const MAX_DRIVING_MINUTES = 11 * 60; // 660 min
const MAX_DUTY_MINUTES = 14 * 60;    // 840 min

/**
 * Independent constraint checker that rebuilds every route's loads,
 * compartment usage, site compatibility, and FMCSA driver hours from zero.
 */
export function validatePlan(input: CheckerInput): ValidationResult {
  const violations: string[] = [];
  const tripsPerTruck = new Map<string, number>();
  const driverMinutes = new Map<string, { driving: number; duty: number }>();

  for (const route of input.routes) {
    const truck = input.trucksById.get(route.truckId);
    if (!truck) {
      violations.push(`Route ${route.id}: unknown truck ${route.truckId}`);
      continue;
    }

    if (truck.status === 'IN_REPAIR' || truck.status === 'OUT_OF_SERVICE') {
      violations.push(`${truck.name} (${truck.plate}) is currently ${formatLabel(truck.status)} and cannot be dispatched.`);
    }

    const tripCount = (tripsPerTruck.get(truck.id) ?? 0) + 1;
    tripsPerTruck.set(truck.id, tripCount);
    if (tripCount > 2) {
      violations.push(`${truck.name} (${truck.plate}) exceeds the 2-trip daily limit (${tripCount} trips).`);
    }

    const driver = input.driversById.get(route.driverId);
    if (!driver) {
      violations.push(`Assigned driver (${route.driverName}) was not found.`);
    }

    // Check time-window overlap against already-DISPATCHED routes on the same truck
    const candWindow = getRouteWindowMs(route);
    if (candWindow && input.dispatchedRoutes) {
      for (const activeRoute of input.dispatchedRoutes) {
        if (activeRoute.truckId !== truck.id || activeRoute.id === route.id) continue;
        const activeWindow = getRouteWindowMs(activeRoute);
        if (!activeWindow) continue;
        const overlaps =
          candWindow.startMs < activeWindow.endMs && activeWindow.startMs < candWindow.endMs;
        if (overlaps) {
          const combinedFits =
            allocateCompartmentsForStops(truck, [
              ...activeRoute.stops.map((s) => ({ product: s.product, quantityGal: s.quantityGal })),
              ...route.stops.map((s) => ({ product: s.product, quantityGal: s.quantityGal })),
            ]) !== null;

          if (!combinedFits) {
            const sTime = new Date(activeWindow.startMs).toISOString().slice(11, 16);
            const eTime = new Date(activeWindow.endMs).toISOString().slice(11, 16);
            const firstSite = activeRoute.stops[0]?.siteName ?? 'active route';
            violations.push(
              `${truck.name} (${truck.plate}) is on delivery to ${firstSite} (${sTime}–${eTime} UTC) and remaining compartment capacity cannot hold both orders.`
            );
          }
        }
      }
    }

    // Rebuild compartment usage for this single trip from zero
    const compProduct = new Map<string, string>();
    const compLoaded = new Map<string, number>();
    const compCap = new Map(truck.compartments.map((c) => [c.id, c.capacityGal]));

    let totalTripDriving = 0;

    for (const stop of route.stops) {
      const site = input.sitesById.get(stop.siteId);
      const order = input.ordersById.get(stop.orderId);

      if (!truck.allowedProducts.includes(stop.product)) {
        const allowed = truck.allowedProducts.map(formatLabel).join(', ');
        violations.push(
          `Stop #${stop.sequence} (${stop.siteName}): ${truck.name} (${truck.plate}) cannot carry ${formatLabel(stop.product)} (allowed: ${allowed}).`
        );
      }

      if (site && truck.maxLengthFt > site.maxTruckLengthFt) {
        violations.push(
          `Stop #${stop.sequence} (${site.name}): ${truck.name} (${truck.maxLengthFt}ft) is too long for this site (max ${site.maxTruckLengthFt}ft).`
        );
      }

      let allocatedSum = 0;
      for (const alloc of stop.allocations) {
        const cap = compCap.get(alloc.compartmentId);
        if (cap === undefined) {
          violations.push(
            `Stop #${stop.sequence} (${stop.siteName}): ${truck.name} does not have compartment ${alloc.compartmentId}.`
          );
          continue;
        }
        const existingProd = compProduct.get(alloc.compartmentId);
        if (existingProd && existingProd !== alloc.product) {
          violations.push(
            `${truck.name}: compartment ${alloc.compartmentId} cannot mix ${formatLabel(existingProd)} and ${formatLabel(alloc.product)}.`
          );
        }
        compProduct.set(alloc.compartmentId, alloc.product);

        const nextLoad = (compLoaded.get(alloc.compartmentId) ?? 0) + alloc.gallons;
        compLoaded.set(alloc.compartmentId, nextLoad);
        if (nextLoad > cap + 0.01) {
          violations.push(
            `${truck.name} (${truck.plate}): compartment ${alloc.compartmentId} only holds ${cap.toLocaleString()} gal, but ${nextLoad.toLocaleString()} gal was assigned.`
          );
        }
        allocatedSum += alloc.gallons;
      }

      if (Math.abs(allocatedSum - stop.quantityGal) > 0.1) {
        violations.push(
          `Stop #${stop.sequence} (${stop.siteName}): ${truck.name} cannot fit the full ${stop.quantityGal.toLocaleString()} gal order across its compartments.`
        );
      }

      if (order && order.priority === 'urgent' && stop.lateMinutes > 0) {
        violations.push(
          `Stop #${stop.sequence} (${stop.siteName}): urgent order would arrive ${stop.lateMinutes} min past deadline.`
        );
      }

      totalTripDriving += stop.driveMinutesFromPrev;
    }

    if (route.drivingMinutes > MAX_DRIVING_MINUTES) {
      violations.push(
        `Route ${route.id}: driving minutes ${route.drivingMinutes} exceeds FMCSA 660 min`
      );
    }
    if (route.dutyMinutes > MAX_DUTY_MINUTES) {
      violations.push(
        `Route ${route.id}: duty minutes ${route.dutyMinutes} exceeds FMCSA 840 min`
      );
    }

    if (driver) {
      const prev = driverMinutes.get(driver.id) ?? { driving: 0, duty: 0 };
      const combinedDriving = prev.driving + Math.max(route.drivingMinutes, totalTripDriving);
      const combinedDuty = prev.duty + route.dutyMinutes;
      driverMinutes.set(driver.id, { driving: combinedDriving, duty: combinedDuty });
      if (combinedDriving > MAX_DRIVING_MINUTES) {
        violations.push(
          `Driver ${driver.name}: combined driving ${combinedDriving} min exceeds 660 min`
        );
      }
      if (combinedDuty > MAX_DUTY_MINUTES) {
        violations.push(
          `Driver ${driver.name}: combined duty ${combinedDuty} min exceeds 840 min`
        );
      }
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
