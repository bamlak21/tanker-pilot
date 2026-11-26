import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Search, ShieldCheck, CheckCircle2, AlertTriangle } from 'lucide-react';
import { formatLabel } from '@tankerpilot/shared';
import { api } from '../api/client';

function formatActorLabel(actorId: string, actorType: string): string {
  if (actorId === 'usr_manager') return 'Manager';
  if (actorId === 'usr_dispatcher') return 'Dispatcher';
  if (actorId === 'usr_viewer') return 'Viewer';
  if (actorId === 'autonomy_policy') return 'Auto Policy';
  if (actorId === 'scheduler' || actorType === 'scheduler') return 'Scheduler';
  if (actorType === 'system') return 'System';
  return formatLabel(actorId.replace(/^usr_/, ''));
}

function formatAuditTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 19).replace('T', ' ');
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function actionBadgeClass(action: string): string {
  if (action.includes('REJECT') || action.includes('CANCEL') || action.includes('FAIL')) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  if (action.includes('APPROVE') || action.includes('DISPATCH') || action.includes('DELIVER')) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (action.includes('JOB_') || action.includes('CONSOLIDAT') || action.includes('PLAN')) {
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }
  return 'bg-[#fff3ec] text-[#d94400] border-[#f54e00]/25';
}

export function AuditJobsView({ readOnly }: { readOnly: boolean }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['audit', search],
    queryFn: () => api.getAudit(search),
  });

  const runJobMut = useMutation({
    mutationFn: (name: 'daily' | 'weekly' | 'spare') => api.runJob(name),
    onSuccess: (res) => {
      setBanner({
        type: 'success',
        text: `${formatLabel(res.jobRun.name)} job completed (${res.jobRun.steps.length} steps).`,
      });
      qc.invalidateQueries({ queryKey: ['audit'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['forecast'] });
      qc.invalidateQueries({ queryKey: ['pay-periods'] });
    },
    onError: (err: Error) => {
      setBanner({ type: 'error', text: `Could not run job: ${err.message}` });
    },
  });

  const auditRows = data?.auditLog ?? [];

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-sm flex justify-between items-center ${
            banner.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            {banner.text}
          </span>
          <button onClick={() => setBanner(null)} className="text-xs underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <div className="rounded-xl exode-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#151515]">
            Scheduled Jobs (Manual &amp; Cron Triggers)
          </h3>
          <p className="text-xs text-[#6b6e65]">
            Protected by distributed lock (job:date) and idempotency keys.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['daily', 'weekly', 'spare'] as const).map((job) => (
            <button
              key={job}
              onClick={() => runJobMut.mutate(job)}
              disabled={readOnly || runJobMut.isPending}
              className="exode-btn-primary rounded-xl px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 capitalize disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {runJobMut.isPending ? 'Running...' : `Run ${job} Job`}
            </button>
          ))}
        </div>
      </div>

      {data && data.jobRuns.length > 0 && (
        <div className="rounded-xl exode-card p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#151515]">Recent Job Runs</h3>
          <div className="space-y-2.5">
            {data.jobRuns.slice(0, 6).map((jr) => (
              <div key={jr.id} className="rounded-xl border border-[#e2e4dc] bg-[#fafaf7] p-3.5 text-xs">
                <div className="flex items-center justify-between font-medium text-[#151515]">
                  <span className="uppercase font-mono text-[11px] tracking-wide">
                    {jr.name} · {jr.date}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      jr.state === 'completed'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {formatLabel(jr.state)}
                  </span>
                </div>
                <div className="mt-2 space-y-1 text-[#5c5f58]">
                  {jr.steps.map((s, i) => (
                    <div key={i} className="flex flex-wrap items-center justify-between gap-2">
                      <span>{s.name}</span>
                      <span className="text-[#151515] font-mono text-[11px]">
                        {s.message} ({s.durationMs}ms)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl exode-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#f54e00]" />
            <h3 className="text-sm font-semibold text-[#151515]">
              Audit Trail ({auditRows.length})
            </h3>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#8c8f85] absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, summary, or actor..."
              className="w-full rounded-lg bg-[#fafaf7] border border-[#dcdfd6] pl-8 pr-3 py-1.5 text-xs text-[#151515] focus:border-[#f54e00] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="text-xs text-[#6b6e65] py-6 text-center animate-pulse">
            Loading audit log...
          </div>
        ) : auditRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#dcdfd6] bg-[#fafaf7] p-6 text-center text-xs text-[#6b6e65]">
            {search ? `No audit entries matching "${search}".` : 'No audit entries recorded yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto rounded-xl border border-[#e2e4dc]">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="sticky top-0 bg-[#f8f9f5] text-[10px] uppercase tracking-wider text-[#6b6e65] border-b border-[#e2e4dc]">
                <tr>
                  <th className="py-2.5 px-3 whitespace-nowrap">Time</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Actor</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Action</th>
                  <th className="py-2.5 px-3">Summary</th>
                  <th className="py-2.5 px-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef0e9] bg-white">
                {auditRows.map((a) => (
                  <tr key={a.id} className="hover:bg-[#fafaf7] transition-colors align-top">
                    <td className="py-2.5 px-3 text-[#6b6e65] font-mono text-[11px] whitespace-nowrap">
                      {formatAuditTime(a.time)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#f3f4ef] border border-[#e2e4dc] text-[#151515] text-[11px] font-medium">
                        {formatActorLabel(a.actorId, a.actorType)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold ${actionBadgeClass(
                          a.action
                        )}`}
                      >
                        {formatLabel(a.action)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#151515] leading-relaxed min-w-[220px]">
                      {a.changeSummary}
                    </td>
                    <td className="py-2.5 px-3 text-[#6b6e65] leading-relaxed min-w-[160px]">
                      {a.reason || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
