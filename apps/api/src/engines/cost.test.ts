import { describe, expect, it } from 'vitest';
import type { Repair, Truck } from '@tankerpilot/shared';
import { computeTruckCostReports } from './cost.js';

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
});
