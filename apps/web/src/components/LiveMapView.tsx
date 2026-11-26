import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import L from 'leaflet';
import { MapContainer, TileLayer, Marker, Polyline, Popup, useMap } from 'react-leaflet';
import { formatLabel, formatMoneyCents, type PlannedRoute } from '@tankerpilot/shared';
import { api, type DashboardSnapshot } from '../api/client';
import { TruckAssignmentModal } from './TruckAssignmentModal';

const ROUTE_COLORS = ['#f54e00', '#2563eb', '#059669', '#7c3aed', '#db2777', '#0891b2'];

function makeDivIcon(html: string, size: [number, number] = [28, 28]) {
  return L.divIcon({
    html,
    className: '',
    iconSize: size,
    iconAnchor: [size[0] / 2, size[1] / 2],
  });
}

function FitBoundsController({ route }: { route: PlannedRoute | null }) {
  const map = useMap();
  useEffect(() => {
    if (!route || route.geometry.length < 2) return;
    const bounds = L.latLngBounds(route.geometry.map(([lat, lng]) => [lat, lng]));
    map.fitBounds(bounds, { padding: [45, 45], maxZoom: 13 });
  }, [map, route]);
  return null;
}

export function LiveMapView({ data }: { data: DashboardSnapshot }) {
  const qc = useQueryClient();
  const latestPlan = data.plans[0];
  const ordersById = new Map(data.orders.map((o) => [o.id, o]));
  const activePlans = data.plans.filter(
    (p, idx) => p.state === 'DISPATCHED' || (idx === 0 && (p.state === 'DRAFT' || p.state === 'PENDING_APPROVAL'))
  );
  const visibleRouteEntries = activePlans.flatMap((plan) =>
    plan.routes
      .filter((route) => {
        if (plan.state !== 'DISPATCHED') return true;
        return route.stops.some((s) => {
          const st = ordersById.get(s.orderId)?.state;
          return st !== 'DELIVERED' && st !== 'CANCELLED';
        });
      })
      .map((route) => ({ plan, route }))
  );
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [showSites, setShowSites] = useState(true);
  const [showTrucks, setShowTrucks] = useState(true);
  const [showRoutes, setShowRoutes] = useState(true);
  const [assignModalOpen, setAssignModalOpen] = useState(false);

  const reassignMut = useMutation({
    mutationFn: ({ planId, version, routeId, newTruckId }: { planId: string; version: number; routeId: string; newTruckId: string }) =>
      api.patchPlan(planId, { version, reassignTruck: { routeId, newTruckId } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dashboard'] }),
  });

  const tanksBySite = new Map(data.tanks.map((t) => [t.siteId, t]));
  const selectedEntry = visibleRouteEntries.find((e) => e.route.id === selectedRouteId) ?? null;
  const selectedRoute = selectedEntry?.route ?? null;
  const selectedPlan = selectedEntry?.plan ?? latestPlan ?? null;

  const depotIcon = makeDivIcon(
    `<div style="background:#f54e00;color:#fff;border:2px solid #fff;border-radius:8px;width:32px;height:32px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11px;box-shadow:0 3px 10px rgba(21,21,21,0.3)">DEP</div>`,
    [32, 32]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-8 space-y-3">
        <div className="exode-card rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-5">
            <label className="flex items-center gap-2 cursor-pointer text-[#151515] font-medium">
              <input type="checkbox" className="accent-[#f54e00]" checked={showRoutes} onChange={(e) => setShowRoutes(e.target.checked)} />
              Road Routes
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[#151515] font-medium">
              <input type="checkbox" className="accent-[#f54e00]" checked={showSites} onChange={(e) => setShowSites(e.target.checked)} />
              Customer Tanks
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[#151515] font-medium">
              <input type="checkbox" className="accent-[#f54e00]" checked={showTrucks} onChange={(e) => setShowTrucks(e.target.checked)} />
              Truck GPS
            </label>
          </div>
          {selectedRoute && (
            <button
              onClick={() => setSelectedRouteId(null)}
              className="text-[#f54e00] hover:underline font-medium cursor-pointer"
            >
              Reset View (All Routes)
            </button>
          )}
        </div>

        <div className="exode-card rounded-xl overflow-hidden h-[540px]">
          <MapContainer
            center={[data.depot.lat, data.depot.lng]}
            zoom={11}
            style={{ height: '100%', width: '100%' }}
          >
            <TileLayer
              attribution="&copy; OpenStreetMap contributors"
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FitBoundsController route={selectedRoute} />

            <Marker position={[data.depot.lat, data.depot.lng]} icon={depotIcon}>
              <Popup>
                <div className="font-semibold text-[#151515]">{data.depot.name}</div>
                <div className="text-[#5c5f58] text-xs">{data.depot.address}</div>
              </Popup>
            </Marker>

            {showSites &&
              data.sites.map((site) => {
                const tank = tanksBySite.get(site.id);
                const pct = tank ? Math.round((tank.lastLevelGal / tank.capacityGal) * 100) : 50;
                const bg = pct < 15 ? '#dc2626' : pct < 30 ? '#d97706' : '#059669';
                const icon = makeDivIcon(
                  `<div style="background:${bg};color:#ffffff;border:2px solid #ffffff;border-radius:999px;width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:9px;box-shadow:0 2px 6px rgba(0,0,0,0.3)">${pct}%</div>`,
                  [24, 24]
                );
                return (
                  <Marker key={site.id} position={[site.lat, site.lng]} icon={icon}>
                    <Popup>
                      <div className="font-semibold text-[#151515]">{site.name}</div>
                      <div className="text-xs text-[#4b4e47]">
                        {tank
                          ? `${formatLabel(tank.product)} · ${tank.lastLevelGal}/${tank.capacityGal} gal (${pct}%)`
                          : site.address}
                      </div>
                      <div className="text-[11px] text-[#6b6e65]">
                        Window: {site.accessWindowStart}–{site.accessWindowEnd}
                      </div>
                    </Popup>
                  </Marker>
                );
              })}

            {showTrucks &&
              (() => {
                const coordCounts = new Map<string, number>();
                return data.trucks.map((truck) => {
                  // If truck is IN_ROUTE and still sitting at depot coords, try placing it along its active route
                  let lat = truck.lat;
                  let lng = truck.lng;
                  if (
                    truck.status === 'IN_ROUTE' &&
                    Math.abs(lat - data.depot.lat) < 0.001 &&
                    Math.abs(lng - data.depot.lng) < 0.001
                  ) {
                    const activeRoute = visibleRouteEntries.find((e) => e.route.truckId === truck.id)?.route;
                    if (activeRoute && activeRoute.geometry.length >= 2) {
                      const pt = activeRoute.geometry[Math.floor(activeRoute.geometry.length * 0.35)] ?? activeRoute.geometry[0];
                      lat = pt[0];
                      lng = pt[1];
                    } else if (activeRoute?.stops[0]) {
                      lat = (data.depot.lat + activeRoute.stops[0].lat) / 2;
                      lng = (data.depot.lng + activeRoute.stops[0].lng) / 2;
                    }
                  }

                  // Unstack any trucks sharing identical coordinates (including depot)
                  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
                  const dupIdx = coordCounts.get(key) ?? 0;
                  coordCounts.set(key, dupIdx + 1);
                  const isAtDepot =
                    Math.abs(lat - data.depot.lat) < 0.001 && Math.abs(lng - data.depot.lng) < 0.001;
                  if (dupIdx > 0 || isAtDepot) {
                    const angle = (dupIdx + (isAtDepot ? 1 : 0)) * (Math.PI / 3);
                    const radius = 0.006 + Math.floor(dupIdx / 6) * 0.004;
                    lat += Math.sin(angle) * radius;
                    lng += Math.cos(angle) * radius;
                  }

                  const bg =
                    truck.status === 'IN_REPAIR'
                      ? '#dc2626'
                      : truck.status === 'IN_ROUTE'
                      ? '#2563eb'
                      : '#151515';
                  const icon = makeDivIcon(
                    `<div style="background:${bg};color:#ffffff;border:1.5px solid #ffffff;border-radius:6px;padding:1px 6px;font-weight:600;font-size:10px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35)">🚛 ${truck.plate.replace('CO-', '')}</div>`,
                    [56, 20]
                  );
                  return (
                    <Marker key={truck.id} position={[lat, lng]} icon={icon} zIndexOffset={truck.status === 'IN_ROUTE' ? 500 : 100}>
                      <Popup>
                        <div className="font-semibold text-[#151515]">{truck.name}</div>
                        <div className="text-xs text-[#4b4e47]">
                          Status: {truck.status === 'IN_ROUTE' ? 'On Delivery' : formatLabel(truck.status)}
                        </div>
                        <div className="text-xs text-[#6b6e65]">Odometer: {truck.odometer.toLocaleString()} mi</div>
                      </Popup>
                    </Marker>
                  );
                });
              })()}

            {showRoutes &&
              visibleRouteEntries.map(({ route }, idx) => {
                const color = ROUTE_COLORS[idx % ROUTE_COLORS.length];
                const isSelected = !selectedRouteId || selectedRouteId === route.id;
                return (
                  <div key={route.id}>
                    <Polyline
                      positions={route.geometry}
                      pathOptions={{
                        color,
                        weight: selectedRouteId === route.id ? 6 : 4,
                        opacity: isSelected ? 0.9 : 0.22,
                      }}
                      eventHandlers={{
                        click: () => setSelectedRouteId(route.id),
                      }}
                    />
                    {isSelected &&
                      route.stops.map((stop) => {
                        const stopIcon = makeDivIcon(
                          `<div style="background:${color};color:#ffffff;border:2px solid #ffffff;border-radius:999px;width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11px;box-shadow:0 2px 6px rgba(0,0,0,0.35)">${stop.sequence}</div>`,
                          [24, 24]
                        );
                        return (
                          <Marker
                            key={`${route.id}_${stop.orderId}_${stop.sequence}`}
                            position={[stop.lat, stop.lng]}
                            icon={stopIcon}
                          >
                            <Popup>
                              <div className="font-semibold text-[#151515]">
                                Stop #{stop.sequence}: {stop.siteName}
                              </div>
                              <div className="text-xs text-[#4b4e47]">
                                {route.truckName} ({route.driverName})
                              </div>
                              <div className="text-xs text-[#4b4e47]">
                                {stop.quantityGal} gal {formatLabel(stop.product)} · ETA {stop.eta.slice(11, 16)} UTC
                              </div>
                              <div className="text-[11px] text-[#6b6e65]">
                                Leg: {stop.distanceFromPrevMiles} mi ({stop.driveMinutesFromPrev} min)
                              </div>
                            </Popup>
                          </Marker>
                        );
                      })}
                  </div>
                );
              })}
          </MapContainer>
        </div>

        {/* Compact Map Legend */}
        <div className="exode-card rounded-xl px-4 py-2 flex flex-wrap items-center gap-4 text-[11px] text-[#5c5f58]">
          <span className="flex items-center gap-1.5"><span className="px-1.5 py-0.5 rounded bg-[#f54e00] text-white font-bold text-[9px]">DEP</span> Depot</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-600" /> Tank OK (&ge;30%)</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-600" /> Low (&lt;30%)</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-rose-600" /> Critical (&lt;15%)</span>
          <span className="flex items-center gap-1.5"><span className="px-1.5 py-0.5 rounded bg-[#151515] text-white text-[9px]">🚛</span> Truck GPS</span>
          <span className="flex items-center gap-1.5"><span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[9px] font-bold flex items-center justify-center">1</span> Stop Order</span>
        </div>
      </div>

      <div className="lg:col-span-4 space-y-4">
        <div className="exode-card rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-[#151515]">Route Inspector</h3>
            {latestPlan && (
              <span className="px-2 py-0.5 rounded-md bg-orange-50 border border-orange-200 text-[#d94400] text-[11px] font-medium">
                {formatLabel(latestPlan.state)}
              </span>
            )}
          </div>
          {latestPlan && visibleRouteEntries.length > 0 ? (
            <div className="space-y-3 text-xs">
              <div className="flex justify-between font-mono text-[#5c5f58] tabular-nums">
                <span>{latestPlan.totalDistanceMiles} mi (baseline {latestPlan.baselineDistanceMiles} mi)</span>
                <span className="text-[#151515] font-semibold">{formatMoneyCents(latestPlan.totalCostCents)}</span>
              </div>
              <p className="text-[#4b4e47] bg-[#f8f9f5] border border-[#e2e4dc] p-3 rounded-lg leading-relaxed">
                {latestPlan.explanation}
              </p>
              {latestPlan.unassignedOrders.length > 0 && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-[11px] text-rose-800">
                  <strong>{latestPlan.unassignedOrders.length} unassigned</strong> — check Orders &amp; Approvals.
                </div>
              )}
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {visibleRouteEntries.map(({ route: r }, i) => {
                  const active = selectedRouteId === r.id;
                  return (
                    <button
                      key={r.id}
                      onClick={() => setSelectedRouteId(active ? null : r.id)}
                      className={`w-full text-left flex items-center justify-between px-3 py-2.5 rounded-lg border transition-all cursor-pointer ${
                        active
                          ? 'bg-[#fff3ec] border-[#f54e00]/50'
                          : 'bg-[#fafaf7] border-[#e2e4dc] hover:bg-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ background: ROUTE_COLORS[i % ROUTE_COLORS.length] }}
                        />
                        <span className="text-[#151515] font-medium">{r.truckName}</span>
                      </span>
                      <span className="text-[#6b6e65] font-mono tabular-nums">
                        {r.stops.length} stops · {r.distanceMiles} mi
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedRoute && (
                <div className="rounded-lg border border-orange-200 bg-[#fff8f3] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-[#d94400]">
                      {selectedRoute.truckName} · {selectedRoute.driverName}
                    </div>
                  </div>
                  {selectedPlan && (selectedPlan.state === 'DRAFT' || selectedPlan.state === 'PENDING_APPROVAL') && (
                    <button
                      type="button"
                      onClick={() => setAssignModalOpen(true)}
                      className="w-full rounded-lg border border-[#dcdfd6] bg-white hover:bg-[#fff3ec] hover:border-[#f54e00]/40 px-3 py-1.5 text-[11px] font-semibold text-[#151515] cursor-pointer"
                    >
                      Choose / Change Truck
                    </button>
                  )}
                  {selectedRoute.stops.some((s, idx) =>
                    selectedRoute.stops.some(
                      (other, oIdx) => oIdx !== idx && other.siteId === s.siteId && other.product === s.product
                    )
                  ) && (
                    <div className="rounded-md bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[10px] text-amber-900">
                      <strong>Efficiency Flag:</strong> Multiple stops at the same site for the same fuel — combine duplicate orders before dispatching to save service time &amp; cost.
                    </div>
                  )}
                  {selectedRoute.stops.map((s) => (
                    <div key={s.sequence} className="text-[11px] text-[#3a3d36] border-t border-orange-100 pt-1.5 space-y-0.5">
                      <div className="flex justify-between font-mono tabular-nums">
                        <span className="font-sans font-medium">#{s.sequence} {s.siteName}</span>
                        <span>{s.quantityGal}g · {s.eta.slice(11, 16)}</span>
                      </div>
                      <div className="text-[10px] text-[#6b6e65] font-mono">
                        Compartments: {s.allocations.map((a) => `${a.compartmentId}: ${a.gallons}g ${formatLabel(a.product)}`).join(' | ')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#6b6e65]">
              No route plan built yet. Dispatchers can build a plan from Orders &amp; Approvals.
            </p>
          )}
        </div>

        <div className="exode-card rounded-xl p-5">
          <h3 className="text-sm font-semibold text-[#151515] mb-3">
            Fleet Readiness ({data.trucks.length} Trucks)
          </h3>
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {data.trucks.map((t) => {
              const totalCap = t.compartments.reduce((s, c) => s + c.capacityGal, 0);
              return (
                <div key={t.id} className="flex items-center justify-between rounded-lg bg-[#fafaf7] border border-[#e2e4dc] px-3 py-2 text-xs">
                  <div>
                    <div className="font-medium text-[#151515]">{t.name}</div>
                    <div className="text-[10px] font-mono text-[#6b6e65]">
                      Plate: {t.plate} · {totalCap.toLocaleString()} gal
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                      t.status === 'AVAILABLE'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : t.status === 'IN_ROUTE'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : t.status === 'IN_REPAIR'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {t.status === 'IN_ROUTE' ? 'On Delivery' : formatLabel(t.status)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {assignModalOpen && selectedPlan && selectedRoute && (
        <TruckAssignmentModal
          route={selectedRoute}
          trucks={data.trucks}
          sites={data.sites}
          dispatchedRoutes={data.plans
            .filter((p) => p.state === 'DISPATCHED' && p.date === selectedPlan.date)
            .flatMap((p) => p.routes)}
          isPending={reassignMut.isPending}
          onClose={() => setAssignModalOpen(false)}
          onSelect={(newTruckId) => {
            reassignMut.mutate({
              planId: selectedPlan.id,
              version: selectedPlan.version,
              routeId: selectedRoute.id,
              newTruckId,
            });
          }}
        />
      )}
    </div>
  );
}
