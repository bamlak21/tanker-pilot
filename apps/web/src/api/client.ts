import type {
  Approval,
  AuditEntry,
  AutonomySettings,
  BreakdownOptionComparison,
  Customer,
  Depot,
  JobRun,
  Order,
  OrderAvailabilityPreview,
  OutboundMessage,
  PayPeriod,
  Plan,
  Rental,
  Repair,
  Site,
  Tank,
  TankForecastResult,
  Truck,
  TruckCostReport,
  UserRole,
  Alert,
} from '@tankerpilot/shared';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

const TOKEN_KEY = 'tp_auth_token';
const USER_KEY = 'tp_auth_user';

export function getStoredAuth(): { token: string; user: AuthUser } | null {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    if (!token || !rawUser) return null;
    return { token, user: JSON.parse(rawUser) as AuthUser };
  } catch {
    return null;
  }
}

export function setStoredAuth(token: string, user: AuthUser) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401 && path !== '/api/auth/login') {
    clearStoredAuth();
    window.dispatchEvent(new Event('tp-auth-expired'));
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error ? JSON.stringify(errBody.error) : `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export interface DashboardSnapshot {
  depot: Depot;
  trucks: Truck[];
  sites: Site[];
  customers: Customer[];
  tanks: Tank[];
  drivers: Array<{
    id: string;
    name: string;
    status: string;
    weeklyHourLimit: number;
    hoursWorkedThisWeek: number;
    licenseExpiry: string;
  }>;
  orders: Order[];
  plans: Plan[];
  approvals: Approval[];
  alerts: Alert[];
  messages: OutboundMessage[];
  autonomy: AutonomySettings;
  coldSnapOffsetF: number;
}

export const api = {
  login: async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredAuth(res.token, res.user);
    return res;
  },
  logout: () => {
    clearStoredAuth();
    return Promise.resolve();
  },
  getDashboard: () => apiFetch<DashboardSnapshot>('/api/dashboard'),
  parseOrder: (rawText: string) =>
    apiFetch<{
      draft: any;
      duplicateWarning: string | null;
      availabilityPreview: OrderAvailabilityPreview;
    }>('/api/orders/parse', {
      method: 'POST',
      body: JSON.stringify({ rawText }),
    }),
  checkOrderAvailability: (body: {
    siteId?: string;
    product?: string;
    quantityGal?: number;
    deadline?: string;
  }) =>
    apiFetch<{ availabilityPreview: OrderAvailabilityPreview }>('/api/orders/check-availability', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createOrder: (payload: Record<string, unknown>) =>
    apiFetch<{ order: Order }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deliverOrder: (id: string) =>
    apiFetch<{ order: Order }>(`/api/orders/${id}/deliver`, { method: 'POST' }),
  cancelOrder: (id: string) =>
    apiFetch<{ order: Order }>(`/api/orders/${id}/cancel`, { method: 'POST' }),
  consolidateOrders: (orderIds: string[]) =>
    apiFetch<{ order: Order; mergedIds: string[] }>('/api/orders/consolidate', {
      method: 'POST',
      body: JSON.stringify({ orderIds }),
    }),
  createPlan: (date: string, orderIds?: string[]) =>
    apiFetch<{ plan: Plan; approval: Approval }>('/api/plans', {
      method: 'POST',
      body: JSON.stringify({ date, ...(orderIds && orderIds.length > 0 ? { orderIds } : {}) }),
    }),
  approveItem: (id: string, reason?: string) =>
    apiFetch<{ approval: Approval; plan?: Plan; dispatchResult?: { emailsSent: number; calendarEventsCreated: number } }>(
      `/api/approvals/${id}/approve`,
      { method: 'POST', body: JSON.stringify({ reason }) }
    ),
  rejectItem: (id: string, reason?: string) =>
    apiFetch<{ approval: Approval }>(`/api/approvals/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  getDirectory: () =>
    apiFetch<{
      customers: Customer[];
      sites: Site[];
      drivers: Array<{
        id: string;
        name: string;
        email: string;
        status: 'ACTIVE' | 'OFF_DUTY';
        weeklyHourLimit: number;
        hoursWorkedThisWeek: number;
        licenseExpiry: string;
      }>;
    }>('/api/directory'),
  updateCustomer: (id: string, payload: Partial<Customer>) =>
    apiFetch<{ customer: Customer }>(`/api/customers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createDriver: (payload: { name: string; email: string; hourlyRateDollars?: number; weeklyHourLimit?: number; licenseExpiry?: string }) =>
    apiFetch<{ driver: { id: string; name: string; email: string } }>('/api/drivers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDriver: (id: string, payload: { name?: string; email?: string; status?: 'ACTIVE' | 'OFF_DUTY'; licenseExpiry?: string }) =>
    apiFetch<{ driver: { id: string; name: string; email: string } }>(`/api/drivers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createSite: (payload: Record<string, unknown>) =>
    apiFetch<{ site: Site; tank: Tank }>('/api/sites', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  patchPlan: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ plan: Plan }>(`/api/plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  updateAlert: (id: string, state: 'open' | 'acknowledged' | 'resolved') =>
    apiFetch<{ alert: Alert }>(`/api/alerts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ state }),
    }),
  getCustomerForecast: (customerId: string) =>
    apiFetch<{ customer: Customer; forecasts: Array<TankForecastResult & { history: Array<{ id: string; time: string; levelGal: number }> }> }>(
      `/api/customers/${customerId}/forecast`
    ),
  updateTruckStatus: (truckId: string, status: Truck['status'], reason: string) =>
    apiFetch<{ truck: Truck }>(`/api/trucks/${truckId}/events`, {
      method: 'POST',
      body: JSON.stringify({ status, reason }),
    }),
  getForecast: () =>
    apiFetch<{ weather: { days: Array<{ date: string; avgTempF: number }>; live: boolean }; forecasts: TankForecastResult[] }>(
      '/api/forecast'
    ),
  getFleetCosts: () =>
    apiFetch<{ reports: TruckCostReport[]; repairs: Repair[]; rentals: Rental[] }>('/api/fleet/costs'),
  getBreakdownOptions: (truckId: string, body: Record<string, unknown>) =>
    apiFetch<{ truck: Truck; options: BreakdownOptionComparison[]; recommendation: string }>(
      `/api/trucks/${truckId}/options`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
  executeBreakdownOption: (truckId: string, chosenOption: 'repair' | 'rent' | 'reassign', downtimeDays: number) =>
    apiFetch<{ truck: Truck; executed: string; replannedPlan?: Plan | null }>(`/api/trucks/${truckId}/breakdown-act`, {
      method: 'POST',
      body: JSON.stringify({ chosenOption, downtimeDays }),
    }),
  parseRepair: (
    input: string | { rawText?: string; fileBase64?: string; mimeType?: string; fileName?: string }
  ) =>
    apiFetch<{ draft: any }>('/api/repairs/parse', {
      method: 'POST',
      body: JSON.stringify(typeof input === 'string' ? { rawText: input } : input),
    }),
  createRepair: (payload: Record<string, unknown>) =>
    apiFetch<{ repair: Repair }>('/api/repairs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getPayPeriods: () => apiFetch<{ periods: PayPeriod[] }>('/api/pay/periods'),
  approvePayPeriod: (id: string) =>
    apiFetch<{ period: PayPeriod }>(`/api/pay/periods/${id}/approve`, { method: 'POST' }),
  fixShifts: () => apiFetch<{ period: PayPeriod }>('/api/simulator/fix-shifts', { method: 'POST' }),
  getAudit: (q = '') =>
    apiFetch<{ auditLog: AuditEntry[]; jobRuns: JobRun[] }>(`/api/audit?q=${encodeURIComponent(q)}`),
  runJob: (name: 'daily' | 'weekly' | 'spare') =>
    apiFetch<{ jobRun: JobRun }>(`/api/jobs/run/${name}`, { method: 'POST' }),
  toggleColdSnap: () => apiFetch<{ coldSnapOffsetF: number }>('/api/simulator/cold-snap', { method: 'POST' }),
  resetDemo: () => apiFetch<{ reset: boolean }>('/api/simulator/reset', { method: 'POST' }),
  updateAutonomy: (autonomy: Partial<AutonomySettings>) =>
    apiFetch<{ autonomy: AutonomySettings }>('/api/settings/autonomy', {
      method: 'PATCH',
      body: JSON.stringify(autonomy),
    }),
};
