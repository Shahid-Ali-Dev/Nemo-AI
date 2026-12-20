// mobile/src/components/WhatIfSimulatorModal.tsx
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { ArrowRight, Minus, Plus, RotateCcw, SlidersHorizontal, Target, TrendingUp, X } from 'lucide-react-native';
import { DashboardData } from '../store/financeStore';
import { computeHealthScore } from './HealthScoreCard';
import { CategoryIcon } from './CategoryIcon';
import { useTheme } from '../theme/useTheme';
import { Radius, Shadow, Spacing } from '../theme/tokens';
import { formatCurrency } from '../utils/format';

const NON_DISCRETIONARY = new Set(['Housing', 'Debt & EMI', 'Healthcare', 'Utilities & Bills']);
const PRESETS = [10, 20, 30];

interface Props {
  visible: boolean;
  dashboard: DashboardData | null;
  currency: string;
  onClose: () => void;
  onApplyBudgets: (updates: { category: string; monthlyLimit: number }[]) => Promise<void>;
}

export function WhatIfSimulatorModal({
  visible,
  dashboard,
  currency,
  onClose,
  onApplyBudgets,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [trims, setTrims] = useState<Record<string, number>>({});
  const [applying, setApplying] = useState(false);

  const candidates = useMemo(() => {
    const breakdown = dashboard?.expense_breakdown || [];
    const discretionary = breakdown.filter((b) => !NON_DISCRETIONARY.has(b.category) && b.amount > 0);
    return (discretionary.length > 0 ? discretionary : breakdown).slice(0, 4);
  }, [dashboard]);

  const simulation = useMemo(() => {
    if (!dashboard) return null;
    const baseScore = computeHealthScore(dashboard);

    let extraMonthlySaved = 0;
    const updates: { category: string; monthlyLimit: number }[] = [];

    candidates.forEach((c) => {
      const pct = trims[c.category] || 0;
      if (pct > 0) {
        const saved = Math.round(c.amount * (pct / 100));
        extraMonthlySaved += saved;
        updates.push({
          category: c.category,
          monthlyLimit: Math.max(0, Math.round(c.amount - saved)),
        });
      }
    });

    const newExpenses = Math.max(0, dashboard.summary.total_expenses - extraMonthlySaved);
    const simulatedDashboard: DashboardData = {
      ...dashboard,
      summary: {
        ...dashboard.summary,
        total_expenses: newExpenses,
        available_balance: dashboard.summary.total_income - newExpenses,
      },
    };
    const nextScore = computeHealthScore(simulatedDashboard);

    const topGoal = dashboard.savings_goals?.[0] || null;
    let goalChip: string | null = null;
    if (topGoal && topGoal.remaining_amount > 0 && extraMonthlySaved > 0) {
      const basePace = Math.max(dashboard.summary.available_balance * 0.4, 1);
      const newPace = basePace + extraMonthlySaved;
      const diff = Math.ceil(topGoal.remaining_amount / basePace) - Math.ceil(topGoal.remaining_amount / newPace);
      if (diff > 0) {
        goalChip = `${topGoal.name} · ${diff} mo faster`;
      }
    }

    const activeTotal = candidates.reduce((s, c) => s + c.amount, 0);
    const trimSharePct = activeTotal > 0 ? Math.min(100, Math.round((extraMonthlySaved / activeTotal) * 100)) : 0;

    return {
      extraMonthlySaved,
      extraYearlySaved: extraMonthlySaved * 12,
      baseScore: baseScore.total,
      nextScore: nextScore.total,
      scoreDelta: nextScore.total - baseScore.total,
      goalChip,
      trimSharePct,
      updates,
    };
  }, [dashboard, candidates, trims]);

  const applyPreset = (pct: number) => {
    Haptics.selectionAsync().catch(() => {});
    if (pct === 0) {
      setTrims({});
      return;
    }
    const next: Record<string, number> = {};
    candidates.forEach((c) => {
      next[c.category] = pct;
    });
    setTrims(next);
  };

  const adjustTrim = (category: string, delta: number) => {
    Haptics.selectionAsync().catch(() => {});
    setTrims((prev) => {
      const next = Math.max(0, Math.min(50, (prev[category] || 0) + delta));
      return { ...prev, [category]: next };
    });
  };

  const handleApply = async () => {
    if (!simulation || simulation.updates.length === 0) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setApplying(true);
    try {
      await onApplyBudgets(simulation.updates);
      setTrims({});
      onClose();
    } finally {
      setApplying(false);
    }
  };

  const hasChanges = Boolean(simulation && simulation.updates.length > 0);
  const allSamePct =
    candidates.length > 0 &&
    candidates.every((c) => (trims[c.category] || 0) === (trims[candidates[0].category] || 0))
      ? trims[candidates[0].category] || 0
      : -1;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {/* Grab Handle */}
          <View style={[styles.grabber, { backgroundColor: colors.border }]} />

          {/* Clean Short Header */}
          <View style={styles.head}>
            <View style={styles.headLeft}>
              <View style={[styles.iconBadge, { backgroundColor: colors.primarySoft }]}>
                <SlidersHorizontal size={16} color={colors.primary} />
              </View>
              <View>
                <Text style={[styles.title, { color: colors.heroDark }]}>What-If Simulator</Text>
                <Text style={[styles.sub, { color: colors.textMuted }]}>Test small trims. See instant impact.</Text>
              </View>
            </View>
            <Pressable
              style={[styles.closeBtn, { backgroundColor: colors.bg, borderColor: colors.border }]}
              onPress={onClose}
              hitSlop={8}
            >
              <X size={17} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {/* Cohesive Soft-Teal Impact Summary Card */}
            {simulation ? (
              <View
                style={[
                  styles.impactCard,
                  {
                    backgroundColor: isDark ? 'rgba(45,212,191,0.12)' : '#ECFDF5',
                    borderColor: isDark ? 'rgba(45,212,191,0.28)' : '#A7F3D0',
                  },
                ]}
              >
                <View style={styles.impactTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.impactEyebrow, { color: isDark ? '#5EEAD4' : '#047857' }]}>
                      MONTHLY SAVINGS BOOST
                    </Text>
                    <Text
                      style={[styles.impactMain, { color: colors.heroDark }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      +{formatCurrency(simulation.extraMonthlySaved, currency)}
                    </Text>
                  </View>

                  <View style={[styles.yearBadge, { backgroundColor: isDark ? 'rgba(16,185,129,0.2)' : '#FFFFFF' }]}>
                    <TrendingUp size={12} color={colors.success} />
                    <Text style={[styles.yearBadgeText, { color: colors.success }]}>
                      +{formatCurrency(simulation.extraYearlySaved, currency, { compact: simulation.extraYearlySaved >= 100000 })}/yr
                    </Text>
                  </View>
                </View>

                {/* Crisp Slim Progress Visual */}
                <View style={[styles.impactTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#D1FAE5' }]}>
                  <View
                    style={[
                      styles.impactFill,
                      {
                        width: `${Math.max(hasChanges ? simulation.trimSharePct : 0, hasChanges ? 6 : 0)}%`,
                        backgroundColor: colors.success,
                      },
                    ]}
                  />
                </View>

                <View style={styles.metaRow}>
                  <View style={[styles.chip, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#FFFFFF' }]}>
                    <Text style={[styles.chipText, { color: colors.heroDark }]}>
                      Health{' '}
                      <Text style={{ color: simulation.scoreDelta > 0 ? colors.success : colors.textSecondary }}>
                        {simulation.baseScore} → {simulation.nextScore}
                      </Text>
                    </Text>
                  </View>
                  {simulation.goalChip ? (
                    <View style={[styles.chip, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#FFFFFF' }]}>
                      <Target size={11} color={colors.primary} />
                      <Text style={[styles.chipText, { color: colors.heroDark }]} numberOfLines={1}>
                        {simulation.goalChip}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* Quick 1-Tap Presets */}
            {candidates.length > 0 ? (
              <View style={styles.presetRow}>
                {PRESETS.map((pct) => {
                  const active = allSamePct === pct;
                  return (
                    <Pressable
                      key={pct}
                      style={[
                        styles.presetPill,
                        {
                          backgroundColor: active ? colors.primary : colors.bg,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                      onPress={() => applyPreset(pct)}
                    >
                      <Text
                        style={[
                          styles.presetText,
                          { color: active ? colors.onPrimary : colors.textSecondary },
                        ]}
                      >
                        Trim {pct}%
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  style={[styles.resetPill, { backgroundColor: colors.bg, borderColor: colors.border }]}
                  onPress={() => applyPreset(0)}
                  accessibilityLabel="Reset trims"
                >
                  <RotateCcw size={13} color={colors.textMuted} />
                </Pressable>
              </View>
            ) : null}

            {/* Compact Category Steppers */}
            {candidates.length === 0 ? (
              <View style={[styles.emptyBox, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  Add expenses first to simulate savings.
                </Text>
              </View>
            ) : (
              <View style={[styles.catGroup, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                {candidates.map((c, idx) => {
                  const pct = trims[c.category] || 0;
                  const saved = Math.round(c.amount * (pct / 100));
                  const newCap = Math.max(0, Math.round(c.amount - saved));
                  return (
                    <View
                      key={c.category}
                      style={[
                        styles.catRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                      ]}
                    >
                      <CategoryIcon category={c.category} size={36} iconSize={16} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.catName, { color: colors.heroDark }]} numberOfLines={1}>
                          {c.category}
                        </Text>
                        <View style={styles.catSubRow}>
                          <Text style={[styles.catCap, { color: colors.textMuted }]}>
                            {pct > 0 ? `Cap ${formatCurrency(newCap, currency, { compact: newCap >= 100000 })}` : formatCurrency(c.amount, currency, { compact: c.amount >= 100000 })}
                          </Text>
                          {pct > 0 ? (
                            <Text style={[styles.catSavedTag, { color: colors.success }]}>
                              +{formatCurrency(saved, currency, { compact: saved >= 100000 })}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      <View style={[styles.stepper, { backgroundColor: colors.surface, borderColor: pct > 0 ? colors.primary : colors.border }]}>
                        <Pressable style={styles.stepBtn} onPress={() => adjustTrim(c.category, -5)} hitSlop={6}>
                          <Minus size={13} color={colors.heroDark} />
                        </Pressable>
                        <Text style={[styles.pctText, { color: pct > 0 ? colors.primary : colors.textSecondary }]}>
                          {pct}%
                        </Text>
                        <Pressable style={styles.stepBtn} onPress={() => adjustTrim(c.category, 5)} hitSlop={6}>
                          <Plus size={13} color={colors.heroDark} />
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <Pressable
              style={[
                styles.applyBtn,
                { backgroundColor: hasChanges ? colors.primary : colors.surfaceMuted },
              ]}
              disabled={!hasChanges || applying}
              onPress={handleApply}
            >
              {applying ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <>
                  <Text style={[styles.applyBtnText, { color: hasChanges ? colors.onPrimary : colors.textMuted }]}>
                    {hasChanges
                      ? `Apply ${simulation!.updates.length} Budget${simulation!.updates.length > 1 ? 's' : ''}`
                      : 'Pick a preset or tap +'}
                  </Text>
                  {hasChanges ? <ArrowRight size={16} color={colors.onPrimary} /> : null}
                </>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(8,18,36,0.52)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    maxHeight: '86%',
    ...Shadow.card,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 12,
  },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  iconBadge: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17.5, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 1 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { paddingHorizontal: 18, paddingBottom: 16, gap: 12 },

  impactCard: {
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    gap: 10,
  },
  impactTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  impactEyebrow: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.9 },
  impactMain: { fontSize: 28, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 2 },
  yearBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  yearBadgeText: { fontSize: 11.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  impactTrack: { height: 6, borderRadius: 4, overflow: 'hidden' },
  impactFill: { height: '100%', borderRadius: 4 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  chipText: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },

  presetRow: { flexDirection: 'row', gap: 7 },
  presetPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: 'center',
  },
  presetText: { fontSize: 12, fontWeight: '800' },
  resetPill: {
    width: 36,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  catGroup: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  catName: { fontSize: 13.5, fontWeight: '800' },
  catSubRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  catCap: { fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  catSavedTag: { fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Radius.full,
    paddingHorizontal: 3,
    paddingVertical: 3,
  },
  stepBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pctText: { width: 32, textAlign: 'center', fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  emptyBox: { borderRadius: 16, borderWidth: 1, padding: 20, alignItems: 'center' },
  emptyText: { fontSize: 13, fontWeight: '600' },
  footer: { padding: Spacing.md, borderTopWidth: 1 },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 14,
    borderRadius: Radius.full,
  },
  applyBtnText: { fontSize: 14.5, fontWeight: '800' },
});
