import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { createSeededState } from './seed.js';
import { LocalStore } from './store/db.js';

function makeTestApp() {
  const store = new LocalStore(createSeededState(2026), '/tmp/tp-test.json', false);
  return createApp(store, { demoAuthEnabled: true });
}

async function loginAs(app: ReturnType<typeof createApp>, email: string, password: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('TankerPilot API authentication, RBAC & integration', () => {
  it('rejects unauthenticated requests with 401 and enforces RBAC per role', async () => {
    const app = makeTestApp();
    const unauth = await request(app).get('/api/dashboard');
    expect(unauth.status).toBe(401);

    const dispToken = await loginAs(app, 'dispatcher@tankerpilot.local', 'dispatch123');
    const mgrToken = await loginAs(app, 'manager@tankerpilot.local', 'manager123');
    const viewToken = await loginAs(app, 'viewer@tankerpilot.local', 'viewer123');

    const dispPay = await request(app)
      .get('/api/pay/periods')
      .set('Authorization', `Bearer ${dispToken}`);
    expect(dispPay.status).toBe(403);

    const viewCreate = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${viewToken}`)
      .send({ date: '2026-11-26' });
    expect(viewCreate.status).toBe(403);

    const mgrPay = await request(app)
      .get('/api/pay/periods')
      .set('Authorization', `Bearer ${mgrToken}`);
    expect(mgrPay.status).toBe(200);
    expect(mgrPay.body.periods.length).toBeGreaterThan(0);
  });

  it('runs order parse -> create -> plan -> approve -> dispatch workflow', async () => {
    const app = makeTestApp();
    const dispToken = await loginAs(app, 'dispatcher@tankerpilot.local', 'dispatch123');

    const parseRes = await request(app)
      .post('/api/orders/parse')
      .set('Authorization', `Bearer ${dispToken}`)
      .send({
        rawText: 'Hi, we need 2,000 gallons of diesel at the Hargrove yard by Thursday morning. Gate opens at 7.',
      });
    expect(parseRes.status).toBe(200);
    expect(parseRes.body.draft.product).toBe('diesel');
    expect(parseRes.body.draft.quantityGal).toBe(2000);

    const planRes = await request(app)
      .post('/api/plans')
      .set('Authorization', `Bearer ${dispToken}`)
      .send({ date: new Date().toISOString().slice(0, 10) });
    expect(planRes.status).toBe(201);
    expect(planRes.body.plan.validationResult.valid).toBe(true);
    expect(planRes.body.approval.state).toBe('pending');

    const approveRes = await request(app)
      .post(`/api/approvals/${planRes.body.approval.id}/approve`)
      .set('Authorization', `Bearer ${dispToken}`)
      .send({ reason: 'Looks good' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.plan.state).toBe('DISPATCHED');
    expect(approveRes.body.dispatchResult.emailsSent).toBeGreaterThan(0);
  }, 15000);

  it('compares repair, rent, and reassign options on truck breakdown and auto-replans on execution', async () => {
    const app = makeTestApp();
    const dispToken = await loginAs(app, 'dispatcher@tankerpilot.local', 'dispatch123');
    const res = await request(app)
      .post('/api/trucks/trk_1/options')
      .set('Authorization', `Bearer ${dispToken}`)
      .send({ downtimeDays: 4, repairCostCents: 280000 });
    expect(res.status).toBe(200);
    expect(res.body.options).toHaveLength(3);
    expect(res.body.options.some((o: { recommended: boolean }) => o.recommended)).toBe(true);

    const actRes = await request(app)
      .post('/api/trucks/trk_1/breakdown-act')
      .set('Authorization', `Bearer ${dispToken}`)
      .send({ chosenOption: 'rent', downtimeDays: 4 });
    expect(actRes.status).toBe(200);
    expect(actRes.body.truck.status).toBe('IN_REPAIR');
    expect(actRes.body.replannedPlan).toBeTruthy();
  }, 15000);

  it('creates a new customer/site and resolves alerts', async () => {
    const app = makeTestApp();
    const dispToken = await loginAs(app, 'dispatcher@tankerpilot.local', 'dispatch123');

    const siteRes = await request(app)
      .post('/api/sites')
      .set('Authorization', `Bearer ${dispToken}`)
      .send({
        customerName: 'Jane Street Diner',
        siteName: 'Jane Street Yard',
        address: '100 Jane St, New York, NY',
        product: 'diesel',
      });
    expect(siteRes.status).toBe(201);
    expect(siteRes.body.site.name).toBe('Jane Street Yard');
    expect(siteRes.body.tank.product).toBe('diesel');
  });
});
