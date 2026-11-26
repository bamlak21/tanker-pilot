import { z } from 'zod';

export const UserRoleSchema = z.enum(['dispatcher', 'manager', 'viewer']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const FuelProductSchema = z.enum(['diesel', 'gasoline', 'heating_oil']);
export type FuelProduct = z.infer<typeof FuelProductSchema>;

export const ConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const OrderStateSchema = z.enum([
  'RECEIVED',
  'PARSED',
  'NEEDS_INFO',
  'READY',
  'PLANNED',
  'PENDING_APPROVAL',
  'APPROVED',
  'DISPATCHED',
  'DELIVERED',
  'CANCELLED',
  'FAILED',
  'EXPIRED',
]);
export type OrderState = z.infer<typeof OrderStateSchema>;

export const OrderSourceSchema = z.enum(['email', 'auto', 'manual']);
export type OrderSource = z.infer<typeof OrderSourceSchema>;

export const OrderPrioritySchema = z.enum(['urgent', 'normal', 'low']);
export type OrderPriority = z.infer<typeof OrderPrioritySchema>;

export const TruckOwnershipSchema = z.enum(['owned', 'leased', 'rented']);
export type TruckOwnership = z.infer<typeof TruckOwnershipSchema>;

export const TruckStatusSchema = z.enum(['AVAILABLE', 'IN_ROUTE', 'IN_REPAIR', 'OUT_OF_SERVICE']);
export type TruckStatus = z.infer<typeof TruckStatusSchema>;

export const AutonomyLevelSchema = z.enum(['suggest_only', 'approve_then_act', 'auto_act']);
export type AutonomyLevel = z.infer<typeof AutonomyLevelSchema>;

export const ApprovalStateSchema = z.enum(['pending', 'approved', 'rejected', 'expired']);
export type ApprovalState = z.infer<typeof ApprovalStateSchema>;

export const PlanStateSchema = z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'EXPIRED', 'DISPATCHED']);
export type PlanState = z.infer<typeof PlanStateSchema>;

export interface Customer {
  id: string;
  name: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingTerms: string;
}

export interface Site {
  id: string;
  customerId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  accessWindowStart: string; // HH:mm
  accessWindowEnd: string;   // HH:mm
  maxTruckLengthFt: number;
}

export interface Tank {
  id: string;
  siteId: string;
  product: FuelProduct;
  capacityGal: number;
  reserveGal: number;
  lastLevelGal: number;
  lastReadingAt: string;
  baseUseGalPerDay: number; // a
  kFactor: number;          // k (gal per HDD)
  residualP80: number;
  confidence: Confidence;
  sensorStale?: boolean;
}

export interface TankReading {
  id: string;
  tankId: string;
  time: string;
  levelGal: number;
  source: 'sensor' | 'manual' | 'simulator';
  isDelivery?: boolean;
}

export interface Order {
  id: string;
  customerId: string;
  siteId: string;
  tankId?: string;
  product: FuelProduct;
  quantityGal: number;
  originalQuantityText?: string;
  deadline: string; // ISO
  priority: OrderPriority;
  source: OrderSource;
  state: OrderState;
  rawText?: string;
  parseConfidence?: Record<string, Confidence>;
  missingFields?: string[];
  promptInjectionFlagged?: boolean;
  idempotencyKey?: string;
  notes?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Compartment {
  id: string;
  capacityGal: number;
}

export interface Truck {
  id: string;
  plate: string;
  name: string;
  ownership: TruckOwnership;
  compartments: Compartment[];
  allowedProducts: FuelProduct[];
  costPerMileCents: number;
  fixedDailyCostCents: number;
  vehicleValueCents: number;
  maxLengthFt: number;
  status: TruckStatus;
  odometer: number;
  lat: number;
  lng: number;
  returnDate?: string;
  leaseIncludesRepairs?: boolean;
}

export interface Rental {
  id: string;
  truckId: string;
  vendor: string;
  dailyRateCents: number;
  deliveryFeeCents: number;
  pickupFeeCents: number;
  leadTimeDays: number;
  start: string;
  end: string;
  status: 'active' | 'returned' | 'quoted';
}

export interface PayRules {
  hourlyRateCents: number;
  overtimeMultiplier: number; // 1.5
  tripBonusCents: number;
  volumeBonusCentsPer1000Gal: number;
  nightDiffCentsPerHour: number;
  minShiftPayCents: number;
  validFrom: string;
}

export interface Driver {
  id: string;
  name: string;
  email: string;
  payRules: PayRules;
  weeklyHourLimit: number;
  hoursWorkedThisWeek: number;
  drivingHoursToday: number;
  dutyHoursToday: number;
  licenseExpiry: string;
  status: 'ACTIVE' | 'OFF_DUTY';
  avg8WeekOvertimeHours: number;
}

export interface Shift {
  id: string;
  driverId: string;
  truckId: string;
  routeId?: string;
  start: string;
  end?: string;
  drivingHours: number;
  gpsHours: number;
  gallonsDelivered: number;
  tripsCount: number;
  isNightShift?: boolean;
}

export interface CompartmentAllocation {
  compartmentId: string;
  product: FuelProduct;
  gallons: number;
}

export interface RouteStop {
  sequence: number;
  orderId: string;
  siteId: string;
  siteName: string;
  lat: number;
  lng: number;
  product: FuelProduct;
  quantityGal: number;
  allocations: CompartmentAllocation[];
  eta: string;
  departureTime: string;
  serviceMinutes: number;
  lateMinutes: number;
  distanceFromPrevMiles: number;
  driveMinutesFromPrev: number;
}

export interface PlannedRoute {
  id: string;
  planId: string;
  tripNumber: 1 | 2;
  truckId: string;
  truckName: string;
  driverId: string;
  driverName: string;
  stops: RouteStop[];
  geometry: [number, number][]; // [lat, lng]
  distanceMiles: number;
  durationMinutes: number;
  drivingMinutes: number;
  dutyMinutes: number;
  costCents: number;
  gallonsDelivered: number;
}

export interface ValidationResult {
  valid: boolean;
  violations: string[];
}

export interface UnassignedOrder {
  orderId: string;
  reason: string;
}

export interface Plan {
  id: string;
  date: string;
  objectiveValue: number;
  baselineDistanceMiles: number;
  baselineCostCents: number;
  totalDistanceMiles: number;
  totalCostCents: number;
  routes: PlannedRoute[];
  unassignedOrders: UnassignedOrder[];
  explanation: string;
  explanationGrounded: boolean;
  approximateMatrix: boolean;
  validationResult: ValidationResult;
  state: PlanState;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Repair {
  id: string;
  truckId: string;
  date: string;
  invoiceNumber: string;
  component: string;
  description: string;
  partsCents: number;
  laborCents: number;
  totalCents: number;
  downtimeDays: number;
  odometer: number;
  source: 'ai_invoice' | 'manual';
  confidence?: Confidence;
  flaggedAnomaly?: boolean;
}

export interface Approval {
  id: string;
  type: 'plan_dispatch' | 'rental_request' | 'customer_eta' | 'pay_period';
  targetId: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  versionHash: string;
  state: ApprovalState;
  requestedAt: string;
  expiresAt: string;
  decidedBy?: string;
  decidedAt?: string;
  reason?: string;
}

export interface OutboundMessage {
  id: string;
  type: 'driver_manifest' | 'customer_eta' | 'rental_request' | 'pay_summary' | 'daily_summary';
  channel: 'email' | 'calendar';
  recipient: string;
  subject: string;
  body: string;
  state: 'draft' | 'sent' | 'failed';
  idempotencyKey: string;
  providerId?: string;
  createdAt: string;
  sentAt?: string;
  calendarStart?: string;
  calendarEnd?: string;
}

export interface PayLine {
  driverId: string;
  driverName: string;
  regularHours: number;
  overtimeHours: number;
  trips: number;
  gallons: number;
  regularPayCents: number;
  overtimePayCents: number;
  tripBonusCents: number;
  volumeBonusCents: number;
  nightDiffCents: number;
  grossPayCents: number;
  flags: string[];
}

export interface PayPeriod {
  id: string;
  start: string;
  end: string;
  state: 'DRAFT' | 'APPROVED';
  lines: PayLine[];
  totalGrossCents: number;
  approvedBy?: string;
  approvedAt?: string;
  createdAt: string;
}

export interface Alert {
  id: string;
  type: 'low_tank' | 'stale_sensor' | 'cost_anomaly' | 'license_expiry' | 'job_failure' | 'prompt_injection';
  severity: 'critical' | 'warning' | 'info';
  referenceId: string;
  title: string;
  message: string;
  state: 'open' | 'acknowledged' | 'resolved';
  createdAt: string;
}

export interface JobStepResult {
  name: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  message?: string;
  durationMs?: number;
}

export interface JobRun {
  id: string;
  name: 'daily' | 'weekly' | 'spare';
  date: string;
  lockKey: string;
  leaseExpiresAt: string;
  state: 'running' | 'completed' | 'partial_failure' | 'failed';
  steps: JobStepResult[];
  startedAt: string;
  finishedAt?: string;
}

export interface AuditEntry {
  id: string;
  time: string;
  actorType: 'user' | 'agent' | 'job';
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  changeSummary: string;
  reason: string;
  promptVersion?: string;
}

export interface AutonomySettings {
  createDraftRefillOrder: AutonomyLevel;
  buildDraftPlan: AutonomyLevel;
  approveAndSendPlan: AutonomyLevel;
  customerEtaMessage: AutonomyLevel;
  calendarEventsAfterPlan: AutonomyLevel;
  rentalRequestVendor: AutonomyLevel;
  criticalLowTankAlert: AutonomyLevel;
  payFileAndEmails: AutonomyLevel; // always approve_then_act
}

export interface Depot {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
}

export interface TankForecastResult {
  tankId: string;
  siteId: string;
  siteName: string;
  customerName: string;
  product: FuelProduct;
  capacityGal: number;
  reserveGal: number;
  currentLevelGal: number;
  baseUseGalPerDay: number;
  kFactor: number;
  predictedUsePerDay: number;
  daysLeft: number;
  confidence: Confidence;
  needsOrder: boolean;
  isCritical: boolean;
  suggestedOrderGal: number;
  sensorStale: boolean;
  avgForecastTempF: number;
  dailyForecast: Array<{ date: string; tempF: number; hdd: number; expectedUseGal: number; projectedLevelGal: number }>;
}

export interface TruckCostReport {
  truckId: string;
  truckName: string;
  plate: string;
  ownership: TruckOwnership;
  status: TruckStatus;
  milesDriven: number;
  gallonsDelivered: number;
  fixedCostCents: number;
  fuelCostCents: number;
  repairCostCents: number;
  rentalCostCents: number;
  totalCostCents: number;
  costPerMileCents: number;
  costPerGallonCents: number;
  flags: string[];
  replacementCandidate: boolean;
}

export interface BreakdownOptionComparison {
  option: 'repair' | 'rent' | 'reassign';
  label: string;
  directCostCents: number;
  plannerCostCents: number;
  totalCostCents: number;
  bestCaseCostCents: number;
  worstCaseCostCents: number;
  lateUrgentOrders: number;
  unassignedOrders: number;
  recommended: boolean;
  summary: string;
}

// Request Zod Schemas
export const ParseOrderRequestSchema = z.object({
  rawText: z.string().min(3).max(20000),
});

export const CreateOrderRequestSchema = z.object({
  customerId: z.string().min(1),
  siteId: z.string().min(1),
  tankId: z.string().optional(),
  product: FuelProductSchema,
  quantityGal: z.number().positive(),
  originalQuantityText: z.string().optional(),
  deadline: z.string().min(1),
  priority: OrderPrioritySchema.default('normal'),
  source: OrderSourceSchema.default('manual'),
  rawText: z.string().optional(),
  notes: z.string().optional(),
  promptInjectionFlagged: z.boolean().optional(),
});

export const CreatePlanRequestSchema = z.object({
  date: z.string().min(1),
  orderIds: z.array(z.string()).optional(),
});

export const PatchPlanRequestSchema = z.object({
  version: z.number().int().positive(),
  moveStop: z
    .object({
      orderId: z.string(),
      fromRouteId: z.string(),
      toRouteId: z.string(),
      toIndex: z.number().int().min(0),
    })
    .optional(),
  reassignTruck: z
    .object({
      routeId: z.string(),
      newTruckId: z.string(),
    })
    .optional(),
});

export const ApprovalDecisionSchema = z.object({
  reason: z.string().max(1000).optional(),
});

export const TruckEventRequestSchema = z.object({
  status: TruckStatusSchema,
  reason: z.string().min(1).max(500),
  estimatedDowntimeDays: z.number().int().min(1).max(60).optional(),
  estimatedRepairCostCents: z.number().int().min(0).optional(),
});

export const BreakdownOptionsRequestSchema = z.object({
  downtimeDays: z.number().int().min(1).max(30).default(4),
  repairCostCents: z.number().int().min(0).default(280000),
  rentalDailyRateCents: z.number().int().min(0).default(35000),
  rentalDeliveryFeeCents: z.number().int().min(0).default(15000),
  rentalPickupFeeCents: z.number().int().min(0).default(15000),
  rentalLeadTimeDays: z.number().int().min(0).max(7).default(1),
});

export const ParseRepairRequestSchema = z
  .object({
    rawText: z.string().max(50000).optional(),
    fileBase64: z.string().max(15_000_000).optional(),
    mimeType: z.string().max(120).optional(),
    fileName: z.string().max(260).optional(),
  })
  .refine(
    (v) => (v.rawText && v.rawText.trim().length >= 3) || (v.fileBase64 && v.fileBase64.length >= 4),
    { message: 'Provide either invoice text (min 3 chars) or an uploaded PDF/text file.' }
  );

export const CreateRepairRequestSchema = z.object({
  truckId: z.string().min(1),
  date: z.string().min(1),
  invoiceNumber: z.string().min(1),
  component: z.string().min(1),
  description: z.string().default(''),
  partsCents: z.number().int().min(0),
  laborCents: z.number().int().min(0),
  totalCents: z.number().int().min(0),
  downtimeDays: z.number().int().min(0),
  odometer: z.number().int().min(0),
  source: z.enum(['ai_invoice', 'manual']).default('manual'),
  confidence: ConfidenceSchema.optional(),
});

export const CreateSiteRequestSchema = z.object({
  customerName: z.string().min(2).max(120),
  contactName: z.string().min(1).max(120).optional(),
  contactEmail: z.string().email().optional(),
  siteName: z.string().min(2).max(120),
  address: z.string().min(3).max(250),
  product: FuelProductSchema.default('diesel'),
  tankCapacityGal: z.number().positive().default(4000),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export const UpdateCustomerRequestSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  contactName: z.string().min(1).max(120).optional(),
  contactEmail: z.string().email().optional(),
  contactPhone: z.string().min(3).max(40).optional(),
  billingTerms: z.string().min(1).max(40).optional(),
});

export const UpdateDriverRequestSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  email: z.string().email().optional(),
  status: z.enum(['ACTIVE', 'OFF_DUTY']).optional(),
  licenseExpiry: z.string().min(4).max(30).optional(),
});

export const CreateDriverRequestSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  hourlyRateDollars: z.number().positive().default(24),
  weeklyHourLimit: z.number().int().min(10).max(80).default(60),
  licenseExpiry: z.string().default('2028-06-01'),
});

export const PatchAlertRequestSchema = z.object({
  state: z.enum(['open', 'acknowledged', 'resolved']),
});

export interface OrderAvailabilityPreview {
  status: 'available' | 'split_required' | 'unavailable';
  summary: string;
  compatibleTruckCount: number;
  availableTruckCount: number;
  combinableInRouteCount: number;
  maxSingleTruckCapacityGal: number;
  totalAvailableCapacityGal: number;
  reasons: string[];
}

export const CheckOrderAvailabilityRequestSchema = z.object({
  siteId: z.string().optional(),
  product: z.enum(['diesel', 'heating_oil', 'gasoline']).optional(),
  quantityGal: z.number().positive().optional(),
  deadline: z.string().optional(),
});

export const TelemetryIngestSchema = z.object({
  readings: z
    .array(
      z.object({
        tankId: z.string(),
        levelGal: z.number(),
        time: z.string().optional(),
      })
    )
    .optional(),
  truckPositions: z
    .array(
      z.object({
        truckId: z.string(),
        lat: z.number(),
        lng: z.number(),
        odometer: z.number().optional(),
      })
    )
    .optional(),
});
