import test from 'node:test';
import assert from 'node:assert/strict';

import { reconcileUserData } from '../lib/userDataLifecycle.js';
import { defaultSettings } from '../lib/defaults.js';
import {
  dismissNotifications,
  isActiveDuplicateGuard,
  visibleNotifications,
} from '../lib/notificationRecords.js';
import { createReminders } from '../lib/reminders.js';
import { registerDataRoutes } from '../lib/routes/dataRoutes.js';
import { formatDateInTimeZone } from '../lib/dates.js';
import { DEFAULT_REMINDER_TEMPLATE_STRING } from '../../shared/reminderTemplate.js';

const DAY = 86_400_000;

const yearly = (overrides = {}) => ({
  id: 'annual',
  name: 'Annual plan',
  price: 120,
  currency: 'USD',
  frequency: 'Yearly',
  category: 'Tools',
  paymentMethod: 'Card',
  status: 'active',
  startDate: '2026-05-01',
  nextBillingDate: '2027-05-01',
  notificationsEnabled: true,
  ...overrides,
});

const deliveredReminder = (overrides = {}) => ({
  id: 'reminder-1',
  type: 'renewal_reminder',
  channel: 'telegram',
  status: 'success',
  subscriptionName: 'Annual plan',
  timestamp: Date.parse('2027-01-01T09:00:00Z'),
  details: {
    date: '2027-05-01',
    subscriptionId: 'annual',
    deliveryState: 'delivered',
    renewalFeedback: 'pending',
  },
  ...overrides,
});

const reconcileAt = (iso, data) => reconcileUserData({
  settings: defaultSettings(),
  subscriptions: [yearly()],
  ...data,
}, 'UTC', new Date(iso));

test('a long-lead reminder outlives 90-day retention until its billing date passes', () => {
  const notifications = [deliveredReminder()];
  assert.equal(reconcileAt('2027-04-02T12:00:00Z', { notifications }).notifications.length, 1);
  assert.equal(reconcileAt('2027-05-01T12:00:00Z', { notifications }).notifications.length, 1);
  assert.equal(reconcileAt('2027-05-02T12:00:00Z', { notifications }).notifications.length, 0);
});

test('failed and non-guarding records still follow the 90-day retention', () => {
  const failed = deliveredReminder({
    id: 'failed',
    status: 'failed',
    details: { ...deliveredReminder().details, deliveryState: 'failed' },
  });
  const oldSummary = {
    id: 'summary',
    type: 'monthly_summary',
    channel: 'email',
    status: 'success',
    timestamp: Date.parse('2027-01-01T09:00:00Z'),
    details: { periodKey: '2026-12', deliveryState: 'delivered' },
  };
  const result = reconcileAt('2027-04-02T12:00:00Z', { notifications: [failed, oldSummary] });
  assert.deepEqual(result.notifications, []);
});

test('dismissing history hides active guards and removes everything else', () => {
  const nowMs = Date.parse('2027-03-01T00:00:00Z');
  const records = [
    deliveredReminder(),
    deliveredReminder({ id: 'unknown', status: 'failed', details: { ...deliveredReminder().details, deliveryState: 'unknown' } }),
    deliveredReminder({ id: 'failed', status: 'failed', details: { ...deliveredReminder().details, deliveryState: 'failed' } }),
    deliveredReminder({ id: 'past', details: { ...deliveredReminder().details, date: '2027-02-01' } }),
    { id: 'summary-today', type: 'monthly_summary', channel: 'email', status: 'success', timestamp: nowMs, details: { periodKey: '2027-02', deliveryState: 'delivered' } },
    { id: 'summary-old', type: 'monthly_summary', channel: 'email', status: 'success', timestamp: nowMs, details: { periodKey: '2027-01', deliveryState: 'delivered' } },
  ];
  const result = dismissNotifications(records, () => true, { today: '2027-03-01', nowMs });
  assert.deepEqual(result.map((record) => record.id), ['reminder-1', 'unknown', 'summary-today']);
  assert.ok(result.every((record) => record.hiddenAt === nowMs));
  assert.deepEqual(visibleNotifications(result), []);
  assert.equal(isActiveDuplicateGuard(result[2], '2027-03-02'), false);
});

test('a hidden guard is dropped once its billing date passes', () => {
  const hidden = deliveredReminder({ hiddenAt: Date.parse('2027-03-01T00:00:00Z') });
  assert.equal(reconcileAt('2027-04-30T12:00:00Z', { notifications: [hidden] }).notifications.length, 1);
  assert.equal(reconcileAt('2027-05-02T12:00:00Z', { notifications: [hidden] }).notifications.length, 0);
});

test('deleting history never makes the scheduler resend the same reminder', async (t) => {
  const today = formatDateInTimeZone('UTC');
  const billing = formatDateInTimeZone('UTC', new Date(Date.now() + 29 * DAY));
  const settings = {
    ...defaultSettings(),
    timezone: 'UTC',
    notifications: {
      telegram: { enabled: true, botToken: '123:token', chatId: 'chat' },
      email: { enabled: false, emailAddress: '' },
      rules: {
        renewalReminder: true,
        monthlySummary: false,
        reminderDays: 120,
        template: DEFAULT_REMINDER_TEMPLATE_STRING,
        channels: { renewalReminder: ['telegram'] },
      },
    },
  };
  // Sent 100 days ago, so plain 90-day retention would have dropped it.
  const sent = deliveredReminder({
    timestamp: Date.now() - 100 * DAY,
    details: { ...deliveredReminder().details, date: billing },
  });
  let value = reconcileUserData({
    settings,
    subscriptions: [yearly({ nextBillingDate: billing })],
    notifications: dismissNotifications([sent], () => true, { today, nowMs: Date.now() }),
  }, 'UTC');
  assert.equal(value.notifications.length, 1);
  assert.ok(value.notifications[0].hiddenAt);

  const sends = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    sends.push(String(url));
    return { ok: true, status: 200, async json() { return { ok: true }; } };
  });
  const storage = {
    async loadUserData() { return structuredClone(value); },
    async updateUserData(_username, updater) {
      const draft = structuredClone(value);
      value = structuredClone((await updater(draft)) || draft);
      return structuredClone(value);
    },
  };
  const { processRenewalReminders } = createReminders({
    config: { adminUser: 'admin', debugTelegram: false, notifyIntervalMs: 60_000 },
    storage,
    email: { async sendEmailMessage() { throw new Error('unexpected_email'); } },
  });
  await processRenewalReminders();
  assert.deepEqual(sends, []);
});

const routeHarness = (storage) => {
  const handlers = new Map();
  const app = {};
  for (const method of ['get', 'post', 'put', 'delete']) {
    app[method] = (route, ...callbacks) => handlers.set(`${method.toUpperCase()} ${route}`, callbacks.at(-1));
  }
  registerDataRoutes({ app, auth: { authMiddleware() {} }, storage, uploadsDir: 'unused', maxIconBytes: 1, config: { timeZone: 'UTC' } });
  return handlers;
};

const response = () => ({
  statusCode: 200, body: null, headers: {},
  setHeader(name, value) { this.headers[name] = value; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test('history routes hide guarding records and never return hidden ones', async () => {
  const billing = formatDateInTimeZone('UTC', new Date(Date.now() + 10 * DAY));
  let stored = [
    deliveredReminder({ details: { ...deliveredReminder().details, date: billing } }),
    deliveredReminder({ id: 'failed', status: 'failed', details: { ...deliveredReminder().details, date: billing, deliveryState: 'failed' } }),
  ];
  const handlers = routeHarness({
    async updateUserFeature(_username, feature, _revision, updater) {
      assert.equal(feature, 'notifications');
      stored = await updater(structuredClone(stored));
      return { data: stored, revision: 2 };
    },
    async loadUserData() {
      return { subscriptions: [], notifications: stored, settings: defaultSettings(), revisions: {} };
    },
  });
  const request = { user: { username: 'admin' }, get: () => '"1"' };

  const cleared = response();
  await handlers.get('DELETE /api/notifications')(request, cleared);
  assert.equal(cleared.statusCode, 200);
  assert.deepEqual(cleared.body.data, []);
  assert.deepEqual(stored.map((record) => record.id), ['reminder-1']);
  assert.ok(stored[0].hiddenAt);

  const loaded = response();
  await handlers.get('GET /api/data')(request, loaded);
  assert.deepEqual(loaded.body.notifications, []);
});
