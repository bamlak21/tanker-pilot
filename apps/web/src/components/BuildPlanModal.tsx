import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Play, Truck as TruckIcon, X } from 'lucide-react';
import { formatLabel, type Order, type Site, type Truck } from '@tankerpilot/shared';

interface BuildPlanModalProps {
  open: boolean;
  readyOrders: Order[];
  sites: Site[];
  trucks: Truck[];
  isPending: boolean;
  isConsolidating?: boolean;
  onClose: () => void;
  onConfirm: (orderIds: string[]) => void;
  onConsolidate?: (orderIds: string[]) => void;
}

export function BuildPlanModal({
  open,
  readyOrders,
  sites,
  trucks,
  isPending,
  isConsolidating,
  onClose,
  onConfirm,
  onConsolidate,
}: BuildPlanModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const availableFleetCapacityGal = useMemo(
    () =>
      trucks
        .filter((t) => t.status === 'AVAILABLE')
        .reduce(
          (sum, t) => sum + t.compartments.reduce((cSum, c) => cSum + c.capacityGal, 0),
          0
        ),
    [trucks]
  );

  useEffect(() => {
    if (!open) return;
    // Pre-select orders that fit within available fleet capacity when possible
    const fitting = readyOrders.filter(
      (o) => availableFleetCapacityGal === 0 || o.quantityGal <= availableFleetCapacityGal
    );
    setSelectedIds((fitting.length > 0 ? fitting : readyOrders).map((o) => o.id));
  }, [open, readyOrders, availableFleetCapacityGal]);

  const selectedOrders = readyOrders.filter((o) => selectedIds.includes(o.id));
  const selectedGallons = selectedOrders.reduce((sum, o) => sum + o.quantityGal, 0);
  const allSelected = readyOrders.length > 0 && selectedIds.length === readyOrders.length;
  const exceedsFleet = availableFleetCapacityGal > 0 && selectedGallons > availableFleetCapacityGal;

  const duplicateSiteGroups = useMemo(() => {
    const groups = new Map<string, Order[]>();
    for (const o of selectedOrders) {
      const key = `${o.siteId}::${o.product}`;
      const list = groups.get(key) ?? [];
      list.push(o);
      groups.set(key, list);
    }
    return Array.from(groups.values()).filter((list) => list.length >= 2);
  }, [selectedOrders]);

  if (!open) return null;

  const toggleOrder = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white border border-[#e2e4dc] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#e2e4dc] flex items-center justify-between bg-[#fafaf7]">
          <div>
            <h2 className="text-sm font-semibold text-[#151515]">Select Orders to Route</h2>
            <p className="text-xs text-[#6b6e65]">
              Choose which Ready orders to include in this route plan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#efefe8] text-[#5c5f58] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-[#eef0e9] bg-[#f8f9f5] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 font-medium text-[#151515] cursor-pointer">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={(e) =>
                  setSelectedIds(e.target.checked ? readyOrders.map((o) => o.id) : [])
                }
                className="rounded border-[#dcdfd6] accent-[#f54e00] cursor-pointer"
              />
              Select All ({readyOrders.length})
            </label>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-[11px] text-[#6b6e65] hover:text-[#151515] underline cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-[#5c5f58]">
            <span>
              Selected: <strong className="text-[#151515]">{selectedGallons.toLocaleString()} gal</strong>
            </span>
            <span className="flex items-center gap-1">
              <TruckIcon className="w-3.5 h-3.5 text-[#6b6e65]" />
              Available Fleet:{' '}
              <strong className="text-[#151515]">
                {availableFleetCapacityGal.toLocaleString()} gal
              </strong>
            </span>
          </div>
        </div>

        {exceedsFleet && (
          <div className="mx-5 mt-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
            <span>
              Selected volume ({selectedGallons.toLocaleString()} gal) exceeds current available
              fleet capacity ({availableFleetCapacityGal.toLocaleString()} gal). Some volume may
              remain unassigned.
            </span>
          </div>
        )}

        {duplicateSiteGroups.length > 0 && (
          <div className="mx-5 mt-3 rounded-xl bg-amber-50 border border-amber-300 px-3 py-2.5 text-xs text-amber-950 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <div className="font-semibold">
                  Efficiency Flag: Same-site duplicate orders selected
                </div>
                <p className="text-[11px] text-amber-900 mt-0.5">
                  Routing separate orders to the same site adds duplicate service time &amp; dispatch cost. Combine them into a single stop before building:
                </p>
              </div>
            </div>
            <div className="space-y-1.5 pl-6">
              {duplicateSiteGroups.map((group) => {
                const siteName = sites.find((s) => s.id === group[0].siteId)?.name ?? group[0].siteId;
                const totalGal = group.reduce((s, o) => s + o.quantityGal, 0);
                return (
                  <div
                    key={`${group[0].siteId}_${group[0].product}`}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white/80 border border-amber-200 rounded-lg px-2.5 py-1.5"
                  >
                    <span className="text-[11px]">
                      <strong>{siteName}</strong> · {group.length} {formatLabel(group[0].product)} orders ({totalGal.toLocaleString()} gal total)
                    </span>
                    {onConsolidate && (
                      <button
                        type="button"
                        disabled={isConsolidating}
                        onClick={() => onConsolidate(group.map((o) => o.id))}
                        className="px-2.5 py-1 rounded-lg bg-[#f54e00] hover:bg-[#d94400] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {isConsolidating ? 'Combining...' : 'Combine into 1 Order'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="p-5 space-y-2 overflow-y-auto flex-1">
          {readyOrders.map((order) => {
            const site = sites.find((s) => s.id === order.siteId);
            const checked = selectedIds.includes(order.id);
            const oversized =
              availableFleetCapacityGal > 0 && order.quantityGal > availableFleetCapacityGal;

            return (
              <label
                key={order.id}
                className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-xs cursor-pointer transition-colors ${
                  checked
                    ? 'border-[#f54e00]/50 bg-[#fff8f4]'
                    : 'border-[#e2e4dc] bg-white hover:bg-[#fafaf7]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleOrder(order.id)}
                    className="rounded border-[#dcdfd6] accent-[#f54e00] cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-[#151515] truncate">
                      {site?.name ?? order.siteId}
                    </div>
                    <div className="text-[11px] text-[#6b6e65]">
                      {formatLabel(order.product)} · Due{' '}
                      {order.deadline.slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {oversized && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-medium">
                      Exceeds fleet
                    </span>
                  )}
                  <span className="font-mono font-semibold text-[#151515] tabular-nums">
                    {order.quantityGal.toLocaleString()} gal
                  </span>
                </div>
              </label>
            );
          })}
        </div>

        <div className="px-5 py-3.5 border-t border-[#e2e4dc] bg-[#fafaf7] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border border-[#dcdfd6] bg-white text-xs font-medium text-[#151515] hover:bg-[#f3f4ef] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isPending || selectedIds.length === 0}
            onClick={() => onConfirm(selectedIds)}
            className="rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {isPending
              ? 'Planning...'
              : `Generate Routes (${selectedIds.length} ${selectedIds.length === 1 ? 'Order' : 'Orders'})`}
          </button>
        </div>
      </div>
    </div>
  );
}
