export interface CoordinatePoint {
  id: string;
  lat: number;
  lng: number;
}

export interface DistanceMatrix {
  ids: string[];
  indexById: Map<string, number>;
  distancesMiles: number[][];
  durationsMinutes: number[][];
  approximate: boolean;
}

interface CachedMatrixEntry {
  matrix: DistanceMatrix;
  expiresAt: number;
}

const MATRIX_CACHE = new Map<string, CachedMatrixEntry>();
const GEOMETRY_CACHE = new Map<string, { coords: [number, number][]; expiresAt: number }>();
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const METERS_PER_MILE = 1609.344;

export function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function buildFallbackMatrix(points: CoordinatePoint[]): DistanceMatrix {
  const n = points.length;
  const ids = points.map((p) => p.id);
  const indexById = new Map(ids.map((id, idx) => [id, idx]));
  const distancesMiles: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const durationsMinutes: number[][] = Array.from({ length: n }, () => Array(n).fill(0));

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const straight = haversineMiles(points[i].lat, points[i].lng, points[j].lat, points[j].lng);
      const roadMiles = Math.round(straight * 1.3 * 100) / 100;
      const avgSpeedMph = 32;
      const mins = Math.round((roadMiles / avgSpeedMph) * 60 * 10) / 10;
      distancesMiles[i][j] = roadMiles;
      durationsMinutes[i][j] = Math.max(3, mins);
    }
  }

  return {
    ids,
    indexById,
    distancesMiles,
    durationsMinutes,
    approximate: true,
  };
}

/**
 * Fetches real road distance & duration matrix:
 * 1. OpenRouteService HGV matrix (if orsApiKey is provided)
 * 2. Free public OSRM Table API (no key required)
 * 3. Haversine 1.3x detour fallback (if offline)
 */
export async function getDistanceMatrix(
  points: CoordinatePoint[],
  orsApiKey?: string
): Promise<DistanceMatrix> {
  if (points.length === 0) {
    return buildFallbackMatrix([]);
  }

  const cacheKey = points
    .map((p) => `${p.id}:${p.lat.toFixed(4)},${p.lng.toFixed(4)}`)
    .sort()
    .join('|');

  const cached = MATRIX_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.matrix;
  }

  if (orsApiKey && points.length >= 2 && points.length <= 50) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch('https://api.openrouteservice.org/v2/matrix/driving-hgv', {
        method: 'POST',
        headers: {
          Authorization: orsApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          locations: points.map((p) => [p.lng, p.lat]),
          metrics: ['distance', 'duration'],
          units: 'mi',
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = (await res.json()) as {
          distances?: number[][];
          durations?: number[][];
        };
        if (data.distances && data.durations) {
          const ids = points.map((p) => p.id);
          const matrix: DistanceMatrix = {
            ids,
            indexById: new Map(ids.map((id, idx) => [id, idx])),
            distancesMiles: data.distances.map((row) =>
              row.map((d) => Math.round((d ?? 0) * 100) / 100)
            ),
            durationsMinutes: data.durations.map((row) =>
              row.map((s) => Math.round(((s ?? 0) / 60) * 10) / 10)
            ),
            approximate: false,
          };
          MATRIX_CACHE.set(cacheKey, { matrix, expiresAt: Date.now() + SEVEN_DAYS_MS });
          return matrix;
        }
      }
    } catch {
      // Fall through to OSRM Table API
    }
  }

  // Free public OSRM Table API for exact road distances and durations
  if (points.length >= 2 && points.length <= 60) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      const coordStr = points.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
      const url = `https://router.project-osrm.org/table/v1/driving/${coordStr}?annotations=distance,duration`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.ok) {
        const data = (await res.json()) as {
          code?: string;
          distances?: (number | null)[][];
          durations?: (number | null)[][];
        };
        if (data.code === 'Ok' && data.distances && data.durations) {
          const ids = points.map((p) => p.id);
          const matrix: DistanceMatrix = {
            ids,
            indexById: new Map(ids.map((id, idx) => [id, idx])),
            distancesMiles: data.distances.map((row) =>
              row.map((m) => Math.round((((m ?? 0) / METERS_PER_MILE)) * 100) / 100)
            ),
            durationsMinutes: data.durations.map((row) =>
              row.map((s) => Math.round(((s ?? 0) / 60) * 10) / 10)
            ),
            approximate: false,
          };
          MATRIX_CACHE.set(cacheKey, { matrix, expiresAt: Date.now() + SEVEN_DAYS_MS });
          return matrix;
        }
      }
    } catch {
      // Fall through to Haversine 1.3x fallback
    }
  }

  const fallback = buildFallbackMatrix(points);
  MATRIX_CACHE.set(cacheKey, { matrix: fallback, expiresAt: Date.now() + SEVEN_DAYS_MS });
  return fallback;
}

/**
 * Fetches full-resolution road-following polyline coordinates ([lat, lng][]) for an ordered sequence of waypoints.
 */
export async function getRouteGeometry(
  waypoints: Array<{ lat: number; lng: number }>,
  orsApiKey?: string
): Promise<[number, number][]> {
  if (waypoints.length < 2) {
    return waypoints.map((w) => [w.lat, w.lng]);
  }

  const cacheKey = waypoints.map((w) => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`).join(';');
  const cached = GEOMETRY_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.coords;
  }

  if (orsApiKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch('https://api.openrouteservice.org/v2/directions/driving-hgv/geojson', {
        method: 'POST',
        headers: {
          Authorization: orsApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          coordinates: waypoints.map((w) => [w.lng, w.lat]),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as {
          features?: Array<{ geometry?: { coordinates?: [number, number][] } }>;
        };
        const raw = data.features?.[0]?.geometry?.coordinates;
        if (raw && raw.length >= 2) {
          const coords: [number, number][] = raw.map(([lng, lat]) => [lat, lng]);
          GEOMETRY_CACHE.set(cacheKey, { coords, expiresAt: Date.now() + SEVEN_DAYS_MS });
          return coords;
        }
      }
    } catch {
      // Fall through to OSRM
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const coordStr = waypoints.map((w) => `${w.lng.toFixed(5)},${w.lat.toFixed(5)}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&continue_straight=true`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        routes?: Array<{ geometry?: { coordinates?: [number, number][] } }>;
      };
      const raw = data.routes?.[0]?.geometry?.coordinates;
      if (raw && raw.length >= 2) {
        const coords: [number, number][] = raw.map(([lng, lat]) => [lat, lng]);
        GEOMETRY_CACHE.set(cacheKey, { coords, expiresAt: Date.now() + SEVEN_DAYS_MS });
        return coords;
      }
    }
  } catch {
    // Offline fallback
  }

  return waypoints.map((w) => [w.lat, w.lng]);
}
