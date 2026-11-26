import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, AlertTriangle, Wrench } from 'lucide-react';
import { formatMoneyCents, type UserRole } from '@tankerpilot/shared';
import { api, getAuthToken } from '../api/client';

export function DriverPayView({ role }: { role: UserRole }) {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [expandedDriverId, setExpandedDriverId] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['pay-periods', role],
    queryFn: api.getPayPeriods,
    enabled: role === 'manager',
  });

  const fixMut = useMutation({
    mutationFn: api.fixShifts,
    onSuccess: () => {
      setMsg('Flagged shifts resolved and pay period recalculated.');
      qc.invalidateQueries({ queryKey: ['pay-periods'] });
    },
  });

  const approveMut = useMutation({
    mutationFn: (id: string) => api.approvePayPeriod(id),
    onSuccess: (res) => {
      setMsg(`Pay period ${res.period.id} APPROVED & locked. Driver pay summaries emailed.`);
      qc.invalidateQueries({ queryKey: ['pay-periods'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => {
      setMsg(`Cannot approve: ${err.message}`);
    },
  });

  if (role !== 'manager') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
        Access Restricted: Driver pay data is visible to the <strong>Manager</strong> role only.
      </div>
    );
  }

  if (isLoading) return <div className="text-sm text-[#6b6e65] animate-pulse">Loading payroll periods...</div>;
  if (error) return <div className="text-sm text-rose-600">Error loading payroll: {(error as Error).message}</div>;

  const period = data?.periods[0];
  if (!period) return <div className="text-sm text-[#6b6e65]">No pay periods yet. Run the Weekly job.</div>;

  const hasFlags = period.lines.some((l) => l.flags.length > 0);

  return (
    <div className="space-y-5">
      {msg && (
        <div className="rounded-xl border border-orange-200 bg-[#fff3ec] px-4 py-2.5 text-sm text-[#b83800] flex justify-between">
          <span>{msg}</span>
          <button onClick={() => setMsg(null)} className="text-xs underline cursor-pointer">Dismiss</button>
        </div>
      )}

      <div className="rounded-xl exode-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#151515]">
            Weekly Pay Period: {period.start} to {period.end}
          </h3>
          <p className="text-xs text-[#5c5f58] mt-0.5 font-mono">
            State: <strong className={period.state === 'APPROVED' ? 'text-emerald-700' : 'text-amber-700'}>{period.state}</strong> · Total Gross: <strong className="text-[#151515]">{formatMoneyCents(period.totalGrossCents)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {hasFlags && period.state === 'DRAFT' && (
            <button
              onClick={() => fixMut.mutate()}
              disabled={fixMut.isPending}
              className="rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-900 flex items-center gap-1.5 cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" /> Fix Flagged Shifts
            </button>
          )}
          <a
            href={`/api/pay/periods/${period.id}/export.csv?token=${encodeURIComponent(getAuthToken() ?? '')}`}
            className="rounded-xl bg-[#fafaf7] hover:bg-white border border-[#dcdfd6] px-3 py-2 text-xs font-semibold text-[#151515] flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </a>
          {period.state === 'DRAFT' && (
            <button
              onClick={() => approveMut.mutate(period.id)}
              disabled={approveMut.isPending}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Lock Payroll
            </button>
          )}
        </div>
      </div>

      <div className="rounded-xl exode-card p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase tracking-wider text-[#6b6e65] border-b border-[#e2e4dc]">
              <tr>
                <th className="py-2">Driver</th>
                <th>Reg Hrs</th>
                <th>OT Hrs</th>
                <th>Trips</th>
                <th>Volume</th>
                <th>Gross Pay</th>
                <th>Flags</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0e9]">
              {period.lines.map((l) => {
                const expanded = expandedDriverId === l.driverId;
                return (
                  <>
                    <tr
                      key={l.driverId}
                      onClick={() => setExpandedDriverId(expanded ? null : l.driverId)}
                      className="hover:bg-[#fafaf7] cursor-pointer"
                    >
                      <td className="py-2.5 font-medium text-[#151515]">{l.driverName}</td>
                      <td className="text-[#4b4e47] font-mono tabular-nums">{l.regularHours}</td>
                      <td className="text-[#4b4e47] font-mono tabular-nums">{l.overtimeHours}</td>
                      <td className="text-[#4b4e47] font-mono tabular-nums">{l.trips}</td>
                      <td className="text-[#4b4e47] font-mono tabular-nums">{l.gallons.toLocaleString()} gal</td>
                      <td className="font-semibold text-[#151515] font-mono tabular-nums">{formatMoneyCents(l.grossPayCents)}</td>
                      <td>
                        {l.flags.length > 0 ? (
                          <div className="space-y-0.5 text-amber-800">
                            {l.flags.map((f, idx) => (
                              <div key={idx} className="flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3 shrink-0 text-amber-600" /> {f}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-emerald-700 font-mono">Clean</span>
                        )}
                      </td>
                    </tr>
                    {expanded && (
                      <tr key={`${l.driverId}_detail`} className="bg-[#f8f9f5]">
                        <td colSpan={7} className="px-4 py-2.5 text-[11px] font-mono text-[#4b4e47]">
                          Breakdown: Regular {formatMoneyCents(l.regularPayCents)} + Overtime {formatMoneyCents(l.overtimePayCents)} + Trip Bonus {formatMoneyCents(l.tripBonusCents)} + Volume Bonus {formatMoneyCents(l.volumeBonusCents)} + Night Diff {formatMoneyCents(l.nightDiffCents)} = <strong className="text-[#151515]">{formatMoneyCents(l.grossPayCents)}</strong>
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
