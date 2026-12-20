// mobile/src/utils/format.ts
export const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  AUD: 'A$',
  SGD: 'S$',
  AED: 'AED ',
  JPY: '¥',
  CHF: 'CHF ',
};

export function getCurrencySymbol(currency?: string | null): string {
  const code = (currency || 'INR').trim().toUpperCase();
  return CURRENCY_SYMBOLS[code] || (code.length === 3 ? `${code} ` : '₹');
}

export function formatCurrency(
  amount: number,
  currency?: string | null,
  options?: {
    showSign?: boolean;
    compact?: boolean;
    decimals?: number;
    masked?: boolean;
  }
): string {
  const symbol = getCurrencySymbol(currency);
  if (options?.masked) {
    return `${symbol} •••••`;
  }

  const safeVal = Number.isFinite(amount) ? amount : 0;
  const absVal = Math.abs(safeVal);
  const sign = options?.showSign
    ? safeVal > 0
      ? '+'
      : safeVal < 0
      ? '-'
      : ''
    : safeVal < 0
    ? '-'
    : '';

  if (options?.compact) {
    if ((currency || 'INR').toUpperCase() === 'INR') {
      if (absVal >= 10000000) return `${sign}${symbol}${(absVal / 10000000).toFixed(1)}Cr`;
      if (absVal >= 100000) return `${sign}${symbol}${(absVal / 100000).toFixed(1)}L`;
      if (absVal >= 1000) return `${sign}${symbol}${(absVal / 1000).toFixed(1)}k`;
    } else {
      if (absVal >= 1000000) return `${sign}${symbol}${(absVal / 1000000).toFixed(1)}M`;
      if (absVal >= 1000) return `${sign}${symbol}${(absVal / 1000).toFixed(1)}k`;
    }
  }

  const locale = (currency || 'INR').toUpperCase() === 'INR' ? 'en-IN' : 'en-US';
  const decimals = options?.decimals ?? 0;
  const formatted = absVal.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return `${sign}${symbol}${formatted}`;
}

export function getCurrentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function formatMonthLabel(monthKey: string, style: 'short' | 'long' = 'short'): string {
  const [yStr, mStr] = (monthKey || getCurrentMonthKey()).split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  if (!Number.isFinite(y) || m < 0 || m > 11) return monthKey;
  return `${style === 'long' ? MONTH_LONG[m] : MONTH_SHORT[m]} ${y}`;
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [yStr, mStr] = (monthKey || getCurrentMonthKey()).split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getTimeOfDayGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function formatRelativeSource(source: string): string {
  switch (source) {
    case 'statement':
      return 'Bank PDF';
    case 'ai_agent':
      return 'Nemo AI';
    case 'bank_sync':
      return 'Bank Sync';
    case 'onboarding_estimate':
      return 'Estimate';
    default:
      return 'Manual';
  }
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const [y, m, d] = parts;
  const today = new Date();
  const target = new Date(y, m - 1, d);
  const diffDays = Math.floor((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - target.getTime()) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return `${d} ${MONTH_SHORT[m - 1]}`;
}

export const CATEGORY_COLOR_MAP: Record<string, { color: string; bg: string }> = {
  Housing: { color: '#0B162C', bg: '#E2E8F0' },
  Groceries: { color: '#0EA5A4', bg: '#E6F7F7' },
  'Food & Dining': { color: '#EA580C', bg: '#FFF7ED' },
  Transportation: { color: '#2563EB', bg: '#EFF6FF' },
  'Utilities & Bills': { color: '#7C3AED', bg: '#F5F3FF' },
  Shopping: { color: '#DB2777', bg: '#FDF2F8' },
  Entertainment: { color: '#D97706', bg: '#FFFBEB' },
  Subscriptions: { color: '#DC2626', bg: '#FEF2F2' },
  Healthcare: { color: '#059669', bg: '#ECFDF5' },
  'Debt & EMI': { color: '#475569', bg: '#F1F5F9' },
  'Transfers & Savings': { color: '#0D9488', bg: '#F0FDFA' },
  'Salary & Income': { color: '#059669', bg: '#ECFDF5' },
  Salary: { color: '#059669', bg: '#ECFDF5' },
  Freelance: { color: '#0284C7', bg: '#F0F9FF' },
  Business: { color: '#4F46E5', bg: '#EEF2FF' },
  Investments: { color: '#0EA5A4', bg: '#E6F7F7' },
  'Gift / Bonus': { color: '#D97706', bg: '#FFFBEB' },
  Other: { color: '#64748B', bg: '#F1F5F9' },
};

export function getCategoryColors(category: string): { color: string; bg: string } {
  return CATEGORY_COLOR_MAP[category] || CATEGORY_COLOR_MAP.Other;
}
