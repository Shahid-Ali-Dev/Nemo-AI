// mobile/app/(tabs)/money.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  MessageCircle,
  MessageSquareText,
  Plus,
  Repeat,
  Search,
  Trash2,
  X,
} from 'lucide-react-native';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { MerchantIcon } from '../../src/components/MerchantIcon';
import { API_BASE_URL, apiRequest, getStoredToken } from '../../src/services/api';
import { playFeedback, playHaptic } from '../../src/services/feedback';
import {
  getSavedExportDirectoryLabel,
  pickExportDirectory,
  saveExportedFile,
} from '../../src/services/fileExport';
import { TransactionItem, useFinanceStore } from '../../src/store/financeStore';
import { useAuthStore } from '../../src/store/authStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing, ThemeColors } from '../../src/theme/tokens';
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
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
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
  const [toastTone, setToastTone] = useState<'default' | 'success' | 'delete' | 'error'>('default');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastAnim = useRef(new Animated.Value(0)).current;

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
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Quick SMS / UPI Paste Parser State
  const [smsOpen, setSmsOpen] = useState(false);
  const [smsText, setSmsText] = useState('');
  const [smsLoading, setSmsLoading] = useState(false);
  const [smsError, setSmsError] = useState('');
  const [smsCurrencyMismatch, setSmsCurrencyMismatch] = useState<{
    from: string;
    originalAmount: number;
    rate: number | null;
    source: string;
    loading: boolean;
  } | null>(null);

  // Multi-format Export Sheet State
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<string | null>(null);
  const [savedExportFolder, setSavedExportFolder] = useState<string | null>(null);

  useEffect(() => {
    if (exportOpen && Platform.OS === 'android') {
      getSavedExportDirectoryLabel().then(setSavedExportFolder).catch(() => {});
    }
  }, [exportOpen]);

  const handleChangeExportFolder = async () => {
    playHaptic('selection');
    try {
      const label = await pickExportDirectory();
      if (label) {
        setSavedExportFolder(label);
        playFeedback('success');
      }
    } catch {
      playFeedback('warning');
    }
  };

  const handleParseSms = async () => {
    if (smsText.trim().length < 5) {
      setSmsError('Paste a bank, card, or UPI transaction alert message.');
      return;
    }
    setSmsError('');
    setSmsLoading(true);
    try {
      const res = await apiRequest<{
        parsed: {
          type: 'income' | 'expense';
          amount: number;
          currency?: string | null;
          category: string;
          description: string;
          txn_date: string;
          is_recurring: boolean;
        };
      }>('/api/finance/parse-sms', {
        method: 'POST',
        body: JSON.stringify({ text: smsText.trim() }),
      });
      const p = res.parsed;
      const detectedCurr = (p.currency || '').trim().toUpperCase();
      const targetCurr = (currency || 'INR').trim().toUpperCase();
      setSmsOpen(false);
      setSmsText('');
      setEditingId(null);
      setFormType(p.type);
      setAmount(String(p.amount));
      setCategory(p.category);
      setDescription(p.description);
      setTxnDate(p.txn_date);
      setFrequency(p.is_recurring ? 'monthly' : 'one_time');
      setIsRecurring(p.is_recurring);
      setFormError('');
      if (detectedCurr && detectedCurr.length === 3 && detectedCurr !== targetCurr) {
        setSmsCurrencyMismatch({
          from: detectedCurr,
          originalAmount: p.amount,
          rate: null,
          source: '',
          loading: true,
        });
        apiRequest<{ rates: Record<string, number>; source?: string }>(
          `/api/finance/fx-rates?base=${encodeURIComponent(detectedCurr)}&to=${encodeURIComponent(targetCurr)}`
        )
          .then((fx) => {
            const r = fx?.rates?.[targetCurr];
            setSmsCurrencyMismatch((prev) =>
              prev && prev.from === detectedCurr
                ? {
                    ...prev,
                    rate: typeof r === 'number' && r > 0 ? r : null,
                    source: fx?.source === 'frankfurter' ? 'live' : 'est.',
                    loading: false,
                  }
                : prev
            );
          })
          .catch(() => {
            setSmsCurrencyMismatch((prev) => (prev ? { ...prev, loading: false } : prev));
          });
      } else {
        setSmsCurrencyMismatch(null);
      }
      setModalOpen(true);
      playFeedback('success');
    } catch (err: any) {
      playFeedback('warning');
      setSmsError(err.message || 'Could not parse SMS text.');
    } finally {
      setSmsLoading(false);
    }
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback(
    (msg: string, tone: 'default' | 'success' | 'delete' | 'error' = 'default') => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToastTone(tone);
      setToast(msg);
      toastAnim.stopAnimation();
      toastAnim.setValue(0);
      Animated.spring(toastAnim, {
        toValue: 1,
        useNativeDriver: true,
        speed: 22,
        bounciness: 5,
      }).start();
      toastTimerRef.current = setTimeout(() => {
        Animated.timing(toastAnim, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) setToast('');
        });
      }, 2600);
    },
    [toastAnim]
  );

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
    setSmsCurrencyMismatch(null);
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
      setSmsCurrencyMismatch(null);
      setModalOpen(false);
      if (editingId) {
        await updateTransaction(editingId, payload);
        showToast('Transaction updated.', 'success');
      } else {
        await addTransaction(payload);
        showToast(`${formType === 'income' ? 'Income' : 'Expense'} added.`, 'success');
      }
      playFeedback('success');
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
    setConfirmDeleteOpen(false);
    playFeedback('delete');
    try {
      await deleteTransaction(id);
      showToast('Transaction deleted.', 'delete');
    } catch (err: any) {
      showToast(err.message || 'Could not delete transaction.', 'error');
    }
  };

  const escapeXml = (val: string) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const runExport = async (fmt: 'csv' | 'xls' | 'json' | 'pdf') => {
    if (filteredTxns.length === 0) {
      playFeedback('warning');
      setExportOpen(false);
      showToast('No transactions to export.');
      return;
    }

    playHaptic('light');
    const periodTag = periodFilter === 'month' ? selectedMonth : 'all';
    const baseName = `nemo_transactions_${periodTag}`;
    const fileName = `${baseName}.${fmt}`;

    if (fmt === 'pdf') {
      setExportingFmt('pdf');
      try {
        const periodLabel =
          periodFilter === 'month' ? formatMonthLabel(selectedMonth, 'long') : 'All Time';
        const bodyPayload = JSON.stringify({
          period_label: periodLabel,
          period_tag: periodTag,
          currency,
          income: summary.income,
          expense: summary.expense,
          net: summary.net,
          transactions: filteredTxns.map((t) => ({
            txn_date: t.txn_date,
            type: t.type,
            category: t.category,
            description: t.description || t.category,
            amount: t.amount,
            is_recurring: Boolean(t.is_recurring),
          })),
        });

        if (Platform.OS === 'web' && typeof document !== 'undefined') {
          const token = await getStoredToken();
          const resp = await fetch(`${API_BASE_URL}/api/finance/export-pdf`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: bodyPayload,
          });
          if (!resp.ok) throw new Error('Could not generate PDF statement.');
          const blob = await resp.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          playFeedback('success');
          setExportOpen(false);
          showToast(`Exported ${filteredTxns.length} records as .pdf`, 'success');
        } else {
          const res = await apiRequest<{ filename: string; base64: string }>(
            '/api/finance/export-pdf?encoding=base64',
            {
              method: 'POST',
              body: bodyPayload,
            }
          );
          const safeName = res.filename || fileName;
          const saved = await saveExportedFile({
            fileName: safeName,
            mimeType: 'application/pdf',
            data: res.base64,
            encoding: 'base64',
          });
          if (saved.status === 'cancelled') {
            return;
          }
          if (Platform.OS === 'android' && saved.location) {
            setSavedExportFolder(saved.location);
          }
          playFeedback('success');
          setExportOpen(false);
          const where = saved.location ? ` to ${saved.location}` : '';
          showToast(`Saved ${safeName}${where}`, 'success');
        }
      } catch (err: any) {
        playFeedback('warning');
        showToast(err?.message || 'Could not export .pdf', 'error');
      } finally {
        setExportingFmt(null);
      }
      return;
    }

    let mimeType = 'text/plain;charset=utf-8;';
    let content = '';

    if (fmt === 'csv') {
      mimeType = 'text/csv;charset=utf-8;';
      const header = 'Date,Type,Category,Description,Amount,Currency,Source,Recurring\n';
      const rows = filteredTxns
        .map((t) =>
          [
            t.txn_date,
            t.type,
            `"${(t.category || '').replace(/"/g, '""')}"`,
            `"${(t.description || '').replace(/"/g, '""')}"`,
            t.amount.toFixed(2),
            currency,
            t.source,
            t.is_recurring ? 'Yes' : 'No',
          ].join(',')
        )
        .join('\n');
      content = header + rows;
    } else if (fmt === 'xls') {
      mimeType = 'application/vnd.ms-excel;charset=utf-8;';
      const rowXml = filteredTxns
        .map(
          (t) =>
            `<Row>` +
            `<Cell><Data ss:Type="String">${escapeXml(t.txn_date)}</Data></Cell>` +
            `<Cell><Data ss:Type="String">${escapeXml(t.type)}</Data></Cell>` +
            `<Cell><Data ss:Type="String">${escapeXml(t.category)}</Data></Cell>` +
            `<Cell><Data ss:Type="String">${escapeXml(t.description || t.category)}</Data></Cell>` +
            `<Cell><Data ss:Type="Number">${t.amount.toFixed(2)}</Data></Cell>` +
            `<Cell><Data ss:Type="String">${escapeXml(t.source)}</Data></Cell>` +
            `<Cell><Data ss:Type="String">${t.is_recurring ? 'Yes' : 'No'}</Data></Cell>` +
            `</Row>`
        )
        .join('');
      content =
        `<?xml version="1.0"?>` +
        `<?mso-application progid="Excel.Sheet"?>` +
        `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
        `<Styles><Style ss:ID="hdr"><Font ss:Bold="1"/><Interior ss:Color="#E6F6F5" ss:Pattern="Solid"/></Style></Styles>` +
        `<Worksheet ss:Name="Nemo Transactions"><Table>` +
        `<Row ss:StyleID="hdr">` +
        `<Cell><Data ss:Type="String">Date</Data></Cell>` +
        `<Cell><Data ss:Type="String">Type</Data></Cell>` +
        `<Cell><Data ss:Type="String">Category</Data></Cell>` +
        `<Cell><Data ss:Type="String">Description</Data></Cell>` +
        `<Cell><Data ss:Type="String">Amount (${escapeXml(currency)})</Data></Cell>` +
        `<Cell><Data ss:Type="String">Source</Data></Cell>` +
        `<Cell><Data ss:Type="String">Recurring</Data></Cell>` +
        `</Row>${rowXml}</Table></Worksheet></Workbook>`;
    } else if (fmt === 'json') {
      mimeType = 'application/json;charset=utf-8;';
      content = JSON.stringify(
        {
          exported_at: new Date().toISOString(),
          period: periodTag,
          currency,
          summary,
          count: filteredTxns.length,
          transactions: filteredTxns,
        },
        null,
        2
      );
    }

    setExportingFmt(fmt);
    try {
      const saved = await saveExportedFile({
        fileName,
        mimeType,
        data: content,
        encoding: 'utf8',
      });
      if (saved.status === 'cancelled') {
        return;
      }
      if (Platform.OS === 'android' && saved.location) {
        setSavedExportFolder(saved.location);
      }
      playFeedback('success');
      setExportOpen(false);
      const where = saved.location ? ` to ${saved.location}` : '';
      showToast(
        Platform.OS === 'web'
          ? `Exported ${filteredTxns.length} records as .${fmt}`
          : `Saved ${fileName}${where}`,
        'success'
      );
    } catch (err: any) {
      playFeedback('warning');
      showToast(err?.message || `Could not export .${fmt}`, 'error');
    } finally {
      setExportingFmt(null);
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
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          stickyHeaderIndices={[]}
        >
          {/* Clean, Unobstructed Header */}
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
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setExportOpen(true);
              }}
              accessibilityLabel="Export transactions"
            >
              <Download size={14} color={colors.primaryDark} />
              <Text style={[styles.csvBtnText, { color: colors.primaryDark }]}>Export</Text>
            </Pressable>
          </View>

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

        {/* Compact Auto-Log from Bank / UPI SMS Strip */}
        <Pressable
          style={({ pressed }) => [
            styles.smsStrip,
            {
              backgroundColor: colors.indigoSoft,
              borderColor: isDark ? 'rgba(129,140,248,0.3)' : '#C7D2FE',
            },
            pressed && { opacity: 0.88 },
          ]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            setSmsError('');
            setSmsOpen(true);
          }}
        >
          <MessageSquareText size={14} color={colors.indigo} />
          <Text style={[styles.smsStripText, { color: colors.indigo }]} numberOfLines={1}>
            Auto-log from Bank / UPI SMS alert
          </Text>
          <ChevronRight size={15} color={colors.indigo} />
        </Pressable>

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
            <Pressable
              onPress={() => {
                playHaptic('selection');
                setSearchQuery('');
              }}
              hitSlop={8}
            >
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
                onPress={() => {
                  playHaptic('selection');
                  setSelectedMonth(shiftMonthKey(selectedMonth, -1));
                }}
              >
                <ChevronLeft size={14} color={colors.heroDark} />
              </Pressable>
              <Text style={[styles.monthText, { color: colors.heroDark }]}>{formatMonthLabel(selectedMonth, 'short')}</Text>
              <Pressable
                style={[styles.monthBtn, { backgroundColor: colors.surfaceMuted }, selectedMonth === currentMonth && { opacity: 0.35 }]}
                disabled={selectedMonth === currentMonth}
                onPress={() => {
                  playHaptic('selection');
                  setSelectedMonth(shiftMonthKey(selectedMonth, 1));
                }}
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
            onPress={() => {
              playHaptic('selection');
              setPeriodFilter(periodFilter === 'month' ? 'all' : 'month');
            }}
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
                onPress={() => {
                  playHaptic('selection');
                  setCatFilter(c);
                }}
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
                    <MerchantIcon description={t.description} category={t.category} size={40} iconSize={18} />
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
                        <Pressable
                          onPress={() => {
                            playHaptic('medium');
                            setConfirmDelete(t);
                            setConfirmDeleteOpen(true);
                          }}
                          hitSlop={8}
                        >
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
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingId ? 'Edit' : 'Add'} {formType === 'income' ? 'Income' : 'Expense'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={10}>
                <X size={22} color={colors.textSecondary} />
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

              {/* 1-Tap Quick-Add Presets (only when adding a new expense) */}
              {!editingId && formType === 'expense' ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 7, paddingVertical: 2 }}
                >
                  {[
                    { label: 'Coffee', cat: 'Food & Dining', desc: 'Coffee' },
                    { label: 'Lunch', cat: 'Food & Dining', desc: 'Lunch' },
                    { label: 'Groceries', cat: 'Groceries', desc: 'Groceries' },
                    { label: 'Cab / Auto', cat: 'Transportation', desc: 'Cab Ride' },
                    { label: 'Bill', cat: 'Utilities & Bills', desc: 'Utility Bill' },
                  ].map((p) => (
                    <Pressable
                      key={p.label}
                      style={[
                        styles.catChip,
                        description === p.desc && category === p.cat && styles.catChipActive,
                      ]}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setCategory(p.cat);
                        setDescription(p.desc);
                      }}
                    >
                      <Text
                        style={[
                          styles.catChipText,
                          description === p.desc && category === p.cat && styles.catChipTextActive,
                        ]}
                      >
                        {p.label}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}

              <Text style={styles.label}>Amount ({symbol})</Text>
              <TextInput
                style={styles.amountBigInput}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                value={amount}
                onChangeText={setAmount}
              />
              {smsCurrencyMismatch ? (
                <View
                  style={{
                    backgroundColor: colors.warningSoft,
                    borderColor: colors.warning,
                    borderWidth: 1,
                    borderRadius: 12,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.heroDark }}>
                    Detected {smsCurrencyMismatch.from} ({getCurrencySymbol(smsCurrencyMismatch.from).trim()}
                    {smsCurrencyMismatch.originalAmount}) — your account uses {currency}.
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable
                      disabled={smsCurrencyMismatch.loading || !smsCurrencyMismatch.rate}
                      onPress={() => {
                        if (!smsCurrencyMismatch.rate) return;
                        const converted = Math.round(smsCurrencyMismatch.originalAmount * smsCurrencyMismatch.rate * 100) / 100;
                        setAmount(String(converted));
                        setSmsCurrencyMismatch(null);
                        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                      }}
                      style={{
                        flex: 1,
                        backgroundColor: colors.primary,
                        borderRadius: Radius.full,
                        paddingVertical: 8,
                        alignItems: 'center',
                        opacity: smsCurrencyMismatch.rate ? 1 : 0.55,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onPrimary }}>
                        {smsCurrencyMismatch.loading
                          ? 'Loading rate...'
                          : smsCurrencyMismatch.rate
                          ? `Convert to ${symbol}${Math.round(smsCurrencyMismatch.originalAmount * smsCurrencyMismatch.rate)} (${smsCurrencyMismatch.source})`
                          : 'Rate unavailable'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setSmsCurrencyMismatch(null)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: Radius.full,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.surface,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '800', color: colors.heroDark }}>
                        Keep as {currency}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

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
                    onPress={() => {
                      playHaptic('selection');
                      setCategory(c);
                    }}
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
                placeholderTextColor={colors.textMuted}
                value={description}
                onChangeText={setDescription}
              />

              <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                value={txnDate}
                onChangeText={setTxnDate}
                placeholder="2026-12-19"
                placeholderTextColor={colors.textMuted}
              />

              <Text style={styles.label}>Frequency</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {FREQUENCIES.map((f) => (
                  <Pressable
                    key={f.key}
                    style={[styles.catChip, frequency === f.key && styles.catChipActive]}
                    onPress={() => {
                      playHaptic('selection');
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
                  onValueChange={(v) => {
                    playHaptic('selection');
                    setIsRecurring(v);
                  }}
                  trackColor={{ true: colors.primary, false: colors.border }}
                />
              </View>

              <Pressable style={styles.saveBtn} onPress={handleSave} disabled={saving}>
                <Text style={styles.saveBtnText}>
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Transaction'}
                </Text>
              </Pressable>

              {editingId ? (
                <Pressable
                  style={styles.askAboutBtn}
                  onPress={() => {
                    playHaptic('light');
                    askNemoAboutTxn();
                  }}
                >
                  <MessageCircle size={14} color={colors.primary} />
                  <Text style={styles.askAboutText}>Ask Nemo about this transaction</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        visible={confirmDeleteOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmDeleteOpen(false)}
      >
        <View style={styles.dialogBackdrop}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Delete transaction?</Text>
            <Text style={styles.dialogBody}>
              Remove "{confirmDelete?.description || confirmDelete?.category || ''}" (
              {confirmDelete ? formatCurrency(confirmDelete.amount, currency) : ''}) from your history?
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable style={styles.cancelBtn} onPress={() => setConfirmDeleteOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.dangerBtn} onPress={executeDelete}>
                <Text style={styles.saveBtnText}>Delete</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Quick SMS / UPI Paste Parser Modal */}
      <Modal
        visible={smsOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSmsOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[styles.smsDialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <MessageSquareText size={16} color={colors.indigo} />
                <Text style={[styles.smsTitle, { color: colors.heroDark }]}>Paste Bank / UPI SMS</Text>
              </View>
              <Pressable onPress={() => setSmsOpen(false)} hitSlop={8}>
                <X size={19} color={colors.textMuted} />
              </Pressable>
            </View>
            <Text style={[styles.smsSub, { color: colors.textSecondary }]}>
              Paste any debit, credit, card, or UPI alert — Nemo will extract the amount, merchant, date, and category for you to review.
            </Text>
            <TextInput
              style={[styles.smsInput, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
              multiline
              placeholder='e.g. "Rs. 450.00 debited from A/C XX1234 at Zomato via UPI on 19-12-26"'
              placeholderTextColor={colors.textMuted}
              value={smsText}
              onChangeText={setSmsText}
              textAlignVertical="top"
            />
            {smsError ? (
              <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '600' }}>{smsError}</Text>
            ) : null}
            <Pressable
              style={[styles.smsBtn, { backgroundColor: colors.primary, opacity: smsLoading ? 0.7 : 1 }]}
              disabled={smsLoading}
              onPress={handleParseSms}
            >
              <Text style={{ color: colors.onPrimary, fontSize: 14, fontWeight: '800' }}>
                {smsLoading ? 'Extracting...' : 'Extract Transaction'}
              </Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Multi-Format Export Sheet */}
      <Modal
        visible={exportOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setExportOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.exportSheet, { backgroundColor: colors.surface, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) + 14 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <View>
                <Text style={[styles.smsTitle, { color: colors.heroDark }]}>Export Transactions</Text>
                <Text style={[styles.smsSub, { color: colors.textMuted }]}>
                  {filteredTxns.length} record{filteredTxns.length === 1 ? '' : 's'} · {periodFilter === 'month' ? formatMonthLabel(selectedMonth, 'long') : 'All Time'}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  playHaptic('selection');
                  setExportOpen(false);
                }}
                hitSlop={8}
              >
                <X size={19} color={colors.textMuted} />
              </Pressable>
            </View>

            {[
              { fmt: 'pdf' as const, label: 'PDF Statement', ext: '.pdf', sub: 'Clean formatted statement ready to share or print', Icon: FileText, tint: colors.indigo, bg: colors.indigoSoft },
              { fmt: 'csv' as const, label: 'CSV Spreadsheet', ext: '.csv', sub: 'Excel, Google Sheets, Numbers', Icon: FileSpreadsheet, tint: colors.success, bg: colors.successSoft },
              { fmt: 'xls' as const, label: 'Excel Workbook', ext: '.xls', sub: 'Styled headers & typed amount cells', Icon: FileSpreadsheet, tint: colors.primary, bg: colors.primarySoft },
              { fmt: 'json' as const, label: 'JSON Backup', ext: '.json', sub: 'Structured data with totals & metadata', Icon: FileCode2, tint: colors.warning, bg: colors.warningSoft },
            ].map(({ fmt, label, ext, sub, Icon, tint, bg }) => (
              <Pressable
                key={fmt}
                style={({ pressed }) => [
                  styles.exportOption,
                  { backgroundColor: colors.bg, borderColor: colors.border },
                  exportingFmt !== null && exportingFmt !== fmt && { opacity: 0.55 },
                  pressed && { opacity: 0.85 },
                ]}
                disabled={exportingFmt !== null}
                onPress={() => runExport(fmt)}
              >
                <View style={[styles.exportIcon, { backgroundColor: bg }]}>
                  <Icon size={18} color={tint} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.exportLabel, { color: colors.heroDark }]}>
                    {label} <Text style={{ color: tint, fontWeight: '800' }}>{ext}</Text>
                  </Text>
                  <Text style={[styles.exportSub, { color: colors.textMuted }]}>{sub}</Text>
                </View>
                {exportingFmt === fmt ? (
                  <ActivityIndicator size="small" color={tint} />
                ) : (
                  <Download size={15} color={colors.textMuted} />
                )}
              </Pressable>
            ))}

            {Platform.OS === 'android' ? (
              <Pressable
                onPress={handleChangeExportFolder}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.bg,
                  marginTop: 2,
                }}
              >
                <FolderOpen size={14} color={colors.primary} />
                <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: colors.textSecondary }} numberOfLines={1}>
                  {savedExportFolder ? `Saving to ${savedExportFolder}` : 'Choose save folder on export'}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primaryDark }}>
                  {savedExportFolder ? 'Change' : 'Pick'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Modal>
      </SafeAreaView>

      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.toastOverlay,
            {
              top: insets.top + 8,
              opacity: toastAnim,
              transform: [
                {
                  translateY: toastAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-12, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View
            style={[
              styles.toast,
              {
                backgroundColor:
                  toastTone === 'error'
                    ? colors.danger
                    : isDark
                    ? '#16263F'
                    : colors.heroDark,
                borderColor:
                  toastTone === 'error'
                    ? 'rgba(255,255,255,0.2)'
                    : isDark
                    ? 'rgba(148,163,184,0.28)'
                    : 'rgba(255,255,255,0.12)',
              },
            ]}
          >
            {toastTone === 'delete' ? (
              <Trash2 size={14} color={isDark ? '#FCA5A5' : '#FDA4AF'} />
            ) : toastTone === 'error' ? (
              <AlertCircle size={14} color="#FFFFFF" />
            ) : (
              <CheckCircle2 size={14} color={isDark ? colors.primary : '#5EEAD4'} />
            )}
            <Text style={[styles.toastText, { color: '#FFFFFF' }]} numberOfLines={2}>
              {toast}
            </Text>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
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
  smsDialog: {
    width: '92%',
    maxWidth: 420,
    alignSelf: 'center',
    marginVertical: 'auto',
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    gap: 10,
    ...Shadow.card,
  },
  smsTitle: { fontSize: 16.5, fontWeight: '800' },
  smsSub: { fontSize: 12, lineHeight: 17 },
  smsInput: {
    minHeight: 92,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    fontSize: 13.5,
  },
  smsBtn: { paddingVertical: 13, borderRadius: Radius.full, alignItems: 'center', marginTop: 2 },
  smsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  smsStripText: { flex: 1, fontSize: 12.5, fontWeight: '700' },
  exportSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    padding: 18,
    paddingBottom: 28,
    gap: 10,
    ...Shadow.card,
  },
  exportOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  exportIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportLabel: { fontSize: 14, fontWeight: '800' },
  exportSub: { fontSize: 11.5, marginTop: 1 },

  toastOverlay: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 50,
    elevation: 12,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    maxWidth: '94%',
    backgroundColor: Colors.heroDark,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: Radius.full,
    borderWidth: 1,
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 10,
  },
  toastText: { color: '#FFF', fontSize: 13, fontWeight: '700', flexShrink: 1 },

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

  modalBackdrop: { flex: 1, backgroundColor: Colors.backdrop, justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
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
  typeBtnTextActive: { color: Colors.onPrimary },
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
  saveBtnText: { color: Colors.onPrimary, fontSize: 15, fontWeight: '800' },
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
    backgroundColor: Colors.backdropStrong,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  dialog: {
    backgroundColor: Colors.surface,
    borderRadius: 24,
    padding: 20,
    gap: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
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
