import { configuredNotificationChannel, sendConfiguredNotification, deliverNotificationAttempt } from './notificationDelivery.js';
import {
  daysUntilDate,
  formatDateInTimeZone,
  getTimePartsInTimeZone,
} from './dates.js';
import {
  renderReminderTemplate,
  DEFAULT_REMINDER_TEMPLATE_STRING,
} from '../../shared/reminderTemplate.js';
import {
  DEFAULT_MONTHLY_SUMMARY_TEMPLATE_STRING,
  renderMonthlySummaryTemplate,
} from '../../shared/monthlySummaryTemplate.js';
import { buildMonthlySummary, previousMonthPeriod } from './monthlySummary.js';
import { buildRenewalKeyboard } from './telegram.js';
import {
  createRenewalGuardIndex,
  findMonthlySummaryAttempt,
  findRenewalAttempt,
  isBlockingDeliveryAttempt,
  safeErrorMessage,
} from './notificationRecords.js';

const randomId = () => crypto.randomUUID();
const CHANNELS = ['telegram', 'email'];

/**
 * Builds a renewal reminder from one consistent data snapshot, or returns null
 * when the subscription, rule, reminder window or channel no longer qualifies.
 */
const prepareRenewalReminder = (settings, subscription, channel, now = new Date()) => {
  const rules = settings?.notifications?.rules;
  if (!rules?.renewalReminder) return null;
  if (!subscription?.notificationsEnabled || subscription.status !== 'active') return null;

  // Storage owns billing advancement and automatic feedback, so overdue dates are skipped.
  const days = daysUntilDate(subscription.nextBillingDate, settings?.timezone, now);
  const reminderDays = Number(rules.reminderDays ?? 3);
  if (!Number.isFinite(days) || days < 0 || days > reminderDays) return null;

  const connection = configuredNotificationChannel(settings, 'renewalReminder', channel);
  if (!connection) return null;
  const message = renderReminderTemplate(rules.template || DEFAULT_REMINDER_TEMPLATE_STRING, subscription);
  return {
    subscription,
    connection,
    record: {
      id: randomId(),
      subscriptionName: subscription.name,
      type: 'renewal_reminder',
      channel,
      timestamp: now.getTime(),
      details: {
        date: subscription.nextBillingDate,
        amount: subscription.price,
        currency: subscription.currency,
        paymentMethod: subscription.paymentMethod,
        message,
        subscriptionId: subscription.id,
        renewalFeedback: 'pending',
      },
    },
  };
};

export const createReminders = ({ config, storage, email }) => {
  let reminderTimer = null;
  let reminderRunning = false;

  const processRenewalReminders = async () => {
    const username = config.adminUser;
    let data;
    try {
      data = await storage.loadUserData(username);
    } catch (err) {
      console.error('Failed to load user data for reminders', safeErrorMessage(err));
      return;
    }
    if (!data.settings?.notifications?.rules?.renewalReminder) return;
    const guards = createRenewalGuardIndex(data.notifications, data.subscriptions);

    for (const sub of data.subscriptions || []) {
      for (const channel of CHANNELS) {
        // The snapshot only narrows the candidates; the claim re-checks everything
        // against the latest data inside the user write queue.
        const candidate = prepareRenewalReminder(data.settings, sub, channel);
        if (!candidate || guards.blocks(candidate.subscription, channel)) continue;
        await deliverNotificationAttempt({
          storage, username, secret: candidate.connection.botToken,
          prepare: current => prepareRenewalReminder(
            current.settings, current.subscriptions?.find(candidate => candidate?.id === sub.id), channel,
          ),
          findExisting: (current, prepared) =>
            findRenewalAttempt(current.notifications, prepared.subscription, channel, current.subscriptions),
          send: ({ recordId, record, connection }) => sendConfiguredNotification({
            channel, connection, config, email, message: record.details.message, subject: '续订提醒通知',
            replyMarkup: buildRenewalKeyboard(recordId, record.details.date),
          }),
        });
      }
    }
  };

  const prepareMonthlySummary = (data, channel, now) => {
    const settings = data?.settings || {};
    const rules = settings.notifications?.rules || {};
    if (!rules.monthlySummary) return null;

    const timeZone = settings.timezone || config.timeZone || 'Asia/Shanghai';
    const today = formatDateInTimeZone(timeZone, now);
    const { hour } = getTimePartsInTimeZone(timeZone, now);
    if (!today.endsWith('-01') || hour < 9) return null;

    const connection = configuredNotificationChannel(settings, 'monthlySummary', channel);
    if (!connection) return null;
    const period = previousMonthPeriod(timeZone, now);
    const summary = buildMonthlySummary(data.subscriptions, settings, period);
    const template = rules.monthlySummaryTemplate || DEFAULT_MONTHLY_SUMMARY_TEMPLATE_STRING;
    return {
      summary,
      connection,
      record: {
        id: randomId(),
        subscriptionName: `${summary.month} 月度总结`,
        type: 'monthly_summary',
        channel,
        timestamp: now.getTime(),
        details: {
          periodKey: summary.periodKey,
          message: renderMonthlySummaryTemplate(template, summary),
          amount: summary.totalPaidUsd,
          currency: 'USD',
        },
      },
    };
  };

  const processMonthlySummaries = async (now = new Date()) => {
    const username = config.adminUser;
    let data;
    try {
      data = await storage.loadUserData(username);
    } catch (err) {
      console.error('Failed to load user data for monthly summary', safeErrorMessage(err));
      return;
    }

    for (const channel of CHANNELS) {
      const candidate = prepareMonthlySummary(data, channel, now);
      if (!candidate) continue;
      const existing = findMonthlySummaryAttempt(data.notifications, candidate.summary.periodKey, channel);
      if (existing && isBlockingDeliveryAttempt(existing)) continue;
      await deliverNotificationAttempt({
        storage, username, secret: candidate.connection.botToken,
        prepare: current => prepareMonthlySummary(current, channel, now),
        findExisting: (current, prepared) =>
          findMonthlySummaryAttempt(current.notifications, prepared.summary.periodKey, channel),
        send: ({ record, connection, summary }) => sendConfiguredNotification({
          channel, connection, config, email, message: record.details.message,
          subject: `月度订阅总结 · ${summary.month}`,
        }),
      });
    }
  };

  const startReminderScheduler = () => {
    if (reminderTimer) return;

    const tick = async () => {
      if (reminderRunning) return;
      reminderRunning = true;
      try {
        await processRenewalReminders();
      } catch (err) {
        console.error('Renewal reminder tick failed', safeErrorMessage(err));
      }
      try {
        await processMonthlySummaries();
      } catch (err) {
        console.error('Monthly summary tick failed', safeErrorMessage(err));
      } finally {
        reminderRunning = false;
      }
    };

    tick();
    reminderTimer = setInterval(tick, config.notifyIntervalMs);
  };

  return { startReminderScheduler, processRenewalReminders, processMonthlySummaries };
};
