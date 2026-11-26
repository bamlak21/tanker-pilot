import { lazy, Suspense, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Map,
  ClipboardList,
  Truck,
  Fuel,
  DollarSign,
  History,
  Settings,
  AlertTriangle,
  LayoutDashboard,
  LogOut,
  Activity,
  X,
  ChevronRight,
  Users,
} from 'lucide-react';
import { formatMoneyCents, type UserRole } from '@tankerpilot/shared';
import { api, getAuthToken, getStoredAuth, type AuthUser } from './api/client';
import { LoginView } from './components/LoginView';
import { OrdersView } from './components/OrdersView';
import { FleetCostsView } from './components/FleetCostsView';
import { DriverPayView } from './components/DriverPayView';
import { AuditJobsView } from './components/AuditJobsView';
import { SettingsView } from './components/SettingsView';
import { ViewerDashboard } from './components/ViewerDashboard';
import { DirectoryView } from './components/DirectoryView';

const LiveMapView = lazy(() =>
  import('./components/LiveMapView').then((m) => ({ default: m.LiveMapView }))
);
const CustomersRefillView = lazy(() =>
  import('./components/CustomersRefillView').then((m) => ({ default: m.CustomersRefillView }))
);

type TabId = 'overview' | 'map' | 'orders' | 'fleet' | 'customers' | 'directory' | 'pay' | 'audit' | 'settings';

const ROLE_TABS: Record<UserRole, Array<{ id: TabId; label: string; icon: typeof Map }>> = {
  dispatcher: [
    { id: 'map', label: 'Live Map', icon: Map },
    { id: 'orders', label: 'Orders & Approvals', icon: ClipboardList },
    { id: 'fleet', label: 'Fleet & Breakdowns', icon: Truck },
    { id: 'customers', label: 'Customers & Refill', icon: Fuel },
    { id: 'directory', label: 'Directory', icon: Users },
    { id: 'audit', label: 'Jobs & Audit', icon: History },
  ],
  manager: [
    { id: 'pay', label: 'Driver Pay', icon: DollarSign },
    { id: 'fleet', label: 'Fleet & Costs', icon: Truck },
    { id: 'directory', label: 'Directory', icon: Users },
    { id: 'settings', label: 'Policy & Settings', icon: Settings },
    { id: 'audit', label: 'Audit & Jobs', icon: History },
    { id: 'map', label: 'Live Map', icon: Map },
    { id: 'orders', label: 'Orders & Approvals', icon: ClipboardList },
    { id: 'customers', label: 'Customers & Refill', icon: Fuel },
  ],
  viewer: [
    { id: 'overview', label: 'Executive Overview', icon: LayoutDashboard },
    { id: 'map', label: 'Live Fleet Map', icon: Map },
    { id: 'customers', label: 'Tank Health', icon: Fuel },
  ],
};

function defaultTabForRole(role: UserRole): TabId {
  return ROLE_TABS[role][0].id;
}

export function App() {
  const qc = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(() => getStoredAuth()?.user ?? null);
  const [tab, setTab] = useState<TabId>(() =>
    user ? defaultTabForRole(user.role) : 'map'
  );
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      qc.clear();
    };
    window.addEventListener('tp-auth-expired', onExpired);
    return () => window.removeEventListener('tp-auth-expired', onExpired);
  }, [qc]);

  useEffect(() => {
    if (!user) return;
    const token = getAuthToken();
    if (!token) return;
    const es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    es.addEventListener('job_finished', () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    });
    es.addEventListener('plan_progress', () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    });
    return () => es.close();
  }, [qc, user]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', user?.id],
    queryFn: api.getDashboard,
    enabled: Boolean(user),
    refetchInterval: 15_000,
  });

  const alertMut = useMutation({
    mutationFn: ({ id, state }: { id: string; state: 'acknowledged' | 'resolved' }) =>
      api.updateAlert(id, state),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dashboard'] }),
  });

  if (!user) {
    return (
      <LoginView
        onSuccess={(loggedInUser) => {
          setUser(loggedInUser);
          setTab(defaultTabForRole(loggedInUser.role));
          qc.invalidateQueries();
        }}
      />
    );
  }

  const tabs = ROLE_TABS[user.role];
  const openAlerts = data?.alerts.filter((a) => a.state === 'open') ?? [];
  const pendingApprovals = data?.approvals.filter((a) => a.state === 'pending').length ?? 0;
  const readyOrders = data?.orders.filter((o) => o.state === 'READY').length ?? 0;
  const availableTrucks = data?.trucks.filter((t) => t.status === 'AVAILABLE').length ?? 0;
  const inRouteTrucks = data?.trucks.filter((t) => t.status === 'IN_ROUTE').length ?? 0;
  const totalTrucks = data?.trucks.length ?? 0;
  const criticalTanks = data?.tanks.filter((t) => t.lastLevelGal / t.capacityGal < 0.15).length ?? 0;
  const latestPlan = data?.plans[0];
  const readOnly = user.role === 'viewer';

  return (
    <div className="min-h-screen flex flex-col md:flex-row text-[#151515]">
      {/* Left Vertical Command Rail (Desktop) */}
      <aside className="hidden md:flex md:w-64 shrink-0 flex-col justify-between border-r border-[#e2e4dc] bg-[#fafaf7]/95 backdrop-blur-md sticky top-0 h-screen">
        <div className="p-4 space-y-6 overflow-y-auto">
          {/* Brand Anchor */}
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#f54e00] flex items-center justify-center text-white font-bold text-xs shadow-sm">
                TP
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-[#151515]">TankerPilot</div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-mono font-medium text-emerald-700">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              LIVE
            </span>
          </div>

          <div className="px-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#7d8076] mb-2 px-2">
              {user.role === 'dispatcher'
                ? 'Dispatch Operations'
                : user.role === 'manager'
                ? 'Fleet & Payroll Control'
                : 'Executive Telemetry'}
            </div>
            <nav className="space-y-1">
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                const badge =
                  t.id === 'orders' && pendingApprovals > 0
                    ? pendingApprovals
                    : t.id === 'customers' && criticalTanks > 0
                    ? criticalTanks
                    : null;
                return (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer ${
                      active
                        ? 'bg-[#fff3ec] text-[#d94400] border border-[#f54e00]/30 shadow-xs'
                        : 'text-[#52554e] hover:text-[#151515] hover:bg-[#efefe8] border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#f54e00]' : ''}`} />
                      {t.label}
                    </span>
                    {badge !== null && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 font-mono text-[10px]">
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        {/* Bottom Fleet Pulse + User Session */}
        <div className="p-4 border-t border-[#e2e4dc] space-y-3 bg-[#f6f7f2]">
          {data && (
            <div className="rounded-xl bg-white border border-[#e2e4dc] p-3 space-y-2">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#5c5f58] font-semibold">
                <span className="flex items-center gap-1.5">
                  <Activity className="w-3 h-3 text-[#f54e00]" /> Fleet Ready
                </span>
                <span className="font-mono text-[#151515] tabular-nums">
                  {availableTrucks}/{totalTrucks}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#e6e8df] overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all"
                  style={{ width: `${totalTrucks ? (availableTrucks / totalTrucks) * 100 : 0}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#151515] truncate">{user.name}</div>
              <div className="text-[10px] font-mono uppercase text-[#f54e00] font-semibold">{user.role}</div>
            </div>
            <button
              onClick={() => {
                void api.logout();
                setUser(null);
                qc.clear();
              }}
              title="Sign Out"
              className="p-2 rounded-lg border border-[#dcdfd6] bg-white hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 text-[#5c5f58] transition-all active:scale-95 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 border-b border-[#e2e4dc] bg-[#fafaf7]/90 backdrop-blur-md px-4 sm:px-6 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="md:hidden w-8 h-8 rounded-lg bg-[#f54e00] flex items-center justify-center text-white font-bold text-xs">
                TP
              </div>
              <div>
                <h1 className="text-sm font-semibold text-[#151515]">
                  {tabs.find((t) => t.id === tab)?.label ?? 'Operations'}
                </h1>
                <p className="text-[11px] text-[#6b6e65] font-mono">
                  {data ? `${data.depot.name} · ${new Date().toISOString().slice(0, 10)}` : 'Connecting...'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <button
                onClick={() => setAlertsDrawerOpen(true)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium transition-all active:scale-95 cursor-pointer ${
                  openAlerts.length > 0
                    ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                    : 'bg-white text-[#4b4e47] border-[#dcdfd6] hover:bg-[#f3f4ef]'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">{openAlerts.length}</span> Alerts
                <ChevronRight className="w-3 h-3 opacity-60" />
              </button>

              {pendingApprovals > 0 && user.role !== 'viewer' && (
                <button
                  onClick={() => setTab('orders')}
                  className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-all active:scale-95 font-medium cursor-pointer"
                >
                  <span className="font-mono tabular-nums">{pendingApprovals}</span> Pending Approval
                </button>
              )}

              <button
                onClick={() => {
                  void api.logout();
                  setUser(null);
                  qc.clear();
                }}
                className="md:hidden inline-flex items-center gap-1 rounded-lg border border-[#dcdfd6] bg-white px-2.5 py-1.5 text-[#4b4e47]"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Mobile Nav */}
          <nav className="md:hidden mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                    active
                      ? 'bg-[#fff3ec] text-[#d94400] border border-[#f54e00]/30'
                      : 'text-[#5c5f58] border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </nav>
        </header>

        <main className="flex-1 p-4 sm:p-6 space-y-5 max-w-[1440px] w-full mx-auto">
          {/* Upper-Fold Telemetry KPI Strip */}
          {data && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="exode-card rounded-xl px-4 py-3">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#6b6e65]">
                  Fleet Status (Avail / On Delivery)
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-xl font-bold text-[#151515] font-mono tabular-nums">
                    {availableTrucks}/{totalTrucks}
                  </span>
                  <span className="text-[11px] font-mono font-medium text-blue-700">
                    {inRouteTrucks} on delivery
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-[#eceee6] overflow-hidden">
                  <div
                    className="h-full bg-emerald-600"
                    style={{ width: `${totalTrucks ? (availableTrucks / totalTrucks) * 100 : 0}%` }}
                  />
                </div>
              </div>

              <div className="exode-card rounded-xl px-4 py-3">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#6b6e65]">
                  Ready Orders Queue
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-xl font-bold text-[#151515] font-mono tabular-nums">{readyOrders}</span>
                  <span className="text-[11px] text-blue-700 font-mono font-medium">{data.orders.length} total</span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-[#eceee6] overflow-hidden">
                  <div
                    className="h-full bg-blue-600"
                    style={{ width: `${Math.min(100, readyOrders * 15)}%` }}
                  />
                </div>
              </div>

              <div className="exode-card rounded-xl px-4 py-3">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#6b6e65]">
                  Critical Low Tanks
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-xl font-bold text-[#151515] font-mono tabular-nums">{criticalTanks}</span>
                  <span className="text-[11px] text-rose-700 font-mono font-medium">
                    {data.tanks.length} monitored
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-[#eceee6] overflow-hidden">
                  <div
                    className="h-full bg-rose-600"
                    style={{ width: `${Math.min(100, (criticalTanks / Math.max(1, data.tanks.length)) * 100 * 3)}%` }}
                  />
                </div>
              </div>

              <div className="exode-card rounded-xl px-4 py-3">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#6b6e65]">
                  Active Plan Telemetry
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-xl font-bold text-[#151515] font-mono tabular-nums">
                    {latestPlan ? `${latestPlan.totalDistanceMiles} mi` : '—'}
                  </span>
                  <span className="text-[11px] text-[#d94400] font-mono font-medium tabular-nums">
                    {latestPlan ? formatMoneyCents(latestPlan.totalCostCents) : 'No plan'}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-[#eceee6] overflow-hidden">
                  <div
                    className="h-full bg-[#f54e00]"
                    style={{ width: latestPlan ? '100%' : '0%' }}
                  />
                </div>
              </div>
            </div>
          )}

          {isLoading && (
            <div className="exode-card rounded-xl p-8 text-center text-sm text-[#6b6e65] animate-pulse">
              Syncing fleet telemetry &amp; operational state...
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              API Error: {(error as Error).message}
            </div>
          )}
          {data && (
            <Suspense fallback={<div className="exode-card rounded-xl p-8 text-center text-xs text-[#6b6e65]">Loading module...</div>}>
              {tab === 'overview' && <ViewerDashboard data={data} />}
              {tab === 'map' && <LiveMapView data={data} />}
              {tab === 'orders' && user.role !== 'viewer' && <OrdersView data={data} readOnly={readOnly} />}
              {tab === 'fleet' && user.role !== 'viewer' && <FleetCostsView readOnly={readOnly} />}
              {tab === 'customers' && <CustomersRefillView data={data} readOnly={readOnly} />}
              {tab === 'directory' && user.role !== 'viewer' && <DirectoryView role={user.role} />}
              {tab === 'pay' && <DriverPayView role={user.role} />}
              {tab === 'audit' && user.role !== 'viewer' && <AuditJobsView readOnly={readOnly} />}
              {tab === 'settings' && user.role === 'manager' && <SettingsView data={data} role={user.role} />}
            </Suspense>
          )}
        </main>
      </div>

      {/* Slide-Over Alerts Inspector Drawer */}
      {alertsDrawerOpen && (
        <div
          className="fixed inset-0 z-[1200] flex justify-end bg-black/25 backdrop-blur-xs"
          onClick={() => setAlertsDrawerOpen(false)}
        >
          <div
            className="w-full max-w-md bg-[#fafaf7] border-l border-[#e2e4dc] h-full shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#e2e4dc] bg-white flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#151515]">Operational Alerts</h2>
                <p className="text-[11px] text-[#6b6e65]">
                  {openAlerts.length} open · {data?.alerts.length ?? 0} total recorded
                </p>
              </div>
              <button
                onClick={() => setAlertsDrawerOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#efefe8] text-[#5c5f58] hover:text-[#151515] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-2.5 overflow-y-auto flex-1">
              {!data || data.alerts.length === 0 ? (
                <div className="text-center py-12 text-xs text-[#6b6e65]">
                  No alerts raised. All tanks, sensors, and guardrails nominal.
                </div>
              ) : (
                data.alerts.map((alr) => (
                  <div
                    key={alr.id}
                    className={`rounded-xl border p-3.5 text-xs space-y-1 bg-white ${
                      alr.severity === 'critical'
                        ? 'border-rose-200 bg-rose-50/60'
                        : 'border-amber-200 bg-amber-50/60'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold text-[#151515]">
                      <span>{alr.title}</span>
                      <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-white border border-[#e2e4dc]">
                        {alr.severity}
                      </span>
                    </div>
                    <p className="text-[#4b4e47] leading-relaxed">{alr.message}</p>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#6b6e65] pt-1">
                      <span>{alr.createdAt.slice(0, 19).replace('T', ' ')} UTC · {alr.state}</span>
                      {!readOnly && alr.state === 'open' && (
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => alertMut.mutate({ id: alr.id, state: 'acknowledged' })}
                            className="px-2 py-0.5 rounded bg-white border border-[#dcdfd6] text-[#151515] hover:bg-[#f3f4ef] cursor-pointer"
                          >
                            Ack
                          </button>
                          <button
                            onClick={() => alertMut.mutate({ id: alr.id, state: 'resolved' })}
                            className="px-2 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                          >
                            Resolve
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
