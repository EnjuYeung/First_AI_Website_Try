import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { AppSettings, ServerClock, Subscription } from '../types';
import { useDashboardStats } from '../hooks/useDashboardStats';
import { getT } from '../services/i18n';
import { formatLocalYMD, getTodayYMD, parseLocalYMD } from '../services/dateUtils';
import { formatCurrency } from '../services/currency';
import RenewalRail from './RenewalRail';
import { BillingAgenda } from './BillingAgenda';
import { EstimateNote, MissingRatesNote } from './SpendingStats';

interface Props {
  subscriptions: Subscription[];
  settings: AppSettings;
  lang: 'en' | 'zh';
  serverClock: ServerClock;
  onView?: (sub: Subscription) => void;
  onNavigate?: (tab: 'list' | 'spending') => void;
}

const Dashboard: React.FC<Props> = ({
  subscriptions,
  lang,
  settings,
  serverClock,
  onView,
  onNavigate,
}) => {
  const t = getT(lang);
  const data = useDashboardStats(subscriptions, settings, serverClock);
  const now = new Date(
    serverClock.serverTimeMs + Math.max(0, Date.now() - serverClock.receivedAtMs)
  );
  const today = parseLocalYMD(getTodayYMD(settings.timezone, now));
  const monthLabel = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: 'long',
  }).format(today);
  const total = data.monthlyPaid + data.monthlyPending;
  const paidShare = total > 0 ? (data.monthlyPaid / total) * 100 : 0;
  const amount = formatCurrency(total, 'USD');
  const yearlyAmount = formatCurrency(data.yearlyPaid + data.yearlyPending, 'USD');
  const metrics = [
    [t('yearly_estimate'), yearlyAmount],
    [t('active_count'), data.activeCount],
    [t('upcoming_count'), data.upcomingRenewals.length],
  ];

  return (
    <div className="workspace-page dashboard-page page-stack">
      <MissingRatesNote count={data.unconvertedCount} lang={lang} />
      <header className="overview-summary">
        <div>
          <h1 className="eyebrow">
            <span className="sr-only">{t('dashboard')} · {monthLabel}</span>
            <span aria-hidden="true">{String(today.getMonth() + 1).padStart(2, '0')} / {today.getFullYear()}</span>
          </h1>
          <div className="main-amount" style={{ '--digits': amount.length } as React.CSSProperties}>
            <span>{amount[0]}</span>{amount.slice(1)}
          </div>
          <p>{t('monthly_estimate')} <span className="unit-label">USD</span></p>
        </div>
        <dl className="overview-metrics" data-wide={yearlyAmount.length > 9}>
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </header>
      <BillingAgenda
        title={t('attention_queue')}
        onViewAll={onNavigate && (() => onNavigate('list'))}
        events={data.upcomingRenewals}
        lang={lang}
        timeZone={settings.timezone}
        now={now}
        upcoming
        onView={onView}
      />
      <div className="desktop-billing-rail">
        <RenewalRail
          events={data.monthlyEvents}
          monthlyTotal={total}
          lang={lang}
          timeZone={settings.timezone}
          serverClock={serverClock}
        />
      </div>
      <section className="statement-card mobile-billing-agenda">
        <header className="section-heading">
          <h2>{t('renewal_rail_title')}</h2>
          <span className="count-badge">{data.monthlyEvents.length}</span>
        </header>
        {data.monthlyEvents.length ? (
          <ul>
            {data.monthlyEvents.map((event) => (
              <li key={`${event.sub.id}-${formatLocalYMD(event.date)}`}>
                <span className="month-day">{formatLocalYMD(event.date).slice(5)}</span>
                <button
                  type="button"
                  className="month-service"
                  onClick={() => onView?.(event.sub)}
                  disabled={!onView}
                >
                  {event.sub.name}
                </button>
                <span className="month-bill">
                  <strong>{formatCurrency(event.sub.price, event.sub.currency)}</strong>
                  <span
                    className={
                      event.state === 'paid'
                        ? 'text-[var(--muted)]'
                        : 'text-[var(--due-amber)]'
                    }
                  >
                    {t(event.state)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-panel">{t('rail_empty')}</p>
        )}
      </section>
      <div className="overview-bottom">
        <section className="statement-card month-breakdown">
          <header className="section-heading">
            <h2>{t('monthly_breakdown')}</h2>
            <span className="unit-label">USD</span>
          </header>
          <div className="breakdown-body">
            <dl className="breakdown-values">
              <div>
                <dt>
                  <i className="status-dot" />
                  {t('paid_estimate')}
                </dt>
                <dd>{formatCurrency(data.monthlyPaid, 'USD')}</dd>
              </div>
              <div>
                <dt>
                  <i className="status-dot pending-dot" />
                  {t('pending_estimate')}
                </dt>
                <dd>{formatCurrency(data.monthlyPending, 'USD')}</dd>
              </div>
            </dl>
            <div className="month-progress" aria-hidden="true">
              <span style={{ width: `${paidShare}%` }} />
            </div>
            <div className="breakdown-caption">
              <span>{lang === 'zh' ? '本月费用已付占比（估算）' : 'Paid share · estimated'}</span>
              <span>{paidShare.toFixed(0)}%</span>
            </div>
            {onNavigate && (
              <button className="text-action" type="button" onClick={() => onNavigate('spending')}>
                {t('view_spending')}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </section>
        <BillingAgenda
          title={t('recent_payments')}
          events={data.recentPayments}
          lang={lang}
          timeZone={settings.timezone}
          now={now}
          onView={onView}
        />
      </div>
      <footer className="overview-footer">
        <EstimateNote lang={lang} />
      </footer>
    </div>
  );
};

export default Dashboard;
