import React from 'react';
import { Subscription } from '../../types';
import { ArrowUpDown, ArrowUp, ArrowDown, MoreHorizontal, Edit2, Copy, Trash2 } from 'lucide-react';
import { ServiceAvatar } from '../ui/ServiceAvatar';
import { displayCategoryLabel, displayFrequencyLabel, displayPaymentMethodLabel } from '../../services/displayLabels';
import { formatCurrency } from '../../services/currency';

interface SortConfig {
    key: string | null;
    direction: 'asc' | 'desc';
}

interface SubscriptionTableViewProps {
    subscriptions: Subscription[];
    selectedIds: Set<string>;
    onSelectAll: () => void;
    onSelectOne: (id: string) => void;

    sortConfig: SortConfig;
    onSort: (key: string) => void; // Using string to allow flexible keys

    onEdit: (sub: Subscription) => void;
    onView?: (sub: Subscription) => void;
    onDuplicate: (sub: Subscription) => void;
    onDelete: (id: string) => void;

    renderDateBadge: (dateStr: string, sub: Subscription) => React.ReactNode;

    lang: 'en' | 'zh';
    t: (key: any) => string;
}

export const SubscriptionTableView: React.FC<SubscriptionTableViewProps> = ({
    subscriptions,
    selectedIds,
    onSelectAll,
    onSelectOne,
    sortConfig,
    onSort,
    onEdit,
    onView,
    onDuplicate,
    onDelete,
    renderDateBadge,
    lang,
    t
}) => {
    const [expandedId, setExpandedId] = React.useState<string | null>(null);
    const columns = [
        ['name', t('service')],
        ['category', t('category')],
        ['paymentMethod', t('payment')],
        ['nextBillingDate', t('next_bill')],
        ['price', t('cost')],
    ];
    const selectAll = lang === 'zh' ? '全选' : 'Select all';
    const orderLabel = sortConfig.direction === 'asc'
        ? (lang === 'zh' ? '改为降序' : 'Sort descending')
        : (lang === 'zh' ? '改为升序' : 'Sort ascending');

    return (
        <table className="ledger-table">
            <thead>
                <tr>
                    <th className="ledger-select">
                        <label>
                            <input type="checkbox" aria-label={selectAll} onChange={onSelectAll}
                                checked={selectedIds.size === subscriptions.length && subscriptions.length > 0} />
                            <span className="ledger-mobile">{selectAll}</span>
                        </label>
                    </th>
                    {columns.map(([key, label]) => (
                        <th key={key} scope="col" className={`ledger-${key} ledger-desktop`}
                            aria-sort={sortConfig.key === key ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
                            <button type="button" onClick={() => onSort(key)}>
                                {label}
                                {sortConfig.key !== key ? <ArrowUpDown size={13} /> :
                                    sortConfig.direction === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
                            </button>
                        </th>
                    ))}
                    <th scope="col" className="ledger-actions ledger-desktop">{t('actions')}</th>
                    <th className="ledger-mobile ledger-sort">
                        <select aria-label={lang === 'zh' ? '排序' : 'Sort by'} value={sortConfig.key || ''}
                            onChange={e => onSort(e.target.value)}>
                            <option disabled value="">{lang === 'zh' ? '排序' : 'Sort by'}</option>
                            {columns.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                        <button type="button" disabled={!sortConfig.key} aria-label={orderLabel}
                            onClick={() => sortConfig.key && onSort(sortConfig.key)}>
                            {sortConfig.direction === 'asc' ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
                        </button>
                    </th>
                </tr>
            </thead>
            <tbody>
                {subscriptions.map((sub, index) => {
                    const amount = formatCurrency(sub.price, sub.currency);
                    return (
                        <tr data-wide={amount.length > 9} key={sub.id} data-selected={selectedIds.has(sub.id)} data-expanded={expandedId === sub.id}>
                            <td className="ledger-select">
                                <label>
                                    <input type="checkbox" checked={selectedIds.has(sub.id)}
                                        aria-label={`${lang === 'zh' ? '选择' : 'Select'} ${sub.name}`}
                                        onChange={() => onSelectOne(sub.id)} />
                                </label>
                            </td>
                            <td className="ledger-name">
                                <button type="button" className="service-name-button" onClick={() => (onView || onEdit)(sub)}
                                    aria-label={`${t('view_details')} ${sub.name}`}>
                                    {sub.iconUrl ? <ServiceAvatar sub={sub} /> :
                                        <span className="ledger-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>}
                                    <span>{sub.name}</span>
                                </button>
                            </td>
                            <td className="ledger-desktop">{displayCategoryLabel(sub.category || '-', lang)}</td>
                            <td className="ledger-desktop">{displayPaymentMethodLabel(sub.paymentMethod || 'Credit Card', lang)}</td>
                            <td className="ledger-nextBillingDate">
                                {sub.status === 'cancelled' ? t('cancelled') : renderDateBadge(sub.nextBillingDate, sub)}
                            </td>
                            <td className="ledger-price">
                                <strong>{amount}</strong>
                                <span>{displayFrequencyLabel(sub.frequency, lang)}</span>
                            </td>
                            <td className="ledger-actions">
                                <button className="ledger-mobile" aria-label={`${t('actions')} · ${sub.name}`}
                                    aria-expanded={expandedId === sub.id}
                                    onClick={() => setExpandedId(expandedId === sub.id ? null : sub.id)}>
                                    <MoreHorizontal size={19} />
                                </button>
                                <div>
                                    <button aria-label={t('edit_subscription')} title={t('edit_subscription')} onClick={() => onEdit(sub)}>
                                        <Edit2 size={16} />
                                    </button>
                                    <button aria-label={t('duplicate')} title={t('duplicate')} onClick={() => onDuplicate(sub)}>
                                        <Copy size={16} />
                                    </button>
                                    <button className="danger-control" aria-label={t('remove')} title={t('remove')} onClick={() => onDelete(sub.id)}>
                                        <Trash2 size={16} />
                                    </button>
                                </div>
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
};
