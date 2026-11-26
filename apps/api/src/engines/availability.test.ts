import { describe, expect, it } from 'vitest';
import type { Plan, Site, Truck } from '@tankerpilot/shared';
import { evaluateOrderAvailability } from './availability.js';

const BASE_TRUCKS: Truck[] = [
  {
    id: 'truck_1',
    plate: 'TP-101',
    name: 'Tanker 1',
    ownership: 'owned',
    compartments: [
      { id: 'c1', capacityGal: 5000 },
      { id: 'c2', capacityGal: 4500 },
    ],
    allowedProducts: ['diesel', 'heating_oil'],
    costPerMileCents: 220,
    fixedDailyCostCents: 18000,
    vehicleValueCents: 14000000,
    maxLengthFt: 45,
    status: 'AVAILABLE',
    odometer: 50000,
    lat: 39.7392,
    lng: -104.9903,
  },
  {
    id: 'truck_2',
    plate: 'TP-102',
    name: 'Tanker 2',
    ownership: 'owned',
    compartments: [{ id: 'c3', capacityGal: 3000 }],
    allowedProducts: ['gasoline'],
    costPerMileCents: 200,
    fixedDailyCostCents: 15000,
    vehicleValueCents: 12000000,
    maxLengthFt: 35,
    status: 'AVAILABLE',
    odometer: 30000,
    lat: 39.7392,
    lng: -104.9903,
  },
];

const SITE_OK: Site = {
  id: 'site_1',
  customerId: 'cust_1',
  name: 'Hargrove Yard',
  address: '100 Main St',
  lat: 39.75,
  lng: -104.98,
  maxTruckLengthFt: 50,
  accessWindowStart: '06:00',
  accessWindowEnd: '20:00',
};

describe('evaluateOrderAvailability', () => {
  it('returns available when a compatible AVAILABLE truck can carry the load', () => {
    const res = evaluateOrderAvailability({
      site: SITE_OK,
      product: 'diesel',
      quantityGal: 4000,
      trucks: BASE_TRUCKS,
      dispatchedPlans: [],
    });

    expect(res.status).toBe('available');
    expect(res.availableTruckCount).toBe(1);
    expect(res.maxSingleTruckCapacityGal).toBe(9500);
  });

  it('returns split_required when order exceeds single-truck compartment capacity', () => {
    const res = evaluateOrderAvailability({
      site: SITE_OK,
      product: 'diesel',
      quantityGal: 92000,
      trucks: BASE_TRUCKS,
      dispatchedPlans: [],
    });

    expect(res.status).toBe('split_required');
    expect(res.maxSingleTruckCapacityGal).toBe(9500);
    expect(res.reasons.length).toBeGreaterThan(0);
  });

  it('returns unavailable when site maxTruckLengthFt excludes all compatible trucks', () => {
    const tightSite: Site = { ...SITE_OK, maxTruckLengthFt: 40 };
    const res = evaluateOrderAvailability({
      site: tightSite,
      product: 'diesel',
      quantityGal: 2000,
      trucks: BASE_TRUCKS,
      dispatchedPlans: [],
    });

    expect(res.status).toBe('unavailable');
    expect(res.compatibleTruckCount).toBe(0);
    expect(res.summary).toContain('40 ft');
  });

  it('returns unavailable when all compatible trucks are in repair', () => {
    const repairTrucks = BASE_TRUCKS.map((t) =>
      t.id === 'truck_1' ? { ...t, status: 'IN_REPAIR' as const } : t
    );
    const res = evaluateOrderAvailability({
      site: SITE_OK,
      product: 'diesel',
      quantityGal: 2000,
      trucks: repairTrucks,
      dispatchedPlans: [],
    });

    expect(res.status).toBe('unavailable');
    expect(res.reasons.some((r) => r.includes('in repair'))).toBe(true);
  });

  it('treats an IN_ROUTE truck with free compartment capacity as combinable', () => {
    const inRouteTrucks = BASE_TRUCKS.map((t) =>
      t.id === 'truck_1' ? { ...t, status: 'IN_ROUTE' as const } : t
    );
    const dispatchedPlan: Plan = {
      id: 'plan_1',
      date: '2026-11-26',
      objectiveValue: 10000,
      baselineDistanceMiles: 22,
      baselineCostCents: 11000,
      totalDistanceMiles: 20,
      totalCostCents: 10000,
      unassignedOrders: [],
      explanation: 'ok',
      explanationGrounded: true,
      approximateMatrix: false,
      validationResult: { valid: true, violations: [] },
      state: 'DISPATCHED',
      version: 1,
      createdAt: '2026-11-26T10:00:00.000Z',
      updatedAt: '2026-11-26T10:00:00.000Z',
      routes: [
        {
          id: 'route_1',
          planId: 'plan_1',
          tripNumber: 1,
          truckId: 'truck_1',
          truckName: 'Tanker 1',
          driverId: 'drv_1',
          driverName: 'Alex',
          distanceMiles: 20,
          durationMinutes: 60,
          drivingMinutes: 30,
          dutyMinutes: 60,
          costCents: 10000,
          gallonsDelivered: 4000,
          geometry: [],
          stops: [
            {
              sequence: 1,
              orderId: 'ord_1',
              siteId: 'site_1',
              siteName: 'Hargrove Yard',
              lat: 39.75,
              lng: -104.98,
              product: 'diesel',
              quantityGal: 4000,
              eta: '2026-11-26T15:00:00.000Z',
              departureTime: '2026-11-26T15:30:00.000Z',
              lateMinutes: 0,
              distanceFromPrevMiles: 12,
              driveMinutesFromPrev: 20,
              serviceMinutes: 30,
              allocations: [{ compartmentId: 'c1', product: 'diesel', gallons: 4000 }],
            },
          ],
        },
      ],
    };

    const res = evaluateOrderAvailability({
      site: SITE_OK,
      product: 'diesel',
      quantityGal: 3000,
      trucks: inRouteTrucks,
      dispatchedPlans: [dispatchedPlan],
    });

    expect(res.status).toBe('available');
    expect(res.combinableInRouteCount).toBe(1);
  });
});
