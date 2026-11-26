import { describe, expect, it } from 'vitest';
import type { Customer, Site, Tank, TankReading } from '@tankerpilot/shared';
import { calibrateTankUsage, computeHdd, forecastTankRunout } from './forecast.js';

describe('predictive refill forecast', () => {
  it('computes HDD and run-out days matching Section 6.2 example', () => {
    expect(computeHdd(25)).toBe(40);
    expect(computeHdd(72)).toBe(0);

    const tank: Tank = {
      id: 't1',
      siteId: 's1',
      product: 'heating_oil',
      capacityGal: 2000,
      reserveGal: 500,
      lastLevelGal: 1100,
      lastReadingAt: new Date().toISOString(),
      baseUseGalPerDay: 20,
      kFactor: 6,
      residualP80: 0,
      confidence: 'high',
    };
    const site: Site = {
      id: 's1',
      customerId: 'c1',
      name: 'Oak Ridge',
      address: '12 Oak Rd',
      lat: 39.75,
      lng: -104.99,
      accessWindowStart: '07:00',
      accessWindowEnd: '17:00',
      maxTruckLengthFt: 45,
    };
    const customer: Customer = {
      id: 'c1',
      name: 'Oak Ridge Apartments',
      contactName: 'Sam',
      contactEmail: 'sam@oak.local',
      contactPhone: '555-0100',
      billingTerms: 'Net 30',
    };

    const days = Array.from({ length: 7 }, (_, i) => ({
      date: `2026-11-${26 + i}`,
      avgTempF: 25, // HDD = 40 -> use = 20 + 6*40 = 260/day
    }));

    const res = forecastTankRunout(tank, site, customer, days, 2, 500);
    expect(res.predictedUsePerDay).toBe(260);
    expect(res.daysLeft).toBeCloseTo(2.3, 1);
    expect(res.needsOrder).toBe(true);
  });

  it('excludes delivery jumps during OLS calibration', () => {
    const tank: Tank = {
      id: 't2',
      siteId: 's1',
      product: 'heating_oil',
      capacityGal: 2000,
      reserveGal: 300,
      lastLevelGal: 1500,
      lastReadingAt: new Date().toISOString(),
      baseUseGalPerDay: 20,
      kFactor: 5,
      residualP80: 10,
      confidence: 'high',
    };

    const temps = new Map<string, number>();
    const readings: TankReading[] = [];
    let level = 1800;
    const baseTime = new Date('2026-10-01T08:00:00.000Z').getTime();

    for (let d = 0; d < 25; d++) {
      const dateStr = new Date(baseTime + d * 86400_000).toISOString().slice(0, 10);
      const tempF = 35 + (d % 10) * 2; // HDD between 12 and 30
      temps.set(dateStr, tempF);
      if (d === 10) {
        level += 1000; // delivery jump > 10% capacity
      } else if (d > 0) {
        level -= 25 + 4 * computeHdd(tempF);
      }
      readings.push({
        id: `r_${d}`,
        tankId: 't2',
        time: `${dateStr}T08:00:00.000Z`,
        levelGal: Math.max(200, level),
        source: 'sensor',
      });
    }

    const cal = calibrateTankUsage(tank, readings, temps);
    expect(cal.validDays).toBeGreaterThanOrEqual(14);
    expect(cal.k).toBeCloseTo(4, 0);
  });
});
