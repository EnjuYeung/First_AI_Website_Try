import test from 'node:test';
import assert from 'node:assert/strict';

import { createReminders } from '../lib/reminders.js';
import { formatDateInTimeZone } from '../lib/dates.js';
import { DEFAULT_REMINDER_TEMPLATE_STRING } from '../../shared/reminderTemplate.js';
import { DEFAULT_MONTHLY_SUMMARY_TEMPLATE_STRING } from '../../shared/monthlySummaryTemplate.js';

const DAY = 86_400_000;

const settings = () => ({
  timezone: 'UTC',
  exchangeRates: { USD: 1 },
  notifications: {
    telegram: { enabled: true, botToken: '301:claim-recheck-token', chatId: 'chat-1' },
    email: { enabled: false, emailAddress: '' },
    rules: {
      renewalReminder: true,
      monthlySummary: true,
      reminderDays: 3,
      template: DEFAULT_REMINDER_TEMPLATE_STRING,
      monthlySummaryTemplate: DEFAULT_MONTHLY_SUMMARY_TEMPLATE_STRING,
      channels: { renewalReminder: ['telegram'], monthlySummary: ['telegram'] },
    },
  },
});

const subscription = (overrides = {}) => ({
  id: 'sub-1',
  name: 'Recheck',
  price: 10,
  currency: 'USD',
  frequency: 'Monthly',
  category: 'Tools',
  paymentMethod: 'Card',
  status: 'active',
  startDate: '2026-01-01',
  nextBillingDate: formatDateInTimeZone('UTC', new Date(Date.now() + 2 * DAY)),
  notificationsEnabled: true,
  ...overrides,
});

/** The scheduler reads a snapshot; `changeBeforeClaim` edits the data before the first queued write. */
const storageWithEditBeforeClaim = (initial, changeBeforeClaim) => {
  const holder = { value: structuredClone(initial), changed: false };
  return {
    holder,
    storage: {
      async loadUserData() { return structuredClone(holder.value); },
      async updateUserData(_username, updater) {
        if (!holder.changed) {
          holder.changed = true;
          changeBeforeClaim(holder.value);
        }
        const draft = structuredClone(holder.value);
        holder.value = structuredClone((await updater(draft)) || draft);
        return structuredClone(holder.value);
      },
    },
  };
};

const captureTelegram = (t) => {
  const texts = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    texts.push(JSON.parse(options.body).text);
    return { ok: true, status: 200, async json() { return { ok: true }; } };
  });
  return texts;
};

const reminders = (storage) => createReminders({
  config: { adminUser: 'admin', debugTelegram: false, notifyIntervalMs: 60_000 },
  storage,
  email: { async sendEmailMessage() { throw new Error('unexpected_email'); } },
});

test('a reminder is skipped when the lead time shrinks before the claim', async (t) => {
  const texts = captureTelegram(t);
  const { holder, storage } = storageWithEditBeforeClaim(
    { settings: settings(), subscriptions: [subscription()], notifications: [] },
    (value) => {
      value.settings.notifications.rules.reminderDays = 0;
      value.subscriptions[0].price = 20;
    },
  );
  await reminders(storage).processRenewalReminders();
  assert.deepEqual(texts, []);
  assert.deepEqual(holder.value.notifications, []);
});

test('a reminder still in its window is rendered from the latest price', async (t) => {
  const texts = captureTelegram(t);
  const { holder, storage } = storageWithEditBeforeClaim(
    { settings: settings(), subscriptions: [subscription()], notifications: [] },
    (value) => { value.subscriptions[0].price = 37.5; },
  );
  await reminders(storage).processRenewalReminders();
  assert.equal(texts.length, 1);
  assert.match(texts[0], /37\.5 USD/);
  assert.equal(holder.value.notifications[0].details.amount, 37.5);
  assert.match(holder.value.notifications[0].details.message, /37\.5 USD/);
});

test('a reminder is skipped when the channel is disabled before the claim', async (t) => {
  const texts = captureTelegram(t);
  const { storage } = storageWithEditBeforeClaim(
    { settings: settings(), subscriptions: [subscription()], notifications: [] },
    (value) => { value.settings.notifications.telegram.enabled = false; },
  );
  await reminders(storage).processRenewalReminders();
  assert.deepEqual(texts, []);
});

test('a monthly summary is rebuilt from the data current at claim time', async (t) => {
  const texts = captureTelegram(t);
  const now = new Date('2026-12-01T10:00:00Z');
  const { holder, storage } = storageWithEditBeforeClaim(
    {
      settings: settings(),
      subscriptions: [subscription({ startDate: '2026-11-05', nextBillingDate: '2026-12-05', price: 10 })],
      notifications: [],
    },
    (value) => { value.subscriptions[0].price = 42; },
  );
  await reminders(storage).processMonthlySummaries(now);
  assert.equal(texts.length, 1);
  assert.equal(holder.value.notifications[0].details.amount, 42);
  assert.match(texts[0], /42/);
});
