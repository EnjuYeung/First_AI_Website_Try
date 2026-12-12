import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addBillingCycleYMD,
  advanceOverdueNextBillingDateYMD,
  billingDatesBetween,
  countBillingDatesThrough,
  calculateNextBillingDateYMD,
  rollForwardActiveSubscriptions,
} from '../../shared/billingDate.js';

test('billing cycles preserve the corresponding day', () => {
  assert.equal(addBillingCycleYMD('2026-01-01', 'Monthly'), '2026-02-01');
  assert.equal(addBillingCycleYMD('2026-01-01', 'Quarterly'), '2026-04-01');
  assert.equal(addBillingCycleYMD('2026-01-01', 'Semi-Annually'), '2026-07-01');
  assert.equal(addBillingCycleYMD('2026-01-01', 'Yearly'), '2027-01-01');
});

test('short February clamps to month end without losing the original day anchor', () => {
  assert.equal(addBillingCycleYMD('2026-01-31', 'Monthly', '2026-01-31'), '2026-02-28');
  assert.equal(addBillingCycleYMD('2026-02-28', 'Monthly', '2026-01-31'), '2026-03-31');
  assert.equal(addBillingCycleYMD('2024-01-31', 'Monthly', '2024-01-31'), '2024-02-29');
  assert.equal(addBillingCycleYMD('2025-11-30', 'Quarterly', '2025-11-30'), '2026-02-28');
  assert.equal(addBillingCycleYMD('2026-02-28', 'Quarterly', '2025-11-30'), '2026-05-30');
  assert.equal(addBillingCycleYMD('2025-08-31', 'Semi-Annually', '2025-08-31'), '2026-02-28');
  assert.equal(addBillingCycleYMD('2026-02-28', 'Semi-Annually', '2025-08-31'), '2026-08-31');
});

test('leap-day yearly subscriptions recover February 29 in leap years', () => {
  assert.equal(addBillingCycleYMD('2024-02-29', 'Yearly', '2024-02-29'), '2025-02-28');
  assert.equal(addBillingCycleYMD('2027-02-28', 'Yearly', '2024-02-29'), '2028-02-29');
});

test('next billing date does not drift after a short month', () => {
  assert.equal(
    calculateNextBillingDateYMD('2025-06-30', 'Monthly', '2026-07-03'),
    '2026-07-30'
  );
});

test('overdue next billing dates roll forward while the billing day itself is kept', () => {
  assert.equal(
    advanceOverdueNextBillingDateYMD('2026-01-01', 'Monthly', '2026-01-01', '2026-01-01'),
    '2026-01-01'
  );
  assert.equal(
    advanceOverdueNextBillingDateYMD('2026-01-01', 'Monthly', '2026-01-01', '2026-01-02'),
    '2026-02-01'
  );
  assert.equal(
    advanceOverdueNextBillingDateYMD('2026-01-01', 'Monthly', '2026-01-01', '2026-04-02'),
    '2026-05-01'
  );
  assert.equal(
    advanceOverdueNextBillingDateYMD('2026-01-01', 'Yearly', '2026-01-01', '2026-01-02'),
    '2027-01-01'
  );
});

test('active overdue subscriptions roll forward and cancelled ones stay put', () => {
  const active = {
    id: 'active',
    status: 'active',
    frequency: 'Monthly',
    startDate: '2026-01-01',
    nextBillingDate: '2026-01-01',
  };
  const cancelled = {
    id: 'cancelled',
    status: 'cancelled',
    frequency: 'Monthly',
    startDate: '2026-01-01',
    nextBillingDate: '2026-01-01',
  };
  const future = {
    id: 'future',
    status: 'active',
    frequency: 'Monthly',
    startDate: '2026-01-01',
    nextBillingDate: '2026-08-01',
  };
  const rolled = rollForwardActiveSubscriptions([active, cancelled, future], '2026-01-02');
  assert.equal(rolled[0].nextBillingDate, '2026-02-01');
  assert.equal(rolled[1].nextBillingDate, '2026-01-01');
  assert.equal(rolled[2].nextBillingDate, '2026-08-01');
});

test('billing dates in a range keep the month-end anchor across short months and leap years', () => {
  assert.deepEqual(
    billingDatesBetween('2026-01-31', 'Monthly', '2026-02-01', '2026-04-30'),
    ['2026-02-28', '2026-03-31', '2026-04-30'],
  );
  assert.deepEqual(
    billingDatesBetween('2024-02-29', 'Yearly', '2025-01-01', '2028-12-31'),
    ['2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29'],
  );
  // Ranges crossing a year boundary and ranges ending before the start date.
  assert.deepEqual(
    billingDatesBetween('2025-11-30', 'Quarterly', '2025-12-01', '2026-06-01'),
    ['2026-02-28', '2026-05-30'],
  );
  assert.deepEqual(billingDatesBetween('2026-05-01', 'Monthly', '2026-01-01', '2026-04-30'), []);
});

test('billing date counts include a bill that falls on the end date', () => {
  assert.equal(countBillingDatesThrough('2026-01-10', 'Monthly', '2026-03-10'), 3);
  assert.equal(countBillingDatesThrough('2026-01-10', 'Monthly', '2026-03-09'), 2);
  assert.equal(countBillingDatesThrough('2026-01-10', 'Monthly', '2026-01-09'), 0);
  assert.equal(countBillingDatesThrough('2000-01-31', 'Monthly', '2026-12-12'), 323);
});
