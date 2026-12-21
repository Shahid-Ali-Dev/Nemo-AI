// mobile/app/(tabs)/home.tsx
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  Lightbulb,
  PiggyBank,
  Plus,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Target,
  TrendingUp,
} from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { BasisBadge, DonutChart } from '../../src/components/DonutChart';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { TrendChart } from '../../src/components/TrendChart';
import { DashboardSkeleton } from '../../src/components/SkeletonCard';
import { HealthScoreCard } from '../../src/components/HealthScoreCard';
import { AffordabilityModal } from '../../src/components/AffordabilityModal';
import { DashboardExportModal } from '../../src/components/DashboardExportModal';
import { FloatingToast } from '../../src/components/FloatingToast';
import { useAuthStore } from '../../src/store/authStore';
import { useFinanceStore } from '../../src/store/financeStore';
import { buildAutomatedAlerts, useNotificationStore } from '../../src/store/notificationStore';
import { useAppPrefsStore } from '../../src/store/themeStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing, ThemeColors } from '../../src/theme/tokens';
import {
  formatCurrency,
  formatMonthLabel,
  formatRelativeSource,
  formatShortDate,
  getCurrentMonthKey,
  getTimeOfDayGreeting,
  shiftMonthKey,
} from '../../src/utils/format';

const QUICK_PROMPTS = [
  'Auto-plan my 50/30/20 budgets',
  'Audit my subscriptions',
  'How much can I safely spend?',
  'Where did most money go?',
];

export default function DashboardScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const hideBalances = useAppPrefsStore((s) => s.hideBalancesDefault);
  const setHideBalancesDefault = useAppPrefsStore((s) => s.setHideBalancesDefault);
  const user = useAuthStore((s) => s.user);
  const serverStatus = useAuthStore((s) => s.serverStatus);
  const verifySession = useAuthStore((s) => s.verifySession);
  const consumeAuthNotice = useAuthStore((s) => s.consumeAuthNotice);
  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      const msg = consumeAuthNotice();
      if (msg) {
        setRestoredNotice(msg);
        setTimeout(() => {
          setRestoredNotice((prev) => (prev === msg ? null : prev));
        }, 4500);
      }
    }, [consumeAuthNotice])
  );
  const { dashboard, trends, loading, syncing, loadingMonth, error, selectedMonth, setSelectedMonth, fetchDashboard, fetchTrends } =
    useFinanceStore();
  const { prefs, schedule, customReminders, readIds, fetchPrefs } = useNotificationStore();
  const [affordOpen, setAffordOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [basisInfoOpen, setBasisInfoOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);
  const handleSelectMonth = useCallback(
    (mk: string) => {
      setSelectedMonth(mk);
    },
    [setSelectedMonth]
  );

  useFocusEffect(
    useCallback(() => {
      if (useAuthStore.getState().serverStatus === 'offline') {
        verifySession();
        fetchPrefs();
        return;
      }
      fetchDashboard();
      fetchTrends(6);
      fetchPrefs();
    }, [verifySession, fetchDashboard, fetchTrends, fetchPrefs])
  );

  const unreadAlerts = buildAutomatedAlerts(dashboard, prefs, schedule, customReminders).filter(
    (a) => !readIds.includes(a.id)
  ).length;

  if (loading && !dashboard) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
        <DashboardSkeleton />
      </SafeAreaView>
    );
  }

  const s = dashboard?.summary;
  const currency = dashboard?.currency || 'INR';
  const overall = dashboard?.overall_budget;
  const recurringList = dashboard?.recurring_transactions || [];
  const recurringTotal = recurringList.reduce((acc, t) => acc + t.amount, 0);
  const currentMonth = getCurrentMonthKey();
  const isCurrentMonth = selectedMonth === currentMonth;
  const isSwitchingMonth = Boolean(
    loadingMonth && loadingMonth === selectedMonth && dashboard && dashboard.month_key !== selectedMonth
  );

  const totalIncome = s?.total_income || 0;
  const totalExpenses = s?.total_expenses || 0;
  const balance = s?.available_balance || 0;
  const spendRatio =
    totalIncome > 0 ? Math.min(Math.round((totalExpenses / totalIncome) * 100), 100) : totalExpenses > 0 ? 100 : 0;
  const savingsRate =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpenses) / totalIncome) * 100) : 0;
  const nowDate = new Date();
  const daysInCurrMonth = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0).getDate();
  const dayOfMonth = nowDate.getDate();
  const monthElapsedPct = Math.min(Math.max(Math.round((dayOfMonth / Math.max(daysInCurrMonth, 1)) * 100), 4), 98);
  const daysLeft = trends?.days_left_in_month ?? Math.max(daysInCurrMonth - dayOfMonth + 1, 1);
  const safePool = overall ? Math.min(balance, overall.remaining) : balance;
  const safeDailySpend = Math.max(0, safePool / Math.max(daysLeft, 1));

  // 3-segment paycheck allocation (Fixed/Recurring · Variable Spend · Remaining)
  const fixedSpendRaw = recurringTotal + (s?.monthly_debt_repayment && s.expense_basis === 'estimated' ? s.monthly_debt_repayment : 0);
  const fixedSpend = Math.min(Math.max(fixedSpendRaw, 0), Math.max(totalExpenses, 0));
  const variableSpend = Math.max(totalExpenses - fixedSpend, 0);
  const allocDenom = Math.max(totalIncome, totalExpenses, 1);
  const fixedPct = Math.round((fixedSpend / allocDenom) * 1000) / 10;
  const variablePct = Math.round((variableSpend / allocDenom) * 1000) / 10;
  const remainingPct = Math.max(0, Math.round((100 - fixedPct - variablePct) * 10) / 10);

  // Projected month-end balance (based on variable spend pace + fixed bills already accounted for)
  const projectedVariableTotal =
    isCurrentMonth && dayOfMonth > 0 ? (variableSpend / Math.max(dayOfMonth, 1)) * daysInCurrMonth : variableSpend;
  const projectedEndBalance = Math.round(totalIncome - fixedSpend - projectedVariableTotal);
  const paceAhead = isCurrentMonth && totalIncome > 0 && spendRatio > monthElapsedPct + 12;

  const expenseDeltaPct = trends?.expense_delta_pct ?? null;
  const overBudgetCat = dashboard?.category_budgets?.find((b) => b.status === 'exceeded') || null;
  const warningBudgetCat = dashboard?.category_budgets?.find((b) => b.status === 'warning') || null;
  const hasActualTxns = (s?.actual_expenses || 0) > 0 || (s?.actual_income || 0) > 0;
  const nextBillSoon = recurringList
    .map((item) => {
      const parsedDay = Number((item.txn_date || '').slice(8, 10)) || 1;
      const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
      let candidate = new Date(today.getFullYear(), today.getMonth(), Math.min(parsedDay, daysInCurrMonth));
      if (candidate < today) {
        const daysNext = new Date(today.getFullYear(), today.getMonth() + 2, 0).getDate();
        candidate = new Date(today.getFullYear(), today.getMonth() + 1, Math.min(parsedDay, daysNext));
      }
      const daysUntil = Math.round((candidate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      return { item, daysUntil };
    })
    .sort((a, b) => a.daysUntil - b.daysUntil)
    .find((x) => x.daysUntil <= 3);

  const fmt = (val: number, opts?: { showSign?: boolean; compact?: boolean }) =>
    formatCurrency(val, currency, { masked: hideBalances, ...opts });

  // Dynamic Next-Best-Action guidance (single calm card telling users what to do next)
  const nextBestAction: {
    eyebrow: string;
    title: string;
    subtitle: string;
    cta: string;
    tone: 'teal' | 'warning' | 'danger' | 'success';
    onPress: () => void;
  } | null = overBudgetCat
    ? {
        eyebrow: 'ACTION NEEDED',
        title: `${overBudgetCat.category} is over budget`,
        subtitle: `You've spent ${Math.round(overBudgetCat.percent_used)}% of your ${fmt(overBudgetCat.monthly_limit, { compact: true })} limit. Ask Nemo how to rebalance.`,
        cta: 'Rebalance',
        tone: 'danger',
        onPress: () =>
          askNemoPrompt(
            `My ${overBudgetCat.category} budget is exceeded (${Math.round(overBudgetCat.percent_used)}% used). How can I rebalance my spending this month?`
          ),
      }
    : !hasActualTxns
    ? {
        eyebrow: 'NEXT STEP',
        title: 'Switch from estimates to live numbers',
        subtitle: 'Scan a bank PDF or log one expense so Nemo tracks your real cashflow.',
        cta: 'Scan PDF',
        tone: 'teal',
        onPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          router.push('/(onboarding)/statement');
        },
      }
    : nextBillSoon
    ? {
        eyebrow: 'UPCOMING BILL',
        title: `${nextBillSoon.item.description || nextBillSoon.item.category} due ${nextBillSoon.daysUntil === 0 ? 'today' : `in ${nextBillSoon.daysUntil}d`}`,
        subtitle: `${fmt(nextBillSoon.item.amount)} recurring charge coming up. Review your active subscriptions.`,
        cta: 'Review',
        tone: 'warning',
        onPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          router.push('/subscriptions' as any);
        },
      }
    : warningBudgetCat
    ? {
        eyebrow: 'PACING ALERT',
        title: `${warningBudgetCat.category} at ${Math.round(warningBudgetCat.percent_used)}%`,
        subtitle: `${fmt(warningBudgetCat.remaining, { compact: true })} left for the rest of ${formatMonthLabel(selectedMonth, 'short')}.`,
        cta: 'View',
        tone: 'warning',
        onPress: () => router.push('/(tabs)/budgets'),
      }
    : balance > 0 && totalIncome > 0 && dashboard?.savings_goals?.length
    ? {
        eyebrow: 'SMART MOVE',
        title: `Put ${fmt(Math.round(balance * 0.25), { compact: true })} toward ${dashboard.savings_goals[0].name}`,
        subtitle: `You're keeping ${Math.max(savingsRate, 0)}% unspent. Automating a transfer locks in your progress.`,
        cta: 'Goals',
        tone: 'success',
        onPress: () => router.push('/(tabs)/budgets'),
      }
    : null;

  const nbaPalette =
    nextBestAction?.tone === 'danger'
      ? { bg: colors.dangerSoft, border: isDark ? 'rgba(248,113,113,0.3)' : '#FECACA', fg: colors.danger, btnBg: colors.danger }
      : nextBestAction?.tone === 'warning'
      ? { bg: colors.warningSoft, border: isDark ? 'rgba(251,191,36,0.3)' : '#FDE68A', fg: colors.warning, btnBg: colors.warning }
      : nextBestAction?.tone === 'success'
      ? { bg: colors.successSoft, border: isDark ? 'rgba(52,211,153,0.3)' : '#A7F3D0', fg: colors.success, btnBg: colors.success }
      : { bg: colors.primarySoft, border: colors.bannerTealBorder, fg: colors.primaryDark, btnBg: colors.primary };

  const nemoMood = dashboard?.nemo_mood || 'idle';
  const nemoStatusText =
    nemoMood === 'happy'
      ? `Saving ${savingsRate}% · On track!`
      : nemoMood === 'concerned'
      ? 'Budget alert · Tap to review'
      : balance > 0
      ? `${formatCurrency(balance, currency, { masked: hideBalances, compact: balance >= 100000 })} left this month`
      : 'Add activity to start coaching';

  const openMoneyAction = (params: Record<string, string>) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({ pathname: '/(tabs)/money', params } as any);
  };

  const askNemoPrompt = (prompt: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({ pathname: '/(tabs)/nemo', params: { prompt } } as any);
  };

  const basisLabelText =
    s?.balance_basis === 'actual'
      ? 'Calculated from your live recorded income and expenses.'
      : 'Blends your onboarding estimates with any recorded transactions. Log transactions or upload a PDF to switch to Live.';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              if (serverStatus !== 'synced') {
                verifySession();
              } else {
                fetchDashboard();
                fetchTrends(6);
              }
            }}
            tintColor={colors.primary}
          />
        }
      >
        {/* Top Greeting Header */}
        <View style={styles.topBar}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, { color: colors.textMuted }]}>{getTimeOfDayGreeting().toUpperCase()}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[styles.greeting, { color: colors.heroDark, flexShrink: 1 }]} numberOfLines={1}>
                {dashboard?.user_name?.split(' ')[0] || 'Friend'}
              </Text>
              {user?.is_guest ? (
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    router.push('/(tabs)/settings');
                  }}
                  hitSlop={6}
                  style={{
                    backgroundColor: colors.warningSoft,
                    borderColor: colors.warningBorder,
                    borderWidth: 1,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: Radius.full,
                  }}
                >
                  <Text style={{ fontSize: 10, fontWeight: '800', color: colors.warning }}>
                    Guest · Sync
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.topActions}>
            <Pressable
              style={[styles.iconCircle, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setHideBalancesDefault(!hideBalances);
              }}
              accessibilityLabel="Toggle balance visibility"
            >
              {hideBalances ? (
                <EyeOff size={18} color={colors.textSecondary} />
              ) : (
                <Eye size={18} color={colors.textSecondary} />
              )}
            </Pressable>

            <Pressable
              style={[styles.iconCircle, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                router.push('/notifications' as any);
              }}
              accessibilityLabel="Open notifications"
            >
              <Bell size={18} color={colors.textSecondary} />
              {unreadAlerts > 0 ? (
                <View style={[styles.bellBadge, { borderColor: colors.bg }]}>
                  <Text style={styles.bellBadgeText}>
                    {unreadAlerts > 9 ? '9+' : unreadAlerts}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          </View>
        </View>

        {/* Month Switcher Row with Export button replacing the syncing pill (zero extra row) */}
        <View style={styles.monthRow}>
          <View style={[styles.monthBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Pressable
              style={[styles.monthNavBtn, { backgroundColor: colors.surfaceMuted }]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setSelectedMonth(shiftMonthKey(selectedMonth, -1));
              }}
            >
              <ChevronLeft size={16} color={colors.heroDark} />
            </Pressable>
            <View style={styles.monthLabelWrap}>
              {isSwitchingMonth ? (
                <ActivityIndicator size={11} color={colors.primary} />
              ) : null}
              <Text style={[styles.monthLabel, { color: colors.heroDark }]} numberOfLines={1}>
                {isSwitchingMonth
                  ? `Loading ${formatMonthLabel(selectedMonth, 'short')}...`
                  : formatMonthLabel(selectedMonth, 'long')}
              </Text>
            </View>
            <Pressable
              style={[styles.monthNavBtn, { backgroundColor: colors.surfaceMuted }, isCurrentMonth && { opacity: 0.35 }]}
              disabled={isCurrentMonth}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setSelectedMonth(shiftMonthKey(selectedMonth, 1));
              }}
            >
              <ChevronRight size={16} color={colors.heroDark} />
            </Pressable>
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.exportPill,
              {
                backgroundColor: colors.primarySoft,
                borderColor: colors.bannerTealBorder,
              },
              pressed && { opacity: 0.8 },
            ]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              setExportOpen(true);
            }}
            accessibilityLabel="Export detailed dashboard report"
          >
            {syncing && dashboard ? (
              <ActivityIndicator size={12} color={colors.primary} />
            ) : (
              <Download size={13} color={colors.primaryDark} />
            )}
            <Text style={[styles.exportPillText, { color: colors.primaryDark }]}>Export</Text>
          </Pressable>
        </View>

        {/* Backend Status / Error / Month-Switch Strip */}
        {serverStatus === 'waking' ? (
          <View style={[styles.loadingStrip, { backgroundColor: colors.primarySoft, borderColor: colors.bannerTealBorder }]}>
            <ActivityIndicator size={12} color={colors.primary} />
            <Text style={[styles.loadingStripText, { color: colors.primaryDark }]}>
              Waking up Nemo server · Showing saved snapshot
            </Text>
          </View>
        ) : serverStatus === 'offline' ? (
          <Pressable
            style={[
              styles.offlineBanner,
              { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
            ]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              verifySession();
            }}
          >
            <AlertTriangle size={15} color={colors.warning} />
            <Text style={[styles.offlineText, { color: colors.warning }]}>
              Server is sleeping or you're offline · Showing saved data. Tap to retry.
            </Text>
          </Pressable>
        ) : error ? (
          <Pressable
            style={styles.errorBanner}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              fetchDashboard();
            }}
          >
            <AlertTriangle size={16} color={colors.danger} />
            <Text style={styles.errorText}>
              {error.toLowerCase().includes('retry') ? error : `${error} Tap to retry.`}
            </Text>
          </Pressable>
        ) : isSwitchingMonth ? (
          <View style={[styles.loadingStrip, { backgroundColor: colors.primarySoft, borderColor: colors.bannerTealBorder }]}>
            <ActivityIndicator size={12} color={colors.primary} />
            <Text style={[styles.loadingStripText, { color: colors.primaryDark }]}>
              Updating dashboard for {formatMonthLabel(selectedMonth, 'long')}...
            </Text>
          </View>
        ) : null}

        {/* Flagship Aurora Hero Balance Card */}
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: colors.heroBg,
              borderColor: colors.heroBorder,
              shadowColor: colors.heroShadowColor,
              shadowOpacity: isDark ? 0.34 : 0.13,
              elevation: isDark ? 9 : 4,
              opacity: isSwitchingMonth ? 0.62 : 1,
            },
          ]}
        >
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="heroAuroraBg" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0%" stopColor={colors.heroGradStart} />
                  <Stop offset="55%" stopColor={colors.heroGradMid} />
                  <Stop offset="100%" stopColor={colors.heroGradEnd} />
                </LinearGradient>
                <RadialGradient id="heroMintGlow" cx="88%" cy="6%" rx="58%" ry="58%">
                  <Stop offset="0%" stopColor={colors.heroGlowPrimary} stopOpacity={colors.heroGlowPrimaryOpacity} />
                  <Stop offset="100%" stopColor={colors.heroGradMid} stopOpacity="0" />
                </RadialGradient>
                <RadialGradient id="heroIndigoGlow" cx="8%" cy="94%" rx="48%" ry="46%">
                  <Stop offset="0%" stopColor={colors.heroGlowSecondary} stopOpacity={colors.heroGlowSecondaryOpacity} />
                  <Stop offset="100%" stopColor={colors.heroGradStart} stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" rx="26" fill="url(#heroAuroraBg)" />
              <Rect width="100%" height="100%" rx="26" fill="url(#heroMintGlow)" />
              <Rect width="100%" height="100%" rx="26" fill="url(#heroIndigoGlow)" />
              <Circle cx="94%" cy="14%" r="64" stroke={colors.heroRingStroke} strokeWidth="1" fill="none" />
              <Circle cx="94%" cy="14%" r="100" stroke={colors.heroRingDashStroke} strokeWidth="1" strokeDasharray="3 6" fill="none" />
            </Svg>
          </View>

          {/* Top Row: Label + Interactive Provenance Pill | Savings Rate Badge */}
          <View style={styles.heroTopRow}>
            <Pressable
              style={styles.heroLabelBtn}
              hitSlop={6}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setBasisInfoOpen((v) => !v);
              }}
            >
              <Text style={[styles.heroLabel, { color: colors.onHeroMuted }]}>Available Balance</Text>
              {s ? <BasisBadge basis={s.balance_basis} dark={isDark} /> : null}
            </Pressable>

            {totalIncome > 0 ? (
              <View
                style={[
                  styles.ratePill,
                  {
                    backgroundColor:
                      savingsRate >= 20
                        ? isDark ? 'rgba(52,211,153,0.18)' : 'rgba(5,150,105,0.11)'
                        : savingsRate >= 0
                        ? isDark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.78)'
                        : isDark ? 'rgba(251,113,133,0.22)' : 'rgba(220,38,38,0.1)',
                    borderColor:
                      savingsRate >= 20
                        ? isDark ? 'rgba(52,211,153,0.35)' : 'rgba(5,150,105,0.22)'
                        : savingsRate >= 0
                        ? isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,41,66,0.1)'
                        : isDark ? 'rgba(251,113,133,0.35)' : 'rgba(220,38,38,0.2)',
                  },
                ]}
              >
                <TrendingUp
                  size={11}
                  color={
                    savingsRate >= 20
                      ? colors.heroAccentGreen
                      : savingsRate >= 0
                      ? colors.onHeroMuted
                      : colors.heroAccentRose
                  }
                />
                <Text
                  style={[
                    styles.ratePillText,
                    {
                      color:
                        savingsRate >= 20
                          ? colors.heroAccentGreen
                          : savingsRate >= 0
                          ? colors.onHeroMuted
                          : colors.heroAccentRose,
                    },
                  ]}
                >
                  {savingsRate >= 0 ? `${savingsRate}% saved` : `${Math.abs(savingsRate)}% deficit`}
                </Text>
              </View>
            ) : null}
          </View>

          {basisInfoOpen ? (
            <Pressable
              style={[
                styles.basisTipBox,
                { backgroundColor: colors.heroTipBg, borderColor: colors.heroTipBorder },
              ]}
              onPress={() => setBasisInfoOpen(false)}
            >
              <Text style={[styles.basisTipText, { color: colors.heroTipText }]}>{basisLabelText}</Text>
            </Pressable>
          ) : null}

          {/* Primary Balance + Projected Month-End */}
          <Text style={[styles.heroBalance, { color: colors.onHero }]} numberOfLines={1} adjustsFontSizeToFit>
            {fmt(balance)}
          </Text>

          {/* Compact Safe-to-Spend & Month-End Projection Strip */}
          {isCurrentMonth && totalIncome > 0 ? (
            <View style={styles.heroMetaRow}>
              <View
                style={[
                  styles.dailyPill,
                  { backgroundColor: colors.heroPillBg, borderColor: colors.heroPillBorder },
                ]}
              >
                <ShieldCheck size={12} color={colors.heroAccentMint} />
                <Text style={[styles.dailyPillText, { color: colors.heroAccentTeal }]}>
                  <Text style={{ color: colors.onHero, fontWeight: '800' }}>
                    {fmt(Math.round(safeDailySpend))}/day
                  </Text>{' '}
                  safe · {daysLeft}d left
                </Text>
              </View>
              {hasActualTxns ? (
                <Text style={[styles.projText, { color: colors.onHeroSubtle }]} numberOfLines={1}>
                  Est. end{' '}
                  <Text
                    style={{
                      color: projectedEndBalance >= 0 ? colors.heroAccentGreen : colors.heroAccentRose,
                      fontWeight: '800',
                    }}
                  >
                    {fmt(projectedEndBalance, { compact: Math.abs(projectedEndBalance) >= 100000, showSign: true })}
                  </Text>
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* 3-Segment Paycheck Allocation Bar with Today Pace Marker */}
          <View style={styles.cashflowWrap}>
            <View style={styles.cashflowHead}>
              <Text style={[styles.cashflowLabel, { color: colors.onHeroSubtle }]}>
                Paycheck split{isCurrentMonth ? ` · Day ${dayOfMonth}/${daysInCurrMonth}` : ''}
              </Text>
              <Text
                style={[
                  styles.cashflowPct,
                  { color: paceAhead ? colors.heroAccentAmber : colors.heroAccentTeal },
                ]}
              >
                {spendRatio}% spent{paceAhead ? ' · fast pace' : ''}
              </Text>
            </View>

            <View style={styles.cashflowTrackWrap}>
              <View style={[styles.cashflowTrack, { backgroundColor: colors.heroTrackBg }]}>
                {fixedPct > 0 ? (
                  <View
                    style={[
                      styles.cashflowSeg,
                      {
                        width: `${Math.min(fixedPct, 100)}%`,
                        backgroundColor: isDark ? '#818CF8' : '#6366F1',
                      },
                    ]}
                  />
                ) : null}
                {variablePct > 0 ? (
                  <View
                    style={[
                      styles.cashflowSeg,
                      {
                        width: `${Math.min(variablePct, Math.max(0, 100 - fixedPct))}%`,
                        backgroundColor: isDark ? '#FF8A70' : '#F06449',
                      },
                    ]}
                  />
                ) : null}
                {remainingPct > 0 && balance > 0 ? (
                  <View
                    style={[
                      styles.cashflowSeg,
                      {
                        width: `${Math.min(remainingPct, 100)}%`,
                        backgroundColor: isDark ? 'rgba(45,212,191,0.75)' : '#14B8A6',
                      },
                    ]}
                  />
                ) : null}
              </View>

              {isCurrentMonth && totalIncome > 0 ? (
                <View
                  style={[
                    styles.paceMarker,
                    {
                      left: `${monthElapsedPct}%`,
                      backgroundColor: colors.heroPaceMarker,
                      borderColor: isDark ? '#0B1A30' : '#FFFFFF',
                    },
                  ]}
                  pointerEvents="none"
                />
              ) : null}
            </View>

            <View style={styles.segLegendRow}>
              <View style={styles.segLegendItem}>
                <View style={[styles.segDot, { backgroundColor: isDark ? '#818CF8' : '#6366F1' }]} />
                <Text style={[styles.segLegendText, { color: colors.onHeroMuted }]}>
                  Fixed {fmt(fixedSpend, { compact: true })}
                </Text>
              </View>
              <View style={styles.segLegendItem}>
                <View style={[styles.segDot, { backgroundColor: isDark ? '#FF8A70' : '#F06449' }]} />
                <Text style={[styles.segLegendText, { color: colors.onHeroMuted }]}>
                  Var. {fmt(variableSpend, { compact: true })}
                </Text>
              </View>
              <View style={styles.segLegendItem}>
                <View style={[styles.segDot, { backgroundColor: isDark ? '#2DD4BF' : '#14B8A6' }]} />
                <Text style={[styles.segLegendText, { color: colors.onHeroMuted }]}>
                  Left {fmt(Math.max(balance, 0), { compact: true })}
                </Text>
              </View>
            </View>
          </View>

          {/* Upgraded Split Income / Expenses Tiles */}
          <View style={styles.heroSplit}>
            <Pressable
              style={({ pressed }) => [
                styles.heroTile,
                {
                  backgroundColor: colors.heroTileBg,
                  borderColor: colors.heroTileBorder,
                  borderLeftColor: isDark ? '#34D399' : '#10B981',
                },
                pressed && { opacity: 0.86 },
              ]}
              onPress={() => openMoneyAction({ filter: 'income' })}
            >
              <View style={styles.tileTopRow}>
                <View
                  style={[
                    styles.tileIcon,
                    { backgroundColor: isDark ? 'rgba(52,211,153,0.18)' : 'rgba(16,185,129,0.13)' },
                  ]}
                >
                  <ArrowDownLeft size={13} color={colors.heroAccentGreen} />
                </View>
                <Text style={[styles.heroMetricLabel, { color: colors.onHeroMuted }]}>Income</Text>
                <View
                  style={[
                    styles.miniStatusDot,
                    {
                      backgroundColor:
                        s?.income_basis === 'actual'
                          ? isDark ? '#34D399' : '#10B981'
                          : isDark ? '#FBBF24' : '#D97706',
                    },
                  ]}
                />
              </View>
              <Text style={[styles.heroMetricVal, { color: colors.onHero }]} numberOfLines={1} adjustsFontSizeToFit>
                {fmt(totalIncome)}
              </Text>
              <Text style={[styles.heroMetricSub, { color: colors.onHeroSubtle }]} numberOfLines={1}>
                {s?.income_basis === 'actual' ? 'Recorded inflow' : 'Est. monthly'}
              </Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.heroTile,
                {
                  backgroundColor: colors.heroTileBg,
                  borderColor: colors.heroTileBorder,
                  borderLeftColor: isDark ? '#FF8A70' : '#F06449',
                },
                pressed && { opacity: 0.86 },
              ]}
              onPress={() => openMoneyAction({ filter: 'expense' })}
            >
              <View style={styles.tileTopRow}>
                <View
                  style={[
                    styles.tileIcon,
                    { backgroundColor: isDark ? 'rgba(255,138,112,0.2)' : 'rgba(240,100,73,0.13)' },
                  ]}
                >
                  <ArrowUpRight size={13} color={colors.heroAccentCoral} />
                </View>
                <Text style={[styles.heroMetricLabel, { color: colors.onHeroMuted }]}>Expenses</Text>
                <View
                  style={[
                    styles.miniStatusDot,
                    {
                      backgroundColor:
                        s?.expense_basis === 'actual'
                          ? isDark ? '#FF8A70' : '#F06449'
                          : isDark ? '#FBBF24' : '#D97706',
                    },
                  ]}
                />
              </View>
              <Text style={[styles.heroMetricVal, { color: colors.onHero }]} numberOfLines={1} adjustsFontSizeToFit>
                {fmt(totalExpenses)}
              </Text>
              <Text
                style={[
                  styles.heroMetricSub,
                  {
                    color:
                      expenseDeltaPct !== null
                        ? expenseDeltaPct <= 0
                          ? colors.heroAccentGreen
                          : colors.heroAccentRose
                        : colors.onHeroSubtle,
                  },
                ]}
                numberOfLines={1}
              >
                {expenseDeltaPct !== null
                  ? `${expenseDeltaPct <= 0 ? '↓' : '↑'} ${Math.abs(Math.round(expenseDeltaPct))}% vs last mo`
                  : s?.expense_basis === 'actual'
                  ? `${spendRatio}% of income`
                  : 'Est. monthly'}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Quick Actions Bar */}
        <View style={styles.quickRow}>
          <Pressable
            style={styles.quickAction}
            onPress={() => openMoneyAction({ openModal: 'expense' })}
          >
            <View style={[styles.quickCircle, { backgroundColor: colors.accentSoft }]}>
              <ArrowUpRight size={20} color={colors.accent} />
            </View>
            <Text style={[styles.quickLabel, { color: colors.text }]}>Expense</Text>
          </Pressable>

          <Pressable
            style={styles.quickAction}
            onPress={() => openMoneyAction({ openModal: 'income' })}
          >
            <View style={[styles.quickCircle, { backgroundColor: colors.successSoft }]}>
              <ArrowDownLeft size={20} color={colors.success} />
            </View>
            <Text style={[styles.quickLabel, { color: colors.text }]}>Income</Text>
          </Pressable>

          <Pressable
            style={styles.quickAction}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              router.push('/(onboarding)/statement');
            }}
          >
            <View style={[styles.quickCircle, { backgroundColor: colors.indigoSoft }]}>
              <FileText size={20} color={colors.indigo} />
            </View>
            <Text style={[styles.quickLabel, { color: colors.text }]}>Scan PDF</Text>
          </Pressable>

          <Pressable
            style={styles.quickAction}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              setAffordOpen(true);
            }}
          >
            <View style={[styles.quickCircle, { backgroundColor: colors.primarySoft }]}>
              <Calculator size={20} color={colors.primary} />
            </View>
            <Text style={[styles.quickLabel, { color: colors.text }]}>Can I Buy?</Text>
          </Pressable>
        </View>

        {/* Dynamic Next-Best-Action Guidance Strip */}
        {nextBestAction ? (
          <Pressable
            style={({ pressed }) => [
              styles.nbaCard,
              {
                backgroundColor: nbaPalette.bg,
                borderColor: nbaPalette.border,
              },
              pressed && { opacity: 0.9 },
            ]}
            onPress={nextBestAction.onPress}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.nbaEyebrow, { color: nbaPalette.fg }]}>{nextBestAction.eyebrow}</Text>
              <Text style={[styles.nbaTitle, { color: colors.heroDark }]} numberOfLines={1}>
                {nextBestAction.title}
              </Text>
              <Text style={[styles.nbaSub, { color: colors.textSecondary }]} numberOfLines={2}>
                {nextBestAction.subtitle}
              </Text>
            </View>
            <View style={[styles.nbaBtn, { backgroundColor: nbaPalette.btnBg }]}>
              <Text style={[styles.nbaBtnText, { color: isDark && nextBestAction.tone === 'teal' ? '#081224' : '#FFFFFF' }]}>
                {nextBestAction.cta}
              </Text>
            </View>
          </Pressable>
        ) : null}

        {/* Savings & Monthly Budget Bento Strip */}
        <View style={styles.rowCards}>
          <Pressable
            style={[styles.miniCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              router.push('/(tabs)/budgets');
            }}
          >
            <View style={styles.miniHead}>
              <View style={[styles.miniIconBadge, { backgroundColor: colors.primarySoft }]}>
                <PiggyBank size={16} color={colors.primary} />
              </View>
              {s ? <BasisBadge basis={s.savings_basis} dark={isDark} /> : null}
            </View>
            <Text style={[styles.miniLabel, { color: colors.textSecondary }]}>Total Savings</Text>
            <Text style={[styles.miniVal, { color: colors.heroDark }]} numberOfLines={1} adjustsFontSizeToFit>
              {fmt(s?.savings_amount || 0)}
            </Text>
            <Text style={[styles.miniFoot, { color: colors.textMuted }]}>
              {dashboard?.savings_goals?.length
                ? `${dashboard.savings_goals.length} active goal${dashboard.savings_goals.length > 1 ? 's' : ''}`
                : 'Tap to create a goal'}
            </Text>
          </Pressable>

          <Pressable
            style={[styles.miniCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              router.push('/(tabs)/budgets');
            }}
          >
            <View style={styles.miniHead}>
              <View style={[styles.miniIconBadge, { backgroundColor: colors.warningSoft }]}>
                <Target size={16} color={colors.warning} />
              </View>
              <ChevronRight size={15} color={colors.textMuted} />
            </View>
            <Text style={[styles.miniLabel, { color: colors.textSecondary }]}>Monthly Budget</Text>
            {overall ? (
              <>
                <Text style={[styles.miniVal, { color: colors.heroDark }]} numberOfLines={1} adjustsFontSizeToFit>
                  {overall.remaining >= 0
                    ? `${fmt(overall.remaining, { compact: overall.remaining >= 100000 })} left`
                    : `${fmt(Math.abs(overall.remaining), { compact: Math.abs(overall.remaining) >= 100000 })} over`}
                </Text>
                <View style={[styles.progressTrack, { backgroundColor: colors.surfaceMuted }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.min(overall.percent_used, 100)}%`,
                        backgroundColor:
                          overall.status === 'exceeded'
                            ? colors.danger
                            : overall.status === 'warning'
                            ? colors.warning
                            : colors.primary,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.miniFoot, { color: colors.textMuted }]}>{Math.round(overall.percent_used)}% of {fmt(overall.monthly_limit, { compact: true })}</Text>
              </>
            ) : (
              <>
                <Text style={[styles.setPrompt, { color: colors.primary }]}>Set a limit →</Text>
                <Text style={[styles.miniFoot, { color: colors.textMuted }]}>Get alerts at {prefs.spending_alert_threshold}% spend</Text>
              </>
            )}
          </Pressable>
        </View>

        {/* Live Nemo Companion Banner (Compact single-line status) */}
        <View style={[styles.nemoBanner, { backgroundColor: colors.bannerTealBg, borderColor: colors.bannerTealBorder }]}>
          <View style={styles.nemoBannerTop}>
            <NemoMascot
              mood={nemoMood}
              size={58}
              showShadow
              showEffects={nemoMood === 'happy'}
              darkSurface={isDark}
              interactive
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                router.push('/(tabs)/nemo');
              }}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={[styles.onlineDot, { backgroundColor: colors.success }]} />
                <Text style={[styles.nemoBannerEyebrow, { color: colors.primaryDark }]}>NEMO</Text>
              </View>
              <Text style={[styles.nemoBannerMsg, { color: colors.heroDark }]} numberOfLines={1}>
                {nemoStatusText}
              </Text>
            </View>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.promptStrip}
          >
            {QUICK_PROMPTS.map((q) => (
              <Pressable
                key={q}
                style={[styles.promptChip, { backgroundColor: colors.surface, borderColor: colors.bannerTealBorder }]}
                onPress={() => askNemoPrompt(q)}
              >
                <Text style={[styles.promptChipText, { color: colors.heroDark }]}>{q}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {/* Financial Health Score Card */}
        {dashboard ? (
          <HealthScoreCard dashboard={dashboard} onAskNemo={askNemoPrompt} />
        ) : null}

        {/* Expense Breakdown Donut */}
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.sectionHeader}>
            <View>
              <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>Expense Breakdown</Text>
              <Text style={[styles.sectionSub, { color: colors.textMuted }]}>{formatMonthLabel(selectedMonth, 'long')}</Text>
            </View>
            {s ? <BasisBadge basis={s.expense_basis} dark={isDark} /> : null}
          </View>
          {dashboard?.expense_breakdown && dashboard.expense_breakdown.length > 0 ? (
            <DonutChart
              data={dashboard.expense_breakdown}
              total={totalExpenses}
              currency={currency}
              masked={hideBalances}
            />
          ) : (
            <View style={styles.emptyInline}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No expenses recorded yet for this month.</Text>
              <Pressable
                style={[styles.emptyCta, { backgroundColor: colors.primary }]}
                onPress={() => openMoneyAction({ openModal: 'expense' })}
              >
                <Plus size={14} color={isDark ? '#0B162C' : '#FFF'} />
                <Text style={[styles.emptyCtaText, { color: isDark ? '#0B162C' : '#FFF' }]}>Log First Expense</Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* 6-Month Cashflow Trend Chart */}
        {trends && trends.months && trends.months.length >= 2 ? (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.sectionHeader}>
              <View>
                <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>6-Month Cashflow</Text>
                <Text style={[styles.sectionSub, { color: colors.textMuted }]}>Tap any bar to switch month</Text>
              </View>
              {trends.expense_delta_pct !== null ? (
                <View
                  style={[
                    styles.deltaBadge,
                    {
                      backgroundColor:
                        trends.expense_delta_pct <= 0 ? colors.successSoft : colors.accentSoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.deltaText,
                      {
                        color:
                          trends.expense_delta_pct <= 0 ? colors.success : colors.accent,
                      },
                    ]}
                  >
                    {trends.expense_delta_pct <= 0 ? '↓' : '↑'}{' '}
                    {Math.abs(Math.round(trends.expense_delta_pct))}% vs last mo
                  </Text>
                </View>
              ) : null}
            </View>
            <TrendChart
              data={trends.months}
              currency={currency}
              masked={hideBalances}
              selectedMonth={selectedMonth}
              loadingMonth={isSwitchingMonth ? loadingMonth : null}
              onSelectMonth={handleSelectMonth}
            />
          </View>
        ) : null}

        {/* Nemo Insights */}
        {dashboard?.insights && dashboard.insights.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Lightbulb size={16} color={colors.primary} />
                <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>Smart Insights</Text>
              </View>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  router.push('/(tabs)/nemo');
                }}
              >
                <Text style={[styles.sectionLink, { color: colors.primary }]}>Ask Nemo →</Text>
              </Pressable>
            </View>

            {dashboard.insights.map((ins) => {
              const Icon =
                ins.type === 'warning'
                  ? AlertTriangle
                  : ins.type === 'positive'
                  ? CheckCircle2
                  : Lightbulb;
              const tint =
                ins.type === 'warning'
                  ? colors.warning
                  : ins.type === 'positive'
                  ? colors.success
                  : colors.primary;
              const softBg =
                ins.type === 'warning'
                  ? colors.warningSoft
                  : ins.type === 'positive'
                  ? colors.successSoft
                  : colors.primarySoft;
              return (
                <View key={ins.id} style={[styles.insightCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <View style={[styles.insightIcon, { backgroundColor: softBg }]}>
                    <Icon size={17} color={tint} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.insightTitle, { color: colors.heroDark }]}>{ins.title}</Text>
                    <Text style={[styles.insightBody, { color: colors.textSecondary }]}>{ins.body}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {/* Subscriptions / Recurring Payments Preview */}
        {recurringList.length > 0 ? (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.sectionHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={[styles.miniIconBadge, { backgroundColor: colors.dangerSoft }]}>
                  <Repeat size={15} color={colors.danger} />
                </View>
                <View>
                  <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>Recurring & Bills</Text>
                  <Text style={[styles.sectionSub, { color: colors.textMuted }]}>
                    {recurringList.length} item{recurringList.length > 1 ? 's' : ''} · {fmt(recurringTotal)}/mo
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  router.push('/subscriptions' as any);
                }}
              >
                <Text style={[styles.sectionLink, { color: colors.primary }]}>View all →</Text>
              </Pressable>
            </View>

            {recurringList.slice(0, 3).map((item) => (
              <View key={item.id} style={[styles.txnRow, { borderTopColor: colors.surfaceMuted }]}>
                <CategoryIcon category={item.category} size={36} iconSize={16} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.txnDesc, { color: colors.heroDark }]} numberOfLines={1}>
                    {item.description || item.category}
                  </Text>
                  <Text style={[styles.txnMeta, { color: colors.textMuted }]}>{item.category}</Text>
                </View>
                <Text style={[styles.txnAmount, { color: colors.heroDark }]}>{fmt(item.amount)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Debt Snapshot (only if user has recorded debt or EMIs) */}
        {s && (s.existing_debt > 0 || s.monthly_debt_repayment > 0) ? (
          <View style={[styles.debtCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.miniIconBadge, { backgroundColor: colors.surfaceMuted }]}>
              <CreditCard size={17} color={colors.heroDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.debtTitle, { color: colors.heroDark }]}>Debt & Commitments</Text>
              <Text style={[styles.debtSub, { color: colors.textSecondary }]}>
                Total debt {fmt(s.existing_debt)} · Monthly EMI {fmt(s.monthly_debt_repayment)}
              </Text>
            </View>
            <ShieldAlert size={16} color={colors.textMuted} />
          </View>
        ) : null}

        {/* Savings Goals Preview */}
        {dashboard?.savings_goals && dashboard.savings_goals.length > 0 ? (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>Savings Goals</Text>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  router.push('/(tabs)/budgets');
                }}
              >
                <Text style={[styles.sectionLink, { color: colors.primary }]}>Manage →</Text>
              </Pressable>
            </View>
            {dashboard.savings_goals.slice(0, 2).map((g) => (
              <Pressable
                key={g.id}
                style={styles.goalRow}
                onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              router.push('/(tabs)/budgets');
            }}
              >
                <View style={styles.goalHead}>
                  <Text style={[styles.goalName, { color: colors.heroDark }]}>{g.name}</Text>
                  <View style={[styles.goalPctPill, { backgroundColor: colors.successSoft }]}>
                    <Text style={[styles.goalPct, { color: colors.success }]}>{Math.round(g.progress_pct)}%</Text>
                  </View>
                </View>
                <View style={[styles.progressTrack, { backgroundColor: colors.surfaceMuted }]}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${Math.min(g.progress_pct, 100)}%`, backgroundColor: colors.success },
                    ]}
                  />
                </View>
                <View style={styles.goalFoot}>
                  <Text style={[styles.goalSub, { color: colors.textSecondary }]}>
                    {fmt(g.current_amount)} of {fmt(g.target_amount)}
                  </Text>
                  <Text style={[styles.goalRem, { color: colors.textMuted }]}>
                    {g.remaining_amount > 0 ? `${fmt(g.remaining_amount)} to go` : 'Completed!'}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Recent Transactions */}
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>Recent Activity</Text>
            <Pressable style={styles.quickAddChip} onPress={() => openMoneyAction({})}>
              <Text style={[styles.sectionLink, { color: colors.primary }]}>See all →</Text>
            </Pressable>
          </View>

          {dashboard?.recent_transactions && dashboard.recent_transactions.length > 0 ? (
            dashboard.recent_transactions.map((t, idx) => (
              <Pressable
                key={t.id}
                style={[styles.txnRow, { borderTopColor: colors.surfaceMuted }, idx === 0 && { borderTopWidth: 0, paddingTop: 2 }]}
                onPress={() => openMoneyAction({})}
              >
                <CategoryIcon category={t.category} size={40} iconSize={18} />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Text style={[styles.txnDesc, { color: colors.heroDark }]} numberOfLines={1}>
                      {t.description || t.category}
                    </Text>
                    {t.is_recurring ? <Repeat size={12} color={colors.primary} /> : null}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                    <Text style={[styles.txnMeta, { color: colors.textMuted }]}>
                      {formatShortDate(t.txn_date)} · {t.category}
                    </Text>
                    <View style={[styles.sourcePill, { backgroundColor: colors.surfaceMuted }]}>
                      <Text style={[styles.sourceText, { color: colors.textSecondary }]}>{formatRelativeSource(t.source)}</Text>
                    </View>
                  </View>
                </View>
                <Text
                  style={[
                    styles.txnAmount,
                    { color: t.type === 'income' ? colors.success : colors.heroDark },
                  ]}
                >
                  {fmt(t.type === 'income' ? t.amount : -t.amount, { showSign: true })}
                </Text>
              </Pressable>
            ))
          ) : (
            <View style={styles.emptyInline}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                Showing estimates from onboarding. Log a real transaction or upload a bank PDF to track live activity.
              </Text>
              <Pressable
                style={[styles.emptyCta, { backgroundColor: colors.primary }]}
                onPress={() => openMoneyAction({ openModal: 'expense' })}
              >
                <Plus size={14} color={isDark ? '#0B162C' : '#FFF'} />
                <Text style={[styles.emptyCtaText, { color: isDark ? '#0B162C' : '#FFF' }]}>Add Transaction</Text>
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>

      <AffordabilityModal
        visible={affordOpen}
        dashboard={dashboard}
        daysLeft={trends?.days_left_in_month ?? 15}
        onClose={() => setAffordOpen(false)}
        onAskNemo={askNemoPrompt}
      />

      <DashboardExportModal
        visible={exportOpen}
        monthKey={selectedMonth}
        dashboard={dashboard}
        onClose={() => setExportOpen(false)}
        onExported={(msg, tone) => {
          setExportNotice({ msg, tone });
          setTimeout(() => {
            setExportNotice((prev) => (prev?.msg === msg ? null : prev));
          }, 4000);
        }}
      />
      <FloatingToast
        message={exportNotice?.msg || restoredNotice}
        tone={exportNotice?.tone || 'success'}
      />
    </SafeAreaView>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  center: {
    flex: 1,
    backgroundColor: Colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  loadingTitle: { marginTop: 14, fontSize: 18, fontWeight: '800', color: Colors.heroDark },
  loadingSub: { marginTop: 4, fontSize: 13.5, color: Colors.textSecondary },
  scroll: { padding: Spacing.md, paddingHorizontal: 18, paddingBottom: 118, gap: 15 },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { fontSize: 10.5, fontWeight: '800', color: Colors.textMuted, letterSpacing: 1.1 },
  greeting: { fontSize: 25, fontWeight: '800', color: Colors.heroDark, marginTop: 1, letterSpacing: -0.4 },
  topActions: { flexDirection: 'row', gap: 8 },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: Colors.accent,
    borderWidth: 2,
    borderColor: Colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' },

  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    alignSelf: 'flex-start',
    gap: 10,
  },
  monthNavBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minWidth: 112,
  },
  monthLabel: { fontSize: 12.5, fontWeight: '800', color: Colors.heroDark, textAlign: 'center' },
  loadingStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  loadingStripText: { fontSize: 11.5, fontWeight: '700' },

  exportPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  exportPillText: { fontSize: 12.5, fontWeight: '800' },

  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    padding: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
  },
  errorText: { fontSize: 12.5, fontWeight: '600', color: Colors.danger, flex: 1 },
  
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  offlineText: { fontSize: 12.5, fontWeight: '600', flex: 1 },

  heroCard: {
    borderRadius: 26,
    padding: 20,
    overflow: 'hidden',
    borderWidth: 1,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 22,
    elevation: 4,
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  heroLabelBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 },
  heroLabel: { color: '#CBD5E1', fontSize: 12.5, fontWeight: '700', letterSpacing: 0.1 },
  ratePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  ratePillText: { fontSize: 10.5, fontWeight: '800' },
  basisTipBox: {
    marginTop: 8,
    backgroundColor: 'rgba(15,23,42,0.55)',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
  },
  basisTipText: { color: '#E2E8F0', fontSize: 11.5, lineHeight: 16 },
  heroBalance: {
    color: '#FFFFFF',
    fontSize: 40,
    fontWeight: '800',
    marginTop: 10,
    letterSpacing: -1.1,
    fontVariant: ['tabular-nums'],
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  dailyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(45,212,191,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.28)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  dailyPillText: { color: '#CCFBF1', fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  projText: { color: '#94A3B8', fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  deltaBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: Radius.full },
  deltaText: { fontSize: 11, fontWeight: '800' },
  cashflowWrap: { marginTop: 16, gap: 7 },
  cashflowHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cashflowLabel: { color: '#94A3B8', fontSize: 11, fontWeight: '600' },
  cashflowPct: { fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
  cashflowTrackWrap: { position: 'relative', justifyContent: 'center' },
  cashflowTrack: {
    height: 8,
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 5,
    overflow: 'hidden',
    gap: 1.5,
  },
  cashflowSeg: { height: '100%' },
  paceMarker: {
    position: 'absolute',
    width: 3.5,
    height: 15,
    marginLeft: -1.75,
    borderRadius: 2,
    borderWidth: 1,
  },
  segLegendRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  segLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  segDot: { width: 6, height: 6, borderRadius: 3 },
  segLegendText: { color: '#CBD5E1', fontSize: 10.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  heroSplit: { flexDirection: 'row', gap: 10, marginTop: 14 },
  heroTile: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.065)',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    borderLeftWidth: 3,
    gap: 4,
  },
  heroTileIncome: { borderLeftColor: '#34D399' },
  heroTileExpense: { borderLeftColor: '#FF8A70' },
  tileTopRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tileIcon: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  heroMetricLabel: { color: '#CBD5E1', fontSize: 11.5, fontWeight: '700', flex: 1 },
  miniStatusDot: { width: 6, height: 6, borderRadius: 3 },
  heroMetricVal: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 2 },
  heroMetricSub: { color: '#94A3B8', fontSize: 10.5, fontWeight: '600', fontVariant: ['tabular-nums'] },

  nbaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
  },
  nbaEyebrow: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.9 },
  nbaTitle: { fontSize: 13.5, fontWeight: '800' },
  nbaSub: { fontSize: 11.5, lineHeight: 16, marginTop: 1 },
  nbaBtn: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: Radius.full,
    flexShrink: 0,
  },
  nbaBtnText: { fontSize: 12, fontWeight: '800' },

  quickRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 2,
  },
  quickAction: { flex: 1, alignItems: 'center', gap: 6 },
  quickCircle: {
    width: 54,
    height: 54,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(15,23,42,0.04)',
    ...Shadow.card,
  },
  quickLabel: { fontSize: 11.5, fontWeight: '700', color: Colors.text },

  rowCards: { flexDirection: 'row', gap: 12 },
  miniCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 5,
    ...Shadow.card,
  },
  miniHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  miniIconBadge: { width: 32, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  miniLabel: { fontSize: 11.5, color: Colors.textSecondary, fontWeight: '600' },
  miniVal: { fontSize: 18, fontWeight: '800', color: Colors.heroDark, fontVariant: ['tabular-nums'] },
  miniFoot: { fontSize: 11, color: Colors.textMuted, fontWeight: '600', marginTop: 2 },
  setPrompt: { fontSize: 14, fontWeight: '800', color: Colors.primary, marginTop: 2 },
  progressTrack: { height: 7, backgroundColor: Colors.surfaceMuted, borderRadius: 6, overflow: 'hidden', marginTop: 4 },
  progressFill: { height: '100%', borderRadius: 6 },

  nemoBanner: {
    backgroundColor: '#E8F7F6',
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: '#C1ECEA',
    gap: 10,
    overflow: 'visible',
  },
  nemoBannerTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  onlineDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: Colors.success },
  nemoBannerEyebrow: { fontSize: 10, fontWeight: '800', color: Colors.primaryDark, letterSpacing: 0.9 },
  nemoBannerMsg: { fontSize: 13.5, fontWeight: '700', color: Colors.heroDark, lineHeight: 19 },
  promptStrip: { gap: 8, paddingTop: 2 },
  promptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: '#CCEBEA',
  },
  promptChipText: { fontSize: 12, fontWeight: '700', color: Colors.heroDark },

  section: { gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: Colors.heroDark },
  sectionSub: { fontSize: 11.5, color: Colors.textMuted, fontWeight: '600', marginTop: 1 },
  sectionLink: { fontSize: 12.5, fontWeight: '800', color: Colors.primary },
  quickAddChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },

  insightCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    backgroundColor: Colors.surface,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  insightIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  insightTitle: { fontSize: 13.5, fontWeight: '800', color: Colors.heroDark },
  insightBody: { fontSize: 12.5, color: Colors.textSecondary, marginTop: 2, lineHeight: 18 },

  card: {
    backgroundColor: Colors.surface,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 12,
    ...Shadow.card,
  },
  debtCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: Colors.surface,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  debtTitle: { fontSize: 13.5, fontWeight: '800', color: Colors.heroDark },
  debtSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },

  goalRow: { gap: 6, paddingTop: 4 },
  goalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  goalName: { fontSize: 14, fontWeight: '800', color: Colors.heroDark },
  goalPctPill: { backgroundColor: Colors.successSoft, paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.full },
  goalPct: { fontSize: 11.5, fontWeight: '800', color: Colors.success },
  goalFoot: { flexDirection: 'row', justifyContent: 'space-between' },
  goalSub: { fontSize: 12, color: Colors.textSecondary, fontWeight: '600' },
  goalRem: { fontSize: 11.5, color: Colors.textMuted, fontWeight: '600' },

  txnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceMuted,
  },
  txnDesc: { fontSize: 14, fontWeight: '700', color: Colors.heroDark, flexShrink: 1 },
  txnMeta: { fontSize: 11.5, color: Colors.textMuted, fontWeight: '500' },
  sourcePill: {
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  sourceText: { fontSize: 9.5, fontWeight: '700', color: Colors.textSecondary },
  txnAmount: { fontSize: 14.5, fontWeight: '800', fontVariant: ['tabular-nums'], marginLeft: 8 },

  emptyInline: { alignItems: 'center', paddingVertical: 10, gap: 10 },
  emptyText: { fontSize: 13, color: Colors.textSecondary, lineHeight: 19, textAlign: 'center' },
  emptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.heroDark,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: Radius.full,
  },
  emptyCtaText: { color: '#FFF', fontSize: 12.5, fontWeight: '700' },
});
