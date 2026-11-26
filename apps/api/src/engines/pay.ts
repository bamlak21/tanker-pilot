import type { Driver, PayLine, PayPeriod, Shift } from '@tankerpilot/shared';

const LEGAL_MAX_SHIFT_HOURS = 14;

export function calculatePayPeriod(
  periodId: string,
  start: string,
  end: string,
  drivers: Driver[],
  shifts: Shift[]
): PayPeriod {
  const startMs = new Date(`${start}T00:00:00.000Z`).getTime();
  const endMs = new Date(`${end}T23:59:59.999Z`).getTime();

  const periodShifts = shifts.filter((s) => {
    const sStart = new Date(s.start).getTime();
    return sStart >= startMs && sStart <= endMs;
  });

  const lines: PayLine[] = drivers.map((driver) => {
    const driverShifts = periodShifts
      .filter((s) => s.driverId === driver.id)
      .sort((a, b) => a.start.localeCompare(b.start));

    const flags: string[] = [];
    let totalHours = 0;
    let totalTrips = 0;
    let totalGallons = 0;
    let nightDiffCents = 0;

    // Duplicate & overlap checks
    const seenStart = new Set<string>();
    for (let i = 0; i < driverShifts.length; i++) {
      const sh = driverShifts[i];

      if (seenStart.has(sh.start)) {
        flags.push(`Duplicate shift at ${sh.start.slice(0, 16)}`);
      }
      seenStart.add(sh.start);

      if (!sh.end) {
        flags.push(`Missing end time on shift ${sh.id}`);
        continue;
      }

      const shStartMs = new Date(sh.start).getTime();
      const shEndMs = new Date(sh.end).getTime();
      const hours = Math.max(0, (shEndMs - shStartMs) / 3600_000);

      if (hours > LEGAL_MAX_SHIFT_HOURS) {
        flags.push(`Shift ${sh.id} exceeds ${LEGAL_MAX_SHIFT_HOURS}h legal limit (${hours.toFixed(1)}h)`);
      }

      if (i > 0 && driverShifts[i - 1].end) {
        const prevEndMs = new Date(driverShifts[i - 1].end!).getTime();
        if (shStartMs < prevEndMs) {
          flags.push(`Overlapping shifts on ${sh.start.slice(0, 10)}`);
        }
      }

      if (sh.gpsHours > 0) {
        const diffRatio = Math.abs(hours - sh.gpsHours) / sh.gpsHours;
        if (diffRatio > 0.15) {
          flags.push(
            `Logged hours (${hours.toFixed(1)}h) differ from GPS (${sh.gpsHours.toFixed(1)}h) by >15%`
          );
        }
      }

      totalHours += hours;
      totalTrips += sh.tripsCount;
      totalGallons += sh.gallonsDelivered;
      if (sh.isNightShift) {
        nightDiffCents += Math.round(hours * driver.payRules.nightDiffCentsPerHour);
      }
    }

    const regularHours = Math.round(Math.min(40, totalHours) * 100) / 100;
    const overtimeHours = Math.round(Math.max(0, totalHours - 40) * 100) / 100;

    if (
      driver.avg8WeekOvertimeHours > 0 &&
      overtimeHours > driver.avg8WeekOvertimeHours * 1.5 + 4
    ) {
      flags.push(
        `Overtime (${overtimeHours}h) far above 8-week average (${driver.avg8WeekOvertimeHours}h)`
      );
    }

    const regularPayCents = Math.round(regularHours * driver.payRules.hourlyRateCents);
    const overtimePayCents = Math.round(
      overtimeHours * driver.payRules.hourlyRateCents * driver.payRules.overtimeMultiplier
    );
    const tripBonusCents = totalTrips * driver.payRules.tripBonusCents;
    const volumeBonusCents = Math.round(
      (totalGallons / 1000) * driver.payRules.volumeBonusCentsPer1000Gal
    );

    const grossPayCents =
      regularPayCents + overtimePayCents + tripBonusCents + volumeBonusCents + nightDiffCents;

    return {
      driverId: driver.id,
      driverName: driver.name,
      regularHours,
      overtimeHours,
      trips: totalTrips,
      gallons: Math.round(totalGallons),
      regularPayCents,
      overtimePayCents,
      tripBonusCents,
      volumeBonusCents,
      nightDiffCents,
      grossPayCents,
      flags,
    };
  });

  const totalGrossCents = lines.reduce((s, l) => s + l.grossPayCents, 0);

  return {
    id: periodId,
    start,
    end,
    state: 'DRAFT',
    lines,
    totalGrossCents,
    createdAt: new Date().toISOString(),
  };
}

export function generatePayCsv(period: PayPeriod): string {
  const header =
    'driver_id,name,period,regular_hours,overtime_hours,trips,volume_gal,gross_pay_usd,flags';
  const periodLabel = `${period.start}_to_${period.end}`;
  const rows = period.lines.map((line) => {
    const grossUsd = (line.grossPayCents / 100).toFixed(2);
    const safeName = `"${line.driverName.replace(/"/g, '""')}"`;
    const safeFlags = `"${line.flags.join('; ').replace(/"/g, '""')}"`;
    return `${line.driverId},${safeName},${periodLabel},${line.regularHours},${line.overtimeHours},${line.trips},${line.gallons},${grossUsd},${safeFlags}`;
  });
  return [header, ...rows].join('\n');
}
