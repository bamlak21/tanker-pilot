import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type {
  Alert,
  Approval,
  AuditEntry,
  AutonomySettings,
  Customer,
  Depot,
  Driver,
  JobRun,
  Order,
  OutboundMessage,
  PayPeriod,
  Plan,
  Rental,
  Repair,
  Shift,
  Site,
  Tank,
  TankReading,
  Truck,
} from '@tankerpilot/shared';

export interface DatabaseState {
  depot: Depot;
  customers: Customer[];
  sites: Site[];
  tanks: Tank[];
  tankReadings: TankReading[];
  orders: Order[];
  trucks: Truck[];
  rentals: Rental[];
  drivers: Driver[];
  shifts: Shift[];
  plans: Plan[];
  repairs: Repair[];
  approvals: Approval[];
  messages: OutboundMessage[];
  payPeriods: PayPeriod[];
  alerts: Alert[];
  jobRuns: JobRun[];
  auditLog: AuditEntry[];
  autonomy: AutonomySettings;
  coldSnapOffsetF: number;
}

export const sseEmitter = new EventEmitter();

export function emitSseEvent(event: string, data: unknown): void {
  sseEmitter.emit('sse', { event, data, time: new Date().toISOString() });
}

const DEFAULT_DATA_FILE = path.resolve(process.cwd(), '.data/tankerpilot.json');

export class LocalStore {
  private state: DatabaseState;
  private filePath: string;
  private persistEnabled: boolean;

  constructor(initialState: DatabaseState, filePath = DEFAULT_DATA_FILE, persistEnabled = true) {
    this.filePath = filePath;
    this.persistEnabled = persistEnabled;
    if (persistEnabled && fs.existsSync(filePath)) {
      try {
        const raw = fs.readFileSync(filePath, 'utf8');
        this.state = JSON.parse(raw) as DatabaseState;
        return;
      } catch {
        // Fall through to initialState
      }
    }
    this.state = initialState;
    this.save();
  }

  get data(): DatabaseState {
    return this.state;
  }

  replaceAll(next: DatabaseState): void {
    this.state = next;
    this.save();
  }

  save(): void {
    if (!this.persistEnabled) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  addAudit(entry: Omit<AuditEntry, 'id' | 'time'>): AuditEntry {
    const full: AuditEntry = {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      time: new Date().toISOString(),
      ...entry,
    };
    this.state.auditLog.unshift(full);
    if (this.state.auditLog.length > 500) {
      this.state.auditLog = this.state.auditLog.slice(0, 500);
    }
    this.save();
    return full;
  }
}
