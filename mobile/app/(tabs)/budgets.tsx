// mobile/app/(tabs)/budgets.tsx
import React, { useCallback, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import {
  Calendar,
  CheckCircle2,
  Edit3,
  Plus,
  SlidersHorizontal,
  Target,
  Trash2,
  Wand2,
  X,
} from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { GoalCelebrationModal } from '../../src/components/GoalCelebrationModal';
import { PaycheckAllocatorModal } from '../../src/components/PaycheckAllocatorModal';
import { WhatIfSimulatorModal } from '../../src/components/WhatIfSimulatorModal';
import { BudgetItem, SavingsGoalItem, useFinanceStore } from '../../src/store/financeStore';
import { useAuthStore } from '../../src/store/authStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing, ThemeColors } from '../../src/theme/tokens';
import { formatCurrency, formatMonthLabel, getCurrencySymbol } from '../../src/utils/format';

const BUDGET_CATS = [
  'overall',
  'Housing',
  'Groceries',
  'Food & Dining',
  'Transportation',
  'Shopping',
  'Entertainment',
  'Subscriptions',
  'Utilities & Bills',
  'Healthcare',
];

export default function BudgetsScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const userCurrency = useAuthStore((s) => s.user?.currency);
  const {
    dashboard,
    selectedMonth,
    fetchDashboard,
    upsertBudget,
    deleteBudget,
    createGoal,
    updateGoal,
    contributeGoal,
    deleteGoal,
  } = useFinanceStore();

  const currency = dashboard?.currency || userCurrency || 'INR';
  const symbol = getCurrencySymbol(currency);

  const [budgetModal, setBudgetModal] = useState(false);
  const [budgetCat, setBudgetCat] = useState('overall');
  const [budgetLimit, setBudgetLimit] = useState('');

  const [goalModal, setGoalModal] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalCurrent, setGoalCurrent] = useState('');
  const [goalDate, setGoalDate] = useState('');

  const [customAddGoal, setCustomAddGoal] = useState<SavingsGoalItem | null>(null);
  const [customAddAmt, setCustomAddAmt] = useState('');

  const [celebrateMsg, setCelebrateMsg] = useState('');
  const [toast, setToast] = useState('');
  const [smartLoading, setSmartLoading] = useState(false);
  const [allocatorOpen, setAllocatorOpen] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<{
    kind: 'budget' | 'goal';
    id: string;
    label: string;
  } | null>(null);
  const [confirmItemOpen, setConfirmItemOpen] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  useFocusEffect(
    useCallback(() => {
      fetchDashboard();
    }, [fetchDashboard])
  );

  const openBudgetModal = (cat: string, existingLimit?: number) => {
    setBudgetCat(cat);
    setBudgetLimit(existingLimit ? String(existingLimit) : '');
    setBudgetModal(true);
  };

  const saveBudget = async () => {
    const val = Number(budgetLimit.replace(/[^0-9.]/g, ''));
    if (!val || val <= 0) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setBudgetModal(false);
    try {
      await upsertBudget(budgetCat, val);
      showToast(`${budgetCat === 'overall' ? 'Overall' : budgetCat} budget saved.`);
      setBudgetLimit('');
    } catch (err: any) {
      showToast(err.message || 'Could not save budget.');
    }
  };

  const applySmartBudgetPlan = async (plan: { needsPct: number; wantsPct: number; savingsPct: number }) => {
    const income = dashboard?.summary?.total_income || 0;
    if (income <= 0) {
      showToast('Add your monthly income first to allocate your paycheck.');
      return;
    }
    const needs = income * (plan.needsPct / 100);
    const wants = income * (plan.wantsPct / 100);
    const spendable = Math.round(needs + wants);
    setSmartLoading(true);
    try {
      await upsertBudget('overall', spendable);
      await upsertBudget('Housing', Math.round(needs * 0.58));
      await upsertBudget('Groceries', Math.round(needs * 0.24));
      await upsertBudget('Utilities & Bills', Math.round(needs * 0.18));
      await upsertBudget('Food & Dining', Math.round(wants * 0.34));
      await upsertBudget('Shopping', Math.round(wants * 0.38));
      await upsertBudget('Entertainment', Math.round(wants * 0.28));
      showToast(`Applied ${plan.needsPct}/${plan.wantsPct}/${plan.savingsPct} paycheck plan!`);
    } catch (err: any) {
      showToast(err.message || 'Could not apply paycheck plan.');
    } finally {
      setSmartLoading(false);
    }
  };

  const openCreateGoal = () => {
    setEditingGoalId(null);
    setGoalName('');
    setGoalTarget('');
    setGoalCurrent('');
    setGoalDate('');
    setGoalModal(true);
  };

  const openEditGoal = (g: SavingsGoalItem) => {
    setEditingGoalId(g.id);
    setGoalName(g.name);
    setGoalTarget(String(g.target_amount));
    setGoalCurrent(String(g.current_amount));
    setGoalDate(g.target_date || '');
    setGoalModal(true);
  };

  const saveGoal = async () => {
    const target = Number(goalTarget.replace(/[^0-9.]/g, ''));
    const curr = Number(goalCurrent.replace(/[^0-9.]/g, '')) || 0;
    if (!goalName.trim() || !target || target <= 0) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setGoalModal(false);
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(goalDate.trim()) ? goalDate.trim() : null;
    try {
      if (editingGoalId) {
        await updateGoal(editingGoalId, {
          name: goalName.trim(),
          target_amount: target,
          current_amount: curr,
          target_date: cleanDate,
        });
        showToast('Savings goal updated.');
      } else {
        await createGoal(goalName.trim(), target, curr, cleanDate);
        showToast('New savings goal created!');
      }
      setGoalName('');
      setGoalTarget('');
      setGoalCurrent('');
      setGoalDate('');
      setEditingGoalId(null);
    } catch (err: any) {
      showToast(err.message || 'Could not save goal.');
    }
  };

  const handleQuickContribute = async (
    id: string,
    name: string,
    remaining: number,
    amount: number
  ) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    try {
      await contributeGoal(id, amount);
      if (amount >= remaining && remaining > 0) {
        setCelebrateMsg(`Woohoo! You just completed your "${name}" goal!`);
      } else {
        showToast(`Added ${formatCurrency(amount, currency)} to ${name}`);
      }
    } catch (err: any) {
      showToast(err.message || 'Could not update goal.');
    }
  };

  const submitCustomContribution = async () => {
    if (!customAddGoal) return;
    const amt = Number(customAddAmt.replace(/[^0-9.]/g, ''));
    if (!amt || amt <= 0) return;
    const goal = customAddGoal;
    setCustomAddGoal(null);
    setCustomAddAmt('');
    await handleQuickContribute(goal.id, goal.name, goal.remaining_amount, amt);
  };

  const overall = dashboard?.overall_budget;
  const catBudgets = dashboard?.category_budgets || [];
  const goals = dashboard?.savings_goals || [];
  const totalAllocated = catBudgets.reduce((sum, b) => sum + b.monthly_limit, 0);
  const totalGoalSaved = goals.reduce((sum, g) => sum + g.current_amount, 0);

  const barColor = (status: 'healthy' | 'warning' | 'exceeded') =>
    status === 'exceeded' ? colors.danger : status === 'warning' ? colors.warning : colors.primary;

  // Linear run-rate forecast for month-end spending
  const nowDt = new Date();
  const daysInMo = new Date(nowDt.getFullYear(), nowDt.getMonth() + 1, 0).getDate();
  const daysElapsed = Math.max(nowDt.getDate(), 1);
  const projectSpend = (spent: number) => Math.round((spent / daysElapsed) * daysInMo);

  // Dynamic goal contribution chips scaled from remaining goal amount
  const getGoalQuickAmounts = (remaining: number): number[] => {
    if (remaining <= 0) return [];
    const roundNice = (n: number) => {
      if (n >= 10000) return Math.round(n / 1000) * 1000;
      if (n >= 1000) return Math.round(n / 500) * 500;
      if (n >= 100) return Math.round(n / 50) * 50;
      return Math.max(Math.round(n / 10) * 10, 1);
    };
    const candidates = [
      roundNice(remaining * 0.1),
      roundNice(remaining * 0.25),
      roundNice(remaining * 0.5),
    ].filter((v) => v > 0 && v <= remaining);
    return Array.from(new Set(candidates)).slice(0, 3);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.headerBlock}>
          <View>
            <Text style={[styles.title, { color: colors.heroDark }]}>Budgets & Goals</Text>
            <Text style={[styles.subtitle, { color: colors.textMuted }]}>{formatMonthLabel(selectedMonth, 'long')}</Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              style={[styles.toolBtn, { backgroundColor: colors.indigoSoft, borderColor: isDark ? 'rgba(129,140,248,0.3)' : '#C7D2FE' }]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                setSimOpen(true);
              }}
            >
              <SlidersHorizontal size={14} color={colors.indigo} />
              <Text style={[styles.toolBtnText, { color: colors.indigo }]}>What-If</Text>
            </Pressable>
            <Pressable
              style={[styles.toolBtn, { backgroundColor: colors.primarySoft, borderColor: colors.bannerTealBorder }, smartLoading && { opacity: 0.6 }]}
              disabled={smartLoading}
              onPress={() => {
                if ((dashboard?.summary?.total_income || 0) <= 0) {
                  showToast('Add your monthly income first to allocate your paycheck.');
                  return;
                }
                setAllocatorOpen(true);
              }}
            >
              <Wand2 size={14} color={colors.primary} />
              <Text style={[styles.toolBtnText, { color: colors.primaryDark }]}>Split Pay</Text>
            </Pressable>
          </View>
        </View>

        {toast ? (
          <View style={[styles.toast, { backgroundColor: colors.primary }]}>
            <Text style={[styles.toastText, { color: colors.onPrimary }]}>{toast}</Text>
          </View>
        ) : null}

        {celebrateMsg ? (
          <View style={styles.celebrateBanner}>
            <NemoMascot mood="happy" size={62} showPulse showEffects darkSurface={isDark} />
            <View style={{ flex: 1 }}>
              <Text style={styles.celebrateTitle}>Goal Milestone Reached!</Text>
              <Text style={styles.celebrateSub}>{celebrateMsg}</Text>
            </View>
            <Pressable onPress={() => setCelebrateMsg('')} hitSlop={8}>
              <X size={18} color={colors.success} />
            </Pressable>
          </View>
        ) : null}

        {/* Overall Monthly Budget Hero Card */}
        <View style={[styles.heroBudgetCard, { backgroundColor: isDark ? '#0B1C34' : '#0F4C5C' }]}>
          <View style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="bBg" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0%" stopColor={isDark ? '#0B1C34' : '#0D626B'} />
                  <Stop offset="100%" stopColor={isDark ? '#122E4D' : '#1A3E63'} />
                </LinearGradient>
                <RadialGradient id="bGlow" cx="95%" cy="10%" rx="50%" ry="55%">
                  <Stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.32" />
                  <Stop offset="100%" stopColor="#0F4C5C" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" rx="24" fill="url(#bBg)" />
              <Rect width="100%" height="100%" rx="24" fill="url(#bGlow)" />
            </Svg>
          </View>

          <View style={styles.rowBetween}>
            <Text style={styles.heroLabel}>Overall Monthly Budget</Text>
            <Pressable onPress={() => openBudgetModal('overall', overall?.monthly_limit)}>
              <Text style={styles.editLink}>{overall ? 'Edit Limit' : '+ Set Limit'}</Text>
            </Pressable>
          </View>

          {overall ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                <Text style={styles.heroVal}>{formatCurrency(overall.spent, currency)}</Text>
                <Text style={styles.heroOf}>
                  / {formatCurrency(overall.monthly_limit, currency)}
                </Text>
              </View>
              <View style={styles.darkTrack}>
                <View
                  style={[
                    styles.fill,
                    {
                      width: `${Math.min(overall.percent_used, 100)}%`,
                      backgroundColor:
                        overall.status === 'exceeded'
                          ? '#F87171'
                          : overall.status === 'warning'
                          ? '#FBBF24'
                          : '#2DD4BF',
                    },
                  ]}
                />
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.heroSub}>
                  {overall.remaining >= 0
                    ? `${formatCurrency(overall.remaining, currency)} remaining`
                    : `Over by ${formatCurrency(Math.abs(overall.remaining), currency)}`}
                </Text>
                <View style={styles.pctBadgeDark}>
                  <Text style={styles.pctBadgeDarkText}>{Math.round(overall.percent_used)}% used</Text>
                </View>
              </View>
            </>
          ) : (
            <View style={{ gap: 6 }}>
              <Text style={styles.heroSub}>
                Set a spending cap or tap 50/30/20 above so Nemo can warn you before overspending.
              </Text>
            </View>
          )}
        </View>

        {/* Quick Allocation Summary Strip */}
        <View style={styles.metaStrip}>
          <View style={[styles.metaTile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Category Caps</Text>
            <Text style={[styles.metaVal, { color: colors.heroDark }]}>
              {formatCurrency(totalAllocated, currency, { compact: totalAllocated >= 100000 })}
            </Text>
          </View>
          <View style={[styles.metaTile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Saved in Goals</Text>
            <Text style={[styles.metaVal, { color: colors.success }]}>
              {formatCurrency(totalGoalSaved, currency, { compact: totalGoalSaved >= 100000 })}
            </Text>
          </View>
        </View>

        {/* Category Budgets */}
        <View style={styles.sectionHead}>
          <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>Category Budgets ({catBudgets.length})</Text>
          <Pressable
            style={[styles.pillBtn, { backgroundColor: colors.primarySoft }]}
            onPress={() => openBudgetModal('Shopping')}
          >
            <Plus size={14} color={colors.primary} />
            <Text style={[styles.pillBtnText, { color: colors.primary }]}>Add Category</Text>
          </Pressable>
        </View>

        {catBudgets.length === 0 ? (
          <View style={[styles.emptyBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              No category budgets yet. Add one for Dining, Shopping, or Groceries — or tap 50/30/20 to auto-generate.
            </Text>
          </View>
        ) : (
          catBudgets.map((b: BudgetItem) => (
            <Pressable
              key={b.id}
              style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => openBudgetModal(b.category, b.monthly_limit)}
            >
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  <CategoryIcon category={b.category} size={36} iconSize={16} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.cardTitle, { color: colors.heroDark }]}>{b.category}</Text>
                    <Text style={[styles.cardAmt, { color: colors.textSecondary }]}>
                      {formatCurrency(b.spent, currency)} of {formatCurrency(b.monthly_limit, currency)}
                    </Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor:
                          b.status === 'exceeded'
                            ? colors.dangerSoft
                            : b.status === 'warning'
                            ? colors.warningSoft
                            : colors.primarySoft,
                      },
                    ]}
                  >
                    <Text style={[styles.statusPillText, { color: barColor(b.status) }]}>
                      {Math.round(b.percent_used)}%
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      setConfirmDeleteItem({ kind: 'budget', id: b.id, label: `${b.category} budget` });
                      setConfirmItemOpen(true);
                    }}
                    hitSlop={8}
                  >
                    <Trash2 size={15} color={colors.textMuted} />
                  </Pressable>
                </View>
              </View>

              <View style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
                <View
                  style={[
                    styles.fill,
                    { width: `${Math.min(b.percent_used, 100)}%`, backgroundColor: barColor(b.status) },
                  ]}
                />
              </View>

              <View style={styles.rowBetween}>
                <Text style={[styles.statusText, { color: barColor(b.status) }]}>
                  {b.remaining >= 0
                    ? `${formatCurrency(b.remaining, currency)} left`
                    : `Exceeded by ${formatCurrency(Math.abs(b.remaining), currency)}`}
                </Text>
                {b.spent > 0 ? (
                  <Text style={[styles.paceText, { color: colors.textMuted }]}>
                    Pace: {formatCurrency(projectSpend(b.spent), currency, { compact: true })}/mo
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))
        )}

        {/* Savings Goals */}
        <View style={[styles.sectionHead, { marginTop: 8 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Target size={18} color={colors.success} />
            <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>Savings Goals ({goals.length})</Text>
          </View>
          <Pressable style={[styles.pillBtn, { backgroundColor: colors.primarySoft }]} onPress={openCreateGoal}>
            <Plus size={14} color={colors.primary} />
            <Text style={[styles.pillBtnText, { color: colors.primary }]}>New Goal</Text>
          </Pressable>
        </View>

        {goals.length === 0 ? (
          <View style={[styles.emptyBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              Create a savings goal like Emergency Fund, Travel, or New Laptop and track every milestone with Nemo.
            </Text>
          </View>
        ) : (
          goals.map((g) => (
            <View key={g.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
                  {g.progress_pct >= 100 ? <CheckCircle2 size={16} color={colors.success} /> : null}
                  <Text style={[styles.cardTitle, { color: colors.heroDark }]} numberOfLines={1}>{g.name}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Pressable onPress={() => openEditGoal(g)} hitSlop={8}>
                    <Edit3 size={15} color={colors.textSecondary} />
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setConfirmDeleteItem({ kind: 'goal', id: g.id, label: g.name });
                      setConfirmItemOpen(true);
                    }}
                    hitSlop={8}
                  >
                    <Trash2 size={15} color={colors.textMuted} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.rowBetween}>
                <Text style={[styles.cardAmt, { color: colors.textSecondary }]}>
                  {formatCurrency(g.current_amount, currency)} of {formatCurrency(g.target_amount, currency)}
                </Text>
                <Text style={[styles.goalPctLabel, { color: colors.success }]}>
                  {Math.round(g.progress_pct)}%
                </Text>
              </View>

              <View style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
                <View
                  style={[
                    styles.fill,
                    { width: `${Math.min(g.progress_pct, 100)}%`, backgroundColor: colors.success },
                  ]}
                />
              </View>

              <View style={styles.rowBetween}>
                <Text style={[styles.goalFootText, { color: colors.textMuted }]}>
                  {g.remaining_amount > 0
                    ? `${formatCurrency(g.remaining_amount, currency)} remaining`
                    : 'Goal completed!'}
                </Text>
                {g.target_date ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Calendar size={11} color={colors.textMuted} />
                    <Text style={[styles.goalFootText, { color: colors.textMuted }]}>{g.target_date}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.quickAddRow}>
                {getGoalQuickAmounts(g.remaining_amount).map((amt) => (
                  <Pressable
                    key={amt}
                    style={[styles.quickAmtChip, { backgroundColor: colors.successSoft }]}
                    onPress={() => handleQuickContribute(g.id, g.name, g.remaining_amount, amt)}
                  >
                    <Text style={[styles.quickAmtText, { color: colors.success }]}>+ {formatCurrency(amt, currency)}</Text>
                  </Pressable>
                ))}
                <Pressable
                  style={[styles.customAmtChip, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => {
                    setCustomAddGoal(g);
                    setCustomAddAmt('');
                  }}
                >
                  <Text style={[styles.customAmtText, { color: colors.heroDark }]}>Custom</Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Budget Modal */}
      <Modal
        visible={budgetModal}
        transparent
        animationType="slide"
        onRequestClose={() => setBudgetModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Set Monthly Budget</Text>
              <Pressable onPress={() => setBudgetModal(false)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingVertical: 6 }}
            >
              {BUDGET_CATS.map((c) => {
                const active = budgetCat === c;
                return (
                <Pressable
                  key={c}
                  style={[styles.catChip, { backgroundColor: active ? colors.primary : colors.bg, borderColor: active ? colors.primary : colors.border }]}
                  onPress={() => setBudgetCat(c)}
                >
                  <Text style={[styles.catChipText, { color: active ? colors.onPrimary : colors.text }]}>
                    {c === 'overall' ? 'Overall Monthly' : c}
                  </Text>
                </Pressable>
                );
              })}
            </ScrollView>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder={`Monthly limit in ${symbol}`}
              placeholderTextColor={colors.textMuted}
              value={budgetLimit}
              onChangeText={setBudgetLimit}
            />
            <Pressable style={styles.saveBtn} onPress={saveBudget}>
              <Text style={styles.saveBtnText}>Save Budget</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Create / Edit Savings Goal Modal */}
      <Modal
        visible={goalModal}
        transparent
        animationType="slide"
        onRequestClose={() => setGoalModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>
                {editingGoalId ? 'Edit Savings Goal' : 'Create Savings Goal'}
              </Text>
              <Pressable onPress={() => setGoalModal(false)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <TextInput
              style={styles.input}
              placeholder="Goal name (e.g. Emergency Fund)"
              placeholderTextColor={colors.textMuted}
              value={goalName}
              onChangeText={setGoalName}
            />
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder={`Target amount (${symbol})`}
              placeholderTextColor={colors.textMuted}
              value={goalTarget}
              onChangeText={setGoalTarget}
            />
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder={`Already saved (${symbol}, optional)`}
              placeholderTextColor={colors.textMuted}
              value={goalCurrent}
              onChangeText={setGoalCurrent}
            />
            <TextInput
              style={styles.input}
              placeholder="Target date YYYY-MM-DD (optional)"
              placeholderTextColor={colors.textMuted}
              value={goalDate}
              onChangeText={setGoalDate}
            />
            <Pressable style={styles.saveBtn} onPress={saveGoal}>
              <Text style={styles.saveBtnText}>
                {editingGoalId ? 'Save Changes' : 'Create Goal'}
              </Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Custom Contribution Modal */}
      <Modal
        visible={customAddGoal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setCustomAddGoal(null)}
      >
        <KeyboardAvoidingView
          style={styles.dialogBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.dialog}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Add to {customAddGoal?.name}</Text>
              <Pressable onPress={() => setCustomAddGoal(null)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder={`Amount to add (${symbol})`}
              placeholderTextColor={colors.textMuted}
              value={customAddAmt}
              onChangeText={setCustomAddAmt}
              autoFocus
            />
            <Pressable style={styles.saveBtn} onPress={submitCustomContribution}>
              <Text style={styles.saveBtnText}>Add Contribution</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <GoalCelebrationModal
        visible={Boolean(celebrateMsg)}
        message={celebrateMsg}
        onClose={() => setCelebrateMsg('')}
      />
      <PaycheckAllocatorModal
        visible={allocatorOpen}
        monthlyIncome={dashboard?.summary?.total_income || 0}
        currency={currency}
        onClose={() => setAllocatorOpen(false)}
        onApply={applySmartBudgetPlan}
      />

      <WhatIfSimulatorModal
        visible={simOpen}
        dashboard={dashboard}
        currency={currency}
        onClose={() => setSimOpen(false)}
        onApplyBudgets={async (updates) => {
          for (const u of updates) {
            await upsertBudget(u.category, u.monthlyLimit);
          }
          showToast(`Applied ${updates.length} simulated budget${updates.length > 1 ? 's' : ''}!`);
        }}
      />

      {/* Confirm Delete Budget / Goal Modal */}
      <Modal
        visible={confirmItemOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmItemOpen(false)}
      >
        <View style={styles.dialogBackdrop}>
          <View style={styles.dialog}>
            <Text style={styles.modalTitle}>
              Delete {confirmDeleteItem?.kind === 'goal' ? 'Savings Goal' : 'Budget'}?
            </Text>
            <Text style={styles.emptyText}>
              Remove "{confirmDeleteItem?.label || ''}"? Your recorded transactions will not be deleted.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                style={{ flex: 1, backgroundColor: colors.surfaceMuted, paddingVertical: 13, borderRadius: Radius.full, alignItems: 'center' }}
                onPress={() => setConfirmItemOpen(false)}
              >
                <Text style={{ color: colors.text, fontWeight: '700' }}>Cancel</Text>
              </Pressable>
              <Pressable
                style={{ flex: 1, backgroundColor: colors.danger, paddingVertical: 13, borderRadius: Radius.full, alignItems: 'center' }}
                onPress={() => {
                  const target = confirmDeleteItem;
                  setConfirmItemOpen(false);
                  if (!target) return;
                  if (target.kind === 'budget') deleteBudget(target.id);
                  else deleteGoal(target.id);
                }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Delete</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingHorizontal: 18, paddingTop: Spacing.md, gap: 13, paddingBottom: 118 },
  headerBlock: { gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerActions: { flexDirection: 'row', gap: 8 },
  toolBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  toolBtnText: { fontSize: 12.5, fontWeight: '800' },
  title: { fontSize: 23, fontWeight: '800', color: Colors.heroDark, letterSpacing: -0.3 },
  subtitle: { fontSize: 12, fontWeight: '600', color: Colors.textMuted, marginTop: 1 },
  smartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: '#C1ECEA',
  },
  smartBtnText: { fontSize: 12, fontWeight: '800', color: Colors.primaryDark },
  toast: {
    backgroundColor: Colors.heroDark,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radius.full,
    alignSelf: 'center',
  },
  toastText: { color: '#FFF', fontSize: 12.5, fontWeight: '700' },

  celebrateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.successSoft,
    padding: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.success,
  },
  celebrateTitle: { fontSize: 14, fontWeight: '800', color: Colors.success },
  celebrateSub: { fontSize: 12, color: Colors.text, marginTop: 2 },

  heroBudgetCard: {
    backgroundColor: '#091529',
    borderRadius: 24,
    padding: 20,
    gap: 12,
    overflow: 'hidden',
    ...Shadow.card,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: '#CBD5E1', fontSize: 13, fontWeight: '600' },
  editLink: { color: '#5EEAD4', fontSize: 13, fontWeight: '800' },
  heroVal: { color: '#FFF', fontSize: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  heroOf: { fontSize: 15, fontWeight: '600', color: '#94A3B8' },
  heroSub: { color: '#CBD5E1', fontSize: 12.5, fontWeight: '600' },
  pctBadgeDark: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  pctBadgeDarkText: { color: '#F8FAFC', fontSize: 11, fontWeight: '800' },
  darkTrack: { height: 8, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 6, overflow: 'hidden' },

  metaStrip: { flexDirection: 'row', gap: 10 },
  metaTile: {
    flex: 1,
    backgroundColor: Colors.surface,
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 2,
  },
  metaLabel: { fontSize: 11, fontWeight: '700', color: Colors.textMuted },
  metaVal: { fontSize: 17, fontWeight: '800', color: Colors.heroDark, fontVariant: ['tabular-nums'] },

  track: { height: 8, backgroundColor: Colors.surfaceMuted, borderRadius: 6, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 6 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: Colors.heroDark },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  pillBtnText: { fontSize: 12, fontWeight: '800', color: Colors.primary },
  card: {
    backgroundColor: Colors.surface,
    padding: 15,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 9,
    ...Shadow.card,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: Colors.heroDark },
  cardAmt: { fontSize: 12.5, fontWeight: '600', color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full },
  statusPillText: { fontSize: 11, fontWeight: '800' },
  statusText: { fontSize: 12, fontWeight: '700' },
  paceText: { fontSize: 11, fontWeight: '700', color: Colors.textMuted, fontVariant: ['tabular-nums'] },
  goalPctLabel: { fontSize: 13, fontWeight: '800' },
  goalFootText: { fontSize: 11.5, fontWeight: '600', color: Colors.textMuted },
  quickAddRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 2 },
  quickAmtChip: {
    backgroundColor: Colors.successSoft,
    paddingHorizontal: 11,
    paddingVertical: 6.5,
    borderRadius: Radius.full,
  },
  quickAmtText: { fontSize: 11.5, fontWeight: '800', color: Colors.success },
  customAmtChip: {
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: 11,
    paddingVertical: 6.5,
    borderRadius: Radius.full,
  },
  customAmtText: { fontSize: 11.5, fontWeight: '700', color: Colors.heroDark },

  emptyBox: {
    backgroundColor: Colors.surface,
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  emptyText: { fontSize: 13, color: Colors.textSecondary, lineHeight: 19 },

  modalBackdrop: { flex: 1, backgroundColor: Colors.backdrop, justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    padding: Spacing.lg,
    gap: 12,
  },
  dialogBackdrop: {
    flex: 1,
    backgroundColor: Colors.backdropStrong,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  dialog: {
    backgroundColor: Colors.surface,
    borderRadius: 24,
    padding: 20,
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: Colors.heroDark },
  catChip: {
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  catChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  catChipText: { fontSize: 12, fontWeight: '700', color: Colors.text },
  catChipTextActive: { color: Colors.onPrimary },
  input: {
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    padding: 14,
    fontSize: 15,
    color: Colors.text,
  },
  saveBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: 15,
    borderRadius: Radius.full,
    alignItems: 'center',
  },
  saveBtnText: { color: Colors.onPrimary, fontSize: 15, fontWeight: '800' },
});
