import test from 'node:test';
import assert from 'node:assert/strict';

import { createReminders } from '../lib/reminders.js';
import { createRenewalGuardIndex } from '../lib/notificationRecords.js';
import { formatDateInTimeZone } from '../lib/dates.js';
import { DEFAULT_REMINDER_TEMPLATE_STRING } from '../../shared/reminderTemplate.js';

const today = () => formatDateInTimeZone('UTC');

const settings = () => ({
  timezone: 'UTC',
  notifications: {
    telegram: { enabled: false, botToken: '', chatId: '' },
    email: { enabled: true, emailAddress: 'family@example.invalid' },
    rules: {
      renewalReminder: true,
      monthlySummary: false,
      reminderDays: 3,
      template: DEFAULT_REMINDER_TEMPLATE_STRING,
      channels: { renewalReminder: ['email'] },
    },
  },
});

const subscription = (index, overrides = {}) => ({
  id: `sub-${index}`,
  name: `Sub ${index}`,
  price: 10,
  currency: 'USD',
  frequency: 'Monthly',
  category: 'Tools',
  paymentMethod: 'Card',
  status: 'active',
  startDate: '2026-01-01',
  nextBillingDate: today(),
  notificationsEnabled: true,
  ...overrides,
});

const delivered = (sub, overrides = {}) => ({
  id: `reminder-${sub.id}`,
  type: 'renewal_reminder',
  channel: 'email',
  status: 'success',
  subscriptionName: sub.name,
  timestamp: Date.now(),
  details: { date: sub.nextBillingDate, subscriptionId: sub.id, deliveryState: 'delivered', renewalFeedback: 'pending' },
  ...overrides,
});

/** Serialized in-memory storage, like the per-user write queue. */
const queuedStorage = (initial) => {
  let value = structuredClone(initial);
  let queue = Promise.resolve();
  const counts = { updates: 0 };
  return {
    counts,
    read: () => value,
    storage: {
      async loadUserData() { return structuredClone(value); },
      updateUserData(_username, updater) {
        counts.updates += 1;
        const result = queue.then(async () => {
          const draft = structuredClone(value);
          value = structuredClone((await updater(draft)) || draft);
          return structuredClone(value);
        });
        queue = result.catch(() => {});
        return result;
      },
    },
  };
};

const reminders = (storage, sent) => createReminders({
  config: { adminUser: 'admin', debugTelegram: false, notifyIntervalMs: 60_000 },
  storage,
  email: { async sendEmailMessage(address, subject, message) { sent.push(message); } },
});

test('a run where every due reminder was already delivered claims nothing', async () => {
  const subscriptions = Array.from({ length: 25 }, (_, index) => subscription(index));
  const fixture = queuedStorage({
    settings: settings(),
    subscriptions,
    notifications: subscriptions.map((sub) => delivered(sub)),
  });
  const sent = [];
  await reminders(fixture.storage, sent).processRenewalReminders();
  assert.equal(fixture.counts.updates, 0);
  assert.deepEqual(sent, []);
});

test('two overlapping runs send each due reminder only once', async () => {
  const subscriptions = Array.from({ length: 5 }, (_, index) => subscription(index));
  const fixture = queuedStorage({ settings: settings(), subscriptions, notifications: [] });
  const sent = [];
  await Promise.all([
    reminders(fixture.storage, sent).processRenewalReminders(),
    reminders(fixture.storage, sent).processRenewalReminders(),
  ]);
  assert.equal(sent.length, 5);
  assert.equal(fixture.read().notifications.length, 5);
  assert.ok(fixture.read().notifications.every((record) => record.details.deliveryState === 'delivered'));
});

test('the snapshot index follows the same identity rules as the queued lookup', () => {
  const shared = [subscription(1, { name: 'Shared' }), subscription(2, { name: 'Shared' })];
  const unique = subscription(3, { name: 'Legacy' });
  const legacy = (sub) => {
    const { subscriptionId, ...details } = delivered(sub).details;
    return delivered(sub, { details });
  };
  const failed = delivered(unique, { status: 'failed', details: { ...delivered(unique).details, deliveryState: 'failed' } });
  const index = createRenewalGuardIndex(
    [delivered(shared[0]), legacy(shared[1]), legacy(unique)],
    [...shared, unique],
  );
  assert.equal(index.blocks(shared[0], 'email'), true);
  assert.equal(index.blocks(shared[0], 'telegram'), false);
  // A record without an ID cannot be attributed when two subscriptions share the name.
  assert.equal(index.blocks(shared[1], 'email'), false);
  assert.equal(index.blocks(unique, 'email'), true);
  assert.equal(createRenewalGuardIndex([failed], [unique]).blocks(unique, 'email'), false);
});
