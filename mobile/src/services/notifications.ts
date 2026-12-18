// mobile/src/services/notifications.ts
import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Router } from 'expo-router';

const CHANNEL_ID = 'nemo-alerts';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export interface NotificationPrefs {
  budget_reminders: boolean;
  savings_reminders: boolean;
  spending_alerts: boolean;
  monthly_summary: boolean;
  spending_alert_threshold: number;
}

export async function ensureNotificationPermissions(): Promise<boolean> {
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
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

export async function syncLocalReminderSchedules(prefs: NotificationPrefs) {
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
        hour: 20,
        minute: 0,
        channelId: CHANNEL_ID,
      },
    });
  }

  if (prefs.savings_reminders) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Grow Your Savings Goal',
        body: 'Even ₹500 moved today keeps your savings streak alive!',
        data: { route: '/(tabs)/budgets' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: 1, // Sunday
        hour: 11,
        minute: 0,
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
}

/** Demo helper: fires a real background notification after 5s and deep-links to Budgets on tap */
export async function scheduleDemoSpendingAlert(seconds = 5) {
  const granted = await ensureNotificationPermissions();
  if (!granted) throw new Error('Please allow notification permissions in system settings.');

  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Nemo Spending Limit Alert',
      body: 'Heads up! You crossed 80% of your Shopping budget. Tap to review.',
      data: { route: '/(tabs)/budgets' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds,
      channelId: CHANNEL_ID,
    },
  });
}

/** Handles both live notification taps and cold-start taps when the app was closed */
export function useNotificationDeepLinks(router: Router) {
  useEffect(() => {
    const navigateFromResponse = (response: Notifications.NotificationResponse | null) => {
      const route = response?.notification.request.content.data?.route;
      if (typeof route === 'string' && route.startsWith('/')) {
        router.push(route as any);
      }
    };

    // Cold-start launch from a closed-app notification tap
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      navigateFromResponse(last);
      Notifications.clearLastNotificationResponse();
    }

    // Background / foreground tap listener
    const sub = Notifications.addNotificationResponseReceivedListener(navigateFromResponse);
    return () => sub.remove();
  }, [router]);
}