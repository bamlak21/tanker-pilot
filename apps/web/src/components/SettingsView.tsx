import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, RotateCcw } from 'lucide-react';
import type { AutonomyLevel, AutonomySettings, UserRole } from '@tankerpilot/shared';
import { api, type DashboardSnapshot } from '../api/client';

const POLICY_ROWS: Array<{ key: keyof AutonomySettings; label: string; locked?: boolean }> = [
  { key: 'createDraftRefillOrder', label: 'Create draft refill order' },
  { key: 'buildDraftPlan', label: 'Build draft route plan' },
  { key: 'approveAndSendPlan', label: 'Approve & send route plan to drivers' },
  { key: 'customerEtaMessage', label: 'Customer ETA email message' },
  { key: 'calendarEventsAfterPlan', label: 'Calendar events after plan approval' },
  { key: 'rentalRequestVendor', label: 'Rental request to vendor' },
  { key: 'criticalLowTankAlert', label: 'Critical low-tank alert' },
  { key: 'payFileAndEmails', label: 'Pay file & driver pay emails (Manager only)', locked: true },
];

export function SettingsView({ data, role }: { data: DashboardSnapshot; role: UserRole }) {
  const qc = useQueryClient();
  const updateMut = useMutation({
    mutationFn: (patch: Partial<AutonomySettings>) => api.updateAutonomy(patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dashboard'] }),
  });

  const resetMut = useMutation({
    mutationFn: api.resetDemo,
    onSuccess: () => qc.invalidateQueries(),
  });

  const isManager = role === 'manager';

  return (
    <div className="space-y-6">
      <div className="rounded-xl exode-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#151515] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" /> Autonomy Policy Engine
            </h3>
            <p className="text-xs text-[#6b6e65]">
              Only the Manager role can modify autonomy levels. Payroll is always locked to Approval.
            </p>
          </div>
          {role !== 'viewer' && (
            <button
              onClick={() => resetMut.mutate()}
              disabled={resetMut.isPending}
              className="rounded-xl bg-[#fafaf7] hover:bg-white border border-[#dcdfd6] px-3 py-2 text-xs font-semibold text-[#151515] flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Demo Data
            </button>
          )}
        </div>

        <div className="divide-y divide-[#eef0e9]">
          {POLICY_ROWS.map((row) => (
            <div key={row.key} className="py-3 flex items-center justify-between text-xs">
              <span className="text-[#151515] font-medium">{row.label}</span>
              <select
                value={data.autonomy[row.key]}
                disabled={!isManager || row.locked || updateMut.isPending}
                onChange={(e) => updateMut.mutate({ [row.key]: e.target.value as AutonomyLevel })}
                className="rounded-lg bg-[#fafaf7] border border-[#dcdfd6] px-3 py-1.5 text-[#151515] disabled:opacity-50"
              >
                <option value="suggest_only">Suggest Only</option>
                <option value="approve_then_act">Approve Then Act</option>
                <option value="auto_act">Auto-Act</option>
              </select>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
