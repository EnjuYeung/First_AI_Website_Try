import { isBlockingDeliveryAttempt, safeErrorMessage } from './notificationRecords.js';
import { sendTelegramMessage } from './telegram.js';

export const configuredNotificationChannel = (settings, rule, channel) => {
  const notifications = settings?.notifications;
  if (!notifications?.rules?.[rule] || !notifications.rules.channels?.[rule]?.includes(channel)) return null;
  const connection = notifications[channel];
  if (!connection?.enabled) return null;
  if (channel === 'telegram' && connection.botToken && connection.chatId) return connection;
  if (channel === 'email' && connection.emailAddress) return connection;
  return null;
};

export const sendConfiguredNotification = ({ channel, connection, config, email, message, subject, replyMarkup }) => {
  if (channel === 'telegram') {
    return sendTelegramMessage({ debug: config.debugTelegram }, connection.botToken, connection.chatId, message, replyMarkup);
  }
  return email.sendEmailMessage(connection.emailAddress, subject, message);
};

/**
 * Claim durably before sending. Ambiguous delivery and failed finalization block retries.
 *
 * `prepare(current)` runs inside the user write queue against the latest data and
 * returns `{ record, connection, ... }` when the notification is still due, or null
 * to skip. The message stored in the record is built from that same data, and
 * `send(claim)` runs outside the queue with the claimed record.
 */
export const deliverNotificationAttempt = async ({
  storage, username, prepare, findExisting, send, secret = '',
}) => {
  let claim = null;
  try {
    await storage.updateUserData(username, current => {
      claim = null;
      const prepared = prepare(current);
      if (!prepared) return current;
      const existing = findExisting(current, prepared);
      if (existing && isBlockingDeliveryAttempt(existing)) return current;
      const { record } = prepared;
      let recordId = record.id;
      if (!Array.isArray(current.notifications)) current.notifications = [];
      const details = { ...record.details, deliveryState: 'attempting', deliveryAttemptedAt: record.timestamp };
      if (existing) {
        recordId = existing.id;
        existing.status = 'failed';
        existing.timestamp = record.timestamp;
        delete existing.hiddenAt;
        existing.details = { ...existing.details, ...details };
        delete existing.details.errorReason;
        delete existing.details.deliveryCompletedAt;
      } else {
        current.notifications.push({ ...record, status: 'failed', details });
      }
      claim = { ...prepared, recordId };
      return current;
    });
  } catch (error) {
    console.error('Failed to persist notification attempt', safeErrorMessage(error, secret));
    return { state: 'unpersisted' };
  }
  if (!claim) return { state: 'skipped' };
  const { recordId } = claim;

  let state = 'delivered';
  let errorReason = '';
  try { await send(claim); }
  catch (error) {
    errorReason = safeErrorMessage(error, claim.connection?.botToken || secret);
    state = claim.record.channel === 'telegram' &&
      (errorReason === 'telegram_timeout' || errorReason.endsWith('_request_failed')) ? 'unknown' : 'failed';
  }
  try {
    await storage.updateUserData(username, current => {
      const saved = (current.notifications || []).find(candidate => candidate?.id === recordId);
      if (!saved) return current;
      saved.status = state === 'delivered' ? 'success' : 'failed';
      saved.details = { ...saved.details, deliveryState: state, deliveryCompletedAt: Date.now() };
      if (errorReason) saved.details.errorReason = errorReason;
      else delete saved.details.errorReason;
      return current;
    });
  } catch (error) {
    console.error('Failed to finalize notification attempt', safeErrorMessage(error, secret));
    return { state: 'unfinalized', recordId };
  }
  return { state, recordId };
};
