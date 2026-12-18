// mobile/app/(tabs)/budgets.tsx
import React, { useCallback, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Plus, Trash2, Target, Sparkles, X } from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { useFinanceStore } from '../../src/store/financeStore';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';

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
  const { dashboard, fetchDashboard, upsertBudget, deleteBudget, createGoal, contributeGoal, deleteGoal } =
    useFinanceStore();

  const [budgetModal, setBudgetModal] = useState(false);
  const [budgetCat, setBudgetCat] = useState('overall');
  const [budgetLimit, setBudgetLimit] = useState('');

  const [goalModal, setGoalModal] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalCurrent, setGoalCurrent] = useState('');
  const [celebrateMsg, setCelebrateMsg] = useState('');

  useFocusEffect(
    useCallback(() => {
      fetchDashboard();
    }, [fetchDashboard])
  );

  const saveBudget = async () => {
    const val = Number(budgetLimit.replace(/[^0-9.]/g, ''));
    if (!val || val <= 0) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setBudgetModal(false);
    await upsertBudget(budgetCat, val);
    setBudgetLimit('');
  };

  const saveGoal = async () => {
    const target = Number(goalTarget.replace(/[^0-9.]/g, ''));
    const curr = Number(goalCurrent.replace(/[^0-9.]/g, '')) || 0;
    if (!goalName.trim() || !target) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setGoalModal(false);
    await createGoal(goalName.trim(), target, curr);
    setGoalName('');
    setGoalTarget('');
    setGoalCurrent('');
  };

  const handleQuickContribute = async (id: string, name: string, remaining: number, amount: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await contributeGoal(id, amount);
    if (amount >= remaining) {
      setCelebrateMsg(`Woohoo! You just completed your "${name}" goal!`);
    }
  };

  const overall = dashboard?.overall_budget;
  const catBudgets = dashboard?.category_budgets || [];
  const goals = dashboard?.savings_goals || [];

  const barColor = (status: 'healthy' | 'warning' | 'exceeded') =>
    status === 'exceeded' ? Colors.danger : status === 'warning' ? Colors.warning : Colors.primary;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Budgets & Goals</Text>

        {celebrateMsg ? (
          <View style={styles.celebrateBanner}>
            <NemoMascot mood="happy" size={56} showPulse />
            <View style={{ flex: 1 }}>
              <Text style={styles.celebrateTitle}>Goal Milestone Reached!</Text>
              <Text style={styles.celebrateSub}>{celebrateMsg}</Text>
            </View>
            <Pressable onPress={() => setCelebrateMsg('')}>
              <X size={18} color={Colors.success} />
            </Pressable>
          </View>
        ) : null}

        {/* Overall Monthly Budget Card */}
        <View style={styles.heroBudgetCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.heroLabel}>Overall Monthly Budget</Text>
            <Pressable
              onPress={() => {
                setBudgetCat('overall');
                setBudgetLimit(overall ? String(overall.monthly_limit) : '');
                setBudgetModal(true);
              }}
            >
              <Text style={styles.editLink}>{overall ? 'Edit Limit' : '+ Set Limit'}</Text>
            </Pressable>
          </View>

          {overall ? (
            <>
              <Text style={styles.heroVal}>
                ₹{Math.round(overall.spent).toLocaleString()}{' '}
                <Text style={styles.heroOf}>/ ₹{Math.round(overall.monthly_limit).toLocaleString()}</Text>
              </Text>
              <View style={styles.darkTrack}>
                <View
                  style={[
                    styles.fill,
                    { width: `${Math.min(overall.percent_used, 100)}%`, backgroundColor: barColor(overall.status) },
                  ]}
                />
              </View>
              <Text style={styles.heroSub}>
                {overall.remaining >= 0
                  ? `₹${Math.round(overall.remaining).toLocaleString()} remaining (${overall.percent_used}% used)`
                  : `Over budget by ₹${Math.abs(Math.round(overall.remaining)).toLocaleString()}`}
              </Text>
            </>
          ) : (
            <Text style={styles.heroSub}>Set a monthly spending cap so Nemo can alert you before you overspend.</Text>
          )}
        </View>

        {/* Category Budgets */}
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>Category Budgets</Text>
          <Pressable
            style={styles.pillBtn}
            onPress={() => {
              setBudgetCat('Shopping');
              setBudgetLimit('');
              setBudgetModal(true);
            }}
          >
            <Plus size={14} color={Colors.primary} />
            <Text style={styles.pillBtnText}>Add Category</Text>
          </Pressable>
        </View>

        {catBudgets.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>No category budgets yet. Add one for Dining, Shopping, or Groceries.</Text>
          </View>
        ) : (
          catBudgets.map((b) => (
            <View key={b.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>{b.category}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Text style={styles.cardAmt}>
                    ₹{Math.round(b.spent).toLocaleString()} / ₹{Math.round(b.monthly_limit).toLocaleString()}
                  </Text>
                  <Pressable onPress={() => deleteBudget(b.id)}>
                    <Trash2 size={15} color={Colors.textMuted} />
                  </Pressable>
                </View>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.min(b.percent_used, 100)}%`, backgroundColor: barColor(b.status) }]} />
              </View>
              <Text style={[styles.statusText, { color: barColor(b.status) }]}>
                {b.remaining >= 0
                  ? `₹${Math.round(b.remaining).toLocaleString()} left`
                  : `Exceeded by ₹${Math.abs(Math.round(b.remaining)).toLocaleString()}`}
              </Text>
            </View>
          ))
        )}

        {/* Savings Goals */}
        <View style={[styles.sectionHead, { marginTop: 8 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Target size={17} color={Colors.success} />
            <Text style={styles.sectionTitle}>Savings Goals</Text>
          </View>
          <Pressable style={styles.pillBtn} onPress={() => setGoalModal(true)}>
            <Plus size={14} color={Colors.primary} />
            <Text style={styles.pillBtnText}>New Goal</Text>
          </Pressable>
        </View>

        {goals.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>Create a savings goal like Emergency Fund, Travel, or New Laptop.</Text>
          </View>
        ) : (
          goals.map((g) => (
            <View key={g.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {g.progress_pct >= 100 ? <Sparkles size={15} color={Colors.success} /> : null}
                  <Text style={styles.cardTitle}>{g.name}</Text>
                </View>
                <Pressable onPress={() => deleteGoal(g.id)}>
                  <Trash2 size={15} color={Colors.textMuted} />
                </Pressable>
              </View>
              <Text style={styles.cardAmt}>
                ₹{Math.round(g.current_amount).toLocaleString()} saved of ₹{Math.round(g.target_amount).toLocaleString()} ({g.progress_pct}%)
              </Text>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${g.progress_pct}%`, backgroundColor: Colors.success }]} />
              </View>
              <View style={styles.quickAddRow}>
                {[500, 1000, 5000].map((amt) => (
                  <Pressable
                    key={amt}
                    style={styles.quickAmtChip}
                    onPress={() => handleQuickContribute(g.id, g.name, g.remaining_amount, amt)}
                  >
                    <Text style={styles.quickAmtText}>+ ₹{amt.toLocaleString()}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Budget Modal */}
      <Modal visible={budgetModal} transparent animationType="slide" onRequestClose={() => setBudgetModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Set Monthly Budget</Text>
              <Pressable onPress={() => setBudgetModal(false)}><X size={20} color={Colors.textSecondary} /></Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 6 }}>
              {BUDGET_CATS.map((c) => (
                <Pressable
                  key={c}
                  style={[styles.catChip, budgetCat === c && styles.catChipActive]}
                  onPress={() => setBudgetCat(c)}
                >
                  <Text style={[styles.catChipText, budgetCat === c && styles.catChipTextActive]}>
                    {c === 'overall' ? 'Overall Monthly' : c}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder="Monthly limit in ₹ (e.g. 8000)"
              placeholderTextColor={Colors.textMuted}
              value={budgetLimit}
              onChangeText={setBudgetLimit}
            />
            <Pressable style={styles.saveBtn} onPress={saveBudget}>
              <Text style={styles.saveBtnText}>Save Budget</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* New Savings Goal Modal */}
      <Modal visible={goalModal} transparent animationType="slide" onRequestClose={() => setGoalModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Create Savings Goal</Text>
              <Pressable onPress={() => setGoalModal(false)}><X size={20} color={Colors.textSecondary} /></Pressable>
            </View>
            <TextInput
              style={styles.input}
              placeholder="Goal name (e.g. Emergency Fund)"
              placeholderTextColor={Colors.textMuted}
              value={goalName}
              onChangeText={setGoalName}
            />
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder="Target amount (₹)"
              placeholderTextColor={Colors.textMuted}
              value={goalTarget}
              onChangeText={setGoalTarget}
            />
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder="Already saved (₹, optional)"
              placeholderTextColor={Colors.textMuted}
              value={goalCurrent}
              onChangeText={setGoalCurrent}
            />
            <Pressable style={styles.saveBtn} onPress={saveGoal}>
              <Text style={styles.saveBtnText}>Create Goal</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  scroll: { padding: Spacing.lg, gap: 14, paddingBottom: 36 },
  title: { fontSize: 22, fontWeight: '800', color: Colors.text },
  celebrateBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.successSoft, padding: 12, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.success },
  celebrateTitle: { fontSize: 14, fontWeight: '800', color: Colors.success },
  celebrateSub: { fontSize: 12, color: Colors.text, marginTop: 2 },
  heroBudgetCard: { backgroundColor: Colors.heroDark, borderRadius: Radius.lg, padding: 18, gap: 10, ...Shadow.card },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: Colors.textMuted, fontSize: 13, fontWeight: '600' },
  editLink: { color: Colors.primary, fontSize: 13, fontWeight: '700' },
  heroVal: { color: '#FFF', fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  heroOf: { fontSize: 15, fontWeight: '600', color: Colors.textMuted },
  heroSub: { color: Colors.textMuted, fontSize: 12 },
  darkTrack: { height: 8, backgroundColor: Colors.heroDarkSoft, borderRadius: 6, overflow: 'hidden' },
  track: { height: 8, backgroundColor: Colors.surfaceMuted, borderRadius: 6, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 6 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: Colors.text },
  pillBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: Colors.primarySoft, paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.full },
  pillBtnText: { fontSize: 12, fontWeight: '700', color: Colors.primary },
  card: { backgroundColor: Colors.surface, padding: 15, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: Colors.text },
  cardAmt: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
  statusText: { fontSize: 12, fontWeight: '700' },
  quickAddRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  quickAmtChip: { backgroundColor: Colors.successSoft, paddingHorizontal: 11, paddingVertical: 6, borderRadius: Radius.full },
  quickAmtText: { fontSize: 12, fontWeight: '700', color: Colors.success },
  emptyBox: { backgroundColor: Colors.surface, padding: 18, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border },
  emptyText: { fontSize: 13, color: Colors.textSecondary },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: Colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: Spacing.lg, gap: 12 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: Colors.text },
  catChip: { backgroundColor: Colors.bg, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radius.full },
  catChipActive: { backgroundColor: Colors.heroDark, borderColor: Colors.heroDark },
  catChipText: { fontSize: 12, fontWeight: '600', color: Colors.text },
  catChipTextActive: { color: '#FFF' },
  input: { backgroundColor: Colors.bg, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, padding: 14, fontSize: 15, color: Colors.text },
  saveBtn: { backgroundColor: Colors.primary, paddingVertical: 15, borderRadius: Radius.md, alignItems: 'center' },
  saveBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
});