import { X, CheckCircle2, AlertTriangle, Truck as TruckIcon } from 'lucide-react';
import { formatLabel, formatMoneyCents, type PlannedRoute, type Site, type Truck } from '@tankerpilot/shared';

interface TruckAssignmentModalProps {
  route: PlannedRoute;
  trucks: Truck[];
  sites: Site[];
  dispatchedRoutes?: PlannedRoute[];
  isPending: boolean;
  onSelect: (truckId: string) => void;
  onClose: () => void;
}

function getRouteWindowMs(route: PlannedRoute): { startMs: number; endMs: number } | null {
  if (route.stops.length === 0) return null;
  const first = route.stops[0];
  const last = route.stops[route.stops.length - 1];
  const startMs = new Date(first.eta).getTime() - first.driveMinutesFromPrev * 60_000;
  const endMs = new Date(last.departureTime).getTime() + 15 * 60_000;
  return { startMs, endMs };
}

function canCombineCompartments(
  truck: Truck,
  stopsA: PlannedRoute['stops'],
  stopsB: PlannedRoute['stops']
): boolean {
  const comps = truck.compartments.map((c) => ({
    product: null as string | null,
    free: c.capacityGal,
  }));
  for (const s of [...stopsA, ...stopsB]) {
    if (!truck.allowedProducts.includes(s.product)) return false;
    let rem = s.quantityGal;
    for (const c of comps) {
      if (rem <= 0.01) break;
      if (c.product === s.product && c.free > 0.01) {
        const take = Math.min(rem, c.free);
        c.free -= take;
        rem -= take;
      }
    }
    for (const c of comps.filter((x) => x.product === null).sort((a, b) => a.free - b.free)) {
      if (rem <= 0.01) break;
      const take = Math.min(rem, c.free);
      c.product = s.product;
      c.free -= take;
      rem -= take;
    }
    if (rem > 0.1) return false;
  }
  return true;
}

function getCompatibilityIssues(
  truck: Truck,
  route: PlannedRoute,
  sites: Site[],
  dispatchedRoutes: PlannedRoute[] = []
): { issues: string[]; canCombineNote: string | null; activeScheduleNote: string | null } {
  const issues: string[] = [];
  let canCombineNote: string | null = null;
  let activeScheduleNote: string | null = null;

  if (truck.status === 'IN_REPAIR' || truck.status === 'OUT_OF_SERVICE') {
    issues.push(`Truck is ${formatLabel(truck.status)}`);
  }

  const active = dispatchedRoutes.find((r) => r.truckId === truck.id);
  const totalCap = truck.compartments.reduce((s, c) => s + c.capacityGal, 0);

  if (active) {
    const actWin = getRouteWindowMs(active);
    const candWin = getRouteWindowMs(route);
    const usedGal = active.stops.reduce((s, st) => s + st.quantityGal, 0);
    const s = actWin ? new Date(actWin.startMs).toISOString().slice(11, 16) : '';
    const e = actWin ? new Date(actWin.endMs).toISOString().slice(11, 16) : '';
    activeScheduleNote = `Scheduled ${s}–${e} UTC (${active.stops.map((st) => st.siteName).join(' → ')}) · ${usedGal.toLocaleString()}/${totalCap.toLocaleString()} gal used`;

    const overlaps =
      candWin && actWin && candWin.startMs < actWin.endMs && actWin.startMs < candWin.endMs;
    if (overlaps) {
      if (canCombineCompartments(truck, active.stops, route.stops)) {
        const freeGal = totalCap - usedGal;
        canCombineNote = `Overlaps active trip, but can combine on same route (${freeGal.toLocaleString()} gal compartment space free)`;
      } else {
        issues.push(
          `Busy ${s}–${e} UTC and remaining compartment space (${(totalCap - usedGal).toLocaleString()} gal) cannot hold both orders`
        );
      }
    }
  } else if (truck.status === 'IN_ROUTE') {
    issues.push('Currently On Delivery');
  }

  const neededGal = route.stops.reduce((s, st) => s + st.quantityGal, 0);
  if (neededGal > totalCap) {
    issues.push(`Needs ${neededGal.toLocaleString()} gal, capacity is ${totalCap.toLocaleString()} gal`);
  }

  for (const stop of route.stops) {
    if (!truck.allowedProducts.includes(stop.product)) {
      issues.push(`Not certified for ${formatLabel(stop.product)} (${stop.siteName})`);
    }
    const site = sites.find((s) => s.id === stop.siteId);
    if (site && truck.maxLengthFt > site.maxTruckLengthFt) {
      issues.push(`Length ${truck.maxLengthFt}ft exceeds ${site.name} max (${site.maxTruckLengthFt}ft)`);
    }
  }
  return {
    issues: Array.from(new Set(issues)),
    canCombineNote,
    activeScheduleNote,
  };
}

export function TruckAssignmentModal({
  route,
  trucks,
  sites,
  dispatchedRoutes = [],
  isPending,
  onSelect,
  onClose,
}: TruckAssignmentModalProps) {
  const neededGal = route.stops.reduce((s, st) => s + st.quantityGal, 0);
  const productsNeeded = Array.from(new Set(route.stops.map((s) => formatLabel(s.product)))).join(', ');

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl bg-[#fafaf7] border border-[#e2e4dc] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-white border-b border-[#e2e4dc] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#151515] flex items-center gap-2">
              <TruckIcon className="w-4 h-4 text-[#f54e00]" />
              Assign Truck to Route ({route.driverName})
            </h2>
            <p className="text-xs text-[#6b6e65] mt-0.5 font-mono">
              {route.stops.length} stop(s) · {neededGal.toLocaleString()} gal ({productsNeeded}) · {route.distanceMiles} mi
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#efefe8] text-[#5c5f58] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3 flex-1">
          {trucks.map((truck) => {
            const totalCap = truck.compartments.reduce((s, c) => s + c.capacityGal, 0);
            const { issues, canCombineNote, activeScheduleNote } = getCompatibilityIssues(
              truck,
              route,
              sites,
              dispatchedRoutes
            );
            const compatible = issues.length === 0;
            const isCurrent = truck.id === route.truckId;

            return (
              <div
                key={truck.id}
                className={`rounded-xl p-4 transition-all ${
                  isCurrent
                    ? 'border-2 border-[#f54e00] bg-[#fff3ec] ring-2 ring-[#f54e00]/20 shadow-sm'
                    : compatible
                    ? 'border border-[#e2e4dc] bg-white hover:border-[#c9ccc0]'
                    : 'border border-rose-200 bg-rose-50/30 opacity-85'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-[#151515]">{truck.name}</span>
                      <span className="px-2 py-0.5 rounded bg-[#f3f4ef] border border-[#dcdfd6] font-mono text-[11px] text-[#151515]">
                        {truck.plate}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#fafaf7] border border-[#e2e4dc] text-[10px] font-medium text-[#5c5f58] capitalize">
                        {truck.ownership}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                          truck.status === 'AVAILABLE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : truck.status === 'IN_ROUTE'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {truck.status === 'IN_ROUTE' ? 'On Delivery' : formatLabel(truck.status)}
                      </span>
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-full bg-orange-50 border border-orange-200 text-[#d94400] text-[10px] font-semibold">
                          Currently Assigned
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-1 text-xs text-[#4b4e47] pt-1">
                      <div>
                        <span className="text-[#6b6e65]">Total Cap:</span>{' '}
                        <strong className="font-mono text-[#151515]">{totalCap.toLocaleString()} gal</strong>
                      </div>
                      <div>
                        <span className="text-[#6b6e65]">Compartments:</span>{' '}
                        <span className="font-mono">{truck.compartments.map((c) => `${c.id}:${c.capacityGal}g`).join(' + ')}</span>
                      </div>
                      <div>
                        <span className="text-[#6b6e65]">Products:</span>{' '}
                        <span>{truck.allowedProducts.map(formatLabel).join(', ')}</span>
                      </div>
                      <div>
                        <span className="text-[#6b6e65]">Length:</span>{' '}
                        <span className="font-mono">{truck.maxLengthFt} ft</span>
                      </div>
                      <div>
                        <span className="text-[#6b6e65]">Fixed/Day:</span>{' '}
                        <span className="font-mono">{formatMoneyCents(truck.fixedDailyCostCents)}</span>
                      </div>
                      <div>
                        <span className="text-[#6b6e65]">Cost/Mi:</span>{' '}
                        <span className="font-mono">{formatMoneyCents(truck.costPerMileCents)}</span>
                      </div>
                      <div>
                        <span className="text-[#6b6e65]">Odometer:</span>{' '}
                        <span className="font-mono">{truck.odometer.toLocaleString()} mi</span>
                      </div>
                    </div>

                    {activeScheduleNote && (
                      <div className="text-[11px] font-mono text-blue-700 bg-blue-50 border border-blue-200 rounded-md px-2 py-1">
                        {activeScheduleNote}
                      </div>
                    )}

                    {canCombineNote ? (
                      <div className="flex items-center gap-1.5 text-[11px] text-blue-700 font-medium pt-0.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> {canCombineNote}
                      </div>
                    ) : compatible ? (
                      <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium pt-0.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Compatible with all stops &amp; fuel types on this route
                      </div>
                    ) : (
                      <div className="flex items-start gap-1.5 text-[11px] text-rose-700 pt-0.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{issues.join(' · ')}</span>
                      </div>
                    )}
                  </div>

                  {isCurrent ? (
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#f54e00] text-white px-3.5 py-2 text-xs font-semibold shrink-0 shadow-xs">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Selected Tanker
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isPending || !compatible}
                      onClick={() => onSelect(truck.id)}
                      className={`rounded-xl px-4 py-2 text-xs font-semibold shrink-0 cursor-pointer transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
                        compatible
                          ? 'exode-btn-primary'
                          : 'bg-white border border-rose-300 text-rose-700'
                      }`}
                    >
                      {canCombineNote ? 'Combine & Assign' : 'Assign Truck'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="px-6 py-3 bg-white border-t border-[#e2e4dc] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#151515] hover:bg-[#2a2a2a] text-white px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
