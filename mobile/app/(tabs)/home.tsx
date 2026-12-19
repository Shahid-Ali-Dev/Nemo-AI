// mobile/app/(tabs)/home.tsx
import React, { useCallback, useState } from 'react';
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
  Eye,
  EyeOff,
  FileText,
  Lightbulb,
  PiggyBank,
  Plus,
  Repeat,
  ShieldAlert,
  Sparkles,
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
import { useFinanceStore } from '../../src/store/financeStore';
import { buildAutomatedAlerts, useNotificationStore } from '../../src/store/notificationStore';
import { useAppPrefsStore } from '../../src/store/themeStore';
import { useTheme } from '../../src/theme/useTheme';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';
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
  'How much can I safely spend?',
  'Where did most money go?',
  'Audit my subscriptions',
  'How to save more?',
];

export default function DashboardScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const hideBalancesDefault = useAppPrefsStore((s) => s.hideBalancesDefault);
  const { dashboard, trends, loading, error, selectedMonth, setSelectedMonth, fetchDashboard, fetchTrends } =
    useFinanceStore();
  const { prefs, schedule, customReminders, readIds, fetchPrefs } = useNotificationStore();
  const [hideBalances, setHideBalances] = useState(hideBalancesDefault);
  const [affordOpen, setAffordOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      setHideBalances(useAppPrefsStore.getState().hideBalancesDefault);
      fetchDashboard();
      fetchTrends(6);
      fetchPrefs();
    }, [fetchDashboard, fetchTrends, fetchPrefs])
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

  const totalIncome = s?.total_income || 0;
  const totalExpenses = s?.total_expenses || 0;
  const balance = s?.available_balance || 0;
  const spendRatio =
    totalIncome > 0 ? Math.min(Math.round((totalExpenses / totalIncome) * 100), 100) : totalExpenses > 0 ? 100 : 0;
  const savingsRate =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpenses) / totalIncome) * 100) : 0;
  const nowDate = new Date();
  const daysInCurrMonth = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0).getDate();
  const daysLeft = trends?.days_left_in_month ?? Math.max(daysInCurrMonth - nowDate.getDate() + 1, 1);
  const safePool = overall ? Math.min(balance, overall.remaining) : balance;
  const safeDailySpend = Math.max(0, safePool / Math.max(daysLeft, 1));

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

  const fmt = (val: number, opts?: { showSign?: boolean; compact?: boolean }) =>
    formatCurrency(val, currency, { masked: hideBalances, ...opts });

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => fetchDashboard()}
            tintColor={colors.primary}
          />
        }
      >
        {/* Top Greeting Header */}
        <View style={styles.topBar}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, { color: colors.textMuted }]}>{getTimeOfDayGreeting().toUpperCase()}</Text>
            <Text style={[styles.greeting, { color: colors.heroDark }]} numberOfLines={1}>
              {dashboard?.user_name?.split(' ')[0] || 'Friend'}
            </Text>
          </View>

          <View style={styles.topActions}>
            <Pressable
              style={[styles.iconCircle, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setHideBalances((v) => !v);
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

        {/* Month Switcher Pill */}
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
          <Text style={[styles.monthLabel, { color: colors.heroDark }]}>{formatMonthLabel(selectedMonth, 'long')}</Text>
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

        {/* Error Retry Banner */}
        {error ? (
          <Pressable style={styles.errorBanner} onPress={() => fetchDashboard()}>
            <AlertTriangle size={16} color={Colors.danger} />
            <Text style={styles.errorText}>{error} Tap to retry.</Text>
          </Pressable>
        ) : null}

        {/* Flagship Hero Balance Card (Ocean Teal -> Deep Sapphire gradient) */}
        <View style={[styles.heroCard, { backgroundColor: isDark ? '#0B1C34' : '#0F4C5C' }]}>
          <View style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="cardBg" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0%" stopColor={isDark ? '#0B1C34' : '#0D626B'} />
                  <Stop offset="100%" stopColor={isDark ? '#102D4B' : '#1A3E63'} />
                </LinearGradient>
                <RadialGradient id="cardGlow" cx="92%" cy="8%" rx="55%" ry="60%">
                  <Stop offset="0%" stopColor="#2DD4BF" stopOpacity={isDark ? '0.32' : '0.36'} />
                  <Stop offset="100%" stopColor="#0F4C5C" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" rx="26" fill="url(#cardBg)" />
              <Rect width="100%" height="100%" rx="26" fill="url(#cardGlow)" />
              <Circle cx="94%" cy="18%" r="72" stroke="rgba(153,246,228,0.16)" strokeWidth="1" fill="none" />
            </Svg>
          </View>

          <View style={styles.heroTopRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={styles.heroLabel}>Available Balance</Text>
              {s ? <BasisBadge basis={s.balance_basis} dark /> : null}
            </View>
            {totalIncome > 0 ? (
              <View
                style={[
                  styles.ratePill,
                  {
                    backgroundColor:
                      savingsRate >= 20
                        ? 'rgba(16,185,129,0.2)'
                        : savingsRate >= 0
                        ? 'rgba(255,255,255,0.1)'
                        : 'rgba(239,68,68,0.24)',
                  },
                ]}
              >
                <TrendingUp
                  size={11}
                  color={savingsRate >= 20 ? '#34D399' : savingsRate >= 0 ? '#E2E8F0' : '#FCA5A5'}
                />
                <Text
                  style={[
                    styles.ratePillText,
                    {
                      color:
                        savingsRate >= 20 ? '#34D399' : savingsRate >= 0 ? '#E2E8F0' : '#FCA5A5',
                    },
                  ]}
                >
                  {savingsRate >= 0 ? `${savingsRate}% saved` : `${Math.abs(savingsRate)}% deficit`}
                </Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.heroBalance} numberOfLines={1} adjustsFontSizeToFit>
            {fmt(balance)}
          </Text>

          {/* Safe Daily Spend Meter */}
          {isCurrentMonth && totalIncome > 0 ? (
            <View style={styles.dailyPill}>
              <Sparkles size={12} color="#5EEAD4" />
              <Text style={styles.dailyPillText}>
                Safe to spend{' '}
                <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>
                  {fmt(Math.round(safeDailySpend))}/day
                </Text>
                {' '}· {daysLeft} day{daysLeft === 1 ? '' : 's'} left
              </Text>
            </View>
          ) : null}

          {/* Cashflow Utilization Bar */}
          <View style={styles.cashflowWrap}>
            <View style={styles.cashflowHead}>
              <Text style={styles.cashflowLabel}>Monthly outflow</Text>
              <Text style={styles.cashflowPct}>{spendRatio}% of income</Text>
            </View>
            <View style={styles.cashflowTrack}>
              <View
                style={[
                  styles.cashflowFill,
                  {
                    width: `${spendRatio}%`,
                    backgroundColor:
                      spendRatio > 95
                        ? '#F87171'
                        : spendRatio >= 75
                        ? '#FBBF24'
                        : '#2DD4BF',
                  },
                ]}
              />
            </View>
          </View>

          {/* Split Glass Metrics */}
          <View style={styles.heroSplit}>
            <Pressable
              style={styles.heroTile}
              onPress={() => openMoneyAction({ filter: 'income' })}
            >
              <View style={styles.tileTop}>
                <View style={[styles.tileIcon, { backgroundColor: 'rgba(16,185,129,0.2)' }]}>
                  <ArrowDownLeft size={13} color="#34D399" />
                </View>
                <Text style={styles.heroMetricLabel}>Income</Text>
                {s ? <BasisBadge basis={s.income_basis} dark /> : null}
              </View>
              <Text style={styles.heroMetricVal} numberOfLines={1} adjustsFontSizeToFit>
                {fmt(totalIncome)}
              </Text>
            </Pressable>

            <Pressable
              style={styles.heroTile}
              onPress={() => openMoneyAction({ filter: 'expense' })}
            >
              <View style={styles.tileTop}>
                <View style={[styles.tileIcon, { backgroundColor: 'rgba(255,107,74,0.2)' }]}>
                  <ArrowUpRight size={13} color="#FF8A70" />
                </View>
                <Text style={styles.heroMetricLabel}>Expenses</Text>
                {s ? <BasisBadge basis={s.expense_basis} dark /> : null}
              </View>
              <Text style={styles.heroMetricVal} numberOfLines={1} adjustsFontSizeToFit>
                {fmt(totalExpenses)}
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

        {/* Savings & Monthly Budget Bento Strip */}
        <View style={styles.rowCards}>
          <Pressable
            style={[styles.miniCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={() => router.push('/(tabs)/budgets')}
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
            onPress={() => router.push('/(tabs)/budgets')}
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
              onPress={() => router.push('/(tabs)/nemo')}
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
                <Sparkles size={11} color={colors.primary} />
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
              onSelectMonth={(mk) => setSelectedMonth(mk)}
            />
          </View>
        ) : null}

        {/* Nemo Insights */}
        {dashboard?.insights && dashboard.insights.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Sparkles size={16} color={colors.primary} />
                <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>Smart Insights</Text>
              </View>
              <Pressable onPress={() => router.push('/(tabs)/nemo')}>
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
              <Pressable onPress={() => router.push('/subscriptions' as any)}>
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
              <Pressable onPress={() => router.push('/(tabs)/budgets')}>
                <Text style={[styles.sectionLink, { color: colors.primary }]}>Manage →</Text>
              </Pressable>
            </View>
            {dashboard.savings_goals.slice(0, 2).map((g) => (
              <Pressable
                key={g.id}
                style={styles.goalRow}
                onPress={() => router.push('/(tabs)/budgets')}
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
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
  monthLabel: { fontSize: 12.5, fontWeight: '800', color: Colors.heroDark, minWidth: 108, textAlign: 'center' },

  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    padding: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { fontSize: 12.5, fontWeight: '600', color: Colors.danger, flex: 1 },

  heroCard: {
    borderRadius: 26,
    padding: 20,
    overflow: 'hidden',
    backgroundColor: '#091529',
    shadowColor: '#0B162C',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 8,
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: '#CBD5E1', fontSize: 13, fontWeight: '600' },
  ratePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  ratePillText: { fontSize: 10.5, fontWeight: '800' },
  heroBalance: {
    color: '#FFFFFF',
    fontSize: 38,
    fontWeight: '800',
    marginTop: 8,
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  dailyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(14,165,164,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.28)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radius.full,
    alignSelf: 'flex-start',
    marginTop: 8,
  },
  dailyPillText: { color: '#CCFBF1', fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  deltaBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: Radius.full },
  deltaText: { fontSize: 11, fontWeight: '800' },
  cashflowWrap: { marginTop: 14, gap: 6 },
  cashflowHead: { flexDirection: 'row', justifyContent: 'space-between' },
  cashflowLabel: { color: '#94A3B8', fontSize: 11, fontWeight: '600' },
  cashflowPct: { color: '#E2E8F0', fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cashflowTrack: {
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 4,
    overflow: 'hidden',
  },
  cashflowFill: { height: '100%', borderRadius: 4 },
  heroSplit: { flexDirection: 'row', gap: 10, marginTop: 16 },
  heroTile: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    gap: 7,
  },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  tileIcon: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  heroMetricLabel: { color: '#CBD5E1', fontSize: 11.5, fontWeight: '600' },
  heroMetricVal: { color: '#FFF', fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },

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
