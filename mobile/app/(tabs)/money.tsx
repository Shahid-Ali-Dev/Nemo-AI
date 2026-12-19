// mobile/app/(tabs)/money.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react-native';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { playFeedback } from '../../src/services/feedback';
import { TransactionItem, useFinanceStore } from '../../src/store/financeStore';
import { useAuthStore } from '../../src/store/authStore';
import { useTheme } from '../../src/theme/useTheme';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';
import {
  formatCurrency,
  formatMonthLabel,
  formatRelativeSource,
  formatShortDate,
  getCurrencySymbol,
  getCurrentMonthKey,
  shiftMonthKey,
} from '../../src/utils/format';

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
const FREQUENCIES: { key: string; label: string }[] = [
  { key: 'one_time', label: 'One-time' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'biweekly', label: 'Biweekly' },
  { key: 'weekly', label: 'Weekly' },
];

export default function MoneyScreen() {
  const { colors, isDark } = useTheme();
  const params = useLocalSearchParams<{ openModal?: string; filter?: string }>();
  const router = useRouter();
  const userCurrency = useAuthStore((s) => s.user?.currency);

  const {
    dashboard,
    transactions,
    selectedMonth,
    setSelectedMonth,
    fetchTransactions,
    addTransaction,
    updateTransaction,
    deleteTransaction,
  } = useFinanceStore();

  const currency = dashboard?.currency || userCurrency || 'INR';
  const symbol = getCurrencySymbol(currency);

  const [typeFilter, setTypeFilter] = useState<'all' | 'expense' | 'income' | 'recurring'>('all');
  const [periodFilter, setPeriodFilter] = useState<'month' | 'all'>('month');
  const [catFilter, setCatFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState('');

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
  const [saving, setSaving] = useState(false);

  // Delete Confirmation State
  const [confirmDelete, setConfirmDelete] = useState<TransactionItem | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const openCreateModal = useCallback((defaultType: 'expense' | 'income') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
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
  }, []);

  // Support deep link params from Dashboard Quick Actions
  useEffect(() => {
    if (params.openModal === 'expense' || params.openModal === 'income') {
      openCreateModal(params.openModal);
      router.setParams({ openModal: undefined } as any);
    }
    if (
      params.filter === 'expense' ||
      params.filter === 'income' ||
      params.filter === 'recurring'
    ) {
      setTypeFilter(params.filter);
      router.setParams({ filter: undefined } as any);
    }
  }, [params.openModal, params.filter, openCreateModal, router]);

  const loadList = useCallback(() => {
    fetchTransactions({
      type: typeFilter === 'recurring' ? 'all' : typeFilter,
      category: catFilter,
      month: periodFilter === 'month' ? selectedMonth : 'all',
    });
  }, [fetchTransactions, typeFilter, catFilter, periodFilter, selectedMonth]);

  useFocusEffect(
    useCallback(() => {
      loadList();
    }, [loadList])
  );

  const filteredTxns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((t) => {
      if (typeFilter === 'recurring' && !t.is_recurring && t.category !== 'Subscriptions') {
        return false;
      }
      if (!q) return true;
      return (
        (t.description || '').toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        String(t.amount).includes(q)
      );
    });
  }, [transactions, typeFilter, searchQuery]);

  // Group filtered transactions by date for crisp banking-style timeline
  const groupedByDate = useMemo(() => {
    const map = new Map<string, { dateKey: string; label: string; net: number; items: TransactionItem[] }>();
    filteredTxns.forEach((t) => {
      const dk = t.txn_date.slice(0, 10);
      if (!map.has(dk)) {
        map.set(dk, { dateKey: dk, label: formatShortDate(dk), net: 0, items: [] });
      }
      const group = map.get(dk)!;
      group.items.push(t);
      group.net += t.type === 'income' ? t.amount : -t.amount;
    });
    return Array.from(map.values()).sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1));
  }, [filteredTxns]);

  const summary = useMemo(() => {
    let income = 0;
    let expense = 0;
    filteredTxns.forEach((t) => {
      if (t.type === 'income') income += t.amount;
      else expense += t.amount;
    });
    return { income, expense, net: income - expense };
  }, [filteredTxns]);

  const openEditModal = (t: TransactionItem) => {
    Haptics.selectionAsync().catch(() => {});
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
    if (!/^\d{4}-\d{2}-\d{2}$/.test(txnDate.trim())) {
      setFormError('Use YYYY-MM-DD format for date.');
      return;
    }
    const payload = {
      type: formType,
      amount: parsedAmt,
      category,
      description: description.trim() || category,
      txn_date: txnDate.trim(),
      frequency,
      is_recurring: isRecurring || frequency !== 'one_time',
    };

    try {
      setSaving(true);
      setModalOpen(false);
      if (editingId) {
        await updateTransaction(editingId, payload);
        showToast('Transaction updated.');
      } else {
        await addTransaction(payload);
        showToast(`${formType === 'income' ? 'Income' : 'Expense'} added.`);
      }
      playFeedback('success');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      loadList();
    } catch (err: any) {
      setFormError(err.message || 'Could not save transaction.');
      setModalOpen(true);
    } finally {
      setSaving(false);
    }
  };

  const executeDelete = async () => {
    if (!confirmDelete) return;
    const id = confirmDelete.id;
    setConfirmDelete(null);
    playFeedback('delete');
    try {
      await deleteTransaction(id);
      showToast('Transaction deleted.');
    } catch (err: any) {
      showToast(err.message || 'Could not delete transaction.');
    }
  };

  const exportCsv = () => {
    if (filteredTxns.length === 0) {
      showToast('No transactions to export.');
      return;
    }
    const header = 'Date,Type,Category,Description,Amount,Source,Recurring\n';
    const rows = filteredTxns
      .map((t) =>
        [
          t.txn_date,
          t.type,
          `"${(t.category || '').replace(/"/g, '""')}"`,
          `"${(t.description || '').replace(/"/g, '""')}"`,
          t.amount,
          t.source,
          t.is_recurring ? 'Yes' : 'No',
        ].join(',')
      )
      .join('\n');
    const csv = header + rows;
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nemo_transactions_${periodFilter === 'month' ? selectedMonth : 'all'}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Exported ${filteredTxns.length} transactions as CSV.`);
    } else {
      showToast(`Ready: ${filteredTxns.length} rows formatted (use Web to download CSV).`);
    }
  };

  const askNemoAboutTxn = () => {
    const label = description.trim() || category;
    const amtText = `${symbol}${amount || 0}`;
    setModalOpen(false);
    router.push({
      pathname: '/(tabs)/nemo',
      params: {
        prompt: `Analyze my ${formType} of ${amtText} for "${label}" (${category}). Does it fit my monthly budget?`,
      },
    } as any);
  };

  const currentMonth = getCurrentMonthKey();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[]}
      >
        {/* Clean, never-overflowing Header */}
        <View style={styles.header}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.title, { color: colors.heroDark }]} numberOfLines={1}>Money & Activity</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {filteredTxns.length} record{filteredTxns.length === 1 ? '' : 's'} ·{' '}
              {periodFilter === 'month' ? formatMonthLabel(selectedMonth, 'short') : 'All Time'}
            </Text>
          </View>
          <Pressable
            style={[styles.csvBtn, { backgroundColor: colors.primarySoft, borderColor: colors.bannerTealBorder }]}
            onPress={exportCsv}
            accessibilityLabel="Export CSV"
          >
            <Download size={15} color={colors.primaryDark} />
            <Text style={[styles.csvBtnText, { color: colors.primaryDark }]}>CSV</Text>
          </Pressable>
        </View>

        {toast ? (
          <View style={[styles.toast, { backgroundColor: isDark ? colors.primary : colors.heroDark }]}>
            <Text style={[styles.toastText, { color: isDark ? '#0B162C' : '#FFF' }]}>{toast}</Text>
          </View>
        ) : null}

        {/* Summary Card */}
        <View style={[styles.summaryCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.summaryBox}>
            <View style={styles.summaryLabelRow}>
              <View style={[styles.dot, { backgroundColor: colors.success }]} />
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Income</Text>
            </View>
            <Text style={[styles.summaryVal, { color: colors.success }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatCurrency(summary.income, currency, { compact: summary.income >= 100000 })}
            </Text>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />
          <View style={styles.summaryBox}>
            <View style={styles.summaryLabelRow}>
              <View style={[styles.dot, { backgroundColor: colors.accent }]} />
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Expenses</Text>
            </View>
            <Text style={[styles.summaryVal, { color: colors.heroDark }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatCurrency(summary.expense, currency, { compact: summary.expense >= 100000 })}
            </Text>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />
          <View style={styles.summaryBox}>
            <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Net Flow</Text>
            <Text
              style={[
                styles.summaryVal,
                { color: summary.net >= 0 ? colors.primary : colors.danger },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrency(summary.net, currency, { showSign: true, compact: Math.abs(summary.net) >= 100000 })}
            </Text>
          </View>
        </View>

        {/* Full-Width 50/50 Primary Action Bar */}
        <View style={styles.actionRow}>
          <Pressable
            style={({ pressed }) => [
              styles.addIncomeBtn,
              { backgroundColor: colors.successSoft, borderColor: isDark ? 'rgba(16,185,129,0.35)' : '#A7F3D0' },
              pressed && { opacity: 0.88, transform: [{ scale: 0.985 }] },
            ]}
            onPress={() => openCreateModal('income')}
          >
            <View style={[styles.actionIconCircleLight, { backgroundColor: isDark ? 'rgba(16,185,129,0.22)' : '#FFFFFF' }]}>
              <ArrowDownLeft size={16} color={colors.success} />
            </View>
            <Text style={[styles.addIncomeText, { color: colors.success }]}>Add Income</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.addExpenseBtn,
              { backgroundColor: colors.primary },
              pressed && { opacity: 0.9, transform: [{ scale: 0.985 }] },
            ]}
            onPress={() => openCreateModal('expense')}
          >
            <View style={[styles.actionIconCircleDark, { backgroundColor: isDark ? 'rgba(8,18,36,0.16)' : 'rgba(255,255,255,0.22)' }]}>
              <ArrowUpRight size={16} color={colors.onPrimary} />
            </View>
            <Text style={[styles.addExpenseText, { color: colors.onPrimary }]}>Add Expense</Text>
          </Pressable>
        </View>

        {/* Search Input */}
        <View style={[styles.searchBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Search size={16} color={colors.textMuted} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholder="Search merchant, category, or amount..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 ? (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <X size={16} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {/* Scrollable Period & Type Filter Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.controlsStrip}
        >
          {periodFilter === 'month' ? (
            <View style={[styles.monthPill, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Pressable
                style={[styles.monthBtn, { backgroundColor: colors.surfaceMuted }]}
                onPress={() => setSelectedMonth(shiftMonthKey(selectedMonth, -1))}
              >
                <ChevronLeft size={14} color={colors.heroDark} />
              </Pressable>
              <Text style={[styles.monthText, { color: colors.heroDark }]}>{formatMonthLabel(selectedMonth, 'short')}</Text>
              <Pressable
                style={[styles.monthBtn, { backgroundColor: colors.surfaceMuted }, selectedMonth === currentMonth && { opacity: 0.35 }]}
                disabled={selectedMonth === currentMonth}
                onPress={() => setSelectedMonth(shiftMonthKey(selectedMonth, 1))}
              >
                <ChevronRight size={14} color={colors.heroDark} />
              </Pressable>
            </View>
          ) : null}

          <Pressable
            style={[
              styles.filterPill,
              { backgroundColor: periodFilter === 'all' ? colors.primary : colors.surface, borderColor: periodFilter === 'all' ? colors.primary : colors.border },
            ]}
            onPress={() => setPeriodFilter(periodFilter === 'month' ? 'all' : 'month')}
          >
            <Text style={[styles.filterText, { color: periodFilter === 'all' ? colors.onPrimary : colors.textSecondary }]}>
              {periodFilter === 'month' ? 'All Time' : 'This Month'}
            </Text>
          </Pressable>

          <View style={[styles.stripSep, { backgroundColor: colors.border }]} />

          {(['all', 'expense', 'income', 'recurring'] as const).map((t) => {
            const active = typeFilter === t;
            return (
              <Pressable
                key={t}
                style={[
                  styles.filterPill,
                  { backgroundColor: active ? colors.primary : colors.surface, borderColor: active ? colors.primary : colors.border },
                ]}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setTypeFilter(t);
                }}
              >
                <Text style={[styles.filterText, { color: active ? colors.onPrimary : colors.textSecondary }]}>
                  {t === 'all'
                    ? 'All Types'
                    : t === 'expense'
                    ? 'Expenses'
                    : t === 'income'
                    ? 'Income'
                    : 'Recurring'}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Category Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.catScroll}
        >
          {['All', ...EXPENSE_CATEGORIES].map((c) => {
            const active = catFilter === c;
            return (
              <Pressable
                key={c}
                style={[
                  styles.catChip,
                  { backgroundColor: active ? colors.primary : colors.surface, borderColor: active ? colors.primary : colors.border },
                ]}
                onPress={() => setCatFilter(c)}
              >
                <Text style={[styles.catChipText, { color: active ? (isDark ? '#0B162C' : '#FFF') : colors.text }]}>
                  {c}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Grouped Transaction Timeline */}
        {groupedByDate.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.emptyTitle, { color: colors.heroDark }]}>No transactions match</Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              Adjust your search/filters or tap Add Income / Add Expense above.
            </Text>
          </View>
        ) : (
          groupedByDate.map((group) => (
            <View key={group.dateKey} style={styles.dateGroup}>
              <View style={styles.dateHeader}>
                <Text style={[styles.dateTitle, { color: colors.textSecondary }]}>{group.label}</Text>
                <Text
                  style={[
                    styles.dateNet,
                    { color: group.net >= 0 ? colors.success : colors.textSecondary },
                  ]}
                >
                  {formatCurrency(group.net, currency, { showSign: true })}
                </Text>
              </View>

              <View style={[styles.groupCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                {group.items.map((t, idx) => (
                  <Pressable
                    key={t.id}
                    style={[styles.txnRow, { borderTopColor: colors.surfaceMuted }, idx === 0 && { borderTopWidth: 0 }]}
                    onPress={() => openEditModal(t)}
                  >
                    <CategoryIcon category={t.category} size={40} iconSize={18} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <Text style={[styles.txnTitle, { color: colors.heroDark }]} numberOfLines={1}>
                          {t.description || t.category}
                        </Text>
                        {t.is_recurring ? <Repeat size={12} color={colors.primary} /> : null}
                      </View>
                      <View style={styles.metaRow}>
                        <Text style={[styles.txnMeta, { color: colors.textMuted }]} numberOfLines={1}>{t.category}</Text>
                        <View style={[styles.sourcePill, { backgroundColor: colors.surfaceMuted }]}>
                          <Text style={[styles.sourceText, { color: colors.textSecondary }]}>{formatRelativeSource(t.source)}</Text>
                        </View>
                      </View>
                    </View>

                    <View style={{ alignItems: 'flex-end', gap: 5, flexShrink: 0 }}>
                      <Text
                        style={[
                          styles.txnAmt,
                          { color: t.type === 'income' ? colors.success : colors.heroDark },
                        ]}
                      >
                        {formatCurrency(t.type === 'income' ? t.amount : -t.amount, currency, {
                          showSign: true,
                        })}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <Pressable onPress={() => openEditModal(t)} hitSlop={8}>
                          <Edit3 size={13} color={colors.textMuted} />
                        </Pressable>
                        <Pressable onPress={() => setConfirmDelete(t)} hitSlop={8}>
                          <Trash2 size={13} color={colors.danger} />
                        </Pressable>
                      </View>
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Add / Edit Transaction Modal */}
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
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingId ? 'Edit' : 'Add'} {formType === 'income' ? 'Income' : 'Expense'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={10}>
                <X size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 10, paddingBottom: 14 }}
            >
              {/* Type Toggle */}
              <View style={[styles.typeToggle, { backgroundColor: colors.surfaceMuted }]}>
                {(['expense', 'income'] as const).map((t) => (
                  <Pressable
                    key={t}
                    style={[styles.typeBtn, formType === t && { backgroundColor: colors.primary }]}
                    onPress={() => {
                      setFormType(t);
                      setCategory(t === 'income' ? 'Salary' : 'Food & Dining');
                    }}
                  >
                    <Text style={[styles.typeBtnText, { color: formType === t ? colors.onPrimary : colors.textSecondary }]}>
                      {t === 'expense' ? 'Expense' : 'Income'}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

              <Text style={styles.label}>Amount ({symbol})</Text>
              <TextInput
                style={styles.amountBigInput}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={Colors.textMuted}
                value={amount}
                onChangeText={setAmount}
              />

              <Text style={styles.label}>{formType === 'income' ? 'Income Source' : 'Category'}</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
              >
                {(formType === 'income' ? INCOME_SOURCES : EXPENSE_CATEGORIES).map((c) => (
                  <Pressable
                    key={c}
                    style={[styles.catChip, category === c && styles.catChipActive]}
                    onPress={() => setCategory(c)}
                  >
                    <Text style={[styles.catChipText, category === c && styles.catChipTextActive]}>
                      {c}
                    </Text>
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

              <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                value={txnDate}
                onChangeText={setTxnDate}
                placeholder="2026-12-19"
                placeholderTextColor={Colors.textMuted}
              />

              <Text style={styles.label}>Frequency</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {FREQUENCIES.map((f) => (
                  <Pressable
                    key={f.key}
                    style={[styles.catChip, frequency === f.key && styles.catChipActive]}
                    onPress={() => {
                      setFrequency(f.key);
                      setIsRecurring(f.key !== 'one_time');
                    }}
                  >
                    <Text style={[styles.catChipText, frequency === f.key && styles.catChipTextActive]}>
                      {f.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.switchRow}>
                <Text style={styles.label}>Recurring payment / subscription</Text>
                <Switch
                  value={isRecurring}
                  onValueChange={setIsRecurring}
                  trackColor={{ true: Colors.primary, false: Colors.border }}
                />
              </View>

              <Pressable style={styles.saveBtn} onPress={handleSave} disabled={saving}>
                <Text style={styles.saveBtnText}>
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Transaction'}
                </Text>
              </Pressable>

              {editingId ? (
                <Pressable style={styles.askAboutBtn} onPress={askNemoAboutTxn}>
                  <Sparkles size={14} color={Colors.primary} />
                  <Text style={styles.askAboutText}>Ask Nemo about this transaction</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        visible={confirmDelete !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmDelete(null)}
      >
        <View style={styles.dialogBackdrop}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Delete transaction?</Text>
            <Text style={styles.dialogBody}>
              Remove "{confirmDelete?.description || confirmDelete?.category}" (
              {confirmDelete ? formatCurrency(confirmDelete.amount, currency) : ''}) from your history?
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable style={styles.cancelBtn} onPress={() => setConfirmDelete(null)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.dangerBtn} onPress={executeDelete}>
                <Text style={styles.saveBtnText}>Delete</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingHorizontal: 16, paddingTop: Spacing.md, paddingBottom: 120, gap: 12 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: { fontSize: 23, fontWeight: '800', color: Colors.heroDark, letterSpacing: -0.4 },
  subtitle: { fontSize: 12, color: Colors.textSecondary, marginTop: 1, fontWeight: '600' },
  csvBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: '#C1ECEA',
    flexShrink: 0,
  },
  csvBtnText: { fontSize: 12, fontWeight: '800', color: Colors.primaryDark },

  toast: {
    backgroundColor: Colors.heroDark,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radius.full,
    alignSelf: 'center',
  },
  toastText: { color: '#FFF', fontSize: 12.5, fontWeight: '700' },

  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadow.card,
  },
  summaryBox: { flex: 1, alignItems: 'center', gap: 3, minWidth: 0 },
  summaryLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  summaryLabel: { fontSize: 11, fontWeight: '700', color: Colors.textMuted },
  summaryVal: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  summaryDivider: { width: 1, height: 30, backgroundColor: Colors.border },

  actionRow: { flexDirection: 'row', gap: 10 },
  addIncomeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.successSoft,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingVertical: 12,
    borderRadius: 16,
  },
  addExpenseBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.heroDark,
    paddingVertical: 12,
    borderRadius: 16,
    ...Shadow.card,
  },
  actionIconCircleLight: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconCircleDark: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addIncomeText: { fontSize: 13.5, fontWeight: '800', color: Colors.success },
  addExpenseText: { fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: Platform.OS === 'ios' ? 11 : 7,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: Colors.text, minWidth: 0 },

  controlsStrip: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 2 },
  stripSep: { width: 1, height: 20, backgroundColor: Colors.border, marginHorizontal: 2 },
  monthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.full,
    paddingVertical: 4,
    paddingHorizontal: 5,
  },
  monthBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthText: { fontSize: 12, fontWeight: '800', color: Colors.heroDark, minWidth: 62, textAlign: 'center' },

  filterPill: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  filterPillActive: { backgroundColor: Colors.heroDark, borderColor: Colors.heroDark },
  filterText: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
  filterTextActive: { color: '#FFF' },

  catScroll: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 1 },
  catChip: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: Radius.full,
  },
  catChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  catChipText: { fontSize: 11.5, fontWeight: '700', color: Colors.text },
  catChipTextActive: { color: '#FFF' },

  dateGroup: { gap: 7, marginTop: 2 },
  dateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  dateTitle: { fontSize: 12, fontWeight: '800', color: Colors.textSecondary, letterSpacing: 0.3, textTransform: 'uppercase' },
  dateNet: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  groupCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    ...Shadow.card,
  },
  txnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 12,
    gap: 11,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceMuted,
  },
  txnTitle: { fontSize: 14, fontWeight: '700', color: Colors.heroDark, flexShrink: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  txnMeta: { fontSize: 11.5, color: Colors.textMuted, fontWeight: '500', flexShrink: 1 },
  sourcePill: {
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  sourceText: { fontSize: 9.5, fontWeight: '700', color: Colors.textSecondary },
  txnAmt: { fontSize: 14.5, fontWeight: '800', fontVariant: ['tabular-nums'] },

  emptyCard: {
    backgroundColor: Colors.surface,
    padding: 28,
    borderRadius: 22,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    marginTop: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: Colors.heroDark },
  emptySub: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginTop: 6, lineHeight: 19 },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.48)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: Spacing.lg,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 19, fontWeight: '800', color: Colors.heroDark },
  typeToggle: { flexDirection: 'row', backgroundColor: Colors.surfaceMuted, padding: 4, borderRadius: Radius.full },
  typeBtn: { flex: 1, paddingVertical: 9, borderRadius: Radius.full, alignItems: 'center' },
  typeBtnActive: { backgroundColor: Colors.primary },
  typeBtnText: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary },
  typeBtnTextActive: { color: '#FFF' },
  label: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary, marginTop: 4 },
  amountBigInput: {
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    padding: 14,
    fontSize: 26,
    fontWeight: '800',
    color: Colors.heroDark,
  },
  input: {
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: Colors.text,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  errorText: {
    color: Colors.danger,
    backgroundColor: Colors.dangerSoft,
    padding: 10,
    borderRadius: Radius.sm,
    fontSize: 12,
    fontWeight: '600',
  },
  saveBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    borderRadius: Radius.full,
    alignItems: 'center',
    marginTop: 10,
    ...Shadow.card,
  },
  saveBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  askAboutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.primarySoft,
    paddingVertical: 12,
    borderRadius: Radius.full,
    marginTop: 6,
  },
  askAboutText: { fontSize: 13, fontWeight: '800', color: Colors.primaryDark },

  dialogBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.52)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  dialog: { backgroundColor: Colors.surface, borderRadius: 24, padding: 20, gap: 14 },
  dialogTitle: { fontSize: 18, fontWeight: '800', color: Colors.heroDark },
  dialogBody: { fontSize: 13.5, lineHeight: 20, color: Colors.textSecondary },
  cancelBtn: {
    flex: 1,
    backgroundColor: Colors.surfaceMuted,
    paddingVertical: 13,
    borderRadius: Radius.full,
    alignItems: 'center',
  },
  cancelBtnText: { color: Colors.text, fontWeight: '700' },
  dangerBtn: {
    flex: 1,
    backgroundColor: Colors.danger,
    paddingVertical: 13,
    borderRadius: Radius.full,
    alignItems: 'center',
  },
});
