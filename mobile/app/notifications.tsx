// mobile/app/notifications.tsx
import React, { useCallback, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Calendar,
  CheckCheck,
  CheckCircle2,
  Clock,
  Info,
  Plus,
  Repeat,
  Sliders,
  Trash2,
  X,
} from 'lucide-react-native';
import { NemoMascot } from '../src/components/NemoMascot';
import { TimePickerControl, formatTime12h } from '../src/components/TimePickerControl';
import { useFinanceStore } from '../src/store/financeStore';
import {
  SmartAlertItem,
  buildAutomatedAlerts,
  useNotificationStore,
} from '../src/store/notificationStore';
import { useTheme } from '../src/theme/useTheme';
import { playFeedback, playHaptic } from '../src/services/feedback';
import { Radius, Shadow, Spacing } from '../src/theme/tokens';

const QUICK_TEMPLATES = [
  { title: 'Log today’s expenses', body: 'Take 15 seconds to record coffee, meals, or rides.', route: '/(tabs)/money', cadence: 'daily' as const },
  { title: 'Pay credit card bill', body: 'Clear statement balance to avoid interest charges.', route: '/(tabs)/money', cadence: 'monthly' as const },
  { title: 'Top up savings goal', body: 'Move a little into your emergency or travel fund.', route: '/(tabs)/budgets', cadence: 'weekly' as const },
  { title: 'Review subscriptions', body: 'Check if any recurring bills should be paused.', route: '/subscriptions', cadence: 'monthly' as const },
];

const WEEKDAYS = [
  { val: 2, label: 'Mon' },
  { val: 3, label: 'Tue' },
  { val: 4, label: 'Wed' },
  { val: 5, label: 'Thu' },
  { val: 6, label: 'Fri' },
  { val: 7, label: 'Sat' },
  { val: 1, label: 'Sun' },
];

const TARGET_ROUTES = [
  { route: '/(tabs)/home', label: 'Dashboard' },
  { route: '/(tabs)/money', label: 'Money' },
  { route: '/(tabs)/budgets', label: 'Budgets' },
  { route: '/subscriptions', label: 'Bills' },
  { route: '/(tabs)/nemo', label: 'Nemo AI' },
];

export default function NotificationsCenterScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { dashboard, fetchDashboard } = useFinanceStore();
  const insets = useSafeAreaInsets();
  const {
    prefs,
    schedule,
    customReminders,
    readIds,
    fetchPrefs,
    addCustomReminder,
    toggleCustomReminder,
    deleteCustomReminder,
    markRead,
    markAllRead,
  } = useNotificationStore();

  const [tab, setTab] = useState<'alerts' | 'reminders'>('alerts');
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [cadence, setCadence] = useState<'daily' | 'weekly' | 'monthly' | 'once'>('daily');
  const [hour, setHour] = useState(20);
  const [minute, setMinute] = useState(0);
  const [weekday, setWeekday] = useState(2);
  const [dayOfMonth, setDayOfMonth] = useState('1');
  const [delayVal, setDelayVal] = useState('15');
  const [delayUnit, setDelayUnit] = useState<'min' | 'hr'>('min');
  const [targetRoute, setTargetRoute] = useState('/(tabs)/money');
  const [toast, setToast] = useState('');

  // Dynamic quick templates driven by live user data when available
  const dynamicTemplates = useMemo(() => {
    const list: { title: string; body: string; route: string; cadence: 'daily' | 'weekly' | 'monthly' }[] = [];
    const overBudget = (dashboard?.category_budgets || []).find((b) => b.percent_used >= 80);
    if (overBudget) {
      list.push({
        title: `Check ${overBudget.category} spend`,
        body: `Review ${overBudget.category} expenses so you stay within limit.`,
        route: '/(tabs)/budgets',
        cadence: 'daily',
      });
    }
    const topGoal = dashboard?.savings_goals?.[0];
    if (topGoal) {
      list.push({
        title: `Top up ${topGoal.name}`,
        body: `Move a little toward ${topGoal.name} this week.`,
        route: '/(tabs)/budgets',
        cadence: 'weekly',
      });
    }
    list.push(...QUICK_TEMPLATES);
    return list.slice(0, 5);
  }, [dashboard]);

  useFocusEffect(
    useCallback(() => {
      fetchDashboard();
      fetchPrefs();
    }, [fetchDashboard, fetchPrefs])
  );

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const alerts = useMemo(
    () => buildAutomatedAlerts(dashboard, prefs, schedule, customReminders),
    [dashboard, prefs, schedule, customReminders]
  );

  const unreadCount = alerts.filter((a) => !readIds.includes(a.id)).length;

  const openAlert = (a: SmartAlertItem) => {
    Haptics.selectionAsync().catch(() => {});
    markRead(a.id);
    if (a.route) {
      router.push(a.route as any);
    }
  };

  const handleMarkAllRead = () => {
    Haptics.selectionAsync().catch(() => {});
    markAllRead(alerts.map((a) => a.id));
    showToast('All caught up!');
  };

  const applyTemplate = (tpl: (typeof QUICK_TEMPLATES)[number]) => {
    playHaptic('selection');
    setTitle(tpl.title);
    setBody(tpl.body);
    setTargetRoute(tpl.route);
    setCadence(tpl.cadence);
  };

  const handleSaveReminder = async () => {
    if (!title.trim()) {
      playFeedback('warning');
      return;
    }
    const dom = Math.min(Math.max(Number(dayOfMonth) || 1, 1), 28);
    const numDelay = Math.max(Number(delayVal) || 1, 1);
    const delaySec = delayUnit === 'hr' ? numDelay * 3600 : numDelay * 60;
    setModalOpen(false);
    await addCustomReminder({
      title: title.trim(),
      body: body.trim(),
      cadence,
      hour,
      minute,
      weekday,
      dayOfMonth: dom,
      delaySeconds: cadence === 'once' ? delaySec : undefined,
      route: targetRoute,
      enabled: true,
    });
    playFeedback('success');
    setTitle('');
    setBody('');
    setTab('reminders');
    showToast(
      Platform.OS === 'web'
        ? 'Reminder saved and added to your Notification Center!'
        : 'Custom reminder scheduled!'
    );
  };

  const severityPalette = (sev: SmartAlertItem['severity']) => {
    switch (sev) {
      case 'danger':
        return { bg: colors.dangerSoft, fg: colors.danger, Icon: AlertTriangle };
      case 'warning':
        return { bg: colors.warningSoft, fg: colors.warning, Icon: AlertTriangle };
      case 'success':
        return { bg: colors.successSoft, fg: colors.success, Icon: CheckCircle2 };
      default:
        return { bg: colors.primarySoft, fg: colors.primary, Icon: Info };
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => router.back()}
        >
          <ArrowLeft size={20} color={colors.heroDark} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={[styles.headerTitle, { color: colors.heroDark }]}>Notifications</Text>
          <Text style={[styles.headerSub, { color: colors.textMuted }]}>
            {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
          </Text>
        </View>
        <Pressable
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => router.push('/notification-settings' as any)}
          accessibilityLabel="Notification preferences"
        >
          <Sliders size={18} color={colors.heroDark} />
        </Pressable>
      </View>

      {toast ? (
        <View style={[styles.toast, { backgroundColor: isDark ? colors.primary : colors.heroDark }]}>
          <Text style={[styles.toastText, { color: isDark ? '#0B162C' : '#FFF' }]}>{toast}</Text>
        </View>
      ) : null}

      {/* Segmented Switcher */}
      <View style={[styles.segWrap, { backgroundColor: colors.surfaceMuted }]}>
        <Pressable
          style={[styles.segBtn, tab === 'alerts' && { backgroundColor: isDark ? colors.primary : colors.heroDark }]}
          onPress={() => {
            playHaptic('selection');
            setTab('alerts');
          }}
        >
          <Bell size={14} color={tab === 'alerts' ? (isDark ? '#0B162C' : '#FFF') : colors.textSecondary} />
          <Text style={[styles.segText, { color: tab === 'alerts' ? (isDark ? '#0B162C' : '#FFF') : colors.textSecondary }]}>
            Inbox ({alerts.length})
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segBtn, tab === 'reminders' && { backgroundColor: isDark ? colors.primary : colors.heroDark }]}
          onPress={() => {
            playHaptic('selection');
            setTab('reminders');
          }}
        >
          <Clock size={14} color={tab === 'reminders' ? (isDark ? '#0B162C' : '#FFF') : colors.textSecondary} />
          <Text style={[styles.segText, { color: tab === 'reminders' ? (isDark ? '#0B162C' : '#FFF') : colors.textSecondary }]}>
            Reminders ({customReminders.length})
          </Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {tab === 'alerts' ? (
          <>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>AUTOMATED ALERTS & ACTIVE REMINDERS</Text>
              {unreadCount > 0 ? (
                <Pressable style={styles.markAllBtn} onPress={handleMarkAllRead}>
                  <CheckCheck size={14} color={colors.primary} />
                  <Text style={[styles.markAllText, { color: colors.primary }]}>Mark read</Text>
                </Pressable>
              ) : null}
            </View>

            {alerts.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <NemoMascot mood="happy" size={102} showShadow showEffects darkSurface={isDark} />
                <Text style={[styles.emptyTitle, { color: colors.heroDark }]}>You’re all clear!</Text>
                <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                  No overspending warnings right now. Automated alerts will appear here whenever budgets, goals, or bills need attention.
                </Text>
              </View>
            ) : (
              alerts.map((a) => {
                const { bg, fg, Icon } = severityPalette(a.severity);
                const unread = !readIds.includes(a.id);
                return (
                  <Pressable
                    key={a.id}
                    style={[
                      styles.alertCard,
                      { backgroundColor: colors.surface, borderColor: unread ? colors.primary : colors.border },
                    ]}
                    onPress={() => openAlert(a)}
                  >
                    <View style={[styles.alertIcon, { backgroundColor: bg }]}>
                      {a.kind === 'reminder' ? (
                        <Clock size={17} color={fg} />
                      ) : (
                        <Icon size={17} color={fg} />
                      )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <View style={styles.rowBetween}>
                        <Text style={[styles.alertTitle, { color: colors.heroDark }]} numberOfLines={1}>
                          {a.title}
                        </Text>
                        {unread ? <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} /> : null}
                      </View>
                      <Text style={[styles.alertBody, { color: colors.textSecondary }]}>{a.body}</Text>
                      <Text style={[styles.alertTime, { color: colors.textMuted }]}>{a.timestamp}</Text>
                    </View>
                  </Pressable>
                );
              })
            )}
          </>
        ) : (
          <>
            <Pressable
              style={[styles.addReminderBanner, { backgroundColor: colors.primary }]}
              onPress={() => setModalOpen(true)}
            >
              <Plus size={18} color={isDark ? '#0B162C' : '#FFF'} />
              <Text style={[styles.addReminderText, { color: isDark ? '#0B162C' : '#FFF' }]}>Create Custom Reminder</Text>
            </Pressable>

            {customReminders.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <NemoMascot mood="idle" size={96} showShadow darkSurface={isDark} />
                <Text style={[styles.emptyTitle, { color: colors.heroDark }]}>No custom reminders yet</Text>
                <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                  Set reminders at any custom time for rent, bills, daily logs, or savings transfers.
                </Text>
              </View>
            ) : (
              customReminders.map((r) => {
                const timeStr = formatTime12h(r.hour, r.minute);
                const dayLabel =
                  r.cadence === 'weekly'
                    ? WEEKDAYS.find((w) => w.val === r.weekday)?.label || 'Mon'
                    : r.cadence === 'monthly'
                    ? `Day ${r.dayOfMonth}`
                    : r.cadence === 'once'
                    ? 'One-time'
                    : 'Every day';

                return (
                  <View
                    key={r.id}
                    style={[
                      styles.remCard,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                      !r.enabled && { opacity: 0.6 },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                      <Text style={[styles.alertTitle, { color: colors.heroDark }]} numberOfLines={1}>{r.title}</Text>
                      {r.body ? <Text style={[styles.alertBody, { color: colors.textSecondary }]}>{r.body}</Text> : null}
                      <View style={styles.remMetaRow}>
                        <View style={[styles.remChip, { backgroundColor: colors.primarySoft }]}>
                          <Repeat size={10} color={colors.primaryDark} />
                          <Text style={[styles.remChipText, { color: colors.primaryDark }]}>
                            {dayLabel} · {r.cadence === 'once' ? 'Scheduled' : timeStr}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => {
                            playFeedback('delete');
                            deleteCustomReminder(r.id);
                          }}
                          hitSlop={8}
                        >
                          <Trash2 size={14} color={colors.danger} />
                        </Pressable>
                      </View>
                    </View>
                    <Switch
                      value={r.enabled}
                      onValueChange={() => toggleCustomReminder(r.id)}
                      trackColor={{ true: colors.primary, false: colors.border }}
                    />
                  </View>
                );
              })
            )}
          </>
        )}
      </ScrollView>

      {tab === 'alerts' ? (
        <Pressable
          style={[styles.fab, { backgroundColor: isDark ? colors.primary : colors.heroDark }]}
          onPress={() => setModalOpen(true)}
        >
          <Plus size={18} color={isDark ? '#0B162C' : '#FFF'} />
          <Text style={[styles.fabText, { color: isDark ? '#0B162C' : '#FFF' }]}>New Reminder</Text>
        </Pressable>
      ) : null}

      {/* Create Custom Reminder Modal with Dynamic Time Picker */}
      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[styles.modalSheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.modalHead}>
              <Text style={[styles.modalTitle, { color: colors.heroDark }]}>New Custom Reminder</Text>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}>
                <X size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 11, paddingBottom: 14 }}
            >
              <Text style={[styles.label, { color: colors.textSecondary }]}>Quick Templates</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
                {dynamicTemplates.map((tpl) => (
                  <Pressable
                    key={tpl.title}
                    style={[styles.chip, { backgroundColor: colors.bg, borderColor: colors.border }]}
                    onPress={() => applyTemplate(tpl)}
                  >
                    <Text style={[styles.chipText, { color: colors.text }]}>{tpl.title}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              <Text style={[styles.label, { color: colors.textSecondary }]}>Title</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
                placeholder="e.g. Pay Credit Card Bill"
                placeholderTextColor={colors.textMuted}
                value={title}
                onChangeText={setTitle}
              />

              <Text style={[styles.label, { color: colors.textSecondary }]}>Note (optional)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
                placeholder="Short helpful message"
                placeholderTextColor={colors.textMuted}
                value={body}
                onChangeText={setBody}
              />

              <Text style={[styles.label, { color: colors.textSecondary }]}>Repeat</Text>
              <View style={styles.wrapRow}>
                {(['daily', 'weekly', 'monthly', 'once'] as const).map((c) => {
                  const active = cadence === c;
                  return (
                    <Pressable
                      key={c}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? colors.primary : colors.bg, borderColor: active ? colors.primary : colors.border },
                      ]}
                      onPress={() => {
                        playHaptic('selection');
                        setCadence(c);
                      }}
                    >
                      <Text style={[styles.chipText, { color: active ? colors.onPrimary : colors.text }]}>
                        {c.charAt(0).toUpperCase() + c.slice(1)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {cadence === 'once' ? (
                <>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Trigger after</Text>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    <TextInput
                      style={[styles.input, { flex: 1, backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
                      keyboardType="numeric"
                      value={delayVal}
                      onChangeText={setDelayVal}
                      placeholder="15"
                    />
                    {(['min', 'hr'] as const).map((u) => {
                      const active = delayUnit === u;
                      return (
                        <Pressable
                          key={u}
                          style={[
                            styles.chip,
                            { paddingVertical: 11, backgroundColor: active ? colors.primary : colors.bg, borderColor: active ? colors.primary : colors.border },
                          ]}
                          onPress={() => {
                            playHaptic('selection');
                            setDelayUnit(u);
                          }}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.onPrimary : colors.text }]}>
                            {u === 'min' ? 'Minutes' : 'Hours'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Exact Time</Text>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primary }}>
                      {formatTime12h(hour, minute)}
                    </Text>
                  </View>
                  <TimePickerControl
                    hour={hour}
                    minute={minute}
                    onChange={(h, m) => {
                      setHour(h);
                      setMinute(m);
                    }}
                  />
                </>
              )}

              {cadence === 'weekly' ? (
                <>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Day of week</Text>
                  <View style={styles.wrapRow}>
                    {WEEKDAYS.map((w) => {
                      const active = weekday === w.val;
                      return (
                        <Pressable
                          key={w.val}
                          style={[
                            styles.chip,
                            { backgroundColor: active ? colors.primary : colors.bg, borderColor: active ? colors.primary : colors.border },
                          ]}
                          onPress={() => {
                            playHaptic('selection');
                            setWeekday(w.val);
                          }}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.onPrimary : colors.text }]}>
                            {w.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {cadence === 'monthly' ? (
                <>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Day of month (1–28)</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Calendar size={16} color={colors.textMuted} />
                    <TextInput
                      style={[styles.input, { flex: 1, backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
                      keyboardType="numeric"
                      value={dayOfMonth}
                      onChangeText={setDayOfMonth}
                    />
                  </View>
                </>
              ) : null}

              <Text style={[styles.label, { color: colors.textSecondary }]}>Open screen when tapped</Text>
              <View style={styles.wrapRow}>
                {TARGET_ROUTES.map((tr) => {
                  const active = targetRoute === tr.route;
                  return (
                    <Pressable
                      key={tr.route}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? colors.primary : colors.bg, borderColor: active ? colors.primary : colors.border },
                      ]}
                      onPress={() => {
                        playHaptic('selection');
                        setTargetRoute(tr.route);
                      }}
                    >
                      <Text style={[styles.chipText, { color: active ? colors.onPrimary : colors.text }]}>
                        {tr.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Pressable style={[styles.saveBtn, { backgroundColor: colors.primary }]} onPress={handleSaveReminder}>
                <Text style={[styles.saveBtnText, { color: isDark ? '#0B162C' : '#FFF' }]}>Save Reminder</Text>
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  headerSub: { fontSize: 11, fontWeight: '600' },
  toast: {
    marginHorizontal: 18,
    marginBottom: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radius.full,
    alignSelf: 'center',
  },
  toastText: { fontSize: 12, fontWeight: '700' },

  segWrap: {
    flexDirection: 'row',
    marginHorizontal: 16,
    padding: 4,
    borderRadius: Radius.full,
    marginBottom: 8,
  },
  segBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: Radius.full,
  },
  segText: { fontSize: 12.5, fontWeight: '700' },

  scroll: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 100, gap: 10 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sectionLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.7 },
  markAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  markAllText: { fontSize: 12, fontWeight: '800' },

  alertCard: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    ...Shadow.card,
  },
  alertIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  alertTitle: { fontSize: 14, fontWeight: '800', flexShrink: 1 },
  alertBody: { fontSize: 12.5, lineHeight: 18 },
  alertTime: { fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },

  addReminderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: Radius.full,
    ...Shadow.card,
  },
  addReminderText: { fontSize: 14, fontWeight: '800' },

  remCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  remMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  remChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  remChipText: { fontSize: 10.5, fontWeight: '700' },

  emptyCard: {
    padding: 28,
    borderRadius: 24,
    alignItems: 'center',
    borderWidth: 1,
    gap: 8,
    marginTop: 8,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },

  fab: {
    position: 'absolute',
    right: 18,
    bottom: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: Radius.full,
    ...Shadow.floating,
  },
  fabText: { fontSize: 13, fontWeight: '800' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(2,6,23,0.6)', justifyContent: 'flex-end' },
  modalSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: Spacing.lg,
    maxHeight: '88%',
  },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  label: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
  },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  chipText: { fontSize: 11.5, fontWeight: '700' },
  saveBtn: {
    paddingVertical: 15,
    borderRadius: Radius.full,
    alignItems: 'center',
    marginTop: 8,
  },
  saveBtnText: { fontSize: 15, fontWeight: '800' },
});
