import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Real storage needs its own DATA_DIR, which is fixed when the paths module loads.
const runIsolated = async (script) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'subm-route-boundaries-'));
  try {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
};
const moduleUrl = relative => JSON.stringify(new URL(relative, import.meta.url).href);

const harness = `
  import assert from 'node:assert/strict';
  import { createStorage } from ${moduleUrl('../lib/storage.js')};
  import { registerDataRoutes } from ${moduleUrl('../lib/routes/dataRoutes.js')};
  const storage = createStorage({ adminUser: 'admin', adminPass: 'unused', timeZone: 'UTC' });
  await storage.ensureDataDir();
  const handlers = new Map();
  const app = {};
  for (const method of ['get', 'post', 'put', 'delete']) {
    app[method] = (route, ...callbacks) => handlers.set(method.toUpperCase() + ' ' + route, callbacks.at(-1));
  }
  registerDataRoutes({ app, auth: { authMiddleware() {} }, storage, uploadsDir: process.env.DATA_DIR, maxIconBytes: 1, config: { timeZone: 'UTC' } });
  const call = async (route, ifMatch, body = {}, params = {}) => {
    const res = { statusCode: 200, body: null, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    await handlers.get(route)({ body, params, user: { username: 'admin' }, get: (name) => name.toLowerCase() === 'if-match' ? ifMatch : undefined }, res);
    return res;
  };
  const subscription = (id) => ({
    id, name: 'Sub ' + id, price: 1, currency: 'USD', frequency: 'Monthly', category: 'Other',
    paymentMethod: 'Card', status: 'active', startDate: '2026-01-01', nextBillingDate: '2027-01-01', notificationsEnabled: false,
  });
`;

test('creating a subscription beyond the cap is rejected without a new revision', () => runIsolated(`${harness}
  const initial = await storage.loadUserData('admin');
  const seeded = await storage.updateUserFeature('admin', 'subscriptions', initial.revisions.subscriptions,
    () => Array.from({ length: 5000 }, (_, index) => subscription('seed-' + index)));
  const rejected = await call('POST /api/subscriptions', '"' + seeded.revision + '"', subscription('one-too-many'));
  assert.equal(rejected.statusCode, 400);
  assert.equal(rejected.body.message, 'too_many_subscriptions');
  const after = await storage.loadUserData('admin');
  assert.equal(after.subscriptions.length, 5000);
  assert.equal(after.revisions.subscriptions, seeded.revision);
`));

test('a missing or empty If-Match is 428 while a stale revision stays 409', () => runIsolated(`${harness}
  for (const ifMatch of [undefined, '', '""', 'W/""', 'abc']) {
    const res = await call('DELETE /api/notifications', ifMatch);
    assert.equal(res.statusCode, 428, 'If-Match: ' + ifMatch);
    assert.equal(res.body.message, 'precondition_required');
  }
  const current = (await storage.loadUserData('admin')).revisions.notifications;
  const stale = await call('DELETE /api/notifications', '"' + (current + 7) + '"');
  assert.equal(stale.statusCode, 409);
  assert.equal(stale.body.currentRevision, current);
  const fresh = await call('DELETE /api/notifications', 'W/"' + current + '"');
  assert.equal(fresh.statusCode, 200);
`));
