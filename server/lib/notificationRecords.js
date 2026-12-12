import { sameNameCount, matchesSubscription } from '../../shared/notificationIdentity.js';
export { sameNameCount, matchesSubscription } from '../../shared/notificationIdentity.js';

export const updateRenewalFeedback = (
  notifications,
  subscription,
  dateLabel,
  feedback,
  subscriptions,
  { onlyIfEmpty = false } = {}
) => {
  if (!dateLabel) return false;
  let updated = false;
  const nameCount = sameNameCount(subscriptions, subscription.name);
  (notifications || []).forEach((record) => {
    if (record.type !== 'renewal_reminder') return;
    if (record.details?.date !== dateLabel) return;
    if (!matchesSubscription(record, subscription, nameCount)) return;
    if (onlyIfEmpty && record.details?.renewalFeedback) return;
    record.details = {
      ...record.details,
      renewalFeedback: feedback,
      subscriptionId: record.details?.subscriptionId || subscription.id,
    };
    updated = true;
  });
  return updated;
};

export const safeErrorMessage = (err, secret = '') => {
  let message = String(err?.message || 'unknown_error');
  for (const value of [secret, encodeURIComponent(secret || '')]) {
    if (value) message = message.split(value).join('[redacted]');
  }
  return message;
};

export const isBlockingDeliveryAttempt = (record) =>
  record?.status === 'success' ||
  ['attempting', 'delivered', 'unknown'].includes(record?.details?.deliveryState);

const firstDayOfNextMonth = (periodKey) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(periodKey || ''));
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return '';
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  return `${String(next.year).padStart(4, '0')}-${String(next.month).padStart(2, '0')}-01`;
};

/** Last calendar day on which a record can still prevent a repeat send. */
const duplicateGuardLastDay = (record) => {
  if (record?.type === 'renewal_reminder') return String(record.details?.date || '');
  // Monthly summaries for a period are only sent on the first day of the next month.
  if (record?.type === 'monthly_summary') return firstDayOfNextMonth(record.details?.periodKey);
  return '';
};

/** A blocking record whose billing date (or summary send day) has not passed yet. */
export const isActiveDuplicateGuard = (record, today) => {
  const lastDay = duplicateGuardLastDay(record);
  return Boolean(lastDay && today && lastDay >= today) && isBlockingDeliveryAttempt(record);
};

/**
 * Removes records from the visible history. A record that is still an active
 * duplicate guard is hidden instead, so deleting history never triggers a resend.
 */
export const dismissNotifications = (notifications, shouldDismiss, { today, nowMs }) =>
  (notifications || []).flatMap((record) => {
    if (!shouldDismiss(record)) return [record];
    if (!isActiveDuplicateGuard(record, today)) return [];
    return [record.hiddenAt ? record : { ...record, hiddenAt: nowMs }];
  });

export const visibleNotifications = (notifications) =>
  (Array.isArray(notifications) ? notifications : []).filter((record) => !record?.hiddenAt);

export const findRenewalAttempt = (notifications, subscription, channel, subscriptions) => {
  const nameCount = sameNameCount(subscriptions, subscription.name);
  return (notifications || []).find(
    (record) =>
      record.type === 'renewal_reminder' &&
      matchesSubscription(record, subscription, nameCount) &&
      record.channel === channel &&
      record.details?.date === subscription.nextBillingDate
  );
};

/**
 * Snapshot index of renewal reminders that already block a repeat send, with the
 * same identity rules as `findRenewalAttempt`. It only lets the scheduler skip
 * obvious repeats; claims are still decided inside the write queue.
 */
export const createRenewalGuardIndex = (notifications, subscriptions) => {
  const byId = new Set();
  const byName = new Set();
  for (const record of notifications || []) {
    if (record?.type !== 'renewal_reminder' || !isBlockingDeliveryAttempt(record)) continue;
    const id = record.details?.subscriptionId;
    if (id) byId.add(`${id}|${record.details?.date}|${record.channel}`);
    else byName.add(`${record.subscriptionName}|${record.details?.date}|${record.channel}`);
  }
  const nameCounts = new Map();
  for (const subscription of subscriptions || []) {
    nameCounts.set(subscription?.name, (nameCounts.get(subscription?.name) || 0) + 1);
  }
  return {
    blocks: (subscription, channel) => {
      const date = subscription?.nextBillingDate;
      if (subscription?.id && byId.has(`${subscription.id}|${date}|${channel}`)) return true;
      return Boolean(subscription?.name) && nameCounts.get(subscription.name) === 1 &&
        byName.has(`${subscription.name}|${date}|${channel}`);
    },
  };
};

export const findMonthlySummaryAttempt = (notifications, periodKey, channel) =>
  (notifications || []).find(
    (record) =>
      record.type === 'monthly_summary' &&
      record.channel === channel &&
      record.details?.periodKey === periodKey
  );
