import React from 'react';
import { ArrowUpRight, CheckCircle2 } from 'lucide-react';
import type { Subscription } from '../types';
import type { BillingEvent } from '../hooks/useDashboardStats';
import { displayFrequencyLabel } from '../services/displayLabels';
import { daysUntilYMD, formatLocalYMD } from '../services/dateUtils';
import { formatCurrency } from '../services/currency';
import { getT } from '../services/i18n';

interface Props {
  title: string;
  events: BillingEvent[];
  lang: 'zh' | 'en';
  timeZone: string;
  now: Date;
  upcoming?: boolean;
  onViewAll?: () => void;
  onView?: (subscription: Subscription) => void;
}

export const BillingAgenda = ({ title, events, lang, timeZone, now, upcoming, onView, onViewAll }: Props) => {
  const t = getT(lang);
  return (
    <section className="statement-card agenda-card" data-upcoming={!!upcoming}>
      <header className="section-heading">
        <div className="flex min-w-0 flex-wrap items-baseline gap-3">
          <h2>{title}</h2>
          {upcoming && <span className="agenda-hint">{t('upcoming_count_hint')}</span>}
        </div>
        {onViewAll ? (
          <button type="button" className="text-action" onClick={onViewAll}>
            {lang === 'zh' ? '查看全部' : 'View all'} <ArrowUpRight size={16} aria-hidden="true" />
          </button>
        ) : <span className="count-badge">{events.length}</span>}
      </header>
      {events.length ? (
        <ul className="agenda-list">
          {events.map(({ sub, date, cost }, i) => {
            const ymd = formatLocalYMD(date);
            const days = daysUntilYMD(ymd, timeZone, now);
            const timing =
              days < 0
                ? t('overdue')
                : days === 0
                  ? t('today')
                  : lang === 'zh'
                    ? `${days} 天后`
                    : `In ${days} days`;
            const amount = formatCurrency(cost, sub.currency);
            const content = (
              <>
                <time dateTime={ymd} title={ymd}>{ymd.slice(5).replace('-', ' / ')}</time>
                <strong className="agenda-service">{sub.name}</strong>
                <span className="agenda-frequency">{displayFrequencyLabel(sub.frequency, lang)}</span>
                {upcoming && <span className="agenda-timing" data-urgent={days <= 3}>{timing}</span>}
                <strong className="agenda-amount" data-wide={amount.length > 10}>{amount}</strong>
                {onView && <ArrowUpRight size={16} className="agenda-chevron" aria-hidden="true" />}
              </>
            );
            return (
              <li key={`${sub.id}-${ymd}-${i}`}>
                {onView ? (
                  <button
                    type="button"
                    className="agenda-row"
                    onClick={() => onView(sub)}
                    aria-label={`${t('view_details')} ${sub.name}`}
                  >
                    {content}
                  </button>
                ) : (
                  <div className="agenda-row">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="empty-panel">
          <CheckCircle2 size={24} aria-hidden="true" />
          <p>{upcoming ? t('no_upcoming_renewals') : t('no_recent_payments')}</p>
        </div>
      )}
    </section>
  );
};
