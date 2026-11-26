import { useState, type FormEvent } from 'react';
import { Lock, Mail, ShieldCheck, Truck, DollarSign, Eye, ArrowRight, Cpu, Route } from 'lucide-react';
import { api, type AuthUser } from '../api/client';

const DEMO_ACCOUNTS = [
  {
    role: 'Dispatcher',
    name: 'Maya Lin',
    email: 'dispatcher@tankerpilot.local',
    pass: 'dispatch123',
    desc: 'Daily routing, AI order intake, plan approvals & breakdown response',
    icon: Truck,
    badge: 'bg-orange-50 text-[#d94400] border-orange-200',
  },
  {
    role: 'Manager',
    name: 'David Kowalski',
    email: 'manager@tankerpilot.local',
    pass: 'manager123',
    desc: 'Driver payroll & CSV export, fleet cost analytics, autonomy policy',
    icon: DollarSign,
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    role: 'Viewer',
    name: 'Sarah Vance',
    email: 'viewer@tankerpilot.local',
    pass: 'viewer123',
    desc: 'Executive read-only KPI dashboard, live fleet map & tank health',
    icon: Eye,
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
  },
];

export function LoginView({ onSuccess }: { onSuccess: (user: AuthUser) => void }) {
  const [email, setEmail] = useState('dispatcher@tankerpilot.local');
  const [password, setPassword] = useState('dispatch123');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const doLogin = async (targetEmail: string, targetPass: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(targetEmail, targetPass);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void doLogin(email, password);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-5">
      <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 exode-card rounded-2xl p-7 flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#f54e00] flex items-center justify-center text-white font-bold text-sm shadow-sm">
                  TP
                </div>
                <div>
                  <h1 className="text-lg font-bold tracking-tight text-[#151515]">TankerPilot</h1>
                  <p className="text-[11px] font-mono uppercase tracking-widest text-[#6b6e65]">
                    Fuel &amp; Oil Fleet Operations
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-mono font-medium text-emerald-700">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                SYSTEM READY
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#f8f9f5] border border-[#e2e4dc] p-3.5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#d94400]">
                  <Cpu className="w-3.5 h-3.5" /> AI Proposes, Code Decides
                </div>
                <p className="text-[11px] text-[#5c5f58] leading-relaxed">
                  Gemini parses unstructured orders &amp; invoices; deterministic solvers enforce FMCSA &amp; compartment limits.
                </p>
              </div>
              <div className="rounded-xl bg-[#f8f9f5] border border-[#e2e4dc] p-3.5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
                  <Route className="w-3.5 h-3.5" /> Road-Routed Telemetry
                </div>
                <p className="text-[11px] text-[#5c5f58] leading-relaxed">
                  OSRM/ORS street geometry, HDD weather run-out forecasts, and whole-cents payroll auditing.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6b6e65]">
              Instant Role Workspaces
            </div>
            {DEMO_ACCOUNTS.map((acc) => {
              const Icon = acc.icon;
              return (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    void doLogin(acc.email, acc.pass);
                  }}
                  className="w-full text-left rounded-xl border border-[#e2e4dc] bg-[#fafaf7] hover:bg-white hover:border-[#f54e00]/50 p-3.5 transition-all active:scale-[0.99] flex items-center justify-between gap-4 cursor-pointer group"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Icon className="w-4 h-4 text-[#f54e00]" />
                      <span className="font-semibold text-sm text-[#151515] group-hover:text-[#d94400] transition-colors">
                        {acc.name}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${acc.badge}`}>
                        {acc.role}
                      </span>
                    </div>
                    <p className="text-xs text-[#5c5f58]">{acc.desc}</p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#8c8f85] group-hover:text-[#f54e00] shrink-0 transition-transform group-hover:translate-x-0.5" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 exode-card rounded-2xl p-7 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#151515]">Operator Sign In</h2>
            <p className="text-xs text-[#6b6e65] mt-1 mb-6">
              Authenticate with your TankerPilot credentials.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#4b4e47] mb-1.5">Work Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#8c8f85] absolute left-3.5 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-[#dcdfd6] bg-[#fafaf7] pl-10 pr-3.5 py-2.5 text-sm text-[#151515] focus:border-[#f54e00] focus:bg-white focus:outline-none transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4b4e47] mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#8c8f85] absolute left-3.5 top-3" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-[#dcdfd6] bg-[#fafaf7] pl-10 pr-3.5 py-2.5 text-sm text-[#151515] focus:border-[#f54e00] focus:bg-white focus:outline-none transition-colors"
                  />
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full exode-btn-primary rounded-xl py-2.5 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? 'Authenticating...' : 'Sign In'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          <div className="mt-7 pt-4 border-t border-[#e2e4dc] flex items-center gap-2.5 text-[11px] text-[#6b6e65]">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Signed HMAC-SHA256 tokens &amp; strict backend RBAC.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
