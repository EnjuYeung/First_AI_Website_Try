import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDashboardStats } from '../hooks/useDashboardStats';
import { getDefaultSettings } from '../services/storageService';
import type { Subscription } from '../types';

const subscription = (overrides: Partial<Subscription>): Subscription => ({
  id: 'sub', name: 'Sub', price: 10, currency: 'ZZZ', frequency: 'Monthly' as Subscription['frequency'],
  category: 'Other', paymentMethod: 'Card', status: 'active', notificationsEnabled: false,
  startDate: '2026-01-01', nextBillingDate: '2027-01-01',
  ...overrides,
} as Subscription);

const statsOn = (todayIso: string, subscriptions: Subscription[]) => {
  const settings = getDefaultSettings();
  settings.timezone = 'UTC';
  const clock = { serverTimeMs: Date.parse(todayIso), receivedAtMs: Date.now() };
  return renderHook(() => useDashboardStats(subscriptions, settings, clock)).result.current;
};

describe('missing exchange-rate count', () => {
  it('ignores subscriptions with no bill in the current calendar year', () => {
    const stats = statsOn('2026-12-12T00:00:00Z', [
      subscription({ id: 'future', startDate: '2027-02-01', nextBillingDate: '2027-02-01' }),
    ]);
    expect(stats.unconvertedCount).toBe(0);
  });

  it('counts each subscription billed this year once, however many bills it has', () => {
    const stats = statsOn('2026-12-12T00:00:00Z', [
      subscription({ id: 'monthly', startDate: '2026-01-15', nextBillingDate: '2026-12-15' }),
      subscription({ id: 'converted', currency: 'USD', startDate: '2026-01-15', nextBillingDate: '2026-12-15' }),
      subscription({
        id: 'cancelled-last-year', status: 'cancelled', startDate: '2024-01-01',
        nextBillingDate: '', cancelledAt: '2025-06-30',
      }),
    ]);
    expect(stats.unconvertedCount).toBe(1);
  });
});
