// mobile/app/(tabs)/money.tsx
import React, { useCallback, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Plus, Trash2, Edit3, Repeat, X } from 'lucide-react-native';
import { TransactionItem, useFinanceStore } from '../../src/store/financeStore';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';

const EXPENSE_CATEGORIES = [
  'Housing',
  'Groceries',
  'Food & Dining',
  'Transportation',
  'Utilities & Bills',
  'Shopping',
  'Entertainment',
  'Subscriptions',
  'Healthcare',
  'Debt & EMI',
  'Other',
];

const INCOME_SOURCES = ['Salary', 'Freelance', 'Business', 'Investments', 'Gift / Bonus', 'Other'];
const FREQUENCIES = ['one_time', 'monthly', 'biweekly', 'weekly'];

export default function MoneyScreen() {
  const {
    transactions,
    selectedMonth,
    fetchTransactions,
    addTransaction,
    updateTransaction,
    deleteTransaction,
  } = useFinanceStore();

  const [typeFilter, setTypeFilter] = useState<'all' | 'expense' | 'income'>('all');
  const [periodFilter, setPeriodFilter] = useState<'month' | 'all'>('month');
  const [catFilter, setCatFilter] = useState<string>('All');

  // Custom Modal Form State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formType, setFormType] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Food & Dining');
  const [description, setDescription] = useState('');
  const [txnDate, setTxnDate] = useState(new Date().toISOString().slice(0, 10));
  const [frequency, setFrequency] = useState('one_time');
  const [isRecurring, setIsRecurring] = useState(false);
  const [formError, setFormError] = useState('');

  const loadList = useCallback(() => {
    fetchTransactions({
      type: typeFilter,
      category: catFilter,
      month: periodFilter === 'month' ? selectedMonth : 'all',
    });
  }, [fetchTransactions, typeFilter, catFilter, periodFilter, selectedMonth]);

  useFocusEffect(
    useCallback(() => {
      loadList();
    }, [loadList])
  );

  const openCreateModal = (defaultType: 'expense' | 'income') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setEditingId(null);
    setFormType(defaultType);
    setAmount('');
    setCategory(defaultType === 'income' ? 'Salary' : 'Food & Dining');
    setDescription('');
    setTxnDate(new Date().toISOString().slice(0, 10));
    setFrequency(defaultType === 'income' ? 'monthly' : 'one_time');
    setIsRecurring(false);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (t: TransactionItem) => {
    setEditingId(t.id);
    setFormType(t.type);
    setAmount(String(t.amount));
    setCategory(t.category);
    setDescription(t.description);
    setTxnDate(t.txn_date);
    setFrequency(t.frequency || 'one_time');
    setIsRecurring(t.is_recurring);
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async () => {
    const parsedAmt = Number(amount.replace(/[^0-9.]/g, ''));
    if (!parsedAmt || parsedAmt <= 0) {
      setFormError('Enter a valid amount greater than 0.');
      return;
    }
    const payload = {
      type: formType,
      amount: parsedAmt,
      category,
      description: description.trim() || category,
      txn_date: txnDate,
      frequency,
      is_recurring: isRecurring,
    };

    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setModalOpen(false);
      if (editingId) {
        await updateTransaction(editingId, payload);
      } else {
        await addTransaction(payload);
      }
      loadList();
    } catch (err: any) {
      setFormError(err.message || 'Could not save transaction.');
      setModalOpen(true);
    }
  };

  const handleDelete = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await deleteTransaction(id);
  };

  const totalShown = transactions.reduce(
    (acc, t) => (t.type === 'income' ? acc + t.amount : acc - t.amount),
    0
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Money & Activity</Text>
          <Text style={styles.subtitle}>
            Net shown: <Text style={{ fontWeight: '800', color: totalShown >= 0 ? Colors.success : Colors.accent }}>
              {totalShown >= 0 ? '+' : '-'}₹{Math.abs(Math.round(totalShown)).toLocaleString()}
            </Text>
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable style={styles.addIncomeBtn} onPress={() => openCreateModal('income')}>
            <Plus size={15} color={Colors.success} />
            <Text style={[styles.addBtnText, { color: Colors.success }]}>Income</Text>
          </Pressable>
          <Pressable style={styles.addExpenseBtn} onPress={() => openCreateModal('expense')}>
            <Plus size={15} color="#FFF" />
            <Text style={[styles.addBtnText, { color: '#FFF' }]}>Expense</Text>
          </Pressable>
        </View>
      </View>

      {/* Type & Period Filters */}
      <View style={styles.filterRow}>
        {(['all', 'expense', 'income'] as const).map((t) => (
          <Pressable
            key={t}
            style={[styles.filterPill, typeFilter === t && styles.filterPillActive]}
            onPress={() => setTypeFilter(t)}
          >
            <Text style={[styles.filterText, typeFilter === t && styles.filterTextActive]}>
              {t === 'all' ? 'All' : t === 'expense' ? 'Expenses' : 'Income'}
            </Text>
          </Pressable>
        ))}

        <Pressable
          style={[styles.filterPill, { marginLeft: 'auto' }]}
          onPress={() => setPeriodFilter(periodFilter === 'month' ? 'all' : 'month')}
        >
          <Text style={styles.filterText}>
            {periodFilter === 'month' ? selectedMonth : 'All Time'}
          </Text>
        </Pressable>
      </View>

      {/* Category Horizontal Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.catScroll}
        style={{ maxHeight: 42 }}
      >
        {['All', ...EXPENSE_CATEGORIES].map((c) => (
          <Pressable
            key={c}
            style={[styles.catChip, catFilter === c && styles.catChipActive]}
            onPress={() => setCatFilter(c)}
          >
            <Text style={[styles.catChipText, catFilter === c && styles.catChipTextActive]}>{c}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* Transactions List */}
      <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        {transactions.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No transactions match</Text>
            <Text style={styles.emptySub}>
              Tap + Income or + Expense above—or tell Nemo what you spent in voice chat.
            </Text>
          </View>
        ) : (
          transactions.map((t) => (
            <View key={t.id} style={styles.txnCard}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.txnTitle} numberOfLines={1}>{t.description || t.category}</Text>
                  {t.is_recurring ? <Repeat size={13} color={Colors.primary} /> : null}
                </View>
                <Text style={styles.txnMeta}>
                  {t.category} · {t.txn_date} {t.frequency !== 'one_time' ? `· ${t.frequency}` : ''}
                </Text>
              </View>

              <Text style={[styles.txnAmt, { color: t.type === 'income' ? Colors.success : Colors.text }]}>
                {t.type === 'income' ? '+' : '-'}₹{Math.round(t.amount).toLocaleString()}
              </Text>

              <Pressable onPress={() => openEditModal(t)} style={styles.actionIcon}>
                <Edit3 size={16} color={Colors.textSecondary} />
              </Pressable>
              <Pressable onPress={() => handleDelete(t.id)} style={styles.actionIcon}>
                <Trash2 size={16} color={Colors.danger} />
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>

      {/* Custom Styled Add/Edit Modal */}
      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingId ? 'Edit' : 'Add'} {formType === 'income' ? 'Income' : 'Expense'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)}>
                <X size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>

            {/* Type Toggle */}
            <View style={styles.typeToggle}>
              {(['expense', 'income'] as const).map((t) => (
                <Pressable
                  key={t}
                  style={[styles.typeBtn, formType === t && styles.typeBtnActive]}
                  onPress={() => {
                    setFormType(t);
                    setCategory(t === 'income' ? 'Salary' : 'Food & Dining');
                  }}
                >
                  <Text style={[styles.typeBtnText, formType === t && styles.typeBtnTextActive]}>
                    {t === 'expense' ? 'Expense' : 'Income'}
                  </Text>
                </Pressable>
              ))}
            </View>

            {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

            <Text style={styles.label}>Amount (₹)</Text>
            <TextInput
              style={styles.amountBigInput}
              keyboardType="numeric"
              placeholder="0"
              placeholderTextColor={Colors.textMuted}
              value={amount}
              onChangeText={setAmount}
            />

            <Text style={styles.label}>{formType === 'income' ? 'Income Source' : 'Category'}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
              {(formType === 'income' ? INCOME_SOURCES : EXPENSE_CATEGORIES).map((c) => (
                <Pressable
                  key={c}
                  style={[styles.catChip, category === c && styles.catChipActive]}
                  onPress={() => setCategory(c)}
                >
                  <Text style={[styles.catChipText, category === c && styles.catChipTextActive]}>{c}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text style={styles.label}>Description</Text>
            <TextInput
              style={styles.input}
              placeholder={formType === 'income' ? 'e.g. Monthly Salary' : 'e.g. Uber to office'}
              placeholderTextColor={Colors.textMuted}
              value={description}
              onChangeText={setDescription}
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
                <TextInput style={styles.input} value={txnDate} onChangeText={setTxnDate} />
              </View>
              {formType === 'income' ? (
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Frequency</Text>
                  <Pressable
                    style={styles.input}
                    onPress={() =>
                      setFrequency(FREQUENCIES[(FREQUENCIES.indexOf(frequency) + 1) % FREQUENCIES.length])
                    }
                  >
                    <Text style={{ color: Colors.text, fontWeight: '600' }}>{frequency}</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>

            <View style={styles.switchRow}>
              <Text style={styles.label}>Recurring payment / subscription</Text>
              <Switch
                value={isRecurring}
                onValueChange={setIsRecurring}
                trackColor={{ true: Colors.primary, false: Colors.border }}
              />
            </View>

            <Pressable style={styles.saveBtn} onPress={handleSave}>
              <Text style={styles.saveBtnText}>{editingId ? 'Save Changes' : 'Add Transaction'}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Spacing.lg, paddingBottom: 12 },
  title: { fontSize: 22, fontWeight: '800', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  addIncomeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: Colors.successSoft, paddingHorizontal: 12, paddingVertical: 9, borderRadius: Radius.full },
  addExpenseBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: Colors.heroDark, paddingHorizontal: 12, paddingVertical: 9, borderRadius: Radius.full },
  addBtnText: { fontSize: 13, fontWeight: '700' },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: Spacing.lg, marginBottom: 10 },
  filterPill: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radius.full },
  filterPillActive: { backgroundColor: Colors.heroDark, borderColor: Colors.heroDark },
  filterText: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
  filterTextActive: { color: '#FFF' },
  catScroll: { paddingHorizontal: Spacing.lg, gap: 8, alignItems: 'center' },
  catChip: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.full },
  catChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  catChipText: { fontSize: 12, fontWeight: '600', color: Colors.text },
  catChipTextActive: { color: '#FFF' },
  list: { padding: Spacing.lg, gap: 10 },
  emptyCard: { backgroundColor: Colors.surface, padding: 24, borderRadius: Radius.lg, alignItems: 'center', borderWidth: 1, borderColor: Colors.border },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: Colors.text },
  emptySub: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginTop: 6 },
  txnCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.surface, padding: 14, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, gap: 8 },
  txnTitle: { fontSize: 14, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  txnMeta: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  txnAmt: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  actionIcon: { padding: 6 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: Colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: Spacing.lg, gap: 10 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '800', color: Colors.text },
  typeToggle: { flexDirection: 'row', backgroundColor: Colors.surfaceMuted, padding: 4, borderRadius: Radius.full },
  typeBtn: { flex: 1, paddingVertical: 8, borderRadius: Radius.full, alignItems: 'center' },
  typeBtnActive: { backgroundColor: Colors.heroDark },
  typeBtnText: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary },
  typeBtnTextActive: { color: '#FFF' },
  label: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary, marginTop: 4 },
  amountBigInput: { backgroundColor: Colors.bg, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, padding: 14, fontSize: 24, fontWeight: '800', color: Colors.text },
  input: { backgroundColor: Colors.bg, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: Colors.text },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  errorText: { color: Colors.danger, backgroundColor: Colors.dangerSoft, padding: 10, borderRadius: Radius.sm, fontSize: 12 },
  saveBtn: { backgroundColor: Colors.primary, paddingVertical: 16, borderRadius: Radius.md, alignItems: 'center', marginTop: 8, ...Shadow.card },
  saveBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
});