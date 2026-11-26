import { Truck, Fuel, ClipboardCheck, AlertTriangle } from 'lucide-react';
import { formatLabel, formatMoneyCents } from '@tankerpilot/shared';
import type { DashboardSnapshot } from '../api/client';

export function ViewerDashboard({ data }: { data: DashboardSnapshot }) {
  const availableTrucks = data.trucks.filter((t) => t.status === 'AVAILABLE').length;
  const criticalTanks = data.tanks.filter((t) => t.lastLevelGal / t.capacityGal < 0.15).length;
  const readyOrders = data.orders.filter((o) => o.state === 'READY').length;
  const latestPlan = data.plans[0];

  return (
    <div className="space-y-6">
      <div className="exode-card rounded-xl border-blue-200 bg-blue-50/60 px-4 py-3 text-xs text-blue-800 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-blue-600" />
        Executive Read-Only View — Live operational KPIs across fleet readiness, deliveries, and tank health.
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="exode-card exode-card-hover rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-[#6b6e65]">
            <span>Available Fleet</span>
            <Truck className="w-4 h-4 text-[#f54e00]" />
          </div>
          <div className="text-3xl font-bold text-[#151515] mt-2 font-mono tabular-nums">
            {availableTrucks} <span className="text-base font-normal text-[#8c8f85]">/ {data.trucks.length}</span>
          </div>
          <div className="text-xs text-[#6b6e65] mt-1.5">Owned, leased &amp; rented tankers</div>
        </div>

        <div className="exode-card exode-card-hover rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-[#6b6e65]">
            <span>Critical / Low Tanks</span>
            <Fuel className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-3xl font-bold text-[#151515] mt-2 font-mono tabular-nums">{criticalTanks}</div>
          <div className="text-xs text-[#6b6e65] mt-1.5">Out of {data.tanks.length} monitored tanks</div>
        </div>

        <div className="exode-card exode-card-hover rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-[#6b6e65]">
            <span>Open Ready Orders</span>
            <ClipboardCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-3xl font-bold text-[#151515] mt-2 font-mono tabular-nums">{readyOrders}</div>
          <div className="text-xs text-[#6b6e65] mt-1.5">{data.orders.length} total orders</div>
        </div>

        <div className="exode-card exode-card-hover rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-[#6b6e65]">
            <span>Open Alerts</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-3xl font-bold text-[#151515] mt-2 font-mono tabular-nums">
            {data.alerts.filter((a) => a.state === 'open').length}
          </div>
          <div className="text-xs text-[#6b6e65] mt-1.5">Sensors, tanks &amp; compliance</div>
        </div>
      </div>

      <div className="exode-card rounded-xl p-6 space-y-3">
        <h3 className="text-sm font-semibold text-[#151515]">Latest Dispatch Plan Summary</h3>
        {latestPlan ? (
          <div className="text-xs space-y-3 text-[#4b4e47]">
            <div className="flex flex-wrap gap-6 font-mono tabular-nums">
              <span>Date: <strong className="text-[#151515]">{latestPlan.date}</strong></span>
              <span>State: <strong className="text-[#d94400]">{formatLabel(latestPlan.state)}</strong></span>
              <span>Routes: <strong className="text-[#151515]">{latestPlan.routes.length}</strong></span>
              <span>Distance: <strong className="text-[#151515]">{latestPlan.totalDistanceMiles} mi</strong></span>
              <span>Est. Cost: <strong className="text-[#151515]">{formatMoneyCents(latestPlan.totalCostCents)}</strong></span>
            </div>
            <p className="text-[#4b4e47] bg-[#f8f9f5] border border-[#e2e4dc] p-3.5 rounded-lg leading-relaxed">
              {latestPlan.explanation}
            </p>
          </div>
        ) : (
          <p className="text-xs text-[#6b6e65]">No dispatch plan has been generated yet today.</p>
        )}
      </div>
    </div>
  );
}
