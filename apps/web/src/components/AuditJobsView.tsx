import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Search } from 'lucide-react';
import { formatLabel } from '@tankerpilot/shared';
import { api } from '../api/client';

export function AuditJobsView({ readOnly }: { readOnly: boolean }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['audit', search],
    queryFn: () => api.getAudit(search),
  });

  const runJobMut = useMutation({
    mutationFn: (name: 'daily' | 'weekly' | 'spare') => api.runJob(name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['audit'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['forecast'] });
      qc.invalidateQueries({ queryKey: ['pay-periods'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="rounded-xl exode-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#151515]">Scheduled Jobs (Cloud Scheduler / Manual Trigger)</h3>
          <p className="text-xs text-[#6b6e65]">Protected by distributed lock (`job:date`) and idempotency keys.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['daily', 'weekly', 'spare'] as const).map((job) => (
            <button
              key={job}
              onClick={() => runJobMut.mutate(job)}
              disabled={readOnly || runJobMut.isPending}
              className="exode-btn-primary rounded-xl px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 capitalize disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" /> Run {job} Job
            </button>
          ))}
        </div>
      </div>

      {data && data.jobRuns.length > 0 && (
        <div className="rounded-xl exode-card p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#151515]">Recent Job Runs</h3>
          <div className="space-y-2">
            {data.jobRuns.slice(0, 6).map((jr) => (
              <div key={jr.id} className="rounded-xl border border-[#e2e4dc] bg-[#fafaf7] p-3 text-xs">
                <div className="flex justify-between font-medium text-[#151515]">
                  <span className="uppercase font-mono">{jr.name} · {jr.date}</span>
                  <span className={jr.state === 'completed' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>{formatLabel(jr.state)}</span>
                </div>
                <div className="mt-1.5 space-y-1 text-[#5c5f58]">
                  {jr.steps.map((s, i) => (
                    <div key={i} className="flex justify-between">
                      <span>{s.name}</span>
                      <span className="text-[#151515] font-mono">{s.message} ({s.durationMs}ms)</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl exode-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-[#151515]">Audit Trail</h3>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8c8f85] absolute left-2.5 top-2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter audit log..."
              className="rounded-lg bg-[#fafaf7] border border-[#dcdfd6] pl-8 pr-3 py-1.5 text-xs text-[#151515] focus:border-[#f54e00] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="text-xs text-[#6b6e65]">Loading audit log...</div>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase tracking-wider text-[#6b6e65] border-b border-[#e2e4dc]">
                <tr>
                  <th className="py-2">Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Summary</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef0e9]">
                {data?.auditLog.map((a) => (
                  <tr key={a.id} className="hover:bg-[#fafaf7]">
                    <td className="py-2 text-[#6b6e65] font-mono whitespace-nowrap">{a.time.slice(11, 19)}</td>
                    <td className="text-[#4b4e47] font-mono">{a.actorId}</td>
                    <td className="font-medium text-[#d94400]">{formatLabel(a.action)}</td>
                    <td className="text-[#151515]">{a.changeSummary}</td>
                    <td className="text-[#6b6e65]">{a.reason}</td>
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
