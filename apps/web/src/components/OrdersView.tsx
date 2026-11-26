import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Mail, Calendar, Play, Sparkles, XCircle, AlertTriangle, Plus, X, Truck as TruckIcon } from 'lucide-react';
import { formatLabel, formatMoneyCents, type FuelProduct, type Order, type OrderAvailabilityPreview, type Plan, type PlannedRoute } from '@tankerpilot/shared';
import { api, type DashboardSnapshot } from '../api/client';
import { TruckAssignmentModal } from './TruckAssignmentModal';
import { BuildPlanModal } from './BuildPlanModal';

const SAMPLE_EMAIL =
  'Hi, we need 2,000 gallons of diesel at the Hargrove yard by Thursday morning. Gate opens at 7. Thanks, Mike.';

const ORDER_FILTERS: Array<{ id: string; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'READY', label: 'Ready' },
  { id: 'PLANNED', label: 'Planned' },
  { id: 'DISPATCHED', label: 'Dispatched' },
  { id: 'NEEDS_INFO', label: 'Needs Info' },
];

export function OrdersView({ data, readOnly }: { data: DashboardSnapshot; readOnly: boolean }) {
  const qc = useQueryClient();
  const [rawText, setRawText] = useState(SAMPLE_EMAIL);
  const [parsedDraft, setParsedDraft] = useState<any>(null);
  const [availabilityPreview, setAvailabilityPreview] = useState<OrderAvailabilityPreview | null>(null);
  const skipNextAvailCheckRef = useRef(false);
  const [dupWarn, setDupWarn] = useState<string | null>(null);
  const [selectedSiteId, setSelectedSiteId] = useState('');
  const [product, setProduct] = useState<FuelProduct | ''>('');
  const [quantityGal, setQuantityGal] = useState<number | ''>('');
  const [deadline, setDeadline] = useState(() => new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 16));
  const [priority, setPriority] = useState<'urgent' | 'normal' | 'low'>('normal');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // New Customer/Site inline form
  const [showNewSite, setShowNewSite] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newSiteName, setNewSiteName] = useState('');
  const [newAddress, setNewAddress] = useState('');

  // Orders Queue filter & Inspector drawer
  const [orderFilter, setOrderFilter] = useState('ALL');
  const [showBuildPlanModal, setShowBuildPlanModal] = useState(false);
  const [inspectedOrder, setInspectedOrder] = useState<Order | null>(null);
  const [modalRouteCtx, setModalRouteCtx] = useState<{ planId: string; routeId: string } | null>(null);

  const parseMut = useMutation({
    mutationFn: () => api.parseOrder(rawText),
    onSuccess: (res) => {
      skipNextAvailCheckRef.current = true;
      setParsedDraft(res.draft);
      setAvailabilityPreview(res.availabilityPreview);
      setDupWarn(res.duplicateWarning);
      setSelectedSiteId(res.draft.siteId ?? '');
      setProduct(res.draft.product ?? '');
      setQuantityGal(res.draft.quantityGal ?? '');
      if (res.draft.deadlineIso) setDeadline(res.draft.deadlineIso.slice(0, 16));
      if (res.draft.priority) setPriority(res.draft.priority);
      setShowNewSite(false);
    },
  });

  useEffect(() => {
    if (!parsedDraft) return;
    if (skipNextAvailCheckRef.current) {
      skipNextAvailCheckRef.current = false;
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      const deadlineIso = deadline ? new Date(deadline).toISOString() : undefined;
      api
        .checkOrderAvailability({
          siteId: selectedSiteId || undefined,
          product: product || undefined,
          quantityGal: typeof quantityGal === 'number' && quantityGal > 0 ? quantityGal : undefined,
          deadline: deadlineIso,
        })
        .then((res) => {
          if (!cancelled) setAvailabilityPreview(res.availabilityPreview);
        })
        .catch(() => {
          // Ignore transient network errors during live draft editing
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [parsedDraft, selectedSiteId, product, quantityGal, deadline, data.trucks]);

  const createSiteMut = useMutation({
    mutationFn: () =>
      api.createSite({
        customerName: newCustName,
        contactEmail: newContactEmail || undefined,
        siteName: newSiteName,
        address: newAddress,
        product: product || 'diesel',
      }),
    onSuccess: (res) => {
      setSelectedSiteId(res.site.id);
      setShowNewSite(false);
      setNewCustName('');
      setNewContactEmail('');
      setNewSiteName('');
      setNewAddress('');
      setStatusMsg(`Created site "${res.site.name}" and selected it for this order.`);
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const createOrderMut = useMutation({
    mutationFn: () => {
      const site = data.sites.find((s) => s.id === selectedSiteId);
      if (!site || !product || !quantityGal) {
        throw new Error('Please fill in site, fuel product, and quantity.');
      }
      return api.createOrder({
        customerId: site.customerId,
        siteId: site.id,
        product,
        quantityGal: Number(quantityGal),
        deadline: new Date(deadline).toISOString(),
        priority,
        source: 'email',
        rawText,
        notes: parsedDraft?.notes ?? '',
        promptInjectionFlagged: parsedDraft?.promptInjectionFlagged ?? false,
      });
    },
    onSuccess: (res) => {
      setParsedDraft(null);
      setAvailabilityPreview(null);
      if (res.order.state === 'NEEDS_INFO') {
        setStatusMsg(
          'Order saved as Needs Info because the delivery deadline is in the past. Please set a future deadline to plan it.'
        );
      } else {
        setStatusMsg('Order confirmed and added to the Ready queue.');
      }
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => {
      setStatusMsg(`Could not save order: ${err.message}`);
    },
  });

  const readyOrders = data.orders.filter((o) => o.state === 'READY');
  const readyCount = readyOrders.length;

  const buildPlanMut = useMutation({
    mutationFn: (orderIds: string[]) =>
      api.createPlan(new Date().toISOString().slice(0, 10), orderIds),
    onSuccess: (res) => {
      setShowBuildPlanModal(false);
      if (res.plan.routes.length === 0) {
        const reasons = res.plan.unassignedOrders.map((u) => u.reason).join('; ') || 'No feasible routes available.';
        setStatusMsg(`Could not schedule order(s): ${reasons}`);
      } else {
        const rCount = res.plan.routes.length;
        setStatusMsg(
          `Route plan ready: ${rCount} ${rCount === 1 ? 'route' : 'routes'} (${res.plan.totalDistanceMiles} mi). Review and approve on the right.`
        );
      }
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => {
      setShowBuildPlanModal(false);
      setStatusMsg(`Could not build route plan: ${err.message}`);
    },
  });

  const consolidateMut = useMutation({
    mutationFn: (orderIds: string[]) => api.consolidateOrders(orderIds),
    onSuccess: (res) => {
      setStatusMsg(`Combined ${res.mergedIds.length + 1} same-site orders into ${res.order.quantityGal.toLocaleString()} gal.`);
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => {
      setStatusMsg(`Could not combine orders: ${err.message}`);
    },
  });

  const approveMut = useMutation({
    mutationFn: (id: string) => api.approveItem(id, 'Approved in UI'),
    onSuccess: (res) => {
      setStatusMsg(
        `Approved! Sent ${res.dispatchResult?.emailsSent ?? 0} emails & created ${res.dispatchResult?.calendarEventsCreated ?? 0} calendar events.`
      );
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => {
      setStatusMsg(`Could not approve & dispatch: ${err.message}`);
    },
  });

  const rejectMut = useMutation({
    mutationFn: (id: string) => api.rejectItem(id, 'Rejected by dispatcher'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const deliverMut = useMutation({
    mutationFn: (id: string) => api.deliverOrder(id),
    onSuccess: (res) => {
      setInspectedOrder(res.order);
      setStatusMsg('Order marked delivered and tank level updated.');
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['forecast'] });
    },
  });

  const cancelMut = useMutation({
    mutationFn: (id: string) => api.cancelOrder(id),
    onSuccess: (res) => {
      setInspectedOrder(res.order);
      setStatusMsg('Order cancelled.');
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const reassignTruckMut = useMutation({
    mutationFn: ({ planId, version, routeId, newTruckId }: { planId: string; version: number; routeId: string; newTruckId: string }) =>
      api.patchPlan(planId, { version, reassignTruck: { routeId, newTruckId } }),
    onSuccess: (res) => {
      setStatusMsg(
        res.plan.validationResult.valid
          ? 'Truck reassigned — all safety & compartment checks passed.'
          : `Cannot dispatch with this truck: ${res.plan.validationResult.violations.join(' ')} Please choose another truck.`
      );
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const pendingApprovals = data.approvals.filter((a) => a.state === 'pending');
  const filteredOrders =
    orderFilter === 'ALL' ? data.orders : data.orders.filter((o) => o.state === orderFilter);

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="rounded-xl border border-orange-200 bg-[#fff3ec] px-4 py-2.5 text-sm text-[#b83800] flex justify-between items-center">
          <span>{statusMsg}</span>
          <button onClick={() => setStatusMsg(null)} className="text-xs font-medium underline cursor-pointer">Dismiss</button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl exode-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#151515] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#f54e00]" /> AI Order Intake
            </h3>
          </div>

          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={3}
            disabled={readOnly}
            className="w-full rounded-xl border border-[#dcdfd6] bg-[#fafaf7] p-3 text-sm text-[#151515] focus:border-[#f54e00] focus:bg-white focus:outline-none"
            placeholder="Paste customer email or phone note..."
          />

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => parseMut.mutate()}
              disabled={readOnly || parseMut.isPending}
              className="exode-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              {parseMut.isPending ? 'Parsing...' : 'Parse Order with AI'}
            </button>
            <button
              onClick={() => setShowBuildPlanModal(true)}
              disabled={readOnly || buildPlanMut.isPending || readyCount === 0}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {buildPlanMut.isPending ? 'Planning...' : `Build Route Plan (${readyCount} Ready)`}
            </button>
          </div>

          {dupWarn && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {dupWarn}
            </div>
          )}

          {parsedDraft && (
            <div className="rounded-xl border border-[#e2e4dc] bg-[#f8f9f5] p-4 space-y-3 text-sm">
              <div className="flex items-center justify-between text-xs text-[#6b6e65]">
                <span className="flex items-center gap-2">
                  <span>Structured Draft ({parsedDraft.promptVersion})</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                      parsedDraft.usedFallback
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    {parsedDraft.usedFallback ? 'Fallback Parser' : 'Gemini 3.5 Flash Lite'}
                  </span>
                </span>
                {parsedDraft.promptInjectionFlagged && (
                  <span className="text-rose-600 font-semibold">Prompt Injection Flagged</span>
                )}
              </div>

              {parsedDraft.missingFields?.length > 0 && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                  Missing / unconfirmed details: <strong>{parsedDraft.missingFields.join(', ')}</strong>. Please select or enter them before saving.
                </div>
              )}

              {/* Closest Matches + New Site Trigger when site is unknown */}
              {!selectedSiteId && (
                <div className="rounded-lg bg-white border border-[#e2e4dc] p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#151515]">Closest Known Sites:</span>
                    <button
                      type="button"
                      onClick={() => setShowNewSite((v) => !v)}
                      className="text-[#d94400] hover:underline font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> {showNewSite ? 'Cancel New Site' : 'New Customer / Site'}
                    </button>
                  </div>
                  {parsedDraft.closestMatches?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {parsedDraft.closestMatches.map((m: any) => (
                        <button
                          key={m.siteId}
                          type="button"
                          onClick={() => setSelectedSiteId(m.siteId)}
                          className="px-2.5 py-1 rounded-full bg-[#fafaf7] hover:bg-[#fff3ec] border border-[#dcdfd6] hover:border-[#f54e00]/40 text-[11px] text-[#151515] cursor-pointer"
                        >
                          {m.siteName} ({m.customerName})
                        </button>
                      ))}
                    </div>
                  )}

                  {showNewSite && (
                    <div className="pt-2 border-t border-[#eef0e9] grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        placeholder="Customer Name"
                        value={newCustName}
                        onChange={(e) => setNewCustName(e.target.value)}
                        className="rounded-lg border border-[#dcdfd6] px-2.5 py-1.5 text-xs bg-[#fafaf7]"
                      />
                      <input
                        placeholder="Contact Email (for ETAs)"
                        type="email"
                        value={newContactEmail}
                        onChange={(e) => setNewContactEmail(e.target.value)}
                        className="rounded-lg border border-[#dcdfd6] px-2.5 py-1.5 text-xs bg-[#fafaf7]"
                      />
                      <input
                        placeholder="Site Name"
                        value={newSiteName}
                        onChange={(e) => setNewSiteName(e.target.value)}
                        className="rounded-lg border border-[#dcdfd6] px-2.5 py-1.5 text-xs bg-[#fafaf7]"
                      />
                      <div className="flex gap-1.5">
                        <input
                          placeholder="Street Address"
                          value={newAddress}
                          onChange={(e) => setNewAddress(e.target.value)}
                          className="flex-1 rounded-lg border border-[#dcdfd6] px-2.5 py-1.5 text-xs bg-[#fafaf7]"
                        />
                        <button
                          type="button"
                          disabled={!newCustName || !newSiteName || !newAddress || createSiteMut.isPending}
                          onClick={() => createSiteMut.mutate()}
                          className="rounded-lg bg-[#151515] text-white px-2.5 py-1.5 text-xs font-medium disabled:opacity-40 cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#5c5f58] mb-1">
                    Site ({parsedDraft.confidence?.site})
                  </label>
                  <select
                    value={selectedSiteId}
                    onChange={(e) => {
                      setSelectedSiteId(e.target.value);
                      setDupWarn(null);
                    }}
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-xs text-[#151515] ${
                      !selectedSiteId ? 'border-rose-400 bg-rose-50/40' : 'border-[#dcdfd6] bg-white'
                    }`}
                  >
                    <option value="">-- Unknown / Select Site --</option>
                    {data.sites.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[#5c5f58] mb-1">
                    Product ({parsedDraft.confidence?.product})
                  </label>
                  <select
                    value={product}
                    onChange={(e) => {
                      setProduct(e.target.value as FuelProduct | '');
                      setDupWarn(null);
                    }}
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-xs text-[#151515] ${
                      !product ? 'border-rose-400 bg-rose-50/40' : 'border-[#dcdfd6] bg-white'
                    }`}
                  >
                    <option value="">-- Select Product --</option>
                    <option value="diesel">Diesel</option>
                    <option value="heating_oil">Heating Oil</option>
                    <option value="gasoline">Gasoline</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[#5c5f58] mb-1">
                    Quantity (gal) ({parsedDraft.confidence?.quantity})
                  </label>
                  <input
                    type="number"
                    value={quantityGal}
                    onChange={(e) => {
                      setQuantityGal(e.target.value ? Number(e.target.value) : '');
                      setDupWarn(null);
                    }}
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-xs text-[#151515] ${
                      !quantityGal ? 'border-rose-400 bg-rose-50/40' : 'border-[#dcdfd6] bg-white'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#5c5f58] mb-1">
                    Deadline ({parsedDraft.confidence?.deadline})
                  </label>
                  <input
                    type="datetime-local"
                    value={deadline}
                    onChange={(e) => {
                      setDeadline(e.target.value);
                      setDupWarn(null);
                    }}
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-xs text-[#151515] ${
                      new Date(deadline).getTime() < Date.now() - 3600_000
                        ? 'border-amber-400 bg-amber-50/50'
                        : 'border-[#dcdfd6] bg-white'
                    }`}
                  />
                  {new Date(deadline).getTime() < Date.now() - 3600_000 && (
                    <div className="text-[10px] text-amber-700 mt-1">
                      Deadline is in the past — order will be held as Needs Info.
                    </div>
                  )}
                </div>
              </div>

              {availabilityPreview && (
                <div
                  className={`rounded-xl border px-3 py-2.5 text-xs space-y-1 ${
                    availabilityPreview.status === 'available'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : availabilityPreview.status === 'split_required'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-medium">
                    <span className="flex items-center gap-1.5">
                      <TruckIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{availabilityPreview.summary}</span>
                    </span>
                    {availabilityPreview.compatibleTruckCount > 0 && (
                      <span className="text-[11px] opacity-80 shrink-0">
                        Max single: {availabilityPreview.maxSingleTruckCapacityGal.toLocaleString()} gal
                      </span>
                    )}
                  </div>
                  {availabilityPreview.reasons.length > 0 && (
                    <ul className="list-disc list-inside text-[11px] opacity-90 space-y-0.5">
                      {availabilityPreview.reasons.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <button
                onClick={() => createOrderMut.mutate()}
                disabled={createOrderMut.isPending || !selectedSiteId || !product || !quantityGal}
                className="w-full exode-btn-primary rounded-xl py-2 text-xs font-semibold disabled:opacity-40"
              >
                Confirm &amp; Save Order
              </button>
            </div>
          )}
        </div>

        <div className="rounded-xl exode-card p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#151515]">
            Pending Approvals ({pendingApprovals.length})
          </h3>
          {pendingApprovals.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dcdfd6] bg-[#fafaf7] p-4 text-xs text-[#5c5f58] space-y-1">
              <div className="font-medium text-[#151515]">No pending route plans awaiting approval.</div>
              <p>Click <strong>Build Route Plan</strong> on the left to generate routes — you can then choose or reassign trucks per route here before dispatching.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {pendingApprovals.map((apr) => {
                const plan = data.plans.find((p) => p.id === apr.targetId);
                return (
                  <div key={apr.id} className="rounded-xl border border-[#e2e4dc] bg-[#fafaf7] p-4 space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-semibold text-[#151515] text-sm">{apr.title}</div>
                        <div className="text-xs text-[#6b6e65] font-mono">{apr.summary}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">Pending</span>
                    </div>
                    {plan && (
                      <div className="text-xs text-[#4b4e47] bg-white p-3 rounded-lg border border-[#e2e4dc] space-y-2">
                        <div className="text-[#6b6e65] font-mono">
                          Checker: {plan.validationResult.valid ? '0 violations' : `${plan.validationResult.violations.length} rule conflict(s)`} · Baseline: {plan.baselineDistanceMiles} mi vs Planned: {plan.totalDistanceMiles} mi
                        </div>
                        {!plan.validationResult.valid && (
                          <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-rose-800 space-y-1">
                            <div className="font-semibold">Rule Conflict — Reassign a compatible truck before approving:</div>
                            {plan.validationResult.violations.map((v, idx) => (
                              <div key={idx}>• {v}</div>
                            ))}
                          </div>
                        )}
                        <p>{plan.explanation}</p>
                        <div className="space-y-1.5 pt-1 border-t border-[#eef0e9]">
                          <div className="text-[10px] uppercase tracking-wider font-semibold text-[#6b6e65]">
                            Route Assignments
                          </div>
                          {plan.routes.map((r) => {
                            const assignedTruck = data.trucks.find((t) => t.id === r.truckId);
                            const dupSiteNames = Array.from(
                              new Set(
                                r.stops
                                  .filter((s, idx) =>
                                    r.stops.some(
                                      (other, oIdx) =>
                                        oIdx !== idx && other.siteId === s.siteId && other.product === s.product
                                    )
                                  )
                                  .map((s) => `${s.siteName} (${formatLabel(s.product)})`)
                              )
                            );
                            return (
                              <div key={r.id} className="space-y-1.5 bg-[#fafaf7] border border-[#e2e4dc] rounded-lg px-2.5 py-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <div className="font-medium text-[#151515]">
                                      {r.truckName} {assignedTruck ? `(${assignedTruck.plate})` : ''} · {r.driverName}
                                    </div>
                                    <div className="text-[10px] text-[#6b6e65] font-mono">
                                      {r.stops.length} stop(s) · {r.distanceMiles} mi · {r.stops.map((s) => s.siteName).join(' → ')}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={readOnly}
                                    onClick={() => setModalRouteCtx({ planId: plan.id, routeId: r.id })}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#dcdfd6] bg-white hover:bg-[#fff3ec] hover:border-[#f54e00]/40 px-2.5 py-1.5 text-[11px] font-semibold text-[#151515] cursor-pointer disabled:opacity-40"
                                  >
                                    <TruckIcon className="w-3.5 h-3.5 text-[#f54e00]" />
                                    Choose Truck
                                  </button>
                                </div>
                                {dupSiteNames.length > 0 && (
                                  <div className="rounded-md bg-amber-50 border border-amber-200 px-2 py-1 text-[10px] text-amber-900">
                                    <strong>Efficiency Flag:</strong> Duplicate stops at {dupSiteNames.join(', ')} — combine same-site orders to avoid extra service time &amp; cost.
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {plan.unassignedOrders.length > 0 && (
                          <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-rose-800 space-y-1">
                            <div className="font-semibold">
                              Unassigned / Partially Unassigned ({plan.unassignedOrders.length}):
                            </div>
                            {plan.unassignedOrders.map((u, idx) => (
                              <div key={idx}>• {u.reason}</div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        onClick={() => approveMut.mutate(apr.id)}
                        disabled={readOnly || approveMut.isPending}
                        className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 py-2 text-xs font-semibold text-white flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition-all"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Dispatch
                      </button>
                      <button
                        onClick={() => rejectMut.mutate(apr.id)}
                        disabled={readOnly || rejectMut.isPending}
                        className="rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 px-3 py-2 text-xs font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl exode-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#151515]">Orders Queue ({filteredOrders.length})</h3>
            <div className="flex flex-wrap gap-1">
              {ORDER_FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setOrderFilter(f.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                    orderFilter === f.id
                      ? 'bg-[#151515] text-white'
                      : 'bg-[#f3f4ef] text-[#5c5f58] hover:text-[#151515]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase tracking-wider text-[#6b6e65] border-b border-[#e2e4dc]">
                <tr>
                  <th className="py-2">Site</th>
                  <th>Product</th>
                  <th>Qty</th>
                  <th>Source</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef0e9]">
                {filteredOrders.map((o) => {
                  const site = data.sites.find((s) => s.id === o.siteId);
                  return (
                    <tr
                      key={o.id}
                      onClick={() => setInspectedOrder(o)}
                      className="hover:bg-[#fafaf7] cursor-pointer"
                    >
                      <td className="py-2.5 text-[#151515] font-medium">{site?.name ?? o.siteId}</td>
                      <td className="text-[#4b4e47]">{formatLabel(o.product)}</td>
                      <td className="text-[#4b4e47] font-mono tabular-nums">{o.quantityGal} gal</td>
                      <td className="text-[#6b6e65]">{formatLabel(o.source)}</td>
                      <td>
                        <span className="px-2 py-0.5 rounded-full bg-[#f3f4ef] border border-[#e2e4dc] text-[#151515] text-[10px] font-medium">{formatLabel(o.state)}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl exode-card p-5">
          <h3 className="text-sm font-semibold text-[#151515] mb-3">
            Sent Emails &amp; Calendar Events ({data.messages.length})
          </h3>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {data.messages.length === 0 ? (
              <p className="text-xs text-[#6b6e65]">No messages sent yet. Approve a plan to dispatch manifests and ETAs.</p>
            ) : (
              data.messages.map((m) => (
                <div key={m.id} className="rounded-xl bg-[#fafaf7] border border-[#e2e4dc] p-2.5 text-xs">
                  <div className="flex items-center justify-between text-[#151515] font-medium">
                    <span className="flex items-center gap-1.5">
                      {m.channel === 'calendar' ? <Calendar className="w-3.5 h-3.5 text-blue-600" /> : <Mail className="w-3.5 h-3.5 text-emerald-600" />}
                      {m.subject}
                    </span>
                    <span className="text-emerald-700 font-mono text-[11px]">{formatLabel(m.state)}</span>
                  </div>
                  <div className="text-[#6b6e65] mt-0.5">To: {m.recipient}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Slide-Over Order Inspector Drawer */}
      {inspectedOrder && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-xs"
          onClick={() => setInspectedOrder(null)}
        >
          <div
            className="w-full max-w-md bg-[#fafaf7] border-l border-[#e2e4dc] h-full shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#e2e4dc] bg-white flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#151515]">Order Details</h2>
                <p className="text-[11px] font-mono text-[#6b6e65]">{inspectedOrder.id} · v{inspectedOrder.version}</p>
              </div>
              <button
                onClick={() => setInspectedOrder(null)}
                className="p-1.5 rounded-lg hover:bg-[#efefe8] text-[#5c5f58] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
              <div className="rounded-xl bg-white border border-[#e2e4dc] p-4 space-y-2">
                <div className="flex justify-between"><span className="text-[#6b6e65]">Site</span><strong className="text-[#151515]">{data.sites.find((s) => s.id === inspectedOrder.siteId)?.name ?? inspectedOrder.siteId}</strong></div>
                <div className="flex justify-between"><span className="text-[#6b6e65]">Product</span><strong className="text-[#151515]">{formatLabel(inspectedOrder.product)}</strong></div>
                <div className="flex justify-between"><span className="text-[#6b6e65]">Quantity</span><strong className="font-mono text-[#151515]">{inspectedOrder.quantityGal} gal</strong></div>
                <div className="flex justify-between"><span className="text-[#6b6e65]">Priority</span><strong className="text-[#151515]">{formatLabel(inspectedOrder.priority)}</strong></div>
                <div className="flex justify-between"><span className="text-[#6b6e65]">State</span><strong className="text-[#d94400]">{formatLabel(inspectedOrder.state)}</strong></div>
                <div className="flex justify-between"><span className="text-[#6b6e65]">Deadline</span><span className="font-mono text-[#151515]">{inspectedOrder.deadline.slice(0, 16).replace('T', ' ')}</span></div>
              </div>

              {inspectedOrder.rawText && (
                <div className="rounded-xl bg-white border border-[#e2e4dc] p-4 space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-[#6b6e65]">Original Customer Text</div>
                  <p className="text-[#151515] leading-relaxed whitespace-pre-wrap">{inspectedOrder.rawText}</p>
                </div>
              )}

              {inspectedOrder.notes && (
                <div className="rounded-xl bg-white border border-[#e2e4dc] p-4 space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-[#6b6e65]">Access / Delivery Notes</div>
                  <p className="text-[#151515]">{inspectedOrder.notes}</p>
                </div>
              )}

              {!readOnly && inspectedOrder.state !== 'DELIVERED' && inspectedOrder.state !== 'CANCELLED' && (
                <div className="flex gap-2 pt-2">
                  {inspectedOrder.state === 'DISPATCHED' && (
                    <button
                      onClick={() => deliverMut.mutate(inspectedOrder.id)}
                      disabled={deliverMut.isPending}
                      className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2 text-xs font-semibold cursor-pointer"
                    >
                      Mark Delivered
                    </button>
                  )}
                  <button
                    onClick={() => cancelMut.mutate(inspectedOrder.id)}
                    disabled={cancelMut.isPending}
                    className="rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Cancel Order
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {modalRouteCtx && (() => {
        const activePlan = data.plans.find((p) => p.id === modalRouteCtx.planId);
        const activeRoute = activePlan?.routes.find((r) => r.id === modalRouteCtx.routeId);
        if (!activePlan || !activeRoute) return null;
        return (
          <TruckAssignmentModal
            route={activeRoute}
            trucks={data.trucks}
            sites={data.sites}
            dispatchedRoutes={data.plans
              .filter((p) => p.state === 'DISPATCHED' && p.date === activePlan.date)
              .flatMap((p) => p.routes)}
            isPending={reassignTruckMut.isPending}
            onClose={() => setModalRouteCtx(null)}
            onSelect={(newTruckId) => {
              reassignTruckMut.mutate({
                planId: activePlan.id,
                version: activePlan.version,
                routeId: activeRoute.id,
                newTruckId,
              });
            }}
          />
        );
      })()}
      <BuildPlanModal
        open={showBuildPlanModal}
        readyOrders={readyOrders}
        sites={data.sites}
        trucks={data.trucks}
        isPending={buildPlanMut.isPending}
        isConsolidating={consolidateMut.isPending}
        onClose={() => setShowBuildPlanModal(false)}
        onConfirm={(orderIds) => buildPlanMut.mutate(orderIds)}
        onConsolidate={(orderIds) => consolidateMut.mutate(orderIds)}
      />
    </div>
  );
}
