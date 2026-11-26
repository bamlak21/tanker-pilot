import { describe, expect, it } from 'vitest';
import type { Driver, Shift } from '@tankerpilot/shared';
import { calculatePayPeriod, generatePayCsv } from './pay.js';

describe('driver pay engine', () => {
  it('calculates regular, overtime, trip bonus, and volume bonus matching Section 6.4', () => {
    const driver: Driver = {
      id: 'd1',
      name: 'Taylor Brooks',
      email: 'taylor@tankerpilot.local',
      payRules: {
        hourlyRateCents: 2000, // $20/hr
        overtimeMultiplier: 1.5,
        tripBonusCents: 1000, // $10/trip
        volumeBonusCentsPer1000Gal: 500, // $5/1000 gal
        nightDiffCentsPerHour: 0,
        minShiftPayCents: 0,
        validFrom: '2026-01-01',
      },
      weeklyHourLimit: 60,
      hoursWorkedThisWeek: 46,
      drivingHoursToday: 0,
      dutyHoursToday: 0,
      licenseExpiry: '2028-01-01',
      status: 'ACTIVE',
      avg8WeekOvertimeHours: 6,
    };

    // 46 hours across 5 shifts, 12 trips, 24,000 gal -> 800 + 180 + 120 + 120 = 1220 ($1,220.00)
    const shifts: Shift[] = [
      { id: 's1', driverId: 'd1', truckId: 't1', start: '2026-11-16T07:00:00.000Z', end: '2026-11-16T17:00:00.000Z', drivingHours: 8, gpsHours: 10, gallonsDelivered: 6000, tripsCount: 3 },
      { id: 's2', driverId: 'd1', truckId: 't1', start: '2026-11-17T07:00:00.000Z', end: '2026-11-17T17:00:00.000Z', drivingHours: 8, gpsHours: 10, gallonsDelivered: 6000, tripsCount: 3 },
      { id: 's3', driverId: 'd1', truckId: 't1', start: '2026-11-18T07:00:00.000Z', end: '2026-11-18T17:00:00.000Z', drivingHours: 8, gpsHours: 10, gallonsDelivered: 6000, tripsCount: 3 },
      { id: 's4', driverId: 'd1', truckId: 't1', start: '2026-11-19T07:00:00.000Z', end: '2026-11-19T17:00:00.000Z', drivingHours: 8, gpsHours: 10, gallonsDelivered: 4000, tripsCount: 2 },
      { id: 's5', driverId: 'd1', truckId: 't1', start: '2026-11-20T07:00:00.000Z', end: '2026-11-20T13:00:00.000Z', drivingHours: 5, gpsHours: 6, gallonsDelivered: 2000, tripsCount: 1 },
    ];

    const period = calculatePayPeriod('pp_1', '2026-11-16', '2026-11-22', [driver], shifts);
    expect(period.lines[0].regularHours).toBe(40);
    expect(period.lines[0].overtimeHours).toBe(6);
    expect(period.lines[0].grossPayCents).toBe(122000);
    expect(period.lines[0].flags).toEqual([]);

    const csv = generatePayCsv(period);
    expect(csv).toContain('Taylor Brooks');
    expect(csv).toContain('1220.00');
  });

  it('flags missing end times and GPS hour mismatches', () => {
    const driver: Driver = {
      id: 'd2',
      name: 'Flagged Driver',
      email: 'f@tankerpilot.local',
      payRules: {
        hourlyRateCents: 2000,
        overtimeMultiplier: 1.5,
        tripBonusCents: 0,
        volumeBonusCentsPer1000Gal: 0,
        nightDiffCentsPerHour: 0,
        minShiftPayCents: 0,
        validFrom: '2026-01-01',
      },
      weeklyHourLimit: 60,
      hoursWorkedThisWeek: 10,
      drivingHoursToday: 0,
      dutyHoursToday: 0,
      licenseExpiry: '2028-01-01',
      status: 'ACTIVE',
      avg8WeekOvertimeHours: 0,
    };

    const shifts: Shift[] = [
      { id: 's_miss', driverId: 'd2', truckId: 't1', start: '2026-11-16T07:00:00.000Z', drivingHours: 5, gpsHours: 5, gallonsDelivered: 1000, tripsCount: 1 },
      { id: 's_gps', driverId: 'd2', truckId: 't1', start: '2026-11-17T07:00:00.000Z', end: '2026-11-17T17:00:00.000Z', drivingHours: 8, gpsHours: 5, gallonsDelivered: 1000, tripsCount: 1 },
    ];

    const period = calculatePayPeriod('pp_2', '2026-11-16', '2026-11-22', [driver], shifts);
    expect(period.lines[0].flags.length).toBeGreaterThanOrEqual(2);
  });
});
