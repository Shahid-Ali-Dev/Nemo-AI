// mobile/src/services/notifications.ts
import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { suppressNextAppLock } from '../components/AppLockGate';

const CHANNEL_ID = 'nemo-alerts';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

export interface NotificationPrefs {
  budget_reminders: boolean;
  savings_reminders: boolean;
  spending_alerts: boolean;
  monthly_summary: boolean;
  spending_alert_threshold: number;
}

export interface ScheduleConfig {
  budgetHour?: number;
  budgetMinute?: number;
  savingsWeekday?: number; // 1 = Sun, 2 = Mon, ... 7 = Sat
  savingsHour?: number;
  recurringBillAlerts?: boolean;
}

export interface CustomReminderSchedule {
  id: string;
  title: string;
  body: string;
  cadence: 'daily' | 'weekly' | 'monthly' | 'once';
  hour: number;
  minute: number;
  weekday: number; // 1-7
  dayOfMonth: number; // 1-28
  delaySeconds?: number;
  route: string;
  enabled: boolean;
  osNotificationId?: string;
}

export async function getNotificationPermissionStatus(): Promise<'granted' | 'denied' | 'undetermined' | 'web'> {
  if (Platform.OS === 'web') return 'web';
  const { status } = await Notifications.getPermissionsAsync();
  return status;
}

export async function ensureNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Nemo Finance Alerts',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 150, 200],
      lightColor: '#0EA5A4',
    });
  }
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  suppressNextAppLock(60_000);
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

export async function cancelNotificationById(id?: string) {
  if (Platform.OS === 'web' || !id) return;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
}

export async function scheduleCustomReminderNotification(
  reminder: CustomReminderSchedule
): Promise<string | undefined> {
  if (Platform.OS === 'web' || !reminder.enabled) return undefined;
  const granted = await ensureNotificationPermissions();
  if (!granted) return undefined;

  let trigger: Notifications.NotificationTriggerInput;
  if (reminder.cadence === 'once') {
    trigger = {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: Math.max(reminder.delaySeconds || 60, 5),
      channelId: CHANNEL_ID,
    };
  } else if (reminder.cadence === 'daily') {
    trigger = {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: reminder.hour,
      minute: reminder.minute,
      channelId: CHANNEL_ID,
    };
  } else if (reminder.cadence === 'weekly') {
    trigger = {
      type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
      weekday: reminder.weekday,
      hour: reminder.hour,
      minute: reminder.minute,
      channelId: CHANNEL_ID,
    };
  } else {
    trigger = {
      type: Notifications.SchedulableTriggerInputTypes.MONTHLY,
      day: Math.min(Math.max(reminder.dayOfMonth, 1), 28),
      hour: reminder.hour,
      minute: reminder.minute,
      channelId: CHANNEL_ID,
    };
  }

  return Notifications.scheduleNotificationAsync({
    content: {
      title: reminder.title,
      body: reminder.body || 'Tap to open Nemo AI and review.',
      data: { route: reminder.route || '/(tabs)/home', reminderId: reminder.id },
    },
    trigger,
  });
}

export async function syncLocalReminderSchedules(
  prefs: NotificationPrefs,
  schedule: ScheduleConfig = {},
  customReminders: CustomReminderSchedule[] = []
) {
  if (Platform.OS === 'web') return;
  const granted = await ensureNotificationPermissions();
  if (!granted) return;

  await Notifications.cancelAllScheduledNotificationsAsync();

  if (prefs.budget_reminders) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Nemo Budget Check-In',
        body: 'Quick 10-second check on your monthly spending limits.',
        data: { route: '/(tabs)/budgets' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: schedule.budgetHour ?? 20,
        minute: schedule.budgetMinute ?? 0,
        channelId: CHANNEL_ID,
      },
    });
  }

  if (prefs.savings_reminders) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Grow Your Savings Goal',
        body: 'Even a small transfer today keeps your savings streak alive!',
        data: { route: '/(tabs)/budgets' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: schedule.savingsWeekday ?? 2,
        hour: schedule.savingsHour ?? 11,
        minute: 0,
        channelId: CHANNEL_ID,
      },
    });
  }

  if (schedule.recurringBillAlerts) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Upcoming Subscriptions Check',
        body: 'Review active recurring bills and trim anything you no longer use.',
        data: { route: '/subscriptions' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: 6,
        hour: 10,
        minute: 30,
        channelId: CHANNEL_ID,
      },
    });
  }

  if (prefs.monthly_summary) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Your Monthly Nemo Summary Is Ready',
        body: 'See your top spending categories and how much you saved this month.',
        data: { route: '/(tabs)/home' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.MONTHLY,
        day: 1,
        hour: 9,
        minute: 30,
        channelId: CHANNEL_ID,
      },
    });
  }

  // Re-schedule enabled custom reminders cleanly
  for (const r of customReminders) {
    if (r.enabled && r.cadence !== 'once') {
      await scheduleCustomReminderNotification(r).catch(() => {});
    }
  }
}

export async function scheduleDemoSpendingAlert(seconds = 5, customTitle?: string, customBody?: string) {
  if (Platform.OS === 'web') {
    throw new Error('Device push preview works on Android/iOS builds. Alerts still appear in your Notification Center here!');
  }
  const granted = await ensureNotificationPermissions();
  if (!granted) throw new Error('Please allow notification permissions in system settings.');

  await Notifications.scheduleNotificationAsync({
    content: {
      title: customTitle || 'Nemo Spending Limit Alert',
      body: customBody || 'Heads up! You crossed your budget alert threshold. Tap to review.',
      data: { route: '/(tabs)/budgets' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds,
      channelId: CHANNEL_ID,
    },
  });
}

export function useNotificationDeepLinks(router: ReturnType<typeof useRouter>) {
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const navigateFromResponse = (response: Notifications.NotificationResponse | null) => {
      const route = response?.notification.request.content.data?.route;
      if (typeof route === 'string' && route.startsWith('/')) {
        router.push(route as any);
      }
    };

    const last = Notifications.getLastNotificationResponse();
    if (last) {
      navigateFromResponse(last);
      Notifications.clearLastNotificationResponse();
    }

    const sub = Notifications.addNotificationResponseReceivedListener(navigateFromResponse);
    return () => sub.remove();
  }, [router]);
}
