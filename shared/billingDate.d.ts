export type BillingFrequency = 'Monthly' | 'Quarterly' | 'Semi-Annually' | 'Yearly';

export function addBillingCycleYMD(
  currentYmd: string,
  frequency: BillingFrequency,
  anchorYmd?: string
): string;

export function calculateNextBillingDateYMD(
  startYmd: string,
  frequency: BillingFrequency,
  todayYmd: string
): string;

export function advanceOverdueNextBillingDateYMD(
  nextYmd: string,
  frequency: BillingFrequency,
  anchorYmd: string,
  todayYmd: string
): string;

export function rollForwardActiveSubscriptions<T extends {
  status?: string;
  nextBillingDate?: string;
  frequency?: string;
  startDate?: string;
}>(subscriptions: T[], todayYmd: string): T[];

/** Billing dates within [fromYmd, toYmd], both inclusive, in calendar order. */
export function billingDatesBetween(
  startYmd: string,
  frequency: BillingFrequency,
  fromYmd: string,
  toYmd: string
): string[];

/** Number of billing dates from the start date through `toYmd`, inclusive. */
export function countBillingDatesThrough(
  startYmd: string,
  frequency: BillingFrequency,
  toYmd: string
): number;
