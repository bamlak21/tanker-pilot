import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CloudSnow, Thermometer, AlertCircle, X } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from 'recharts';
import { formatLabel, type TankForecastResult } from '@tankerpilot/shared';
import { api, type DashboardSnapshot } from '../api/client';

export function CustomersRefillView({ data, readOnly }: { data: DashboardSnapshot; readOnly: boolean }) {
  const qc = useQueryClient();
  const [selectedTank, setSelectedTank] = useState<TankForecastResult | null>(null);

  const { data: fcData, isLoading } = useQuery({
    queryKey: ['forecast', data.coldSnapOffsetF],
    queryFn: api.getForecast,
  });

  const selectedSite = selectedTank ? data.sites.find((s) => s.id === selectedTank.siteId) : null;
  const { data: custHistory } = useQuery({
    queryKey: ['customer-forecast', selectedSite?.customerId],
    queryFn: () => api.getCustomerForecast(selectedSite!.customerId),
    enabled: Boolean(selectedSite?.customerId),
  });

  const coldSnapMut = useMutation({
    mutationFn: api.toggleColdSnap,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['forecast'] });
    },
  });

  if (isLoading || !fcData) {
    return <div className="text-sm text-[#6b6e65] animate-pulse">Loading Open-Meteo weather &amp; tank forecasts...</div>;
  }

  const matchedTankHistory = custHistory?.forecasts.find((x) => x.tankId === selectedTank?.tankId)?.history ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl exode-card p-5">
        <div>
          <h3 className="text-sm font-semibold text-[#151515] flex items-center gap-2">
            <Thermometer className="w-4 h-4 text-[#f54e00]" />
            7-Day Weather &amp; Heating Degree Day (HDD) Forecast
          </h3>
          <p className="text-xs text-[#6b6e65] mt-0.5 font-mono">
            Source: {fcData.weather.live ? 'Open-Meteo Live API' : 'Cached Forecast'} · Cold Snap Offset: {data.coldSnapOffsetF}°F
          </p>
        </div>
        <button
          onClick={() => coldSnapMut.mutate()}
          disabled={readOnly || coldSnapMut.isPending}
          className={`rounded-xl px-4 py-2 text-xs font-semibold flex items-center gap-2 transition-all active:scale-95 cursor-pointer disabled:opacity-40 ${
            data.coldSnapOffsetF < 0
              ? 'bg-blue-50 text-blue-800 border border-blue-300'
              : 'bg-[#fafaf7] hover:bg-white border border-[#dcdfd6] text-[#151515]'
          }`}
        >
          <CloudSnow className="w-4 h-4 text-blue-600" />
          {data.coldSnapOffsetF < 0 ? 'Disable Cold Snap (-24°F)' : 'Simulate Cold Snap (-24°F)'}
        </button>
      </div>

      <div className="rounded-xl exode-card p-5 h-56">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={fcData.weather.days}>
            <XAxis dataKey="date" stroke="#6b6e65" fontSize={11} />
            <YAxis stroke="#6b6e65" fontSize={11} unit="°F" />
            <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e4dc', fontSize: 12, color: '#151515' }} />
            <Area type="monotone" dataKey="avgTempF" stroke="#f54e00" fill="#f54e00" fillOpacity={0.14} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="rounded-xl exode-card p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-[#151515]">
            Tank Run-Out Predictions ({fcData.forecasts.length} Tanks)
          </h3>
          <span className="text-[11px] text-[#6b6e65]">Click any row for 30-day history &amp; HDD model</span>
        </div>
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase tracking-wider text-[#6b6e65] border-b border-[#e2e4dc]">
              <tr>
                <th className="py-2.5">Site</th>
                <th>Customer</th>
                <th>Product</th>
                <th>Tank Level</th>
                <th>Use / Day</th>
                <th>Days Left</th>
                <th>Confidence</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0e9]">
              {fcData.forecasts.map((f) => {
                const pct = Math.min(100, Math.round((f.currentLevelGal / f.capacityGal) * 100));
                const barColor = pct < 15 ? 'bg-rose-600' : pct < 35 ? 'bg-amber-500' : 'bg-emerald-600';
                return (
                  <tr
                    key={f.tankId}
                    onClick={() => setSelectedTank(f)}
                    className="hover:bg-[#fafaf7] cursor-pointer"
                  >
                    <td className="py-2.5 text-[#151515] font-medium">{f.siteName}</td>
                    <td className="text-[#4b4e47]">{f.customerName}</td>
                    <td className="text-[#4b4e47]">{formatLabel(f.product)}</td>
                    <td className="w-40 pr-4">
                      <div className="flex justify-between font-mono tabular-nums text-[11px] text-[#4b4e47] mb-1">
                        <span>{f.currentLevelGal}/{f.capacityGal}g</span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#e6e8df] overflow-hidden">
                        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                    <td className="text-[#4b4e47] font-mono tabular-nums">{f.predictedUsePerDay} gal</td>
                    <td className={`font-semibold font-mono tabular-nums ${f.daysLeft < 2 ? 'text-rose-600' : f.daysLeft < 4 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {f.daysLeft}d
                    </td>
                    <td className="text-[#6b6e65] capitalize">{f.confidence}</td>
                    <td>
                      {f.isCritical ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700">
                          <AlertCircle className="w-3 h-3" /> Critical
                        </span>
                      ) : f.needsOrder ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">Refill Needed</span>
                      ) : f.sensorStale ? (
                        <span className="px-2 py-0.5 rounded-full bg-[#f3f4ef] border border-[#dcdfd6] text-[#5c5f58]">Stale Sensor</span>
                      ) : (
                        <span className="text-emerald-700 font-mono">OK</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Slide-Over Tank Detail Drawer */}
      {selectedTank && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-xs"
          onClick={() => setSelectedTank(null)}
        >
          <div
            className="w-full max-w-lg bg-[#fafaf7] border-l border-[#e2e4dc] h-full shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#e2e4dc] bg-white flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#151515]">{selectedTank.siteName}</h2>
                <p className="text-[11px] text-[#6b6e65]">
                  {selectedTank.customerName} · {formatLabel(selectedTank.product)}
                </p>
              </div>
              <button
                onClick={() => setSelectedTank(null)}
                className="p-1.5 rounded-lg hover:bg-[#efefe8] text-[#5c5f58] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-white border border-[#e2e4dc] p-3">
                  <div className="text-[10px] uppercase text-[#6b6e65]">Base Use (a)</div>
                  <div className="text-base font-bold font-mono text-[#151515] mt-0.5">{selectedTank.baseUseGalPerDay} g/d</div>
                </div>
                <div className="rounded-xl bg-white border border-[#e2e4dc] p-3">
                  <div className="text-[10px] uppercase text-[#6b6e65]">HDD Factor (k)</div>
                  <div className="text-base font-bold font-mono text-[#151515] mt-0.5">{selectedTank.kFactor} g/HDD</div>
                </div>
                <div className="rounded-xl bg-white border border-[#e2e4dc] p-3">
                  <div className="text-[10px] uppercase text-[#6b6e65]">Reserve</div>
                  <div className="text-base font-bold font-mono text-[#151515] mt-0.5">{selectedTank.reserveGal} gal</div>
                </div>
              </div>

              <div className="rounded-xl bg-white border border-[#e2e4dc] p-4 space-y-2">
                <div className="font-semibold text-[#151515]">30-Day Tank Level History</div>
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={matchedTankHistory.map((h) => ({ date: h.time.slice(5, 10), levelGal: h.levelGal }))}>
                      <XAxis dataKey="date" stroke="#6b6e65" fontSize={10} />
                      <YAxis stroke="#6b6e65" fontSize={10} />
                      <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e4dc', fontSize: 11 }} />
                      <Area type="monotone" dataKey="levelGal" stroke="#2563eb" fill="#2563eb" fillOpacity={0.14} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl bg-white border border-[#e2e4dc] p-4 space-y-2">
                <div className="font-semibold text-[#151515]">7-Day Projected Depletion</div>
                <div className="space-y-1">
                  {selectedTank.dailyForecast.map((d) => (
                    <div key={d.date} className="flex justify-between font-mono text-[11px] border-t border-[#eef0e9] pt-1">
                      <span className="text-[#5c5f58]">{d.date} ({d.tempF}°F, HDD {d.hdd})</span>
                      <span className="text-[#151515]">-{d.expectedUseGal}g → <strong>{d.projectedLevelGal}g</strong></span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
