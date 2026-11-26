import type {
  Confidence,
  Customer,
  Site,
  Tank,
  TankForecastResult,
  TankReading,
} from '@tankerpilot/shared';
import { celsiusToFahrenheit } from '@tankerpilot/shared';

export interface DailyTemp {
  date: string;
  avgTempF: number;
}

const BASE_TEMP_F = 65;

export function computeHdd(avgTempF: number): number {
  return Math.max(0, BASE_TEMP_F - avgTempF);
}

/**
 * Fetch 7-day forecast from Open-Meteo (free, no key) with offline deterministic fallback.
 */
export async function fetchWeatherForecast(
  lat: number,
  lng: number,
  coldSnapOffsetF = 0
): Promise<{ days: DailyTemp[]; live: boolean }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=7`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as {
        daily?: {
          time?: string[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
        };
      };
      if (data.daily?.time && data.daily.temperature_2m_max && data.daily.temperature_2m_min) {
        const days: DailyTemp[] = data.daily.time.map((date, idx) => {
          const maxC = data.daily!.temperature_2m_max![idx] ?? 10;
          const minC = data.daily!.temperature_2m_min![idx] ?? 0;
          const avgF = celsiusToFahrenheit((maxC + minC) / 2) + coldSnapOffsetF;
          return { date, avgTempF: Math.round(avgF * 10) / 10 };
        });
        return { days, live: true };
      }
    }
  } catch {
    // Offline fallback below
  }

  const today = new Date();
  const days: DailyTemp[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(today.getTime() + i * 86400_000);
    const baseF = 42 - Math.sin(i * 0.7) * 5 + coldSnapOffsetF;
    days.push({
      date: d.toISOString().slice(0, 10),
      avgTempF: Math.round(baseF * 10) / 10,
    });
  }
  return { days, live: false };
}

export interface CalibratedParams {
  a: number;
  k: number;
  residualP80: number;
  confidence: Confidence;
  validDays: number;
}

/**
 * Calibrate daily usage `use = a + k * HDD` by OLS on valid non-delivery days.
 */
export function calibrateTankUsage(
  tank: Tank,
  readings: TankReading[],
  historicalTempsByDate: Map<string, number>
): CalibratedParams {
  const sorted = [...readings].sort((a, b) => a.time.localeCompare(b.time));
  const points: Array<{ hdd: number; use: number }> = [];

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const dtDays = (new Date(curr.time).getTime() - new Date(prev.time).getTime()) / 86400_000;
    if (dtDays <= 0.2 || dtDays > 3) continue;

    const delta = prev.levelGal - curr.levelGal;
    // Delivery jump > 10% of capacity excluded
    if (curr.levelGal - prev.levelGal > 0.1 * tank.capacityGal || curr.isDelivery) {
      continue;
    }
    if (delta < 0 || delta > tank.capacityGal) continue;

    const dailyUse = delta / dtDays;
    const dateKey = curr.time.slice(0, 10);
    const tempF = historicalTempsByDate.get(dateKey) ?? 45;
    points.push({ hdd: computeHdd(tempF), use: dailyUse });
  }

  if (points.length < 14) {
    return {
      a: tank.baseUseGalPerDay,
      k: tank.kFactor,
      residualP80: Math.max(15, tank.baseUseGalPerDay * 0.2),
      confidence: 'low',
      validDays: points.length,
    };
  }

  const n = points.length;
  const meanX = points.reduce((s, p) => s + p.hdd, 0) / n;
  const meanY = points.reduce((s, p) => s + p.use, 0) / n;

  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.hdd - meanX) * (p.use - meanY);
    den += (p.hdd - meanX) ** 2;
  }

  const k = den > 1e-6 ? Math.max(0, num / den) : tank.kFactor;
  const a = Math.max(1, meanY - k * meanX);

  const residuals = points
    .map((p) => p.use - (a + k * p.hdd))
    .sort((x, y) => x - y);
  const p80Idx = Math.min(residuals.length - 1, Math.floor(residuals.length * 0.8));
  const residualP80 = Math.max(0, residuals[p80Idx]);

  return {
    a: Math.round(a * 100) / 100,
    k: Math.round(k * 100) / 100,
    residualP80: Math.round(residualP80 * 100) / 100,
    confidence: points.length >= 30 ? 'high' : 'medium',
    validDays: points.length,
  };
}

export function forecastTankRunout(
  tank: Tank,
  site: Site,
  customer: Customer,
  forecastDays: DailyTemp[],
  leadTimeDays = 2,
  minDropGal = 500
): TankForecastResult {
  const nowMs = Date.now();
  const readingAgeHours = (nowMs - new Date(tank.lastReadingAt).getTime()) / 3600_000;
  const sensorStale = readingAgeHours > 24 || Boolean(tank.sensorStale);

  const extraBuffer = tank.confidence === 'low' ? 1.5 : 1;
  const riskAdd = tank.confidence !== 'high' ? tank.residualP80 : 0;

  let level = tank.lastLevelGal;
  let daysLeft = 0;
  let reachedReserve = false;

  const dailyForecast: TankForecastResult['dailyForecast'] = [];
  let totalExpectedUse = 0;

  for (let i = 0; i < 7; i++) {
    const day = forecastDays[i] ?? {
      date: new Date(nowMs + i * 86400_000).toISOString().slice(0, 10),
      avgTempF: 45,
    };
    const hdd = computeHdd(day.avgTempF);
    const expectedUse = Math.max(1, tank.baseUseGalPerDay + tank.kFactor * hdd + riskAdd);
    totalExpectedUse += expectedUse;

    if (!reachedReserve) {
      if (level - expectedUse <= tank.reserveGal) {
        const fraction = Math.max(0, (level - tank.reserveGal) / expectedUse);
        daysLeft += fraction;
        reachedReserve = true;
      } else {
        daysLeft += 1;
      }
    }

    level = Math.max(0, level - expectedUse);
    dailyForecast.push({
      date: day.date,
      tempF: day.avgTempF,
      hdd: Math.round(hdd * 10) / 10,
      expectedUseGal: Math.round(expectedUse * 10) / 10,
      projectedLevelGal: Math.round(level * 10) / 10,
    });
  }

  const avgDailyUse = totalExpectedUse / Math.max(1, dailyForecast.length);
  if (!reachedReserve && level > tank.reserveGal) {
    daysLeft += (level - tank.reserveGal) / Math.max(1, avgDailyUse);
  }

  daysLeft = Math.round(daysLeft * 10) / 10;
  const isCritical = tank.lastLevelGal / tank.capacityGal < 0.1 || daysLeft < 1;
  const thresholdDays = leadTimeDays + extraBuffer;
  const targetFillGal = Math.round(tank.capacityGal * 0.9 - tank.lastLevelGal);
  const needsOrder = (daysLeft < thresholdDays && targetFillGal >= minDropGal) || isCritical;

  const avgForecastTempF =
    Math.round(
      (dailyForecast.reduce((s, d) => s + d.tempF, 0) / Math.max(1, dailyForecast.length)) * 10
    ) / 10;

  return {
    tankId: tank.id,
    siteId: site.id,
    siteName: site.name,
    customerName: customer.name,
    product: tank.product,
    capacityGal: tank.capacityGal,
    reserveGal: tank.reserveGal,
    currentLevelGal: tank.lastLevelGal,
    baseUseGalPerDay: tank.baseUseGalPerDay,
    kFactor: tank.kFactor,
    predictedUsePerDay: Math.round(avgDailyUse * 10) / 10,
    daysLeft,
    confidence: sensorStale ? 'low' : tank.confidence,
    needsOrder,
    isCritical,
    suggestedOrderGal: Math.max(minDropGal, targetFillGal),
    sensorStale,
    avgForecastTempF,
    dailyForecast,
  };
}
