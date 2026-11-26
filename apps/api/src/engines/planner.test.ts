import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Depot, Driver, Order, Site, Truck } from '@tankerpilot/shared';
import { planRoutes } from './planner.js';
import { validatePlan } from './checker.js';
import { buildFallbackMatrix } from './routingMatrix.js';

const DEPOT: Depot = {
  id: 'depot_1',
  name: 'Metro Fuel Terminal',
  address: '100 Terminal Way',
  lat: 39.7392,
  lng: -104.9903,
};

const TRUCKS: Truck[] = [
  {
    id: 'truck_1',
    plate: 'TP-101',
    name: 'Tanker 1 (Owned)',
    ownership: 'owned',
    compartments: [
      { id: 'c1', capacityGal: 3000 },
      { id: 'c2', capacityGal: 2000 },
    ],
    allowedProducts: ['diesel', 'heating_oil'],
    costPerMileCents: 220,
    fixedDailyCostCents: 18000,
    vehicleValueCents: 14000000,
    maxLengthFt: 40,
    status: 'AVAILABLE',
    odometer: 84200,
    lat: 39.7392,
    lng: -104.9903,
  },
  {
    id: 'truck_2',
    plate: 'TP-102',
    name: 'Tanker 2 (Leased)',
    ownership: 'leased',
    compartments: [
      { id: 'c1', capacityGal: 2500 },
      { id: 'c2', capacityGal: 2500 },
    ],
    allowedProducts: ['diesel', 'gasoline', 'heating_oil'],
    costPerMileCents: 240,
    fixedDailyCostCents: 24000,
    vehicleValueCents: 13000000,
    maxLengthFt: 40,
    status: 'AVAILABLE',
    odometer: 51200,
    lat: 39.7392,
    lng: -104.9903,
  },
];

const DRIVERS: Driver[] = [
  {
    id: 'drv_1',
    name: 'Alex Rivera',
    email: 'alex@tankerpilot.local',
    payRules: {
      hourlyRateCents: 2400,
      overtimeMultiplier: 1.5,
      tripBonusCents: 1500,
      volumeBonusCentsPer1000Gal: 600,
      nightDiffCentsPerHour: 300,
      minShiftPayCents: 12000,
      validFrom: '2026-01-01',
    },
    weeklyHourLimit: 60,
    hoursWorkedThisWeek: 24,
    drivingHoursToday: 0,
    dutyHoursToday: 0,
    licenseExpiry: '2028-06-01',
    status: 'ACTIVE',
    avg8WeekOvertimeHours: 3,
  },
  {
    id: 'drv_2',
    name: 'Jordan Chen',
    email: 'jordan@tankerpilot.local',
    payRules: {
      hourlyRateCents: 2400,
      overtimeMultiplier: 1.5,
      tripBonusCents: 1500,
      volumeBonusCentsPer1000Gal: 600,
      nightDiffCentsPerHour: 300,
      minShiftPayCents: 12000,
      validFrom: '2026-01-01',
    },
    weeklyHourLimit: 60,
    hoursWorkedThisWeek: 20,
    drivingHoursToday: 0,
    dutyHoursToday: 0,
    licenseExpiry: '2028-09-01',
    status: 'ACTIVE',
    avg8WeekOvertimeHours: 2,
  },
];

const SITES: Site[] = [
  {
    id: 'site_1',
    customerId: 'cust_1',
    name: 'Hargrove Yard',
    address: '450 Industrial Pkwy',
    lat: 39.78,
    lng: -104.94,
    accessWindowStart: '06:00',
    accessWindowEnd: '18:00',
    maxTruckLengthFt: 45,
  },
  {
    id: 'site_2',
    customerId: 'cust_2',
    name: 'Pine Street Depot',
    address: '900 Pine St',
    lat: 39.70,
    lng: -105.05,
    accessWindowStart: '06:00',
    accessWindowEnd: '18:00',
    maxTruckLengthFt: 45,
  },
];

describe('route planner + independent checker', () => {
  it('plans feasible routes deterministically with 0 constraint violations', () => {
    const orders: Order[] = [
      {
        id: 'ord_1',
        customerId: 'cust_1',
        siteId: 'site_1',
        product: 'diesel',
        quantityGal: 2000,
        deadline: '2026-11-26T16:00:00.000Z',
        priority: 'urgent',
        source: 'email',
        state: 'READY',
        version: 1,
        createdAt: '2026-11-26T06:00:00.000Z',
        updatedAt: '2026-11-26T06:00:00.000Z',
      },
      {
        id: 'ord_2',
        customerId: 'cust_2',
        siteId: 'site_2',
        product: 'heating_oil',
        quantityGal: 1500,
        deadline: '2026-11-26T17:00:00.000Z',
        priority: 'normal',
        source: 'manual',
        state: 'READY',
        version: 1,
        createdAt: '2026-11-26T06:00:00.000Z',
        updatedAt: '2026-11-26T06:00:00.000Z',
      },
    ];

    const matrix = buildFallbackMatrix([DEPOT, ...SITES]);
    const planA = planRoutes({
      planId: 'p1',
      date: '2026-11-26',
      depot: DEPOT,
      orders,
      trucks: TRUCKS,
      drivers: DRIVERS,
      sites: SITES,
      matrix,
      timeBudgetMs: 150,
      seed: 42,
    });
    const planB = planRoutes({
      planId: 'p1',
      date: '2026-11-26',
      depot: DEPOT,
      orders,
      trucks: TRUCKS,
      drivers: DRIVERS,
      sites: SITES,
      matrix,
      timeBudgetMs: 150,
      seed: 42,
    });

    expect(planA.validationResult.valid).toBe(true);
    expect(planA.validationResult.violations).toEqual([]);
    expect(planA.unassignedOrders).toEqual([]);
    expect(planA.totalDistanceMiles).toBe(planB.totalDistanceMiles);
    expect(planA.objectiveValue).toBe(planB.objectiveValue);
    const delivered = planA.routes.reduce((s, r) => s + r.gallonsDelivered, 0);
    expect(delivered).toBe(3500);
  });

  it('property-based: never produces a plan with constraint violations', () => {
    const matrix = buildFallbackMatrix([DEPOT, ...SITES]);
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            siteIdx: fc.integer({ min: 0, max: 1 }),
            product: fc.constantFrom<'diesel' | 'heating_oil'>('diesel', 'heating_oil'),
            qty: fc.integer({ min: 300, max: 2500 }),
          }),
          { minLength: 1, maxLength: 5 }
        ),
        (specs) => {
          const orders: Order[] = specs.map((sp, i) => ({
            id: `fc_ord_${i}`,
            customerId: SITES[sp.siteIdx].customerId,
            siteId: SITES[sp.siteIdx].id,
            product: sp.product,
            quantityGal: sp.qty,
            deadline: '2026-11-26T18:00:00.000Z',
            priority: 'normal',
            source: 'manual',
            state: 'READY',
            version: 1,
            createdAt: '2026-11-26T06:00:00.000Z',
            updatedAt: '2026-11-26T06:00:00.000Z',
          }));

          const plan = planRoutes({
            planId: 'fc_plan',
            date: '2026-11-26',
            depot: DEPOT,
            orders,
            trucks: TRUCKS,
            drivers: DRIVERS,
            sites: SITES,
            matrix,
            timeBudgetMs: 40,
            seed: 7,
          });

          expect(plan.validationResult.valid).toBe(true);
        }
      ),
      { numRuns: 15 }
    );
  });

  it('allows combining overlapping stops if compartments fit, and rejects if capacity is exceeded', () => {
    const matrix = buildFallbackMatrix([DEPOT, ...SITES]);
    const orders: Order[] = [
      {
        id: 'ord_overlap',
        customerId: 'cust_1',
        siteId: 'site_1',
        product: 'diesel',
        quantityGal: 3000,
        deadline: '2026-11-26T16:00:00.000Z',
        priority: 'normal',
        source: 'manual',
        state: 'READY',
        version: 1,
        createdAt: '2026-11-26T06:00:00.000Z',
        updatedAt: '2026-11-26T06:00:00.000Z',
      },
    ];
    const plan = planRoutes({
      planId: 'p_overlap',
      date: '2026-11-26',
      depot: DEPOT,
      orders,
      trucks: TRUCKS,
      drivers: DRIVERS,
      sites: SITES,
      matrix,
      timeBudgetMs: 100,
      seed: 42,
    });

    const route = plan.routes[0];
    // 3000 + 3000 > 5000 gal capacity -> must reject overlap
    const fullDispatched = { ...route, id: 'dispatched_existing_route' };
    const checkReject = validatePlan({
      routes: [route],
      trucksById: new Map(TRUCKS.map((t) => [t.id, t])),
      driversById: new Map(DRIVERS.map((d) => [d.id, d])),
      sitesById: new Map(SITES.map((s) => [s.id, s])),
      ordersById: new Map(orders.map((o) => [o.id, o])),
      dispatchedRoutes: [fullDispatched],
    });
    expect(checkReject.valid).toBe(false);
    expect(checkReject.violations.some((v) => v.includes('remaining compartment capacity cannot hold both orders'))).toBe(true);

    // 1000 + 3000 <= 5000 gal -> allowed to combine
    const smallDispatched = {
      ...route,
      id: 'dispatched_small_route',
      stops: [{ ...route.stops[0], quantityGal: 1000 }],
    };
    const checkAllow = validatePlan({
      routes: [route],
      trucksById: new Map(TRUCKS.map((t) => [t.id, t])),
      driversById: new Map(DRIVERS.map((d) => [d.id, d])),
      sitesById: new Map(SITES.map((s) => [s.id, s])),
      ordersById: new Map(orders.map((o) => [o.id, o])),
      dispatchedRoutes: [smallDispatched],
    });
    expect(checkAllow.valid).toBe(true);
  });
});
