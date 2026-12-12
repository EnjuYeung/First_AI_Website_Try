import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import NotificationsTab from '../components/settings/tabs/NotificationsTab';
import { getT } from '../services/i18n';
import { getDefaultSettings } from '../services/storageService';

describe('Notification settings', () => {
  it('keeps renewal reminders and monthly summaries independently configurable', () => {
    const settings = getDefaultSettings();
    settings.language = 'en';
    settings.notifications.rules.renewalReminder = true;
    settings.notifications.rules.monthlySummary = true;
    settings.notifications.telegram.enabled = true;
    const onUpdateSettings = vi.fn().mockResolvedValue(true);
    const handleTestMonthlySummaryTemplate = vi.fn();

    render(
      <NotificationsTab
        t={getT('en')}
        settings={settings}
        onUpdateSettings={onUpdateSettings}
        templateText={settings.notifications.rules.template}
        setTemplateText={vi.fn()}
        monthlySummaryTemplateText={settings.notifications.rules.monthlySummaryTemplate}
        setMonthlySummaryTemplateText={vi.fn()}
        handleSaveTemplate={vi.fn()}
        handleSaveMonthlySummaryTemplate={vi.fn()}
        handleTestTemplate={vi.fn()}
        handleTestMonthlySummaryTemplate={handleTestMonthlySummaryTemplate}
        isTestingTelegram={false}
        isTestingMonthlySummary={false}
        handleTestTelegram={vi.fn()}
        toggleReminderChannel={vi.fn()}
        toggleMonthlySummaryChannel={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Renewal Reminder · JSON template')).toBeTruthy();
    expect(screen.getByLabelText('Monthly summary · JSON template')).toBeTruthy();
    expect(screen.getByText('Statistics with a zero value are omitted automatically.')).toBeTruthy();
    const testButtons = screen.getAllByRole('button', { name: 'Test template' });
    expect(testButtons).toHaveLength(2);
    fireEvent.click(testButtons[1]);
    expect(handleTestMonthlySummaryTemplate).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Monthly summary' }));
    expect(onUpdateSettings).toHaveBeenCalledWith(expect.objectContaining({
      notifications: expect.objectContaining({
        rules: expect.objectContaining({
          monthlySummary: false,
        }),
      }),
    }));
  });

  const renderChannels = (telegram: { enabled: boolean; botToken: string; chatId: string }, extra: Partial<React.ComponentProps<typeof NotificationsTab>> = {}) => {
    const settings = getDefaultSettings();
    settings.language = 'en';
    settings.notifications.telegram = telegram;
    settings.notifications.email = { enabled: true, emailAddress: 'old@example.com' };
    return (
      <NotificationsTab
        t={getT('en')}
        settings={settings}
        onUpdateSettings={vi.fn().mockResolvedValue(true)}
        templateText=""
        setTemplateText={vi.fn()}
        monthlySummaryTemplateText=""
        setMonthlySummaryTemplateText={vi.fn()}
        handleSaveTemplate={vi.fn()}
        handleSaveMonthlySummaryTemplate={vi.fn()}
        handleTestTemplate={vi.fn()}
        handleTestMonthlySummaryTemplate={vi.fn()}
        isTestingTelegram={false}
        isTestingMonthlySummary={false}
        handleTestTelegram={vi.fn()}
        toggleReminderChannel={vi.fn()}
        toggleMonthlySummaryChannel={vi.fn()}
        {...extra}
      />
    );
  };

  it('saves only edited channel fields so a token changed elsewhere is not reverted', async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(true);
    const { rerender } = render(renderChannels({ enabled: true, botToken: 'token-1', chatId: 'chat-1' }, { onUpdateSettings }));
    fireEvent.change(screen.getByLabelText('Chat ID'), { target: { value: 'chat-2' } });
    // Another device rotates the token and this page refreshes its remote data.
    rerender(renderChannels({ enabled: true, botToken: 'token-2', chatId: 'chat-1' }, { onUpdateSettings }));
    expect((screen.getByLabelText('Bot Token') as HTMLInputElement).value).toBe('token-2');
    expect(screen.queryByRole('status')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Save · /i }));
    await waitFor(() => expect(onUpdateSettings).toHaveBeenCalledOnce());
    expect(onUpdateSettings).toHaveBeenCalledWith({ notifications: { telegram: { chatId: 'chat-2' } } });
  });

  it('keeps the draft and warns when the same field changed elsewhere', async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(true);
    const { rerender } = render(renderChannels({ enabled: true, botToken: 'token-1', chatId: 'chat-1' }, { onUpdateSettings }));
    fireEvent.change(screen.getByLabelText('Chat ID'), { target: { value: 'mine' } });
    rerender(renderChannels({ enabled: true, botToken: 'token-1', chatId: 'theirs' }, { onUpdateSettings }));
    expect((screen.getByLabelText('Chat ID') as HTMLInputElement).value).toBe('mine');
    expect(screen.getByRole('status').textContent).toContain('Chat ID');

    fireEvent.click(screen.getByRole('button', { name: /Save · /i }));
    await waitFor(() => expect(onUpdateSettings).toHaveBeenCalledWith({ notifications: { telegram: { chatId: 'mine' } } }));
  });

  it('testing the bot saves Telegram edits without the email draft', async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(true);
    const handleTestTelegram = vi.fn();
    render(renderChannels({ enabled: true, botToken: 'token-1', chatId: 'chat-1' }, { onUpdateSettings, handleTestTelegram }));
    fireEvent.change(screen.getByPlaceholderText('Email address'), { target: { value: 'draft@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(handleTestTelegram).toHaveBeenCalledOnce());
    expect(onUpdateSettings).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Bot Token'), { target: { value: 'token-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(handleTestTelegram).toHaveBeenCalledTimes(2));
    expect(onUpdateSettings).toHaveBeenCalledWith({ notifications: { telegram: { botToken: 'token-2' } } });
  });
});
