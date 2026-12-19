// mobile/src/components/HealthScoreCard.tsx
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { ArrowUpRight, TrendingUp } from 'lucide-react-native';
import { DashboardData } from '../store/financeStore';
import { useTheme } from '../theme/useTheme';
import { Radius, Shadow } from '../theme/tokens';

interface MetricRow {
  label: string;
  score: number;
  max: number;
  color: string;
}

interface Props {
  dashboard: DashboardData;
  onAskNemo: (prompt: string) => void;
}

export function computeHealthScore(d: DashboardData) {
  const s = d.summary;
  const income = Math.max(s.total_income, 0);
  const expenses = Math.max(s.total_expenses, 0);
  const savings = Math.max(s.savings_amount, 0);
  const emi = Math.max(s.monthly_debt_repayment || 0, 0);

  // 1. Savings Rate (0..30)
  const monthlySaved = income - expenses;
  const savingsRate = income > 0 ? monthlySaved / income : 0;
  let savingsScore = 0;
  if (income > 0) {
    if (savingsRate >= 0.3) savingsScore = 30;
    else if (savingsRate >= 0.2) savingsScore = 25;
    else if (savingsRate >= 0.1) savingsScore = 18;
    else if (savingsRate > 0) savingsScore = 10;
    else savingsScore = 3;
  }

  // 2. Budget Adherence (0..25)
  const allBudgets = [
    ...(d.overall_budget ? [d.overall_budget] : []),
    ...(d.category_budgets || []),
  ];
  let budgetScore = 14; // neutral baseline when budgets aren't configured yet
  if (allBudgets.length > 0) {
    const pts = allBudgets.reduce((sum, b) => {
      if (b.status === 'healthy') return sum + 1;
      if (b.status === 'warning') return sum + 0.6;
      return sum + 0.15;
    }, 0);
    budgetScore = Math.round((pts / allBudgets.length) * 25);
  }

  // 3. Emergency Runway (0..25)
  const runwayMonths = expenses > 0 ? savings / expenses : savings > 0 ? 6 : 0;
  let runwayScore = 0;
  if (runwayMonths >= 6) runwayScore = 25;
  else if (runwayMonths >= 3) runwayScore = 19;
  else if (runwayMonths >= 1.5) runwayScore = 12;
  else if (runwayMonths > 0) runwayScore = 6;

  // 4. Debt-to-Income (0..20)
  let debtScore = 20;
  if (income > 0 && emi > 0) {
    const dti = emi / income;
    if (dti <= 0.15) debtScore = 16;
    else if (dti <= 0.3) debtScore = 11;
    else if (dti <= 0.45) debtScore = 6;
    else debtScore = 2;
  } else if (income === 0 && emi > 0) {
    debtScore = 5;
  }

  const total = Math.max(0, Math.min(100, savingsScore + budgetScore + runwayScore + debtScore));

  let grade = 'Needs Care';
  let tone = '#EF4444';
  if (total >= 80) {
    grade = 'Thriving';
    tone = '#10B981';
  } else if (total >= 65) {
    grade = 'Solid';
    tone = '#0EA5A4';
  } else if (total >= 45) {
    grade = 'Building';
    tone = '#F59E0B';
  }

  const metrics: MetricRow[] = [
    { label: 'Savings rate', score: savingsScore, max: 30, color: '#10B981' },
    { label: 'Budget control', score: budgetScore, max: 25, color: '#0EA5A4' },
    { label: 'Emergency runway', score: runwayScore, max: 25, color: '#6366F1' },
    { label: 'Debt load', score: debtScore, max: 20, color: '#F59E0B' },
  ];

  // Actionable top tips sorted by biggest point upside
  const tips: { label: string; gain: number }[] = [];
  if (savingsScore < 25) {
    tips.push({
      label: income > 0 ? 'Lift monthly savings toward 20% of income' : 'Add your monthly income to unlock score',
      gain: 25 - savingsScore,
    });
  }
  if (allBudgets.length === 0) {
    tips.push({ label: 'Set a monthly budget plan', gain: 11 });
  } else if (budgetScore < 22) {
    tips.push({ label: 'Bring warning/over-limit categories under cap', gain: 25 - budgetScore });
  }
  if (runwayScore < 19) {
    tips.push({ label: 'Grow emergency fund toward 3 months of expenses', gain: 19 - runwayScore });
  }
  if (debtScore < 16) {
    tips.push({ label: 'Lower debt payments below 15% of income', gain: 16 - debtScore });
  }

  tips.sort((a, b) => b.gain - a.gain);

  return {
    total,
    grade,
    tone,
    runwayMonths,
    savingsRatePct: Math.round(savingsRate * 100),
    metrics,
    tips: tips.slice(0, 2),
  };
}

export function HealthScoreCard({ dashboard, onAskNemo }: Props) {
  const { colors } = useTheme();
  const result = useMemo(() => computeHealthScore(dashboard), [dashboard]);

  const size = 86;
  const strokeWidth = 9;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashLength = Math.max((result.total / 100) * circumference, 1);
  const center = size / 2;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.topRow}>
        {/* Pure SVG ring without origin/rotation prop (zero web transform-origin warnings) */}
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={size} height={size}>
            <Circle
              cx={center}
              cy={center}
              r={radius}
              stroke={colors.surfaceMuted}
              strokeWidth={strokeWidth}
              fill="transparent"
            />
            <Circle
              cx={center}
              cy={center}
              r={radius}
              stroke={result.tone}
              strokeWidth={strokeWidth}
              strokeDasharray={`${dashLength} ${circumference}`}
              strokeDashoffset={circumference / 4}
              strokeLinecap="round"
              fill="transparent"
            />
          </Svg>
          <View style={styles.ringCenter}>
            <Text style={[styles.scoreNum, { color: colors.heroDark }]}>{result.total}</Text>
            <Text style={[styles.scoreDenom, { color: colors.textMuted }]}>/100</Text>
          </View>
        </View>

        <View style={{ flex: 1, gap: 6 }}>
          <View style={styles.headLine}>
            <Text style={[styles.title, { color: colors.heroDark }]}>Financial Health</Text>
            <View style={[styles.gradePill, { backgroundColor: `${result.tone}20` }]}>
              <Text style={[styles.gradeText, { color: result.tone }]}>{result.grade}</Text>
            </View>
          </View>

          <View style={styles.metricGrid}>
            {result.metrics.map((m) => (
              <View key={m.label} style={styles.metricItem}>
                <View style={styles.metricLabelRow}>
                  <Text style={[styles.metricLabel, { color: colors.textMuted }]} numberOfLines={1}>
                    {m.label}
                  </Text>
                  <Text style={[styles.metricVal, { color: colors.textSecondary }]}>
                    {m.score}/{m.max}
                  </Text>
                </View>
                <View style={[styles.miniTrack, { backgroundColor: colors.surfaceMuted }]}>
                  <View
                    style={[
                      styles.miniFill,
                      {
                        width: `${Math.min(100, (m.score / m.max) * 100)}%`,
                        backgroundColor: m.color,
                      },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        </View>
      </View>

      {result.tips.length > 0 ? (
        <View style={[styles.tipsBox, { backgroundColor: colors.bg, borderColor: colors.border }]}>
          <View style={styles.tipsHead}>
            <TrendingUp size={13} color={colors.primary} />
            <Text style={[styles.tipsHeadText, { color: colors.heroDark }]}>Quick ways to boost your score</Text>
          </View>
          {result.tips.map((t) => (
            <View key={t.label} style={styles.tipRow}>
              <Text style={[styles.tipText, { color: colors.textSecondary }]} numberOfLines={1}>
                • {t.label}
              </Text>
              <View style={[styles.gainPill, { backgroundColor: colors.successSoft }]}>
                <Text style={[styles.gainText, { color: colors.success }]}>+{t.gain} pts</Text>
              </View>
            </View>
          ))}
          <Pressable
            style={styles.askRow}
            onPress={() =>
              onAskNemo(
                `My financial health score is ${result.total}/100 (${result.grade}) with ${result.savingsRatePct}% savings rate and ${result.runwayMonths.toFixed(1)} months runway. Give me a concrete 3-step plan to raise it above 85.`
              )
            }
          >
            <Text style={[styles.askText, { color: colors.primary }]}>Build a score-boost plan with Nemo</Text>
            <ArrowUpRight size={14} color={colors.primary} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    padding: 15,
    borderWidth: 1,
    gap: 12,
    ...Shadow.card,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  ringCenter: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  scoreNum: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'], lineHeight: 24 },
  scoreDenom: { fontSize: 9.5, fontWeight: '700' },
  headLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 15, fontWeight: '800' },
  gradePill: { paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: Radius.full },
  gradeText: { fontSize: 10.5, fontWeight: '800' },
  metricGrid: { gap: 6 },
  metricItem: { gap: 2.5 },
  metricLabelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  metricLabel: { fontSize: 11, fontWeight: '600', flex: 1 },
  metricVal: { fontSize: 10.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  miniTrack: { height: 4.5, borderRadius: 4, overflow: 'hidden' },
  miniFill: { height: '100%', borderRadius: 4 },
  tipsBox: { borderRadius: 14, padding: 11, borderWidth: 1, gap: 6 },
  tipsHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  tipsHeadText: { fontSize: 11.5, fontWeight: '800' },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tipText: { flex: 1, fontSize: 11.5, fontWeight: '500' },
  gainPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: Radius.full },
  gainText: { fontSize: 10, fontWeight: '800' },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 2 },
  askText: { fontSize: 11.5, fontWeight: '800' },
});
