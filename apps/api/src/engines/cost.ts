import type {
  BreakdownOptionComparison,
  Depot,
  Driver,
  Order,
  PlannedRoute,
  Rental,
  Repair,
  Site,
  Truck,
  TruckCostReport,
} from '@tankerpilot/shared';
import type { DistanceMatrix } from './routingMatrix.js';
import { planRoutes } from './planner.js';

const FUEL_COST_PER_MILE_CENTS = 95; // ~$0.95/mile diesel fuel estimate

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeTruckCostReports(
  trucks: Truck[],
  repairs: Repair[],
  rentals: Rental[],
  routes: PlannedRoute[],
  periodDays = 30
): TruckCostReport[] {
  const nowMs = Date.now();
  const ninetyDaysMs = 90 * 86400_000;
  const oneYearMs = 365 * 86400_000;

  const baseReports = trucks.map((truck) => {
    const truckRoutes = routes.filter((r) => r.truckId === truck.id);
    const milesDriven = Math.round(truckRoutes.reduce((s, r) => s + r.distanceMiles, 0) * 10) / 10;
    const gallonsDelivered = Math.round(
      truckRoutes.reduce((s, r) => s + r.gallonsDelivered, 0)
    );

    const truckRepairs = repairs.filter((rep) => rep.truckId === truck.id);
    const repairCostCents = truckRepairs.reduce((s, rep) => s + rep.totalCents, 0);

    const activeRentals = rentals.filter((ren) => ren.truckId === truck.id);
    const rentalCostCents = activeRentals.reduce((s, ren) => {
      const startMs = new Date(ren.start).getTime();
      const endMs = new Date(ren.end).getTime();
      const days = Math.max(1, Math.ceil((endMs - startMs) / 86400_000));
      return s + days * ren.dailyRateCents + ren.deliveryFeeCents + ren.pickupFeeCents;
    }, 0);

    const fixedCostCents = truck.ownership === 'rented' ? 0 : truck.fixedDailyCostCents * periodDays;
    const fuelCostCents = Math.round(milesDriven * FUEL_COST_PER_MILE_CENTS);
    const totalCostCents = fixedCostCents + fuelCostCents + repairCostCents + rentalCostCents;

    const costPerMileCents = milesDriven > 0 ? Math.round(totalCostCents / milesDriven) : totalCostCents;
    const costPerGallonCents =
      gallonsDelivered > 0 ? Math.round(totalCostCents / gallonsDelivered) : 0;

    const flags: string[] = [];

    // Check repeat component failure within 90 days
    const recentByComp = new Map<string, number>();
    for (const rep of truckRepairs) {
      if (nowMs - new Date(rep.date).getTime() <= ninetyDaysMs) {
        const key = rep.component.toLowerCase();
        recentByComp.set(key, (recentByComp.get(key) ?? 0) + 1);
      }
    }
    for (const [comp, count] of recentByComp.entries()) {
      if (count >= 2) {
        flags.push(`Repeat failure: ${comp} failed ${count}x in 90 days`);
      }
    }

    // Check 12-month repair spend > 50% of truck value
    const annualRepairCents = truckRepairs
      .filter((r) => nowMs - new Date(r.date).getTime() <= oneYearMs)
      .reduce((s, r) => s + r.totalCents, 0);
    const replacementCandidate =
      truck.ownership === 'owned' &&
      truck.vehicleValueCents > 0 &&
      annualRepairCents > truck.vehicleValueCents * 0.5;

    if (replacementCandidate) {
      flags.push('Replacement candidate: 12-mo repairs exceed 50% of vehicle value');
    }

    return {
      truckId: truck.id,
      truckName: truck.name,
      plate: truck.plate,
      ownership: truck.ownership,
      status: truck.status,
      milesDriven,
      gallonsDelivered,
      fixedCostCents,
      fuelCostCents,
      repairCostCents,
      rentalCostCents,
      totalCostCents,
      costPerMileCents,
      costPerGallonCents,
      flags,
      replacementCandidate,
    };
  });

  // Robust z-score > 3 for cost per mile across trucks with miles > 0
  const activeCpm = baseReports.filter((r) => r.milesDriven > 0).map((r) => r.costPerMileCents);
  if (activeCpm.length >= 3) {
    const med = median(activeCpm);
    const absDevs = activeCpm.map((v) => Math.abs(v - med));
    const mad = Math.max(1, median(absDevs));
    for (const rep of baseReports) {
      if (rep.milesDriven > 0) {
        const robustZ = (0.6745 * (rep.costPerMileCents - med)) / mad;
        if (robustZ > 3) {
          rep.flags.push(`High cost/mile outlier (robust z=${robustZ.toFixed(1)})`);
        }
      }
    }
  }

  return baseReports;
}

export interface BreakdownComparisonInput {
  brokenTruck: Truck;
  date: string;
  depot: Depot;
  orders: Order[];
  trucks: Truck[];
  drivers: Driver[];
  sites: Site[];
  matrix: DistanceMatrix;
  downtimeDays: number;
  repairCostCents: number;
  rentalDailyRateCents: number;
  rentalDeliveryFeeCents: number;
  rentalPickupFeeCents?: number;
  rentalLeadTimeDays: number;
}

export function compareBreakdownOptions(
  input: BreakdownComparisonInput
): BreakdownOptionComparison[] {
  const remainingTrucks = input.trucks.filter((t) => t.id !== input.brokenTruck.id);

  // 1. Reassign stops to remaining fleet
  const reassignPlan = planRoutes({
    planId: `sim_reassign_${input.brokenTruck.id}`,
    date: input.date,
    depot: input.depot,
    orders: input.orders,
    trucks: remainingTrucks,
    drivers: input.drivers,
    sites: input.sites,
    matrix: input.matrix,
    timeBudgetMs: 400,
    seed: 101,
  });

  const reassignLateUrgent =
    reassignPlan.unassignedOrders.filter((u) => {
      const o = input.orders.find((x) => x.id === u.orderId);
      return o?.priority === 'urgent';
    }).length +
    reassignPlan.routes
      .flatMap((r) => r.stops)
      .filter((s) => {
        const o = input.orders.find((x) => x.id === s.orderId);
        return o?.priority === 'urgent' && s.lateMinutes > 0;
      }).length;

  // 2. Repair and wait (truck out for downtimeDays, remaining fleet covers D days)
  const repairPlannerCost = reassignPlan.totalCostCents * Math.max(1, input.downtimeDays);
  const repairTotal = input.repairCostCents + repairPlannerCost;

  // 3. Rent a replacement truck
  const virtualRentalTruck: Truck = {
    ...input.brokenTruck,
    id: `rental_sim_${input.brokenTruck.id}`,
    name: 'Rental Replacement Unit',
    ownership: 'rented',
    status: 'AVAILABLE',
    fixedDailyCostCents: input.rentalDailyRateCents,
  };

  const rentPlan = planRoutes({
    planId: `sim_rent_${input.brokenTruck.id}`,
    date: input.date,
    depot: input.depot,
    orders: input.orders,
    trucks: [...remainingTrucks, virtualRentalTruck],
    drivers: input.drivers,
    sites: input.sites,
    matrix: input.matrix,
    timeBudgetMs: 400,
    seed: 101,
  });

  const rentLateUrgent =
    rentPlan.unassignedOrders.filter((u) => {
      const o = input.orders.find((x) => x.id === u.orderId);
      return o?.priority === 'urgent';
    }).length +
    rentPlan.routes
      .flatMap((r) => r.stops)
      .filter((s) => {
        const o = input.orders.find((x) => x.id === s.orderId);
        return o?.priority === 'urgent' && s.lateMinutes > 0;
      }).length;

  const rentDirectCost =
    input.downtimeDays * input.rentalDailyRateCents +
    input.rentalDeliveryFeeCents +
    (input.rentalPickupFeeCents ?? 15000);
  const rentPlannerCost =
    input.rentalLeadTimeDays > 0
      ? reassignPlan.totalCostCents + rentPlan.totalCostCents * Math.max(0, input.downtimeDays - 1)
      : rentPlan.totalCostCents * input.downtimeDays;
  const rentTotal = rentDirectCost + rentPlannerCost;

  const reassignTotal = reassignPlan.totalCostCents * Math.max(1, input.downtimeDays);

  const options: BreakdownOptionComparison[] = [
    {
      option: 'repair',
      label: `Repair & Wait (${input.downtimeDays}d)`,
      directCostCents: input.repairCostCents,
      plannerCostCents: repairPlannerCost,
      totalCostCents: repairTotal,
      bestCaseCostCents: Math.round(repairTotal * 0.9),
      worstCaseCostCents: Math.round(repairTotal * 1.3),
      lateUrgentOrders: reassignLateUrgent,
      unassignedOrders: reassignPlan.unassignedOrders.length,
      recommended: false,
      summary: `Repair takes ${input.downtimeDays} days; remaining trucks leave ${reassignLateUrgent} urgent order(s) late or unserved.`,
    },
    {
      option: 'rent',
      label: `Rent Replacement (${input.downtimeDays}d)`,
      directCostCents: rentDirectCost,
      plannerCostCents: rentPlannerCost,
      totalCostCents: rentTotal,
      bestCaseCostCents: Math.round(rentTotal * 0.95),
      worstCaseCostCents: Math.round(rentTotal * 1.15),
      lateUrgentOrders: rentLateUrgent,
      unassignedOrders: rentPlan.unassignedOrders.length,
      recommended: false,
      summary: `Rental arrives in ${input.rentalLeadTimeDays}d; covers fleet capacity with ${rentLateUrgent} late urgent order(s).`,
    },
    {
      option: 'reassign',
      label: 'Reassign Stops Only',
      directCostCents: 0,
      plannerCostCents: reassignTotal,
      totalCostCents: reassignTotal,
      bestCaseCostCents: reassignTotal,
      worstCaseCostCents: Math.round(reassignTotal * 1.25),
      lateUrgentOrders: reassignLateUrgent,
      unassignedOrders: reassignPlan.unassignedOrders.length,
      recommended: false,
      summary: `Zero direct rental/repair spend, but ${reassignPlan.unassignedOrders.length} order(s) unassigned and ${reassignLateUrgent} urgent late.`,
    },
  ];

  // Recommend cheapest option with 0 late urgent orders; otherwise cheapest overall
  const zeroLate = options.filter((o) => o.lateUrgentOrders === 0 && o.unassignedOrders === 0);
  const pool = zeroLate.length > 0 ? zeroLate : options;
  pool.sort((a, b) => a.totalCostCents - b.totalCostCents);
  pool[0].recommended = true;

  return options;
}
