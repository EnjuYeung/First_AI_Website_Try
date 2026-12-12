import { useEffect, useState } from 'react';
import { AppSettings, SettingsUpdate, NotificationChannel } from '../types';
import { apiFetchJson, authJsonHeaders } from '../services/apiClient';
import { normalizeReminderTemplateString } from '../shared/reminderTemplate.js';
import { normalizeMonthlySummaryTemplateString } from '../shared/monthlySummaryTemplate.js';
import { SettingsAlert } from './settingsTypes';

const assertTemplate = (raw: string) => {
  const parsed = JSON.parse(raw || '');
  if (!Array.isArray(parsed?.lines) || !parsed.lines.length) throw new Error('invalid_template');
};

export const useNotificationSettings = (
  settings: AppSettings,
  onUpdate: (patch: SettingsUpdate) => boolean | Promise<boolean>,
  t: (key: any) => string,
  setAlert: (alert: SettingsAlert) => void
) => {
  const [templateText, setTemplateText] = useState(settings.notifications.rules.template);
  const [monthlySummaryTemplateText, setMonthlySummaryTemplateText] = useState(
    settings.notifications.rules.monthlySummaryTemplate,
  );
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);
  const [isTestingMonthlySummary, setIsTestingMonthlySummary] = useState(false);
  useEffect(() => setTemplateText(settings.notifications.rules.template), [settings.notifications.rules.template]);
  useEffect(
    () => setMonthlySummaryTemplateText(settings.notifications.rules.monthlySummaryTemplate),
    [settings.notifications.rules.monthlySummaryTemplate],
  );

  const handleTestTelegram = async () => {
    setIsTestingTelegram(true);
    try {
      assertTemplate(templateText);
      await apiFetchJson('/api/notifications/test-telegram', {
        method: 'POST', headers: authJsonHeaders(), body: JSON.stringify({ template: templateText }),
      });
      setAlert({ isOpen: true, type: 'success', title: t('success_title'), message: t('test_message_sent') });
    } catch (err: any) {
      const message = err?.message === 'telegram_not_configured'
        ? t('telegram_not_configured')
        : err?.message === 'invalid_template'
          ? t('template_json_error')
          : err?.message || t('telegram_test_failed');
      setAlert({ isOpen: true, type: 'error', title: t('error_title'), message });
    } finally {
      setIsTestingTelegram(false);
    }
  };

  const handleTestMonthlySummaryTemplate = async () => {
    setIsTestingMonthlySummary(true);
    try {
      assertTemplate(monthlySummaryTemplateText);
      await apiFetchJson('/api/notifications/test-telegram', {
        method: 'POST',
        headers: authJsonHeaders(),
        body: JSON.stringify({
          template: monthlySummaryTemplateText,
          templateType: 'monthlySummary',
        }),
      });
      setAlert({ isOpen: true, type: 'success', title: t('success_title'), message: t('test_message_sent') });
    } catch (err: any) {
      const message = err?.message === 'telegram_not_configured'
        ? t('telegram_not_configured')
        : err?.message === 'invalid_template'
          ? t('template_json_error')
          : err?.message || t('monthly_summary_test_failed');
      setAlert({ isOpen: true, type: 'error', title: t('error_title'), message });
    } finally {
      setIsTestingMonthlySummary(false);
    }
  };

  const handleSaveTemplate = async () => {
    try {
      assertTemplate(templateText);
      const template = normalizeReminderTemplateString(templateText);
      const saved = await onUpdate({
        notifications: { rules: { template } },
      });
      if (!saved) throw new Error('save_failed');
      setTemplateText(template);
      setAlert({ isOpen: true, type: 'success', title: t('success_title'), message: t('template_saved') });
    } catch (error) {
      const message = error instanceof Error && error.message === 'save_failed'
        ? t('connection_failed')
        : t('template_json_error');
      setAlert({ isOpen: true, type: 'error', title: t('error_title'), message });
    }
  };

  const handleSaveMonthlySummaryTemplate = async () => {
    try {
      assertTemplate(monthlySummaryTemplateText);
      const monthlySummaryTemplate = normalizeMonthlySummaryTemplateString(monthlySummaryTemplateText);
      const saved = await onUpdate({
        notifications: {
          rules: { monthlySummaryTemplate },
        },
      });
      if (!saved) throw new Error('save_failed');
      setMonthlySummaryTemplateText(monthlySummaryTemplate);
      setAlert({ isOpen: true, type: 'success', title: t('success_title'), message: t('template_saved') });
    } catch (error) {
      const message = error instanceof Error && error.message === 'save_failed'
        ? t('connection_failed')
        : t('template_json_error');
      setAlert({ isOpen: true, type: 'error', title: t('error_title'), message });
    }
  };

  const toggleReminderChannel = (channel: NotificationChannel, checked: boolean) => {
    const channels = settings.notifications.rules.channels || {
      renewalReminder: [],
      monthlySummary: [],
    };
    const current = channels.renewalReminder || [];
    const renewalReminder = checked
      ? Array.from(new Set([...current, channel]))
      : current.filter((item) => item !== channel);
    onUpdate({
      notifications: {
        rules: { channels: { renewalReminder } },
      },
    });
  };

  const toggleMonthlySummaryChannel = (channel: NotificationChannel, checked: boolean) => {
    const channels = settings.notifications.rules.channels || {
      renewalReminder: [],
      monthlySummary: [],
    };
    const current = channels.monthlySummary || [];
    const monthlySummary = checked
      ? Array.from(new Set([...current, channel]))
      : current.filter((item) => item !== channel);
    onUpdate({
      notifications: {
        rules: { channels: { monthlySummary } },
      },
    });
  };

  return {
    templateText, setTemplateText,
    monthlySummaryTemplateText, setMonthlySummaryTemplateText,
    isTestingTelegram, isTestingMonthlySummary,
    handleTestTelegram, handleTestTemplate: handleTestTelegram, handleSaveTemplate,
    handleTestMonthlySummaryTemplate,
    handleSaveMonthlySummaryTemplate,
    toggleReminderChannel, toggleMonthlySummaryChannel,
  };
};

type ChannelConfigs = Pick<AppSettings['notifications'], NotificationChannel>;
type FieldValues = Record<string, string | boolean>;
type ChannelFields = Record<NotificationChannel, FieldValues>;
type DraftState = {
  /** Values typed by the user, per field. Untouched fields follow the remote settings. */
  edits: ChannelFields;
  /** Remote value of each edited field when the user started editing it. */
  bases: ChannelFields;
};

const emptyFields = (): ChannelFields => ({ telegram: {}, email: {} });

/**
 * Field-level drafts for notification channels. Saving submits only the fields
 * the user changed, so a refresh never reverts settings changed on another device.
 */
export const useNotificationChannelDrafts = (
  remote: ChannelConfigs,
  onUpdate: (patch: SettingsUpdate) => boolean | Promise<boolean>,
) => {
  const [drafts, setDrafts] = useState<DraftState>({ edits: emptyFields(), bases: emptyFields() });
  const remoteFields = (channel: NotificationChannel) => remote[channel] as unknown as FieldValues;

  const valueOf = <C extends NotificationChannel>(channel: C): ChannelConfigs[C] =>
    ({ ...remote[channel], ...drafts.edits[channel] }) as ChannelConfigs[C];

  const setField = <C extends NotificationChannel>(
    channel: C,
    field: keyof ChannelConfigs[C] & string,
    value: string | boolean,
  ) => {
    const remoteValue = remoteFields(channel)[field];
    setDrafts(({ edits, bases }) => {
      const nextEdits = { ...edits, [channel]: { ...edits[channel] } };
      const nextBases = { ...bases, [channel]: { ...bases[channel] } };
      if (value === remoteValue) {
        delete nextEdits[channel][field];
        delete nextBases[channel][field];
      } else {
        if (!(field in nextBases[channel])) nextBases[channel][field] = remoteValue;
        nextEdits[channel][field] = value;
      }
      return { edits: nextEdits, bases: nextBases };
    });
  };

  /** Edited fields whose remote value changed to something else after editing began. */
  const conflictsOf = (channel: NotificationChannel) =>
    Object.keys(drafts.edits[channel]).filter((field) => {
      const current = remoteFields(channel)[field];
      return current !== drafts.bases[channel][field] && current !== drafts.edits[channel][field];
    });

  const save = async (channels: NotificationChannel[]) => {
    const submitted: Partial<ChannelFields> = {};
    for (const channel of channels) {
      if (Object.keys(drafts.edits[channel]).length) submitted[channel] = { ...drafts.edits[channel] };
    }
    if (!Object.keys(submitted).length) return true;
    const saved = await onUpdate({ notifications: submitted } as SettingsUpdate);
    if (!saved) return false;
    setDrafts(({ edits, bases }) => {
      const nextEdits = { ...edits };
      const nextBases = { ...bases };
      for (const channel of Object.keys(submitted) as NotificationChannel[]) {
        nextEdits[channel] = { ...edits[channel] };
        nextBases[channel] = { ...bases[channel] };
        for (const [field, value] of Object.entries(submitted[channel] || {})) {
          if (nextEdits[channel][field] !== value) continue;
          delete nextEdits[channel][field];
          delete nextBases[channel][field];
        }
      }
      return { edits: nextEdits, bases: nextBases };
    });
    return true;
  };

  return { valueOf, setField, conflictsOf, save };
};
