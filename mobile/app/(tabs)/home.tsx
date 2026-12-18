// mobile/app/(tabs)/home.tsx
import React, { useCallback } from 'react';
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
import {
  ArrowDownLeft,
  ArrowUpRight,
  Sparkles,
  PiggyBank,
  AlertTriangle,
  CheckCircle2,
  Lightbulb,
  ChevronRight,
  Plus,
} from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { BasisBadge, DonutChart } from '../../src/components/DonutChart';
import { useFinanceStore } from '../../src/store/financeStore';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';

export default function DashboardScreen() {
  const router = useRouter();
  const { dashboard, loading, fetchDashboard } = useFinanceStore();

  useFocusEffect(
    useCallback(() => {
      fetchDashboard();
    }, [fetchDashboard])
  );

  if (loading && !dashboard) {
    return (
      <SafeAreaView style={styles.center}>
        <NemoMascot mood="thinking" size={92} showPulse />
        <Text style={styles.loadingText}>Building your financial snapshot...</Text>
        <ActivityIndicator color={Colors.primary} style={{ marginTop: 12 }} />
      </SafeAreaView>
    );
  }

  const s = dashboard?.summary;
  const overall = dashboard?.overall_budget;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => fetchDashboard()} tintColor={Colors.primary} />
        }
      >
        {/* Top Greeting + Quick Nemo Trigger */}
        <View style={styles.topBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>{dashboard?.month_key || 'THIS MONTH'}</Text>
            <Text style={styles.greeting}>Hi, {dashboard?.user_name?.split(' ')[0] || 'there'}</Text>
          </View>
          <Pressable
            style={styles.askNemoPill}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push('/(tabs)/nemo');
            }}
          >
            <NemoMascot mood={dashboard?.nemo_mood || 'idle'} size={34} />
            <Text style={styles.askNemoText}>Ask Nemo</Text>
          </Pressable>
        </View>

        {/* Hero Available Balance Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <Text style={styles.heroLabel}>Available Balance</Text>
            {s ? <BasisBadge basis={s.balance_basis} /> : null}
          </View>
          <Text style={styles.heroBalance}>
            ₹{Math.round(s?.available_balance || 0).toLocaleString()}
          </Text>

          <View style={styles.heroSplit}>
            <View style={styles.heroMetric}>
              <View style={styles.metricHead}>
                <ArrowDownLeft size={14} color={Colors.success} />
                <Text style={styles.heroMetricLabel}>Income</Text>
                {s ? <BasisBadge basis={s.income_basis} /> : null}
              </View>
              <Text style={styles.heroMetricVal}>
                ₹{Math.round(s?.total_income || 0).toLocaleString()}
              </Text>
            </View>

            <View style={styles.heroDivider} />

            <View style={styles.heroMetric}>
              <View style={styles.metricHead}>
                <ArrowUpRight size={14} color={Colors.accent} />
                <Text style={styles.heroMetricLabel}>Expenses</Text>
                {s ? <BasisBadge basis={s.expense_basis} /> : null}
              </View>
              <Text style={styles.heroMetricVal}>
                ₹{Math.round(s?.total_expenses || 0).toLocaleString()}
              </Text>
            </View>
          </View>
        </View>

        {/* Savings & Monthly Budget Strip */}
        <View style={styles.rowCards}>
          <Pressable style={styles.miniCard} onPress={() => router.push('/(tabs)/budgets')}>
            <View style={styles.miniHead}>
              <PiggyBank size={16} color={Colors.primary} />
              {s ? <BasisBadge basis={s.savings_basis} /> : null}
            </View>
            <Text style={styles.miniLabel}>Total Savings</Text>
            <Text style={styles.miniVal}>₹{Math.round(s?.savings_amount || 0).toLocaleString()}</Text>
          </Pressable>

          <Pressable style={styles.miniCard} onPress={() => router.push('/(tabs)/budgets')}>
            <View style={styles.miniHead}>
              <Text style={styles.miniLabel}>Monthly Budget</Text>
              <ChevronRight size={14} color={Colors.textMuted} />
            </View>
            {overall ? (
              <>
                <Text style={styles.miniVal}>
                  ₹{Math.round(Math.max(overall.remaining, 0)).toLocaleString()} left
                </Text>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.min(overall.percent_used, 100)}%`,
                        backgroundColor:
                          overall.status === 'exceeded'
                            ? Colors.danger
                            : overall.status === 'warning'
                            ? Colors.warning
                            : Colors.primary,
                      },
                    ]}
                  />
                </View>
              </>
            ) : (
              <Text style={styles.setPrompt}>Tap to set budget</Text>
            )}
          </Pressable>
        </View>

        {/* Nemo Personalised Insights */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Sparkles size={16} color={Colors.primary} />
              <Text style={styles.sectionTitle}>Nemo Insights</Text>
            </View>
            <Pressable onPress={() => router.push('/(tabs)/nemo')}>
              <Text style={styles.sectionLink}>Chat →</Text>
            </Pressable>
          </View>

          {(dashboard?.insights || []).map((ins) => {
            const Icon =
              ins.type === 'warning' ? AlertTriangle : ins.type === 'positive' ? CheckCircle2 : Lightbulb;
            const tint =
              ins.type === 'warning' ? Colors.warning : ins.type === 'positive' ? Colors.success : Colors.primary;
            return (
              <View key={ins.id} style={styles.insightCard}>
                <Icon size={18} color={tint} style={{ marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.insightTitle}>{ins.title}</Text>
                  <Text style={styles.insightBody}>{ins.body}</Text>
                </View>
              </View>
            );
          })}
        </View>

        {/* Expense Breakdown Donut */}
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Expense Breakdown</Text>
            {s ? <BasisBadge basis={s.expense_basis} /> : null}
          </View>
          {dashboard?.expense_breakdown && dashboard.expense_breakdown.length > 0 ? (
            <DonutChart data={dashboard.expense_breakdown} total={s?.total_expenses || 0} />
          ) : (
            <Text style={styles.emptyText}>No expenses recorded yet. Log one to see your breakdown.</Text>
          )}
        </View>

        {/* Savings Goals Preview */}
        {dashboard?.savings_goals && dashboard.savings_goals.length > 0 ? (
          <View style={styles.card}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Savings Goals</Text>
              <Pressable onPress={() => router.push('/(tabs)/budgets')}>
                <Text style={styles.sectionLink}>Manage</Text>
              </Pressable>
            </View>
            {dashboard.savings_goals.slice(0, 2).map((g) => (
              <View key={g.id} style={styles.goalRow}>
                <View style={styles.goalHead}>
                  <Text style={styles.goalName}>{g.name}</Text>
                  <Text style={styles.goalPct}>{g.progress_pct}%</Text>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${g.progress_pct}%`, backgroundColor: Colors.success }]} />
                </View>
                <Text style={styles.goalSub}>
                  ₹{Math.round(g.current_amount).toLocaleString()} of ₹{Math.round(g.target_amount).toLocaleString()}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Recent Transactions */}
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Recent Activity</Text>
            <Pressable style={styles.quickAddChip} onPress={() => router.push('/(tabs)/money')}>
              <Plus size={14} color={Colors.primary} />
              <Text style={styles.sectionLink}>Log / View All</Text>
            </Pressable>
          </View>

          {dashboard?.recent_transactions && dashboard.recent_transactions.length > 0 ? (
            dashboard.recent_transactions.map((t) => (
              <View key={t.id} style={styles.txnRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.txnDesc} numberOfLines={1}>
                    {t.description || t.category}
                  </Text>
                  <Text style={styles.txnMeta}>
                    {t.category} · {t.txn_date} · {t.source === 'statement' ? 'PDF' : t.source === 'ai_agent' ? 'Nemo AI' : 'Manual'}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.txnAmount,
                    { color: t.type === 'income' ? Colors.success : Colors.text },
                  ]}
                >
                  {t.type === 'income' ? '+' : '-'}₹{Math.round(t.amount).toLocaleString()}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.emptyText}>
              Showing estimates from onboarding. Add a real transaction or upload a bank PDF to track live activity.
            </Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  center: { flex: 1, backgroundColor: Colors.bg, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 14, fontSize: 15, fontWeight: '600', color: Colors.textSecondary },
  scroll: { padding: Spacing.lg, paddingBottom: 36, gap: 16 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { fontSize: 11, fontWeight: '800', color: Colors.textMuted, letterSpacing: 1 },
  greeting: { fontSize: 24, fontWeight: '800', color: Colors.text, marginTop: 2 },
  askNemoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    paddingRight: 14,
    paddingLeft: 6,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadow.card,
  },
  askNemoText: { fontSize: 13, fontWeight: '700', color: Colors.heroDark },
  heroCard: { backgroundColor: Colors.heroDark, borderRadius: Radius.lg, padding: 20, ...Shadow.card },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: Colors.textMuted, fontSize: 13, fontWeight: '600' },
  heroBalance: {
    color: Colors.textOnDark,
    fontSize: 34,
    fontWeight: '800',
    marginTop: 6,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  heroSplit: {
    flexDirection: 'row',
    marginTop: 18,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.heroDarkSoft,
  },
  heroMetric: { flex: 1, gap: 6 },
  heroDivider: { width: 1, backgroundColor: Colors.heroDarkSoft, marginHorizontal: 14 },
  metricHead: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  heroMetricLabel: { color: Colors.textMuted, fontSize: 12, fontWeight: '600' },
  heroMetricVal: { color: '#FFF', fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  rowCards: { flexDirection: 'row', gap: 12 },
  miniCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 6,
    ...Shadow.card,
  },
  miniHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  miniLabel: { fontSize: 12, color: Colors.textSecondary, fontWeight: '600' },
  miniVal: { fontSize: 18, fontWeight: '800', color: Colors.text, fontVariant: ['tabular-nums'] },
  setPrompt: { fontSize: 13, fontWeight: '700', color: Colors.primary, marginTop: 4 },
  progressTrack: { height: 7, backgroundColor: Colors.surfaceMuted, borderRadius: 6, overflow: 'hidden', marginTop: 4 },
  progressFill: { height: '100%', borderRadius: 6 },
  section: { gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: Colors.text },
  sectionLink: { fontSize: 13, fontWeight: '700', color: Colors.primary },
  quickAddChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  insightCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: Colors.surface,
    padding: 14,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  insightTitle: { fontSize: 14, fontWeight: '700', color: Colors.text },
  insightBody: { fontSize: 13, color: Colors.textSecondary, marginTop: 3, lineHeight: 19 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 12,
    ...Shadow.card,
  },
  goalRow: { gap: 4 },
  goalHead: { flexDirection: 'row', justifyContent: 'space-between' },
  goalName: { fontSize: 14, fontWeight: '700', color: Colors.text },
  goalPct: { fontSize: 13, fontWeight: '800', color: Colors.success },
  goalSub: { fontSize: 12, color: Colors.textSecondary },
  txnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceMuted,
  },
  txnDesc: { fontSize: 14, fontWeight: '700', color: Colors.text },
  txnMeta: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  txnAmount: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'], marginLeft: 10 },
  emptyText: { fontSize: 13, color: Colors.textSecondary, lineHeight: 19 },
});