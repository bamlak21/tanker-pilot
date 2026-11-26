import type {
  AutonomySettings,
  Customer,
  Depot,
  Driver,
  FuelProduct,
  Order,
  Rental,
  Repair,
  Shift,
  Site,
  Tank,
  TankReading,
  Truck,
} from '@tankerpilot/shared';
import type { DatabaseState } from './store/db.js';
import { computeHdd } from './engines/forecast.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSeededState(seed = 2026): DatabaseState {
  const rng = mulberry32(seed);
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  const depot: Depot = {
    id: 'depot_main',
    name: 'Metro Fuel Terminal',
    address: '4200 Terminal Pkwy, Denver, CO',
    lat: 39.7792,
    lng: -104.9603,
  };

  const trucks: Truck[] = [
    {
      id: 'trk_1',
      plate: 'CO-TP101',
      name: 'Tanker 1 (Owned)',
      ownership: 'owned',
      compartments: [{ id: 'c1', capacityGal: 3000 }, { id: 'c2', capacityGal: 2000 }],
      allowedProducts: ['diesel', 'heating_oil'],
      costPerMileCents: 215,
      fixedDailyCostCents: 18000,
      vehicleValueCents: 14500000,
      maxLengthFt: 40,
      status: 'AVAILABLE',
      odometer: 91200,
      lat: depot.lat,
      lng: depot.lng,
    },
    {
      id: 'trk_2',
      plate: 'CO-TP102',
      name: 'Tanker 2 (Owned)',
      ownership: 'owned',
      compartments: [{ id: 'c1', capacityGal: 2500 }, { id: 'c2', capacityGal: 2500 }],
      allowedProducts: ['diesel', 'gasoline', 'heating_oil'],
      costPerMileCents: 225,
      fixedDailyCostCents: 18500,
      vehicleValueCents: 15000000,
      maxLengthFt: 42,
      status: 'AVAILABLE',
      odometer: 78400,
      lat: depot.lat + 0.01,
      lng: depot.lng - 0.01,
    },
    {
      id: 'trk_3',
      plate: 'CO-TP103',
      name: 'Tanker 3 (Owned)',
      ownership: 'owned',
      compartments: [{ id: 'c1', capacityGal: 2000 }, { id: 'c2', capacityGal: 2000 }, { id: 'c3', capacityGal: 1000 }],
      allowedProducts: ['diesel', 'gasoline'],
      costPerMileCents: 230,
      fixedDailyCostCents: 19000,
      vehicleValueCents: 11000000,
      maxLengthFt: 38,
      status: 'AVAILABLE',
      odometer: 142000,
      lat: depot.lat - 0.015,
      lng: depot.lng + 0.02,
    },
    {
      id: 'trk_4',
      plate: 'CO-TP104',
      name: 'Tanker 4 (Owned)',
      ownership: 'owned',
      compartments: [{ id: 'c1', capacityGal: 4000 }],
      allowedProducts: ['heating_oil', 'diesel'],
      costPerMileCents: 210,
      fixedDailyCostCents: 17500,
      vehicleValueCents: 4200000, // older truck for replacement flag demo
      maxLengthFt: 36,
      status: 'AVAILABLE',
      odometer: 215400,
      lat: depot.lat,
      lng: depot.lng,
    },
    {
      id: 'trk_5',
      plate: 'CO-TP201',
      name: 'Tanker 5 (Leased)',
      ownership: 'leased',
      compartments: [{ id: 'c1', capacityGal: 3000 }, { id: 'c2', capacityGal: 2500 }],
      allowedProducts: ['diesel', 'gasoline', 'heating_oil'],
      costPerMileCents: 235,
      fixedDailyCostCents: 25500,
      vehicleValueCents: 16000000,
      maxLengthFt: 42,
      status: 'AVAILABLE',
      odometer: 44100,
      lat: depot.lat,
      lng: depot.lng,
      leaseIncludesRepairs: true,
    },
    {
      id: 'trk_6',
      plate: 'CO-TP202',
      name: 'Tanker 6 (Leased)',
      ownership: 'leased',
      compartments: [{ id: 'c1', capacityGal: 2500 }, { id: 'c2', capacityGal: 2500 }],
      allowedProducts: ['diesel', 'heating_oil'],
      costPerMileCents: 240,
      fixedDailyCostCents: 25000,
      vehicleValueCents: 15500000,
      maxLengthFt: 40,
      status: 'AVAILABLE',
      odometer: 39800,
      lat: depot.lat,
      lng: depot.lng,
      leaseIncludesRepairs: false,
    },
    {
      id: 'trk_7',
      plate: 'CO-TP301',
      name: 'Tanker 7 (Rented)',
      ownership: 'rented',
      compartments: [{ id: 'c1', capacityGal: 3500 }],
      allowedProducts: ['diesel', 'heating_oil'],
      costPerMileCents: 255,
      fixedDailyCostCents: 35000,
      vehicleValueCents: 0,
      maxLengthFt: 40,
      status: 'AVAILABLE',
      odometer: 61500,
      lat: depot.lat,
      lng: depot.lng,
    },
    {
      id: 'trk_8',
      plate: 'CO-TP302',
      name: 'Tanker 8 (Rented)',
      ownership: 'rented',
      compartments: [{ id: 'c1', capacityGal: 2500 }, { id: 'c2', capacityGal: 1500 }],
      allowedProducts: ['gasoline', 'diesel'],
      costPerMileCents: 260,
      fixedDailyCostCents: 36000,
      vehicleValueCents: 0,
      maxLengthFt: 35,
      status: 'AVAILABLE',
      odometer: 52300,
      lat: depot.lat,
      lng: depot.lng,
    },
  ];

  const rentals: Rental[] = [
    {
      id: 'ren_1',
      truckId: 'trk_7',
      vendor: 'Summit Fleet Rentals',
      dailyRateCents: 35000,
      deliveryFeeCents: 15000,
      pickupFeeCents: 15000,
      leadTimeDays: 1,
      start: new Date(now.getTime() - 10 * 86400_000).toISOString().slice(0, 10),
      end: new Date(now.getTime() + 5 * 86400_000).toISOString().slice(0, 10),
      status: 'active',
    },
  ];

  const driverNames = [
    'Alex Rivera',
    'Jordan Chen',
    'Marcus Vance',
    'Elena Rostova',
    'Devon Brooks',
    'Samira Patel',
    'Carlos Mendez',
    'Hannah Kowalski',
  ];

  const drivers: Driver[] = driverNames.map((name, idx) => ({
    id: `drv_${idx + 1}`,
    name,
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@tankerpilot.local`,
    payRules: {
      hourlyRateCents: 2200 + (idx % 3) * 150,
      overtimeMultiplier: 1.5,
      tripBonusCents: 1200,
      volumeBonusCentsPer1000Gal: 500,
      nightDiffCentsPerHour: 250,
      minShiftPayCents: 10000,
      validFrom: '2026-01-01',
    },
    weeklyHourLimit: 60,
    hoursWorkedThisWeek: 24 + (idx % 4) * 5,
    drivingHoursToday: 0,
    dutyHoursToday: 0,
    licenseExpiry: idx === 7 ? new Date(now.getTime() + 18 * 86400_000).toISOString().slice(0, 10) : '2028-05-01',
    status: 'ACTIVE',
    avg8WeekOvertimeHours: 4,
  }));

  const customerTemplates = [
    'Hargrove Construction',
    'Pine Street Logistics',
    'Front Range Heating Co-op',
    'Summit Aggregate Quarry',
    'Mile High Concrete',
    'Aurora Cold Storage',
    'Red Rocks Greenhouse',
    'Centennial Transit Yard',
    'Lakewood Hospital Campus',
    'Boulder Ridge Farms',
    'Thornton Municipal Fleet',
    'Arvada Paving & Asphalt',
    'Littleton School District',
    'Commerce City Warehouse',
    'Golden Valley Dairy',
  ];

  const customers: Customer[] = customerTemplates.map((name, i) => ({
    id: `cust_${i + 1}`,
    name,
    contactName: `Ops Manager ${i + 1}`,
    contactEmail: `orders+${i + 1}@${name.toLowerCase().replace(/[^a-z]/g, '')}.example.com`,
    contactPhone: `303-555-01${String(i + 10).padStart(2, '0')}`,
    billingTerms: i % 2 === 0 ? 'Net 30' : 'Net 15',
  }));

  const siteNames = [
    'Hargrove Yard', 'Hargrove North Pit',
    'Pine Street Depot', 'Pine Street Annex',
    'Front Range Main', 'Front Range West',
    'Summit Quarry East', 'Summit Crusher Site',
    'Mile High Plant 1', 'Mile High Plant 2',
    'Aurora Dock A', 'Aurora Dock B',
    'Red Rocks Boiler House', 'Red Rocks Nursery',
    'Centennial Bus Barn', 'Centennial Maintenance',
    'Lakewood Backup Gen', 'Lakewood Central Plant',
    'Boulder Ridge Barn', 'Boulder Ridge Silo',
    'Thornton Public Works', 'Thornton Parks Yard',
    'Arvada Asphalt Plant', 'Arvada Staging Lot',
    'Littleton Bus Garage', 'Littleton High Boiler',
    'Commerce Hub 1', 'Commerce Hub 2',
    'Golden Valley Creamery', 'Golden Valley Cold Barn',
  ];

  const sites: Site[] = siteNames.map((name, idx) => {
    const angle = (idx / siteNames.length) * Math.PI * 2;
    const radius = 0.04 + rng() * 0.14;
    return {
      id: `site_${idx + 1}`,
      customerId: customers[Math.floor(idx / 2)].id,
      name,
      address: `${100 + idx * 35} Metro Industrial Blvd, Denver, CO`,
      lat: Math.round((depot.lat + Math.sin(angle) * radius) * 10000) / 10000,
      lng: Math.round((depot.lng + Math.cos(angle) * radius * 1.25) * 10000) / 10000,
      accessWindowStart: idx % 4 === 0 ? '07:00' : '06:00',
      accessWindowEnd: idx % 5 === 0 ? '16:30' : '18:30',
      maxTruckLengthFt: idx > 0 && idx % 7 === 0 ? 38 : 45,
    };
  });

  const products: FuelProduct[] = ['diesel', 'heating_oil', 'gasoline'];
  const tanks: Tank[] = [];
  const tankReadings: TankReading[] = [];

  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    const product = products[i % 3];
    const capacityGal = i % 3 === 0 ? 4000 : i % 3 === 1 ? 2500 : 3000;
    const reserveGal = Math.round(capacityGal * 0.15);
    const baseUse = 25 + Math.round(rng() * 35);
    const kFactor = product === 'heating_oil' ? 5 + Math.round(rng() * 4) : 1.5 + Math.round(rng() * 2);

    // Make a few tanks intentionally low so predictive refill lights up immediately!
    let level = Math.round(capacityGal * (0.45 + rng() * 0.4));
    if (i === 2 || i === 5 || i === 12) {
      level = Math.round(reserveGal + 140 + rng() * 180);
    }
    if (i === 8) {
      level = Math.round(capacityGal * 0.08); // critical < 10%
    }

    const tankId = `tank_${i + 1}`;
    const stale = i === 14;
    const lastReadingAt = new Date(now.getTime() - (stale ? 30 : 1) * 3600_000).toISOString();

    tanks.push({
      id: tankId,
      siteId: site.id,
      product,
      capacityGal,
      reserveGal,
      lastLevelGal: level,
      lastReadingAt,
      baseUseGalPerDay: baseUse,
      kFactor,
      residualP80: 12,
      confidence: i === 19 ? 'low' : 'high',
      sensorStale: stale,
    });

    // Generate 60 days of readings backwards
    let simLevel = level;
    for (let d = 0; d < 60; d++) {
      const t = new Date(now.getTime() - d * 86400_000);
      if (stale && d === 0) continue;
      tankReadings.push({
        id: `rd_${tankId}_${d}`,
        tankId,
        time: t.toISOString(),
        levelGal: Math.round(simLevel),
        source: 'sensor',
      });
      const tempF = 44 + Math.sin(d * 0.3) * 10;
      const dailyUse = baseUse + kFactor * computeHdd(tempF);
      simLevel += dailyUse;
      if (simLevel > capacityGal * 0.92) {
        simLevel = capacityGal * 0.35; // simulated prior delivery
      }
    }
  }

  const orders: Order[] = [
    {
      id: 'ord_seed_1',
      customerId: 'cust_1',
      siteId: 'site_1',
      tankId: 'tank_1',
      product: 'diesel',
      quantityGal: 1800,
      deadline: `${todayStr}T16:00:00.000Z`,
      priority: 'urgent',
      source: 'email',
      state: 'READY',
      rawText: 'Need 1,800 gal diesel at Hargrove Yard before 4pm today. Gate opens at 7.',
      version: 1,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
    {
      id: 'ord_seed_2',
      customerId: 'cust_2',
      siteId: 'site_3',
      tankId: 'tank_3',
      product: 'gasoline',
      quantityGal: 1200,
      deadline: `${todayStr}T17:30:00.000Z`,
      priority: 'normal',
      source: 'manual',
      state: 'READY',
      version: 1,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
    {
      id: 'ord_seed_3',
      customerId: 'cust_3',
      siteId: 'site_5',
      tankId: 'tank_5',
      product: 'heating_oil',
      quantityGal: 1500,
      deadline: `${todayStr}T17:00:00.000Z`,
      priority: 'urgent',
      source: 'email',
      state: 'READY',
      version: 1,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
    {
      id: 'ord_seed_4',
      customerId: 'cust_4',
      siteId: 'site_7',
      tankId: 'tank_7',
      product: 'diesel',
      quantityGal: 2200,
      deadline: `${todayStr}T18:00:00.000Z`,
      priority: 'normal',
      source: 'manual',
      state: 'READY',
      version: 1,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
  ];

  // Historical repairs (including repeat failure + high spend on trk_4)
  const repairs: Repair[] = [
    {
      id: 'rep_1',
      truckId: 'trk_4',
      date: new Date(now.getTime() - 45 * 86400_000).toISOString().slice(0, 10),
      invoiceNumber: 'INV-8821',
      component: 'Hydraulic Pump',
      description: 'Replaced hydraulic pump seal and manifold',
      partsCents: 750000,
      laborCents: 450000,
      totalCents: 1200000,
      downtimeDays: 3,
      odometer: 211000,
      source: 'manual',
    },
    {
      id: 'rep_2',
      truckId: 'trk_4',
      date: new Date(now.getTime() - 12 * 86400_000).toISOString().slice(0, 10),
      invoiceNumber: 'INV-9044',
      component: 'Hydraulic Pump',
      description: 'Full hydraulic pump assembly replacement',
      partsCents: 820000,
      laborCents: 380000,
      totalCents: 1200000,
      downtimeDays: 4,
      odometer: 215100,
      source: 'ai_invoice',
      confidence: 'high',
    },
    {
      id: 'rep_3',
      truckId: 'trk_1',
      date: new Date(now.getTime() - 25 * 86400_000).toISOString().slice(0, 10),
      invoiceNumber: 'INV-8910',
      component: 'Brake Calipers',
      description: 'Front axle brake pads and calipers',
      partsCents: 95000,
      laborCents: 65000,
      totalCents: 160000,
      downtimeDays: 1,
      odometer: 89500,
      source: 'manual',
    },
  ];

  // Shifts for current week (Monday -> Friday)
  const monday = new Date(now);
  const dayOfWeek = (monday.getUTCDay() + 6) % 7;
  monday.setUTCDate(monday.getUTCDate() - dayOfWeek);
  monday.setUTCHours(0, 0, 0, 0);

  const shifts: Shift[] = [];
  for (let dIdx = 0; dIdx < drivers.length; dIdx++) {
    const drv = drivers[dIdx];
    for (let day = 0; day < 5; day++) {
      const shDate = new Date(monday.getTime() + day * 86400_000);
      const dStr = shDate.toISOString().slice(0, 10);
      const hours = dIdx === 0 && day === 4 ? 10 : dIdx === 2 && day === 3 ? 11 : 8.5;
      const startIso = `${dStr}T07:00:00.000Z`;
      const endMs = new Date(startIso).getTime() + hours * 3600_000;

      // Introduce intentional flags for demo: driver 3 missing end time on Friday, driver 4 GPS mismatch
      const missingEnd = dIdx === 3 && day === 4;
      const gpsHours = dIdx === 4 && day === 2 ? 5.2 : hours;

      shifts.push({
        id: `sh_${drv.id}_${day}`,
        driverId: drv.id,
        truckId: trucks[dIdx % trucks.length].id,
        start: startIso,
        end: missingEnd ? undefined : new Date(endMs).toISOString(),
        drivingHours: hours - 1,
        gpsHours,
        gallonsDelivered: 3200 + ((dIdx + day) % 3) * 800,
        tripsCount: 2,
      });
    }
  }

  const autonomy: AutonomySettings = {
    createDraftRefillOrder: 'auto_act',
    buildDraftPlan: 'auto_act',
    approveAndSendPlan: 'approve_then_act',
    customerEtaMessage: 'approve_then_act',
    calendarEventsAfterPlan: 'auto_act',
    rentalRequestVendor: 'approve_then_act',
    criticalLowTankAlert: 'auto_act',
    payFileAndEmails: 'approve_then_act',
  };

  return {
    depot,
    customers,
    sites,
    tanks,
    tankReadings,
    orders,
    trucks,
    rentals,
    drivers,
    shifts,
    plans: [],
    repairs,
    approvals: [],
    messages: [],
    payPeriods: [],
    alerts: [],
    jobRuns: [],
    auditLog: [
      {
        id: 'aud_seed',
        time: now.toISOString(),
        actorType: 'job',
        actorId: 'seed',
        action: 'SYSTEM_SEEDED',
        entityType: 'system',
        entityId: 'tankerpilot',
        changeSummary: 'Seeded 8 trucks, 8 drivers, 15 customers, 30 sites, 30 tanks, 60-day history',
        reason: 'Initial demo dataset',
      },
    ],
    autonomy,
    coldSnapOffsetF: 0,
  };
}
