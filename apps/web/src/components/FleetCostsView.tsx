import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Wrench, AlertTriangle, CheckCircle2, Sparkles, ArrowLeftRight, Upload } from 'lucide-react';
import { formatLabel, formatMoneyCents, type BreakdownOptionComparison } from '@tankerpilot/shared';
import { api } from '../api/client';

const SAMPLE_INVOICE =
  'Invoice INV-9201 for Tanker 1 (Owned). Component: Fuel Pump. Parts: $1,150.00. Labor: $650.00. Total: $1,800.00. 3 days downtime. Odometer: 91800.';

export function FleetCostsView({ readOnly }: { readOnly: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['fleet-costs'], queryFn: api.getFleetCosts });

  const [selectedTruckId, setSelectedTruckId] = useState('trk_1');
  const [downtimeDays, setDowntimeDays] = useState(4);
  const [repairCostDollars, setRepairCostDollars] = useState(2800);
  const [options, setOptions] = useState<BreakdownOptionComparison[] | null>(null);
  const [recommendation, setRecommendation] = useState('');
  const [invoiceText, setInvoiceText] = useState(SAMPLE_INVOICE);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsedInvoice, setParsedInvoice] = useState<any>(null);
  const [invoiceTruckId, setInvoiceTruckId] = useState('');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const compareMut = useMutation({
    mutationFn: (override?: { truckId?: string; days?: number; costDollars?: number }) =>
      api.getBreakdownOptions(override?.truckId ?? selectedTruckId, {
        downtimeDays: override?.days ?? downtimeDays,
        repairCostCents: (override?.costDollars ?? repairCostDollars) * 100,
      }),
    onSuccess: (res) => {
      setOptions(res.options);
      setRecommendation(res.recommendation);
    },
    onError: (err: Error) => {
      setBanner({ type: 'error', text: `Could not compare breakdown options: ${err.message}` });
    },
  });

  const executeMut = useMutation({
    mutationFn: (opt: 'repair' | 'rent' | 'reassign') =>
      api.executeBreakdownOption(selectedTruckId, opt, downtimeDays),
    onSuccess: (res) => {
      const label =
        res.executed === 'repair'
          ? 'Repair In-House'
          : res.executed === 'rent'
          ? 'Rent Replacement'
          : 'Reassign Fleet';
      const replanNote = res.replannedPlan
        ? ` Re-planned ${res.replannedPlan.routes.length} route(s) for open orders.`
        : '';
      setBanner({
        type: 'success',
        text: `Executed "${label}" for ${res.truck.name}; calendar booking & notifications created.${replanNote}`,
      });
      setOptions(null);
      qc.invalidateQueries({ queryKey: ['fleet-costs'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => {
      setBanner({ type: 'error', text: `Could not execute breakdown decision: ${err.message}` });
    },
  });

  const parseInvMut = useMutation({
    mutationFn: (payload?: { rawText?: string; fileBase64?: string; mimeType?: string; fileName?: string }) =>
      api.parseRepair(payload ?? invoiceText),
    onSuccess: (res) => {
      setParsedInvoice(res.draft);
      setInvoiceTruckId(res.draft.truckId ?? '');
    },
    onError: (err: Error) => {
      setBanner({ type: 'error', text: `Could not parse invoice: ${err.message}` });
    },
  });

  const handleInvoiceFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : '';
      if (!base64) {
        setBanner({ type: 'error', text: 'Could not read the uploaded invoice file.' });
        return;
      }
      setUploadedFileName(file.name);
      parseInvMut.mutate({
        rawText: invoiceText,
        fileBase64: base64,
        mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/plain'),
        fileName: file.name,
      });
    };
    reader.readAsDataURL(file);
  };

  const saveInvMut = useMutation({
    mutationFn: () => {
      const targetTruckId = parsedInvoice?.truckId ?? invoiceTruckId;
      if (!targetTruckId) {
        throw new Error('Please select which truck this repair invoice belongs to.');
      }
      return api.createRepair({
        truckId: targetTruckId,
        date: parsedInvoice.date,
        invoiceNumber: parsedInvoice.invoiceNumber,
        component: parsedInvoice.component,
        description: parsedInvoice.description,
        partsCents: parsedInvoice.partsCents,
        laborCents: parsedInvoice.laborCents,
        totalCents: parsedInvoice.totalCents,
        downtimeDays: parsedInvoice.downtimeDays,
        odometer: parsedInvoice.odometer,
        source: 'ai_invoice',
        confidence: parsedInvoice.confidence,
      });
    },
    onSuccess: () => {
      setParsedInvoice(null);
      setInvoiceTruckId('');
      setBanner({ type: 'success', text: 'Repair invoice saved and fleet cost metrics recalculated.' });
      qc.invalidateQueries({ queryKey: ['fleet-costs'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => {
      setBanner({ type: 'error', text: `Could not save repair record: ${err.message}` });
    },
  });

  const statusMut = useMutation({
    mutationFn: ({ truckId, status }: { truckId: string; status: 'AVAILABLE' | 'IN_REPAIR' }) =>
      api.updateTruckStatus(truckId, status, `Status updated to ${status} in Fleet Costs view`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fleet-costs'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => {
      setBanner({ type: 'error', text: `Could not update truck status: ${err.message}` });
    },
  });

  if (isLoading || !data) {
    return <div className="text-sm text-[#6b6e65] animate-pulse">Loading fleet cost analytics...</div>;
  }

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
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="text-xs underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Top Action Workspace: Breakdown Decision & AI Repair Invoice Reader */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl exode-card p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#151515] flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[#f54e00]" /> Breakdown Decision: Repair vs Rent vs Reassign
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[#5c5f58] mb-1">Truck</label>
              <select
                value={selectedTruckId}
                onChange={(e) => {
                  setSelectedTruckId(e.target.value);
                  setOptions(null);
                }}
                className="w-full rounded-lg bg-[#fafaf7] border border-[#dcdfd6] px-2.5 py-1.5 text-[#151515]"
              >
                {data.reports.map((r) => (
                  <option key={r.truckId} value={r.truckId}>
                    {r.truckName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#5c5f58] mb-1">Downtime (days)</label>
              <input
                type="number"
                min={1}
                max={30}
                value={downtimeDays}
                onChange={(e) => {
                  setDowntimeDays(Math.max(1, Number(e.target.value) || 1));
                  setOptions(null);
                }}
                className="w-full rounded-lg bg-[#fafaf7] border border-[#dcdfd6] px-2.5 py-1.5 text-[#151515]"
              />
            </div>
            <div>
              <label className="block text-[#5c5f58] mb-1">Repair Quote ($)</label>
              <input
                type="number"
                min={0}
                value={repairCostDollars}
                onChange={(e) => {
                  setRepairCostDollars(Math.max(0, Number(e.target.value) || 0));
                  setOptions(null);
                }}
                className="w-full rounded-lg bg-[#fafaf7] border border-[#dcdfd6] px-2.5 py-1.5 text-[#151515]"
              />
            </div>
          </div>

          <button
            onClick={() => compareMut.mutate(undefined)}
            disabled={readOnly || compareMut.isPending}
            className="exode-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {compareMut.isPending ? 'Simulating Fleet...' : 'Compare Repair, Rent & Reassign'}
          </button>

          {options && (
            <div className="space-y-3">
              <div className="text-xs text-blue-800 bg-blue-50 border border-blue-200 p-3 rounded-xl">
                {recommendation}
              </div>
              <div className="space-y-2">
                {options.map((o) => (
                  <div
                    key={o.option}
                    className={`rounded-xl border p-3 text-xs flex items-center justify-between gap-2 ${
                      o.recommended ? 'border-emerald-300 bg-emerald-50/70' : 'border-[#e2e4dc] bg-[#fafaf7]'
                    }`}
                  >
                    <div>
                      <div className="font-semibold text-[#151515] flex items-center gap-2">
                        {o.label}
                        {o.recommended && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px]">
                            Recommended
                          </span>
                        )}
                      </div>
                      <div className="text-[#5c5f58] mt-0.5 font-mono tabular-nums">
                        Total: {formatMoneyCents(o.totalCostCents)} (Direct: {formatMoneyCents(o.directCostCents)}) · Late urgent: {o.lateUrgentOrders}
                      </div>
                    </div>
                    <button
                      onClick={() => executeMut.mutate(o.option)}
                      disabled={readOnly || executeMut.isPending}
                      className="rounded-lg bg-white border border-[#dcdfd6] hover:bg-[#f3f4ef] px-3 py-1.5 text-[#151515] font-medium flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-40"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Execute
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl exode-card p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#151515] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#f54e00]" /> AI Repair Invoice Reader
          </h3>
          <textarea
            value={invoiceText}
            onChange={(e) => setInvoiceText(e.target.value)}
            rows={3}
            disabled={readOnly}
            className="w-full rounded-xl border border-[#dcdfd6] bg-[#fafaf7] p-3 text-xs text-[#151515] focus:border-[#f54e00] focus:bg-white focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => parseInvMut.mutate(undefined)}
              disabled={readOnly || parseInvMut.isPending}
              className="exode-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              {parseInvMut.isPending ? 'Parsing Invoice...' : 'Parse Repair Invoice'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.csv,application/pdf,text/plain"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleInvoiceFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={readOnly || parseInvMut.isPending}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl border border-[#dcdfd6] bg-white hover:bg-[#f3f4ef] px-3.5 py-2 text-xs font-semibold text-[#151515] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5 text-[#f54e00]" />
              {uploadedFileName ? `PDF/File: ${uploadedFileName}` : 'Upload PDF / File'}
            </button>
          </div>

          {parsedInvoice && (
            <div className="rounded-xl border border-[#e2e4dc] bg-[#f8f9f5] p-3 text-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#151515] font-medium">
                  {parsedInvoice.truckName ?? 'Unknown Truck'} · {parsedInvoice.invoiceNumber} · {parsedInvoice.component}
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                      parsedInvoice.usedFallback
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    {parsedInvoice.usedFallback ? 'Fallback Parser' : 'Gemini 3.5 Flash Lite'}
                  </span>
                  <span className="text-emerald-700 font-medium">Confidence: {parsedInvoice.confidence}</span>
                </div>
              </div>
              <div className="text-[#5c5f58] font-mono tabular-nums">
                Parts: {formatMoneyCents(parsedInvoice.partsCents)} + Labor: {formatMoneyCents(parsedInvoice.laborCents)} = Total:{' '}
                {formatMoneyCents(parsedInvoice.totalCents)} · {parsedInvoice.downtimeDays}d downtime
              </div>
              {!parsedInvoice.truckId && (
                <div>
                  <label className="block text-[11px] text-[#5c5f58] mb-1">Assign Truck</label>
                  <select
                    value={invoiceTruckId}
                    onChange={(e) => setInvoiceTruckId(e.target.value)}
                    className="w-full rounded-lg bg-white border border-rose-300 px-2.5 py-1.5 text-xs text-[#151515]"
                  >
                    <option value="">-- Select Truck --</option>
                    {data.reports.map((r) => (
                      <option key={r.truckId} value={r.truckId}>
                        {r.truckName} ({r.plate})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {!parsedInvoice.totalsMatch && (
                <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                  Note: Parts + labor does not equal invoice total — please verify amounts.
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => saveInvMut.mutate()}
                  disabled={saveInvMut.isPending || (!parsedInvoice.truckId && !invoiceTruckId)}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 px-3 py-1.5 text-white font-medium cursor-pointer"
                >
                  Save Repair Record
                </button>
                <button
                  type="button"
                  disabled={readOnly || compareMut.isPending}
                  onClick={() => {
                    const tid = parsedInvoice.truckId || invoiceTruckId || selectedTruckId;
                    const days = parsedInvoice.downtimeDays > 0 ? parsedInvoice.downtimeDays : downtimeDays;
                    const costDollars =
                      parsedInvoice.totalCents > 0
                        ? Math.round(parsedInvoice.totalCents / 100)
                        : repairCostDollars;
                    setSelectedTruckId(tid);
                    setDowntimeDays(days);
                    setRepairCostDollars(costDollars);
                    compareMut.mutate({ truckId: tid, days, costDollars });
                  }}
                  className="rounded-lg bg-white border border-[#dcdfd6] hover:bg-[#fff3ec] hover:border-[#f54e00]/40 px-3 py-1.5 text-[#151515] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-[#f54e00]" />
                  {compareMut.isPending ? 'Simulating...' : 'Simulate in Breakdown Decision'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Fleet Cost Overview Table */}
      <div className="rounded-xl exode-card p-5">
        <h3 className="text-sm font-semibold text-[#151515] mb-3">True Fleet Cost per Truck (30-Day Window)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase tracking-wider text-[#6b6e65] border-b border-[#e2e4dc]">
              <tr>
                <th className="py-2">Truck</th>
                <th>Ownership</th>
                <th>Status</th>
                <th>Fixed</th>
                <th>Repairs</th>
                <th>Rentals</th>
                <th>Total Cost</th>
                <th>Cost/Mi</th>
                <th>Flags</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0e9]">
              {data.reports.map((r) => (
                <tr key={r.truckId} className="hover:bg-[#fafaf7]">
                  <td className="py-2.5">
                    <div className="font-medium text-[#151515]">{r.truckName}</div>
                    <div className="text-[10px] font-mono text-[#6b6e65]">{r.plate}</div>
                  </td>
                  <td className="text-[#4b4e47] capitalize">{r.ownership}</td>
                  <td>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                        r.status === 'AVAILABLE'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {formatLabel(r.status)}
                    </span>
                  </td>
                  <td className="text-[#4b4e47] font-mono tabular-nums">{formatMoneyCents(r.fixedCostCents)}</td>
                  <td className="text-[#4b4e47] font-mono tabular-nums">{formatMoneyCents(r.repairCostCents)}</td>
                  <td className="text-[#4b4e47] font-mono tabular-nums">{formatMoneyCents(r.rentalCostCents)}</td>
                  <td className="font-semibold text-[#151515] font-mono tabular-nums">{formatMoneyCents(r.totalCostCents)}</td>
                  <td className="text-[#4b4e47] font-mono tabular-nums">{formatMoneyCents(r.costPerMileCents)}</td>
                  <td>
                    {r.flags.length > 0 ? (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5" /> {r.flags[0]}
                      </span>
                    ) : (
                      <span className="text-[#8c8f85]">—</span>
                    )}
                  </td>
                  <td>
                    {!readOnly && (
                      <button
                        onClick={() =>
                          statusMut.mutate({
                            truckId: r.truckId,
                            status: r.status === 'AVAILABLE' ? 'IN_REPAIR' : 'AVAILABLE',
                          })
                        }
                        disabled={statusMut.isPending}
                        className="px-2 py-1 rounded-lg border border-[#dcdfd6] bg-white hover:bg-[#f3f4ef] text-[10px] font-medium text-[#151515] cursor-pointer"
                      >
                        {r.status === 'AVAILABLE' ? 'Mark Repair' : 'Mark Available'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Repair History */}
      <div className="rounded-xl exode-card p-5">
        <h3 className="text-sm font-semibold text-[#151515] mb-3">Repair History ({data.repairs.length})</h3>
        <div className="overflow-x-auto max-h-56 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase tracking-wider text-[#6b6e65] border-b border-[#e2e4dc]">
              <tr>
                <th className="py-2">Date</th>
                <th>Invoice</th>
                <th>Truck</th>
                <th>Component</th>
                <th>Parts</th>
                <th>Labor</th>
                <th>Total</th>
                <th>Downtime</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0e9]">
              {data.repairs.map((rep) => (
                <tr key={rep.id} className="hover:bg-[#fafaf7]">
                  <td className="py-2 font-mono text-[#6b6e65]">{rep.date}</td>
                  <td className="font-mono text-[#151515]">{rep.invoiceNumber}</td>
                  <td className="text-[#151515] font-medium">
                    {data.reports.find((x) => x.truckId === rep.truckId)?.truckName ?? rep.truckId}
                  </td>
                  <td className="text-[#4b4e47]">{rep.component}</td>
                  <td className="font-mono tabular-nums text-[#4b4e47]">{formatMoneyCents(rep.partsCents)}</td>
                  <td className="font-mono tabular-nums text-[#4b4e47]">{formatMoneyCents(rep.laborCents)}</td>
                  <td className="font-mono tabular-nums font-semibold text-[#151515]">{formatMoneyCents(rep.totalCents)}</td>
                  <td className="font-mono text-[#6b6e65]">{rep.downtimeDays}d</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
