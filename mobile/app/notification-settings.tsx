// mobile/app/notification-settings.tsx
import React, { useCallback, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
} from 'lucide-react-native';
import {
  getNotificationPermissionStatus,
  scheduleDemoSpendingAlert,
} from '../src/services/notifications';
import { TimePickerControl, formatTime12h } from '../src/components/TimePickerControl';
import { useNotificationStore } from '../src/store/notificationStore';
import { useTheme } from '../src/theme/useTheme';
import { playFeedback, playHaptic } from '../src/services/feedback';
import { Radius, Shadow, Spacing } from '../src/theme/tokens';

const ALL_DAYS = [
  { label: 'Mon', val: 2 },
  { label: 'Tue', val: 3 },
  { label: 'Wed', val: 4 },
  { label: 'Thu', val: 5 },
  { label: 'Fri', val: 6 },
  { label: 'Sat', val: 7 },
  { label: 'Sun', val: 1 },
];

export default function NotificationSettingsScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { prefs, schedule, customReminders, fetchPrefs, updatePrefs, updateSchedule } =
    useNotificationStore();
  const [permStatus, setPermStatus] = useState<string>(() =>
    Platform.OS === 'web' ? 'web' : 'checking'
  );
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  useFocusEffect(
    useCallback(() => {
      fetchPrefs();
      getNotificationPermissionStatus().then(setPermStatus).catch(() => {});
    }, [fetchPrefs])
  );

  const toggle = async (key: 'budget_reminders' | 'savings_reminders' | 'spending_alerts' | 'monthly_summary') => {
    Haptics.selectionAsync().catch(() => {});
    try {
      await updatePrefs({ ...prefs, [key]: !prefs[key] });
    } catch (err: any) {
      showToast(err.message || 'Could not save preference.');
    }
  };

  const adjustThreshold = async (delta: number) => {
    const next = Math.min(100, Math.max(50, (prefs.spending_alert_threshold || 80) + delta));
    if (next === prefs.spending_alert_threshold) return;
    Haptics.selectionAsync().catch(() => {});
    try {
      await updatePrefs({ ...prefs, spending_alert_threshold: next });
      showToast(`Spending alerts set to ${next}% of budget.`);
    } catch (err: any) {
      showToast(err.message || 'Could not update threshold.');
    }
  };

  const handleTest = async () => {
    try {
      await scheduleDemoSpendingAlert(5);
      playFeedback('success');
      showToast('Alert scheduled! Close the app — fires in 5 seconds.');
    } catch (err: any) {
      playFeedback('warning');
      showToast(err.message || 'Permission required for device notifications.');
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <Pressable
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => router.back()}
        >
          <ArrowLeft size={20} color={colors.heroDark} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.heroDark }]}>Notification Settings</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {toast ? (
          <View style={[styles.toast, { backgroundColor: isDark ? colors.primary : colors.heroDark }]}>
            <Text style={[styles.toastText, { color: isDark ? '#0B162C' : '#FFF' }]}>{toast}</Text>
          </View>
        ) : null}

        {/* Status Card */}
        <View style={[styles.statusCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.statusIcon, { backgroundColor: colors.successSoft }]}>
            <ShieldCheck size={18} color={permStatus === 'granted' ? colors.success : colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.statusTitle, { color: colors.heroDark }]}>
              {permStatus === 'granted'
                ? 'Device push alerts enabled'
                : permStatus === 'web'
                ? 'In-app Notification Center active'
                : permStatus === 'checking'
                ? 'Checking alert status...'
                : 'Enable push alerts for background reminders'}
            </Text>
            <Text style={[styles.statusSub, { color: colors.textMuted }]}>
              {customReminders.filter((r) => r.enabled).length} custom reminders active
            </Text>
          </View>
        </View>

        {/* Manage Inbox & Custom Reminders Shortcut */}
        <Pressable
          style={[styles.shortcutCard, { backgroundColor: colors.surface, borderColor: colors.bannerTealBorder }]}
          onPress={() => router.push('/notifications' as any)}
        >
          <View style={[styles.statusIcon, { backgroundColor: colors.primarySoft }]}>
            <Clock size={18} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.heroDark }]}>Notification Center & Reminders</Text>
            <Text style={[styles.statusSub, { color: colors.textMuted }]}>
              View alerts inbox or schedule custom reminders
            </Text>
          </View>
          <ChevronRight size={18} color={colors.textMuted} />
        </Pressable>

        {/* Automated Smart Alerts */}
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.cardHead}>
            <Bell size={16} color={colors.primary} />
            <Text style={[styles.cardTitle, { color: colors.heroDark }]}>Automated Alerts</Text>
          </View>

          <View style={[styles.switchRow, { borderTopColor: colors.surfaceMuted }]}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Spending Limit Alerts</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Warn when budgets approach your cap</Text>
            </View>
            <Switch
              value={prefs.spending_alerts}
              onValueChange={() => toggle('spending_alerts')}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>

          {prefs.spending_alerts ? (
            <View style={styles.subControl}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Dynamic alert threshold (50% – 100%)
              </Text>
              <View style={[styles.stepperRow, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                <Pressable
                  style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                  onPress={() => adjustThreshold(-5)}
                >
                  <Minus size={16} color={colors.text} />
                </Pressable>
                <View style={{ alignItems: 'center' }}>
                  <Text style={[styles.stepVal, { color: colors.heroDark }]}>
                    {prefs.spending_alert_threshold}%
                  </Text>
                  <Text style={[styles.stepSub, { color: colors.textMuted }]}>of monthly budget</Text>
                </View>
                <Pressable
                  style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                  onPress={() => adjustThreshold(5)}
                >
                  <Plus size={16} color={colors.text} />
                </Pressable>
              </View>
            </View>
          ) : null}

          <View style={[styles.switchRow, { borderTopColor: colors.surfaceMuted }]}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Recurring Bill Alerts</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Weekly check on subscriptions & EMIs</Text>
            </View>
            <Switch
              value={schedule.recurringBillAlerts}
              onValueChange={() => {
                Haptics.selectionAsync().catch(() => {});
                updateSchedule({ recurringBillAlerts: !schedule.recurringBillAlerts });
              }}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>

          <View style={[styles.switchRow, { borderTopColor: colors.surfaceMuted }]}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Monthly Financial Summary</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>1st of every month at 9:30 AM</Text>
            </View>
            <Switch
              value={prefs.monthly_summary}
              onValueChange={() => toggle('monthly_summary')}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>
        </View>

        {/* Scheduled Check-Ins with Dynamic Time Picker */}
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.cardHead}>
            <Clock size={16} color={colors.primary} />
            <Text style={[styles.cardTitle, { color: colors.heroDark }]}>Scheduled Check-Ins</Text>
          </View>

          <View style={[styles.switchRow, { borderTopColor: colors.surfaceMuted }]}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Daily Budget Check-In</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                {formatTime12h(schedule.budgetHour, schedule.budgetMinute)} daily
              </Text>
            </View>
            <Switch
              value={prefs.budget_reminders}
              onValueChange={() => toggle('budget_reminders')}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>

          {prefs.budget_reminders ? (
            <View style={styles.subControl}>
              <TimePickerControl
                hour={schedule.budgetHour}
                minute={schedule.budgetMinute}
                onChange={(h, m) => updateSchedule({ budgetHour: h, budgetMinute: m })}
              />
            </View>
          ) : null}

          <View style={[styles.switchRow, { borderTopColor: colors.surfaceMuted }]}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Weekly Savings Goal Reminder</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Pick any day of the week</Text>
            </View>
            <Switch
              value={prefs.savings_reminders}
              onValueChange={() => toggle('savings_reminders')}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>

          {prefs.savings_reminders ? (
            <View style={styles.subControl}>
              <View style={styles.chipRow}>
                {ALL_DAYS.map((sd) => {
                  const active = schedule.savingsWeekday === sd.val;
                  return (
                    <Pressable
                      key={sd.val}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? colors.primary : colors.bg, borderColor: active ? colors.primary : colors.border },
                      ]}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        updateSchedule({ savingsWeekday: sd.val });
                      }}
                    >
                      <Text style={[styles.chipText, { color: active ? colors.onPrimary : colors.text }]}>
                        {sd.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>

        <Pressable
          style={[styles.testBtn, { backgroundColor: colors.primarySoft, borderColor: colors.bannerTealBorder }]}
          onPress={handleTest}
        >
          <Text style={[styles.testBtnText, { color: colors.primaryDark }]}>
            Send Test Spending Alert (5s delay)
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  scroll: { padding: 16, gap: 13, paddingBottom: 40 },
  toast: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: Radius.full,
    alignSelf: 'center',
  },
  toastText: { fontSize: 12.5, fontWeight: '700', textAlign: 'center' },

  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  shortcutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    ...Shadow.card,
  },
  statusIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusTitle: { fontSize: 13.5, fontWeight: '800' },
  statusSub: { fontSize: 11.5, marginTop: 2 },

  card: {
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    gap: 6,
    ...Shadow.card,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 4 },
  cardTitle: { fontSize: 14.5, fontWeight: '800' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderTopWidth: 1,
  },
  rowTitle: { fontSize: 13.5, fontWeight: '700' },
  rowSub: { fontSize: 11.5, marginTop: 1 },
  subControl: { gap: 6, paddingBottom: 8 },
  label: { fontSize: 11.5, fontWeight: '700' },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepVal: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  stepSub: { fontSize: 10.5, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 6.5,
    borderRadius: Radius.full,
  },
  chipText: { fontSize: 11.5, fontWeight: '700' },

  testBtn: {
    paddingVertical: 14,
    borderRadius: Radius.full,
    alignItems: 'center',
    borderWidth: 1,
  },
  testBtnText: { fontSize: 13.5, fontWeight: '800' },
});
