import { describe, expect, it } from 'vitest';
import type { Repair, Truck } from '@tankerpilot/shared';
import { computeTruckCostReports, compareBreakdownOptions } from './cost.js';
import { buildFallbackMatrix } from './routingMatrix.js';

describe('fleet cost engine', () => {
  it('flags repeat component failures and replacement candidates', () => {
    const truck: Truck = {
      id: 't1',
      plate: 'TP-900',
      name: 'Old Tanker 9',
      ownership: 'owned',
      compartments: [{ id: 'c1', capacityGal: 4000 }],
      allowedProducts: ['diesel'],
      costPerMileCents: 250,
      fixedDailyCostCents: 15000,
      vehicleValueCents: 2000000, // $20,000
      maxLengthFt: 40,
      status: 'AVAILABLE',
      odometer: 220000,
      lat: 39.7,
      lng: -104.9,
    };

    const now = new Date().toISOString();
    const repairs: Repair[] = [
      {
        id: 'r1',
        truckId: 't1',
        date: now,
        invoiceNumber: 'INV-1',
        component: 'Fuel Pump',
        description: 'Pump seal',
        partsCents: 400000,
        laborCents: 200000,
        totalCents: 600000,
        downtimeDays: 2,
        odometer: 218000,
        source: 'manual',
      },
      {
        id: 'r2',
        truckId: 't1',
        date: now,
        invoiceNumber: 'INV-2',
        component: 'Fuel Pump',
        description: 'Pump replacement',
        partsCents: 400000,
        laborCents: 200000,
        totalCents: 600000,
        downtimeDays: 3,
        odometer: 220000,
        source: 'manual',
      },
    ];

    const reports = computeTruckCostReports([truck], repairs, [], [], 30);
    expect(reports[0].replacementCandidate).toBe(true);
    expect(reports[0].flags.some((f) => f.includes('Repeat failure'))).toBe(true);
  });

  it('includes both rental delivery and pickup fees in breakdown comparison', () => {
    const truck: Truck = {
      id: 't1',
      plate: 'TP-901',
      name: 'Tanker 1',
      ownership: 'owned',
      compartments: [{ id: 'c1', capacityGal: 4000 }],
      allowedProducts: ['diesel'],
      costPerMileCents: 220,
      fixedDailyCostCents: 18000,
      vehicleValueCents: 14000000,
      maxLengthFt: 40,
      status: 'AVAILABLE',
      odometer: 80000,
      lat: 39.7392,
      lng: -104.9903,
    };
    const depot = { id: 'dep', name: 'Depot', address: '100 Main', lat: 39.7392, lng: -104.9903 };
    const options = compareBreakdownOptions({
      brokenTruck: truck,
      date: '2026-11-26',
      depot,
      orders: [],
      trucks: [truck],
      drivers: [],
      sites: [],
      matrix: buildFallbackMatrix([depot]),
      downtimeDays: 4,
      repairCostCents: 280000,
      rentalDailyRateCents: 35000,
      rentalDeliveryFeeCents: 15000,
      rentalPickupFeeCents: 15000,
      rentalLeadTimeDays: 1,
    });
    const rent = options.find((o) => o.option === 'rent')!;
    // 4 * $350 + $150 delivery + $150 pickup = $1,700 (170,000 cents)
    expect(rent.directCostCents).toBe(170000);
  });
});
