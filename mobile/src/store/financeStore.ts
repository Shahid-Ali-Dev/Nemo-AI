// mobile/src/store/financeStore.ts
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest, getStoredToken } from '../services/api';
import { NemoMood } from '../components/NemoMascot';
import { MonthlyTrendPoint } from '../components/TrendChart';

export interface TransactionItem {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  description: string;
  txn_date: string;
  frequency: string;
  source: string;
  is_actual: boolean;
  is_recurring: boolean;
}

export interface BudgetItem {
  id: string;
  category: string;
  monthly_limit: number;
  spent: number;
  remaining: number;
  percent_used: number;
  status: 'healthy' | 'warning' | 'exceeded';
  month_key: string;
}

export interface SavingsGoalItem {
  id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  remaining_amount: number;
  progress_pct: number;
  target_date: string | null;
  icon: string;
}

export interface BreakdownSlice {
  category: string;
  amount: number;
  percentage: number;
  color: string;
  basis: 'actual' | 'estimated';
}

export interface InsightCard {
  id: string;
  type: 'positive' | 'warning' | 'info';
  title: string;
  body: string;
}

export interface DashboardData {
  month_key: string;
  user_name: string;
  currency: string;
  nemo_mood: NemoMood;
  summary: {
    total_income: number;
    income_basis: 'actual' | 'estimated';
    actual_income: number;
    estimated_income: number;
    total_expenses: number;
    expense_basis: 'actual' | 'estimated';
    actual_expenses: number;
    estimated_expenses: number;
    available_balance: number;
    balance_basis: 'actual' | 'calculated';
    savings_amount: number;
    savings_basis: 'actual' | 'estimated';
    existing_debt: number;
    monthly_debt_repayment: number;
  };
  overall_budget: BudgetItem | null;
  category_budgets: BudgetItem[];
  expense_breakdown: BreakdownSlice[];
  recent_transactions: TransactionItem[];
  recurring_transactions?: TransactionItem[];
  savings_goals: SavingsGoalItem[];
  financial_goals_tags?: string[];
  insights: InsightCard[];
}

export interface TrendsData {
  months: MonthlyTrendPoint[];
  expense_delta_pct: number | null;
  savings_delta: number | null;
  days_left_in_month: number;
}

interface FinanceState {
  dashboard: DashboardData | null;
  dashboardByMonth: Record<string, DashboardData>;
  trends: TrendsData | null;
  transactions: TransactionItem[];
  loading: boolean;
  syncing: boolean;
  loadingMonth: string | null;
  error: string | null;
  selectedMonth: string;

  setSelectedMonth: (month: string) => void;
  invalidateMonthCache: () => void;
  reset: () => void;
  fetchDashboard: (month?: string) => Promise<void>;
  fetchTrends: (months?: number) => Promise<void>;
  fetchTransactions: (filters?: { type?: string; category?: string; month?: string }) => Promise<void>;
  addTransaction: (payload: Omit<TransactionItem, 'id' | 'source' | 'is_actual'>) => Promise<void>;
  updateTransaction: (id: string, payload: Omit<TransactionItem, 'id' | 'source' | 'is_actual'>) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  upsertBudget: (category: string, monthlyLimit: number) => Promise<void>;
  deleteBudget: (id: string) => Promise<void>;
  createGoal: (name: string, targetAmount: number, currentAmount: number, targetDate?: string | null) => Promise<void>;
  updateGoal: (id: string, payload: { name?: string; target_amount?: number; current_amount?: number; target_date?: string | null }) => Promise<void>;
  contributeGoal: (id: string, addAmount: number) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
}

let _dashboardReqSeq = 0;

const currentMonthKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const useFinanceStore = create<FinanceState>()(
  persist(
    (set, get) => ({
      dashboard: null,
      dashboardByMonth: {},
      trends: null,
      transactions: [],
      loading: false,
      syncing: false,
      loadingMonth: null,
      error: null,
      selectedMonth: currentMonthKey(),

      reset: () => {
        _dashboardReqSeq += 1;
        set({
          dashboard: null,
          dashboardByMonth: {},
          trends: null,
          transactions: [],
          loading: false,
          syncing: false,
          loadingMonth: null,
          error: null,
          selectedMonth: currentMonthKey(),
        });
      },

      setSelectedMonth: (month) => {
        const cached = get().dashboardByMonth[month];
        set({
          selectedMonth: month,
          error: null,
          ...(cached ? { dashboard: cached } : {}),
        });
        get().fetchDashboard(month);
      },

      invalidateMonthCache: () => {
        set({ dashboardByMonth: {} });
      },

      fetchDashboard: async (month) => {
        const token = await getStoredToken();
        if (!token) return;
        const targetMonth = month || get().selectedMonth;
        const cachedForTarget = get().dashboardByMonth[targetMonth];
        const hasAny = Boolean(get().dashboard);
        const reqId = ++_dashboardReqSeq;

        set({
          loading: !hasAny && !cachedForTarget,
          syncing: hasAny || Boolean(cachedForTarget),
          loadingMonth: targetMonth,
          error: null,
        });
        try {
          const data = await apiRequest<DashboardData>(`/api/finance/dashboard?month=${targetMonth}`);
          // Drop stale responses from earlier rapid month taps
          if (reqId !== _dashboardReqSeq) return;
          set((s) => ({
            dashboard: data,
            dashboardByMonth: {
              ...s.dashboardByMonth,
              [targetMonth]: data,
            },
            loading: false,
            syncing: false,
            loadingMonth: null,
          }));
        } catch (err: any) {
          if (reqId !== _dashboardReqSeq) return;
          set({
            error: err.message || 'Could not load dashboard.',
            loading: false,
            syncing: false,
            loadingMonth: null,
          });
        }
      },

  fetchTrends: async (months = 6) => {
    const token = await getStoredToken();
    if (!token) return;
    try {
      const data = await apiRequest<TrendsData>(`/api/finance/trends?months=${months}`);
      set({ trends: data });
    } catch {}
  },

  fetchTransactions: async (filters) => {
    const token = await getStoredToken();
    if (!token) return;
    const params = new URLSearchParams();
    if (filters?.type && filters.type !== 'all') params.append('type', filters.type);
    if (filters?.category && filters.category !== 'All') params.append('category', filters.category);
    if (filters?.month) params.append('month', filters.month);

    try {
      const res = await apiRequest<{ transactions: TransactionItem[] }>(
        `/api/finance/transactions?${params.toString()}`
      );
      set({ transactions: res.transactions });
    } catch (err: any) {
      set({ error: err.message });
    }
  },

  addTransaction: async (payload) => {
    const tempId = `temp_${Date.now()}`;
    const optimistic: TransactionItem = {
      ...payload,
      id: tempId,
      source: 'manual',
      is_actual: true,
    };
    set((s) => ({ transactions: [optimistic, ...s.transactions] }));

    try {
      const res = await apiRequest<{ transaction: TransactionItem }>('/api/finance/transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      set((s) => ({
        transactions: s.transactions.map((t) => (t.id === tempId ? res.transaction : t)),
      }));
      await get().fetchDashboard();
    } catch (err) {
      set((s) => ({ transactions: s.transactions.filter((t) => t.id !== tempId) }));
      throw err;
    }
  },

  updateTransaction: async (id, payload) => {
    const previous = get().transactions;
    set((s) => ({
      transactions: s.transactions.map((t) => (t.id === id ? { ...t, ...payload } : t)),
    }));
    try {
      const res = await apiRequest<{ transaction: TransactionItem }>(`/api/finance/transactions/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      set((s) => ({
        transactions: s.transactions.map((t) => (t.id === id ? res.transaction : t)),
      }));
      await get().fetchDashboard();
    } catch (err) {
      set({ transactions: previous });
      throw err;
    }
  },

  deleteTransaction: async (id) => {
    const previous = get().transactions;
    set((s) => ({ transactions: s.transactions.filter((t) => t.id !== id) }));
    try {
      await apiRequest(`/api/finance/transactions/${id}`, { method: 'DELETE' });
      await get().fetchDashboard();
    } catch (err) {
      set({ transactions: previous });
      throw err;
    }
  },

  upsertBudget: async (category, monthlyLimit) => {
    await apiRequest('/api/finance/budgets', {
      method: 'POST',
      body: JSON.stringify({
        category,
        monthly_limit: monthlyLimit,
        month_key: get().selectedMonth,
      }),
    });
    await get().fetchDashboard();
  },

  deleteBudget: async (id) => {
    await apiRequest(`/api/finance/budgets/${id}`, { method: 'DELETE' });
    await get().fetchDashboard();
  },

  createGoal: async (name, targetAmount, currentAmount, targetDate) => {
    await apiRequest('/api/finance/goals', {
      method: 'POST',
      body: JSON.stringify({
        name,
        target_amount: targetAmount,
        current_amount: currentAmount,
        ...(targetDate ? { target_date: targetDate } : {}),
      }),
    });
    await get().fetchDashboard();
  },

  updateGoal: async (id, payload) => {
    await apiRequest(`/api/finance/goals/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    await get().fetchDashboard();
  },

  contributeGoal: async (id, addAmount) => {
    await apiRequest(`/api/finance/goals/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ add_amount: addAmount }),
    });
    await get().fetchDashboard();
  },

  deleteGoal: async (id) => {
    await apiRequest(`/api/finance/goals/${id}`, { method: 'DELETE' });
    await get().fetchDashboard();
  },
    }),
    {
      name: 'nemo_finance_cache_v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => {
        const recentByMonth = Object.fromEntries(
          Object.entries(s.dashboardByMonth)
            .sort(([a], [b]) => b.localeCompare(a))
            .slice(0, 3)
        ) as Record<string, DashboardData>;

        if (s.dashboard?.month_key && !recentByMonth[s.dashboard.month_key]) {
          recentByMonth[s.dashboard.month_key] = s.dashboard;
        }

        return {
          dashboard: s.dashboard,
          dashboardByMonth: recentByMonth,
          trends: s.trends,
          transactions: s.transactions.slice(0, 100),
          selectedMonth: s.selectedMonth,
        };
      },
    }
  )
);