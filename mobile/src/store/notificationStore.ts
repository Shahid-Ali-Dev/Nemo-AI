// mobile/src/store/notificationStore.ts
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest, getStoredToken } from '../services/api';
import {
  CustomReminderSchedule,
  NotificationPrefs,
  ScheduleConfig,
  cancelNotificationById,
  scheduleCustomReminderNotification,
  syncLocalReminderSchedules,
} from '../services/notifications';
import { DashboardData } from './financeStore';
import { formatCurrency } from '../utils/format';

export interface SmartAlertItem {
  id: string;
  kind: 'budget_exceeded' | 'budget_warning' | 'deficit' | 'goal_done' | 'goal_near' | 'recurring' | 'nudge' | 'positive' | 'reminder';
  severity: 'danger' | 'warning' | 'success' | 'info';
  title: string;
  body: string;
  route: string;
  timestamp: string;
}

export interface CustomReminder extends CustomReminderSchedule {
  createdAt: string;
}

interface NotificationState {
  prefs: NotificationPrefs;
  schedule: Required<ScheduleConfig>;
  customReminders: CustomReminder[];
  readIds: string[];

  fetchPrefs: () => Promise<void>;
  updatePrefs: (nextPrefs: NotificationPrefs, nextSchedule?: Partial<ScheduleConfig>) => Promise<void>;
  updateSchedule: (partial: Partial<ScheduleConfig>) => Promise<void>;
  addCustomReminder: (input: Omit<CustomReminder, 'id' | 'createdAt' | 'osNotificationId'>) => Promise<void>;
  toggleCustomReminder: (id: string) => Promise<void>;
  deleteCustomReminder: (id: string) => Promise<void>;
  markRead: (id: string) => void;
  markAllRead: (ids: string[]) => void;
}

const DEFAULT_PREFS: NotificationPrefs = {
  budget_reminders: true,
  savings_reminders: true,
  spending_alerts: true,
  monthly_summary: true,
  spending_alert_threshold: 80,
};

const DEFAULT_SCHEDULE: Required<ScheduleConfig> = {
  budgetHour: 20,
  budgetMinute: 0,
  savingsWeekday: 2, // Monday
  savingsHour: 11,
  recurringBillAlerts: true,
};

export function buildAutomatedAlerts(
  dashboard: DashboardData | null,
  prefs: NotificationPrefs,
  schedule: Required<ScheduleConfig>,
  customReminders: CustomReminder[]
): SmartAlertItem[] {
  const alerts: SmartAlertItem[] = [];
  const curr = dashboard?.currency || 'INR';
  const nowLabel = 'Live now';

  if (dashboard) {
    const s = dashboard.summary;
    const threshold = prefs.spending_alert_threshold || 80;

    // 1. Deficit / overspending alert
    if (prefs.spending_alerts && s.total_income > 0 && s.total_expenses > s.total_income) {
      const deficit = s.total_expenses - s.total_income;
      alerts.push({
        id: `auto_deficit_${dashboard.month_key}`,
        kind: 'deficit',
        severity: 'danger',
        title: 'Spending exceeds monthly income',
        body: `You are ${formatCurrency(deficit, curr)} over your ${s.income_basis} income for ${dashboard.month_key}. Review expenses right away.`,
        route: '/(tabs)/money',
        timestamp: nowLabel,
      });
    }

    // 2. Overall & category budget threshold alerts
    if (prefs.spending_alerts) {
      const allBudgets = [
        ...(dashboard.overall_budget ? [dashboard.overall_budget] : []),
        ...(dashboard.category_budgets || []),
      ];
      allBudgets.forEach((b) => {
        const label = b.category === 'overall' ? 'Overall Monthly' : b.category;
        if (b.percent_used > 100) {
          alerts.push({
            id: `auto_budget_over_${b.category}_${dashboard.month_key}`,
            kind: 'budget_exceeded',
            severity: 'danger',
            title: `${label} budget exceeded (${Math.round(b.percent_used)}%)`,
            body: `Spent ${formatCurrency(b.spent, curr)} of ${formatCurrency(b.monthly_limit, curr)}. Over by ${formatCurrency(Math.abs(b.remaining), curr)}.`,
            route: '/(tabs)/budgets',
            timestamp: 'Budget alert',
          });
        } else if (b.percent_used >= threshold) {
          alerts.push({
            id: `auto_budget_warn_${b.category}_${dashboard.month_key}_${threshold}`,
            kind: 'budget_warning',
            severity: 'warning',
            title: `${label} reached ${Math.round(b.percent_used)}% of cap`,
            body: `Alert triggered at your ${threshold}% limit. ${formatCurrency(b.remaining, curr)} left this month.`,
            route: '/(tabs)/budgets',
            timestamp: 'Threshold alert',
          });
        }
      });
    }

    // 3. Savings goals milestones
    if (prefs.savings_reminders) {
      (dashboard.savings_goals || []).forEach((g) => {
        if (g.progress_pct >= 100) {
          alerts.push({
            id: `auto_goal_done_${g.id}`,
            kind: 'goal_done',
            severity: 'success',
            title: `Goal completed: ${g.name}`,
            body: `Amazing work! You hit ${formatCurrency(g.current_amount, curr)} of your ${formatCurrency(g.target_amount, curr)} target.`,
            route: '/(tabs)/budgets',
            timestamp: 'Milestone',
          });
        } else if (g.progress_pct >= 75) {
          alerts.push({
            id: `auto_goal_near_${g.id}`,
            kind: 'goal_near',
            severity: 'info',
            title: `Almost there: ${g.name} (${Math.round(g.progress_pct)}%)`,
            body: `Only ${formatCurrency(g.remaining_amount, curr)} left to reach your target.`,
            route: '/(tabs)/budgets',
            timestamp: 'Goal progress',
          });
        }
      });
    }

    // 4. Recurring bills & subscriptions alert
    const recurring = dashboard.recurring_transactions || [];
    if (schedule.recurringBillAlerts && recurring.length > 0) {
      const recTotal = recurring.reduce((sum, t) => sum + t.amount, 0);
      alerts.push({
        id: `auto_recurring_${dashboard.month_key}_${recurring.length}`,
        kind: 'recurring',
        severity: 'info',
        title: `${recurring.length} active recurring bills (${formatCurrency(recTotal, curr)}/mo)`,
        body: `That's about ${formatCurrency(recTotal * 12, curr)}/year. Tap to inspect or ask Nemo which to trim.`,
        route: '/subscriptions',
        timestamp: 'Subscriptions',
      });
    }

    // 5. Missing budget nudge
    if (prefs.budget_reminders && !dashboard.overall_budget) {
      alerts.push({
        id: `auto_nudge_budget_${dashboard.month_key}`,
        kind: 'nudge',
        severity: 'info',
        title: 'Set your monthly budget cap',
        body: 'Try the 1-tap 50/30/20 plan so Nemo can warn you automatically before you overspend.',
        route: '/(tabs)/budgets',
        timestamp: 'Suggested',
      });
    }

    // 6. Positive savings surplus summary
    if (prefs.monthly_summary && s.available_balance > 0 && s.total_income > 0) {
      const rate = Math.round((s.available_balance / s.total_income) * 100);
      if (rate >= 20) {
        alerts.push({
          id: `auto_surplus_${dashboard.month_key}`,
          kind: 'positive',
          severity: 'success',
          title: `Strong month: ${rate}% saved so far`,
          body: `${formatCurrency(s.available_balance, curr)} remains unspent in ${dashboard.month_key}. Consider boosting a savings goal.`,
          route: '/(tabs)/budgets',
          timestamp: 'Summary',
        });
      }
    }
  }

  // 7. Surface enabled custom reminders cleanly inside the panel
  customReminders
    .filter((r) => r.enabled)
    .forEach((r) => {
      const timeStr = `${String(r.hour).padStart(2, '0')}:${String(r.minute).padStart(2, '0')}`;
      alerts.push({
        id: `custom_active_${r.id}`,
        kind: 'reminder',
        severity: 'info',
        title: r.title,
        body: r.body || `Scheduled ${r.cadence} reminder at ${timeStr}.`,
        route: r.route || '/(tabs)/home',
        timestamp: r.cadence === 'once' ? 'One-time' : `${r.cadence} · ${timeStr}`,
      });
    });

  return alerts;
}

export const useNotificationStore = create<NotificationState>()(
  persist(
    (set, get) => ({
      prefs: DEFAULT_PREFS,
      schedule: DEFAULT_SCHEDULE,
      customReminders: [],
      readIds: [],

      fetchPrefs: async () => {
        const token = await getStoredToken();
        if (!token) return;
        try {
          const data = await apiRequest<NotificationPrefs>('/api/settings/notifications');
          set({ prefs: data });
        } catch {}
      },

      updatePrefs: async (nextPrefs, nextSchedule) => {
        const mergedSchedule = { ...get().schedule, ...(nextSchedule || {}) };
        set({ prefs: nextPrefs, schedule: mergedSchedule });
        await apiRequest('/api/settings/notifications', {
          method: 'PUT',
          body: JSON.stringify(nextPrefs),
        });
        await syncLocalReminderSchedules(nextPrefs, mergedSchedule, get().customReminders);
      },

      updateSchedule: async (partial) => {
        const mergedSchedule = { ...get().schedule, ...partial };
        set({ schedule: mergedSchedule });
        await syncLocalReminderSchedules(get().prefs, mergedSchedule, get().customReminders);
      },

      addCustomReminder: async (input) => {
        const id = `rem_${Date.now()}`;
        const reminder: CustomReminder = {
          ...input,
          id,
          createdAt: new Date().toISOString(),
        };
        const osNotificationId = await scheduleCustomReminderNotification(reminder).catch(() => undefined);
        if (osNotificationId) reminder.osNotificationId = osNotificationId;
        set((s) => ({ customReminders: [reminder, ...s.customReminders] }));
      },

      toggleCustomReminder: async (id) => {
        const target = get().customReminders.find((r) => r.id === id);
        if (!target) return;
        const nextEnabled = !target.enabled;
        let nextOsId = target.osNotificationId;
        if (!nextEnabled) {
          await cancelNotificationById(target.osNotificationId);
          nextOsId = undefined;
        } else {
          nextOsId = await scheduleCustomReminderNotification({
            ...target,
            enabled: true,
          }).catch(() => undefined);
        }
        set((s) => ({
          customReminders: s.customReminders.map((r) =>
            r.id === id ? { ...r, enabled: nextEnabled, osNotificationId: nextOsId } : r
          ),
        }));
      },

      deleteCustomReminder: async (id) => {
        const target = get().customReminders.find((r) => r.id === id);
        if (target?.osNotificationId) {
          await cancelNotificationById(target.osNotificationId);
        }
        set((s) => ({
          customReminders: s.customReminders.filter((r) => r.id !== id),
          readIds: s.readIds.filter((rid) => rid !== `custom_active_${id}`),
        }));
      },

      markRead: (id) =>
        set((s) => (s.readIds.includes(id) ? s : { readIds: [...s.readIds, id] })),

      markAllRead: (ids) =>
        set((s) => ({ readIds: Array.from(new Set([...s.readIds, ...ids])) })),
    }),
    {
      name: 'nemo_notifications_v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({
        schedule: s.schedule,
        customReminders: s.customReminders,
        readIds: s.readIds,
      }),
    }
  )
);
