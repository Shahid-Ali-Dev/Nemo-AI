// mobile/app/(onboarding)/statement.tsx
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CheckSquare,
  FileText,
  Repeat,
  ShieldCheck,
  Square,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { DocumentScanPreview } from '../../src/components/DocumentScanPreview';
import { suppressNextAppLock } from '../../src/components/AppLockGate';
import { API_BASE_URL, apiRequest, appendFileToFormData, getStoredToken } from '../../src/services/api';
import { playFeedback } from '../../src/services/feedback';
import { useAuthStore } from '../../src/store/authStore';
import {
  ExtractedTransaction,
  OnboardingDraft,
  useOnboardingStore,
} from '../../src/store/onboardingStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../../src/theme/tokens';
import { formatCurrency, getCurrencySymbol } from '../../src/utils/format';
import {
  EstimatedProfileDraft,
  FieldConfidence,
  estimateProfileFromTransactions,
} from '../../src/utils/profileEstimator';

const CATEGORIES = [
  'Salary & Income',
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
  'Transfers & Savings',
  'Other',
];

const EXPENSE_BUCKET_LABELS: {
  key: keyof OnboardingDraft['estimated_expenses'];
  label: string;
  iconCat: string;
}[] = [
  { key: 'housing', label: 'Rent / Housing', iconCat: 'Housing' },
  { key: 'groceries', label: 'Groceries & Dining', iconCat: 'Groceries' },
  { key: 'transportation', label: 'Transportation', iconCat: 'Transportation' },
  { key: 'utilities', label: 'Utilities & Bills', iconCat: 'Utilities & Bills' },
  { key: 'shopping', label: 'Shopping', iconCat: 'Shopping' },
  { key: 'entertainment', label: 'Entertainment', iconCat: 'Entertainment' },
  { key: 'subscriptions', label: 'Subscriptions', iconCat: 'Subscriptions' },
  { key: 'healthcare', label: 'Healthcare', iconCat: 'Healthcare' },
  { key: 'other', label: 'Other', iconCat: 'Other' },
];

interface StatementResult {
  bank_name: string;
  statement_period: string;
  currency: string;
  summary: {
    total_income: number;
    total_expenses: number;
    net_cashflow: number;
    transaction_count: number;
    recurring_count: number;
    top_expense_category: string;
  };
  estimated_profile?: EstimatedProfileDraft;
  document?: {
    id: string;
    url: string;
    original_name: string;
    size: number;
    resource_type: string;
    storage: string;
    created_at: string;
  } | null;
  transactions: ExtractedTransaction[];
}

export default function BankStatementScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { user, setPendingOnboarding, setUser } = useAuthStore();
  const { draft, patchDraft, patchExpenses, setStatementTransactions, syncToBackend } =
    useOnboardingStore();

  const [selectedFile, setSelectedFile] = useState<{ name: string; uri: string; size?: number; file?: File } | null>(null);
  const [statusLabel, setStatusLabel] = useState('');
  const [parseStage, setParseStage] = useState(0); // 0=idle, 1..4=active step
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<StatementResult | null>(null);
  const [txns, setTxns] = useState<ExtractedTransaction[]>(draft.statement_transactions || []);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>(() =>
    Object.fromEntries((draft.statement_transactions || []).map((t) => [t.temp_id, true]))
  );
  const [duplicateIds, setDuplicateIds] = useState<Record<string, boolean>>({});

  // AI Profile Auto-Fill Verification Modal State
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [aiProfile, setAiProfile] = useState<EstimatedProfileDraft | null>(null);
  const [verifySavings, setVerifySavings] = useState('');
  const [verifiedChecked, setVerifiedChecked] = useState(false);
  const [profileApplied, setProfileApplied] = useState(false);
  const scrollRef = useRef<any>(null);
  const resultsYRef = useRef(0);

  const scrollToResults = () => {
    setTimeout(() => {
      if (resultsYRef.current > 0) {
        scrollRef.current?.scrollTo({ y: Math.max(resultsYRef.current - 12, 0), animated: true });
      }
    }, 280);
  };

  const applyExtractedList = async (data: StatementResult) => {
    setResult(data);
    setTxns(data.transactions);
    setProfileApplied(false);

    const dupMap: Record<string, boolean> = {};
    const selMap: Record<string, boolean> = {};

    if (user) {
      try {
        const existingRes = await apiRequest<{
          transactions: { txn_date: string; amount: number; description: string }[];
        }>('/api/finance/transactions?month=all');
        const sigSet = new Set(
          existingRes.transactions.map(
            (e) => `${e.txn_date.slice(0, 10)}|${Math.round(e.amount)}|${(e.description || '').toLowerCase().trim()}`
          )
        );
        data.transactions.forEach((t) => {
          const sig = `${t.txn_date.slice(0, 10)}|${Math.round(t.amount)}|${(t.description || '').toLowerCase().trim()}`;
          if (sigSet.has(sig)) {
            dupMap[t.temp_id] = true;
            selMap[t.temp_id] = false;
          } else {
            selMap[t.temp_id] = true;
          }
        });
      } catch {
        data.transactions.forEach((t) => {
          selMap[t.temp_id] = true;
        });
      }
    } else {
      data.transactions.forEach((t) => {
        selMap[t.temp_id] = true;
      });
    }

    setDuplicateIds(dupMap);
    setSelectedIds(selMap);
    const activeList = data.transactions.filter((t) => selMap[t.temp_id] !== false);
    setStatementTransactions(activeList);

    // Prepare AI-estimated onboarding profile immediately for user verification
    const est =
      data.estimated_profile ||
      estimateProfileFromTransactions(data.transactions, data.currency || user?.currency || 'INR');
    setAiProfile(est);
    setVerifySavings(
      String(draft.current_savings > 0 ? draft.current_savings : est.detected_savings_transfer || '')
    );
    setVerifiedChecked(false);
    scrollToResults();
  };

  const openVerifyModal = () => {
    const activeTxns = txns.filter((t) => selectedIds[t.temp_id] !== false);
    const freshEst = estimateProfileFromTransactions(
      activeTxns.length > 0 ? activeTxns : txns,
      result?.currency || user?.currency || 'INR'
    );
    setAiProfile(freshEst);
    setVerifySavings(
      String(draft.current_savings > 0 ? draft.current_savings : freshEst.detected_savings_transfer || '')
    );
    setVerifiedChecked(false);
    setVerifyModalOpen(true);
  };

  const confirmAndApplyAiProfile = () => {
    if (!aiProfile || !verifiedChecked) return;
    playFeedback('success');
    patchDraft({
      monthly_income: aiProfile.monthly_income,
      additional_income: aiProfile.additional_income,
      primary_income_source: aiProfile.primary_income_source,
      monthly_debt_repayment: aiProfile.monthly_debt_repayment,
      current_savings: Number(verifySavings.replace(/[^0-9.]/g, '')) || draft.current_savings || 0,
      financial_goals:
        draft.financial_goals.length > 0 ? draft.financial_goals : aiProfile.suggested_goals,
      financial_challenges:
        draft.financial_challenges.length > 0
          ? draft.financial_challenges
          : aiProfile.suggested_challenges,
    });
    patchExpenses(aiProfile.estimated_expenses);
    setProfileApplied(true);
    setVerifyModalOpen(false);
  };

  const loadSampleStatement = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setError('');
    setResult(null);
    setSelectedFile({
      name: 'demo-bank-statement.pdf',
      uri: '',
      size: 184320,
    });
    setLoading(true);
    setParseStage(1);
    setStatusLabel('Validating statement format...');
    const today = new Date();
    const ym = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const sampleTxns: ExtractedTransaction[] = [
      { temp_id: 'smp_1', txn_date: `${ym}-01`, description: 'Monthly Salary Credit', amount: 65000, type: 'income', category: 'Salary & Income', is_recurring: true },
      { temp_id: 'smp_2', txn_date: `${ym}-02`, description: 'Apartment Rent Transfer', amount: 15000, type: 'expense', category: 'Housing', is_recurring: true },
      { temp_id: 'smp_3', txn_date: `${ym}-04`, description: 'FreshMart Groceries', amount: 4250, type: 'expense', category: 'Groceries', is_recurring: false },
      { temp_id: 'smp_4', txn_date: `${ym}-05`, description: 'Netflix Standard Plan', amount: 649, type: 'expense', category: 'Subscriptions', is_recurring: true },
      { temp_id: 'smp_5', txn_date: `${ym}-06`, description: 'Spotify Premium', amount: 119, type: 'expense', category: 'Subscriptions', is_recurring: true },
      { temp_id: 'smp_6', txn_date: `${ym}-08`, description: 'Metro & Uber Rides', amount: 1850, type: 'expense', category: 'Transportation', is_recurring: false },
      { temp_id: 'smp_7', txn_date: `${ym}-11`, description: 'Swiggy & Cafe Orders', amount: 2480, type: 'expense', category: 'Food & Dining', is_recurring: false },
      { temp_id: 'smp_8', txn_date: `${ym}-14`, description: 'Electricity & Fiber Bill', amount: 3399, type: 'expense', category: 'Utilities & Bills', is_recurring: false },
      { temp_id: 'smp_9', txn_date: `${ym}-15`, description: 'Student Loan EMI', amount: 5000, type: 'expense', category: 'Debt & EMI', is_recurring: true },
    ];
    const sample: StatementResult = {
      bank_name: 'Demo Bank Statement',
      statement_period: `${ym} (Sample Preview)`,
      currency: user?.currency || 'INR',
      summary: {
        total_income: 65000,
        total_expenses: 32747,
        net_cashflow: 32253,
        transaction_count: sampleTxns.length,
        recurring_count: 5,
        top_expense_category: 'Housing',
      },
      transactions: sampleTxns,
    };
    setTimeout(() => {
      setParseStage(2);
      setStatusLabel('Extracting dates, merchants & amounts...');
    }, 650);
    setTimeout(() => {
      setParseStage(3);
      setStatusLabel('Categorizing spend & recurring bills...');
    }, 1350);
    setTimeout(() => {
      setParseStage(4);
      setStatusLabel('Building your financial summary...');
    }, 2050);
    setTimeout(async () => {
      await applyExtractedList(sample);
      setLoading(false);
      setStatusLabel('');
      setParseStage(0);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }, 2650);
  };

  const pickPdf = async () => {
    setError('');
    suppressNextAppLock(90_000);
    const picked = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    setSelectedFile({
      name: asset.name,
      uri: asset.uri,
      size: asset.size,
      file: (asset as any).file,
    });
    setResult(null);
    setProfileApplied(false);
    setParseStage(0);
  };

  const analyzePdf = async () => {
    if (!selectedFile) return;
    setError('');
    setLoading(true);
    setParseStage(1);
    setStatusLabel('Validating statement PDF...');

    const t1 = setTimeout(() => {
      setParseStage(2);
      setStatusLabel('Extracting dates, merchants & amounts...');
    }, 1100);
    const t2 = setTimeout(() => {
      setParseStage(3);
      setStatusLabel('Categorizing spend & detecting bills...');
    }, 2800);
    const t3 = setTimeout(() => {
      setParseStage(4);
      setStatusLabel('Building your financial summary...');
    }, 4800);

    try {
      const form = new FormData();
      await appendFileToFormData(form, 'file', {
        uri: selectedFile.uri,
        name: selectedFile.name,
        type: 'application/pdf',
        file: selectedFile.file,
      });

      const token = await getStoredToken();
      const res = await fetch(`${API_BASE_URL}/api/statements/parse`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not process this PDF statement.');

      setParseStage(4);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await applyExtractedList(data);
    } catch (err: any) {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError(err.message || 'Could not process this document.');
    } finally {
      setLoading(false);
      setStatusLabel('');
      setParseStage(0);
    }
  };

  const connectSandboxBank = async () => {
    setError('');
    setResult(null);
    setSelectedFile({
      name: 'plaid-sandbox-sync.pdf',
      uri: '',
      size: 98400,
    });
    setLoading(true);
    setParseStage(2);
    setStatusLabel('Connecting to First Platypus Bank via Plaid Sandbox...');
    try {
      const res = await fetch(`${API_BASE_URL}/api/bank/plaid-sandbox-sync`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Bank connection failed.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await applyExtractedList(data);
    } catch (err: any) {
      setError(err.message || 'Could not sync bank account.');
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  const cycleCategory = (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    setTxns((prev) =>
      prev.map((t) => {
        if (t.temp_id !== id) return t;
        const nextIdx = (CATEGORIES.indexOf(t.category) + 1) % CATEGORIES.length;
        return { ...t, category: CATEGORIES[nextIdx] };
      })
    );
  };

  const updateAmount = (id: string, val: string) => {
    const num = Number(val.replace(/[^0-9.]/g, '')) || 0;
    setTxns((prev) => prev.map((t) => (t.temp_id === id ? { ...t, amount: num } : t)));
  };

  const removeTxn = (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setTxns((prev) => prev.filter((t) => t.temp_id !== id));
  };

  const toggleSelect = (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    setSelectedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const finishOnboarding = async (skipStatement = false) => {
    setSaving(true);
    setError('');
    const finalTxns = skipStatement ? [] : txns.filter((t) => selectedIds[t.temp_id] !== false);
    setStatementTransactions(finalTxns);

    try {
      if (user) {
        const updatedUser = await syncToBackend(true);
        setUser(updatedUser);
        router.replace('/(tabs)/home');
      } else {
        setPendingOnboarding({ ...draft, statement_transactions: finalTxns });
        router.push('/(auth)/signup');
      }
    } catch (err: any) {
      setError(err.message || 'Could not save your financial profile.');
    } finally {
      setSaving(false);
    }
  };

  const selectedTxns = txns.filter((t) => selectedIds[t.temp_id] !== false);
  const totalIncome = selectedTxns.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const totalExpenses = selectedTxns.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const displayCurrency = result?.currency || user?.currency || 'INR';
  const symbol = getCurrencySymbol(displayCurrency);
  const duplicateCount = Object.values(duplicateIds).filter(Boolean).length;

  const confBadge = (c: FieldConfidence) => {
    const palette =
      c === 'detected'
        ? { bg: colors.successSoft, fg: colors.success, label: 'DETECTED' }
        : c === 'estimated'
        ? { bg: colors.warningSoft, fg: colors.warning, label: 'ESTIMATED' }
        : { bg: colors.surfaceMuted, fg: colors.textMuted, label: 'MANUAL' };
    return (
      <View style={[styles.confPill, { backgroundColor: palette.bg }]}>
        <Text style={[styles.confText, { color: palette.fg }]}>{palette.label}</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <ArrowLeft size={20} color={colors.heroDark} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.heroDark }]}>Bank Statement PDF</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={[styles.heroCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <NemoMascot
            mood={loading ? 'thinking' : error ? 'concerned' : result ? 'happy' : 'idle'}
            size={104}
            showPulse={loading}
            showShadow
            showEffects={Boolean(result)}
            darkSurface={isDark}
            interactive
          />
          <Text style={[styles.heroTitle, { color: colors.heroDark }]}>
            {result ? 'Transactions Extracted!' : 'Auto-Fill With Your Bank PDF'}
          </Text>
          <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
            {result
              ? 'Verify the extracted transactions and let Nemo auto-fill your onboarding profile below.'
              : 'Upload a PDF statement. Nemo extracts transactions, estimates monthly budgets, and lets you verify every number.'}
          </Text>
        </View>

        {/* Picker */}
        <Pressable
          style={[styles.uploadBox, { borderColor: colors.primary, backgroundColor: colors.primarySoft }]}
          onPress={pickPdf}
          disabled={loading}
        >
          <UploadCloud size={28} color={colors.primary} />
          <Text style={[styles.uploadTitle, { color: colors.heroDark }]}>
            {selectedFile ? 'Choose a different PDF' : 'Select PDF Bank Statement'}
          </Text>
          <Text style={[styles.uploadSub, { color: colors.textSecondary }]}>
            PDF up to 10 MB · Unprotected digital statement
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 }}>
            <ShieldCheck size={13} color={colors.success} />
            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.success }}>
              Parsed in memory · Review every line before saving
            </Text>
          </View>
        </Pressable>

        <View style={{ flexDirection: 'row', gap: 9 }}>
          <Pressable
            style={[styles.altBtn, { flex: 1, backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={loadSampleStatement}
            disabled={loading}
          >
            <FileText size={14} color={colors.primary} />
            <Text style={[styles.altBtnText, { color: colors.primaryDark }]}>Sample PDF</Text>
          </Pressable>
          <Pressable
            style={[styles.altBtn, { flex: 1, backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={connectSandboxBank}
            disabled={loading}
          >
            <Text style={[styles.altBtnText, { color: colors.text }]}>Test Bank Sync</Text>
          </Pressable>
        </View>

        {selectedFile ? (
          <View style={{ gap: 10 }}>
            <DocumentScanPreview
              fileName={selectedFile.name}
              fileSize={selectedFile.size}
              pdfUri={Platform.OS === 'web' && selectedFile.uri ? selectedFile.uri : undefined}
              bankLabel={result?.bank_name}
              periodLabel={result?.statement_period}
              previewRows={
                result && txns.length > 0
                  ? txns.slice(0, 5).map((t) => ({
                      date: t.txn_date.slice(5, 10),
                      label: t.description || t.category,
                      amount: `${t.type === 'income' ? '+' : '-'}${formatCurrency(t.amount, result.currency || user?.currency || 'INR')}`,
                      tag: t.type === 'income' ? 'INCOME' : t.category.toUpperCase().slice(0, 10),
                      isIncome: t.type === 'income',
                    }))
                  : undefined
              }
              scanning={loading}
              done={Boolean(result)}
              stage={parseStage}
              statusLabel={statusLabel}
            />

            <View style={[styles.previewCard, { backgroundColor: colors.surface, borderColor: result ? colors.success : colors.border }]}>
              <View style={[styles.previewIconBox, { backgroundColor: result ? colors.successSoft : colors.primarySoft }]}>
                <FileText size={22} color={result ? colors.success : colors.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.fileName, { color: colors.heroDark }]} numberOfLines={1}>
                  {selectedFile.name}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  <Text style={[styles.fileMeta, { color: colors.textMuted }]}>
                    {selectedFile.size ? `${(selectedFile.size / 1024).toFixed(1)} KB` : 'PDF Document'}
                  </Text>
                  <View style={[styles.pdfBadge, { backgroundColor: result ? colors.successSoft : colors.surfaceMuted }]}>
                    <Text style={[styles.pdfBadgeText, { color: result ? colors.success : colors.primary }]}>
                      {result
                        ? result.document?.storage === 'cloudinary'
                          ? 'CLOUD SAVED'
                          : 'ANALYZED'
                        : 'READY'}
                    </Text>
                  </View>
                </View>
              </View>
              {!result ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Pressable
                    style={[styles.analyzeBtn, { backgroundColor: colors.primary }]}
                    onPress={analyzePdf}
                    disabled={loading}
                  >
                    {loading ? (
                      <ActivityIndicator color={colors.onPrimary} size="small" />
                    ) : (
                      <Text style={[styles.analyzeBtnText, { color: colors.onPrimary }]}>Scan with AI</Text>
                    )}
                  </Pressable>
                  {!loading ? (
                    <Pressable
                      hitSlop={8}
                      style={[styles.removeFileBtn, { backgroundColor: colors.surfaceMuted }]}
                      onPress={() => {
                        setSelectedFile(null);
                        setError('');
                      }}
                    >
                      <X size={14} color={colors.textSecondary} />
                    </Pressable>
                  ) : null}
                </View>
              ) : result.document?.url ? (
                <Pressable
                  style={[styles.analyzeBtn, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => {
                    const u = result.document?.url;
                    if (!u) return;
                    if (Platform.OS === 'web' && typeof window !== 'undefined') {
                      window.open(u, '_blank', 'noopener,noreferrer');
                    } else {
                      Linking.openURL(u).catch(() => {});
                    }
                  }}
                >
                  <Text style={[styles.analyzeBtnText, { color: colors.heroDark }]}>View</Text>
                </Pressable>
              ) : (
                <CheckCircle2 size={22} color={colors.success} />
              )}
            </View>
          </View>
        ) : null}

        {loading && parseStage > 0 ? (
          <View style={[styles.stepperCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {[
              'Validating PDF format & security',
              'Extracting dates, merchants & amounts',
              'Categorizing spend & recurring bills',
              'Building financial summary',
            ].map((label, idx) => {
              const stepNum = idx + 1;
              const done = parseStage > stepNum;
              const active = parseStage === stepNum;
              return (
                <View key={label} style={styles.stepperRow}>
                  <View
                    style={[
                      styles.stepperDot,
                      {
                        backgroundColor: done
                          ? colors.success
                          : active
                          ? colors.primarySoft
                          : colors.surfaceMuted,
                        borderColor: done
                          ? colors.success
                          : active
                          ? colors.primary
                          : colors.border,
                      },
                    ]}
                  >
                    {done ? (
                      <Check size={11} color="#FFF" />
                    ) : active ? (
                      <ActivityIndicator size="small" color={colors.primary} style={{ transform: [{ scale: 0.6 }] }} />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.stepperText,
                      {
                        color: done || active ? colors.heroDark : colors.textMuted,
                        fontWeight: active ? '800' : '600',
                      },
                    ]}
                  >
                    {label}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : loading && statusLabel ? (
          <View style={[styles.statusBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <ActivityIndicator color={colors.primary} />
            <Text style={[styles.statusText, { color: colors.textSecondary }]}>{statusLabel}</Text>
          </View>
        ) : null}

        {error ? (
          <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft }]}>
            <AlertCircle size={18} color={colors.danger} />
            <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
          </View>
        ) : null}

        {/* AI Auto-Fill Verification CTA Card */}
        {result && txns.length > 0 ? (
          <View
            onLayout={(e) => {
              resultsYRef.current = e.nativeEvent.layout.y;
            }}
          >
          <Pressable
            style={[
              styles.autoFillCard,
              {
                backgroundColor: profileApplied ? colors.successSoft : colors.bannerTealBg,
                borderColor: profileApplied ? colors.success : colors.primary,
              },
            ]}
            onPress={openVerifyModal}
          >
            <View style={[styles.autoFillIcon, { backgroundColor: profileApplied ? colors.success : colors.primary }]}>
              {profileApplied ? (
                <Check size={18} color="#FFF" />
              ) : (
                <ShieldCheck size={18} color={colors.onPrimary} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.autoFillTitle, { color: colors.heroDark }]}>
                {profileApplied ? 'AI Profile Verified & Applied!' : 'Verify & Auto-Fill My Profile'}
              </Text>
              <Text style={[styles.autoFillSub, { color: colors.textSecondary }]}>
                {profileApplied
                  ? 'Tap to re-check or edit estimated income, expenses & EMIs.'
                  : 'Review income, 9 expense buckets & EMIs detected from this PDF before applying.'}
              </Text>
            </View>
          </Pressable>
          </View>
        ) : null}

        {/* Extracted Summary + Editable Review List */}
        {result && txns.length > 0 ? (
          <View style={styles.reviewSection}>
            <View style={styles.summaryGrid}>
              <View style={[styles.summaryTile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Detected Income</Text>
                <Text style={[styles.summaryVal, { color: colors.success }]}>
                  {formatCurrency(totalIncome, displayCurrency)}
                </Text>
              </View>
              <View style={[styles.summaryTile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Detected Spend</Text>
                <Text style={[styles.summaryVal, { color: colors.accent }]}>
                  {formatCurrency(totalExpenses, displayCurrency)}
                </Text>
              </View>
            </View>
            <View style={[styles.summaryTile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>
                Net Cashflow {result.summary.top_expense_category ? `· Top: ${result.summary.top_expense_category}` : ''}
              </Text>
              <Text
                style={[
                  styles.summaryVal,
                  { color: totalIncome - totalExpenses >= 0 ? colors.primary : colors.danger },
                ]}
              >
                {formatCurrency(totalIncome - totalExpenses, displayCurrency, { showSign: true })}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
              <Text style={[styles.reviewHeading, { color: colors.textSecondary }]}>
                Selected {selectedTxns.length}/{txns.length} · {result.summary.recurring_count} recurring
                {duplicateCount > 0 ? ` · ${duplicateCount} dup` : ''}
              </Text>
              <Pressable
                onPress={() => {
                  const allOn = selectedTxns.length === txns.length;
                  setSelectedIds(Object.fromEntries(txns.map((t) => [t.temp_id, !allOn])));
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primary }}>
                  {selectedTxns.length === txns.length ? 'Deselect all' : 'Select all'}
                </Text>
              </Pressable>
            </View>

            {txns.map((t) => {
              const checked = selectedIds[t.temp_id] !== false;
              const isDup = Boolean(duplicateIds[t.temp_id]);
              return (
                <View
                  key={t.temp_id}
                  style={[
                    styles.txnRow,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                    !checked && { opacity: 0.55 },
                  ]}
                >
                  <Pressable onPress={() => toggleSelect(t.temp_id)} hitSlop={8}>
                    {checked ? (
                      <CheckSquare size={18} color={colors.primary} />
                    ) : (
                      <Square size={18} color={colors.textMuted} />
                    )}
                  </Pressable>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[styles.txnDesc, { color: colors.heroDark }]} numberOfLines={1}>
                        {t.description}
                      </Text>
                      {t.is_recurring ? <Repeat size={13} color={colors.primary} /> : null}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={[styles.txnDate, { color: colors.textMuted }]}>{t.txn_date}</Text>
                      <Pressable
                        style={[styles.catPill, { backgroundColor: colors.surfaceMuted }]}
                        onPress={() => cycleCategory(t.temp_id)}
                      >
                        <Text style={[styles.catPillText, { color: colors.heroDark }]}>{t.category}</Text>
                      </Pressable>
                      {isDup ? (
                        <View style={{ backgroundColor: colors.warningSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: Radius.full }}>
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: colors.warning }}>DUPLICATE</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>

                  <TextInput
                    style={[
                      styles.amountInput,
                      {
                        color: t.type === 'income' ? colors.success : colors.text,
                        borderBottomColor: colors.border,
                      },
                    ]}
                    keyboardType="numeric"
                    value={String(t.amount)}
                    onChangeText={(v) => updateAmount(t.temp_id, v)}
                  />

                  <Pressable onPress={() => removeTxn(t.temp_id)} style={{ padding: 4 }}>
                    <Trash2 size={16} color={colors.textMuted} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
        {txns.length > 0 ? (
          <Pressable
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            onPress={() => finishOnboarding(false)}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                Confirm & Build Snapshot
              </Text>
            )}
          </Pressable>
        ) : null}

        <Pressable
          style={[
            txns.length === 0 ? [styles.primaryBtn, { backgroundColor: colors.primary }] : styles.skipBtn,
          ]}
          onPress={() => finishOnboarding(true)}
          disabled={saving || loading}
        >
          <Text
            style={
              txns.length === 0
                ? [styles.primaryBtnText, { color: colors.onPrimary }]
                : [styles.skipBtnText, { color: colors.textSecondary }]
            }
          >
            {txns.length === 0 ? 'Continue Without Statement' : 'Skip PDF & Use Manual Info Only'}
          </Text>
        </Pressable>
      </View>

      {/* AI Auto-Fill Verification Modal (User must review & check box before applying!) */}
      <Modal
        visible={verifyModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setVerifyModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[styles.modalSheet, { backgroundColor: colors.surface }]}>
            <View style={styles.modalHead}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={20} color={colors.primary} />
                <Text style={[styles.modalTitle, { color: colors.heroDark }]}>Verify AI Profile</Text>
              </View>
              <Pressable onPress={() => setVerifyModalOpen(false)} hitSlop={8}>
                <X size={22} color={colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.modalSub, { color: colors.textSecondary }]}>
              Nemo pre-filled these estimates from your statement. Adjust anything inaccurate before confirming.
            </Text>

            {aiProfile ? (
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 10, paddingBottom: 14 }}
              >
                {/* Income */}
                <View style={[styles.verifyRow, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.verifyLabel, { color: colors.heroDark }]}>Monthly Income</Text>
                    {confBadge(aiProfile.field_confidence.monthly_income)}
                  </View>
                  <Text style={[styles.prefixSym, { color: colors.textMuted }]}>{symbol}</Text>
                  <TextInput
                    style={[styles.verifyInput, { color: colors.heroDark }]}
                    keyboardType="numeric"
                    value={String(aiProfile.monthly_income)}
                    onChangeText={(v) =>
                      setAiProfile((p) =>
                        p ? { ...p, monthly_income: Number(v.replace(/[^0-9.]/g, '')) || 0 } : p
                      )
                    }
                  />
                </View>

                <View style={[styles.verifyRow, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.verifyLabel, { color: colors.heroDark }]}>Additional Income</Text>
                    {confBadge(aiProfile.field_confidence.additional_income)}
                  </View>
                  <Text style={[styles.prefixSym, { color: colors.textMuted }]}>{symbol}</Text>
                  <TextInput
                    style={[styles.verifyInput, { color: colors.heroDark }]}
                    keyboardType="numeric"
                    value={String(aiProfile.additional_income)}
                    onChangeText={(v) =>
                      setAiProfile((p) =>
                        p ? { ...p, additional_income: Number(v.replace(/[^0-9.]/g, '')) || 0 } : p
                      )
                    }
                  />
                </View>

                <View style={[styles.verifyRow, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.verifyLabel, { color: colors.heroDark }]}>Monthly Debt / EMI</Text>
                    {confBadge(aiProfile.field_confidence.monthly_debt_repayment)}
                  </View>
                  <Text style={[styles.prefixSym, { color: colors.textMuted }]}>{symbol}</Text>
                  <TextInput
                    style={[styles.verifyInput, { color: colors.heroDark }]}
                    keyboardType="numeric"
                    value={String(aiProfile.monthly_debt_repayment)}
                    onChangeText={(v) =>
                      setAiProfile((p) =>
                        p ? { ...p, monthly_debt_repayment: Number(v.replace(/[^0-9.]/g, '')) || 0 } : p
                      )
                    }
                  />
                </View>

                <View style={[styles.verifyRow, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.verifyLabel, { color: colors.heroDark }]}>Current Savings</Text>
                    {confBadge(aiProfile.field_confidence.current_savings)}
                  </View>
                  <Text style={[styles.prefixSym, { color: colors.textMuted }]}>{symbol}</Text>
                  <TextInput
                    style={[styles.verifyInput, { color: colors.heroDark }]}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor={colors.textMuted}
                    value={verifySavings}
                    onChangeText={setVerifySavings}
                  />
                </View>

                <Text style={[styles.sectionTag, { color: colors.textMuted }]}>
                  ESTIMATED MONTHLY EXPENSES
                </Text>

                {EXPENSE_BUCKET_LABELS.map(({ key, label, iconCat }) => (
                  <View
                    key={key}
                    style={[styles.verifyRow, { backgroundColor: colors.bg, borderColor: colors.border }]}
                  >
                    <CategoryIcon category={iconCat} size={32} iconSize={15} />
                    <Text style={[styles.verifyLabel, { flex: 1, color: colors.heroDark }]}>{label}</Text>
                    <Text style={[styles.prefixSym, { color: colors.textMuted }]}>{symbol}</Text>
                    <TextInput
                      style={[styles.verifyInput, { color: colors.heroDark }]}
                      keyboardType="numeric"
                      value={String(aiProfile.estimated_expenses[key] || 0)}
                      onChangeText={(v) =>
                        setAiProfile((p) =>
                          p
                            ? {
                                ...p,
                                estimated_expenses: {
                                  ...p.estimated_expenses,
                                  [key]: Number(v.replace(/[^0-9.]/g, '')) || 0,
                                },
                              }
                            : p
                        )
                      }
                    />
                  </View>
                ))}

                {/* Required User Verification Checkbox */}
                <Pressable
                  style={[
                    styles.checkBoxRow,
                    {
                      backgroundColor: verifiedChecked ? colors.primarySoft : colors.bg,
                      borderColor: verifiedChecked ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setVerifiedChecked((v) => !v);
                  }}
                >
                  {verifiedChecked ? (
                    <CheckSquare size={20} color={colors.primary} />
                  ) : (
                    <Square size={20} color={colors.textMuted} />
                  )}
                  <Text style={[styles.checkBoxText, { color: colors.heroDark }]}>
                    I reviewed these AI-extracted figures and confirm they look accurate.
                  </Text>
                </Pressable>

                <Pressable
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: colors.primary, opacity: verifiedChecked ? 1 : 0.45 },
                  ]}
                  disabled={!verifiedChecked}
                  onPress={confirmAndApplyAiProfile}
                >
                  <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                    Verify & Apply to Profile
                  </Text>
                </Pressable>
              </ScrollView>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Spacing.md },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  headerTitle: { fontSize: 16.5, fontWeight: '800' },
  body: { padding: Spacing.lg, paddingTop: 4, gap: 13 },
  heroCard: { alignItems: 'center', padding: 20, borderRadius: 24, borderWidth: 1, ...Shadow.card },
  heroTitle: { fontSize: 19, fontWeight: '800', marginTop: 10 },
  heroSub: { fontSize: 13, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  uploadBox: { borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 22, padding: 22, alignItems: 'center', gap: 6 },
  uploadTitle: { fontSize: 15, fontWeight: '800' },
  uploadSub: { fontSize: 12 },
  altBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  altBtnText: { fontSize: 13, fontWeight: '800' },
  previewCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: Radius.md, borderWidth: 1.5 },
  previewIconBox: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  fileName: { fontSize: 14, fontWeight: '700' },
  fileMeta: { fontSize: 11.5, fontWeight: '600' },
  pdfBadge: { paddingHorizontal: 7, paddingVertical: 1.5, borderRadius: Radius.full },
  pdfBadgeText: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.4 },
  removeFileBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  analyzeBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radius.full },
  analyzeBtnText: { fontWeight: '800', fontSize: 13 },
  stepperCard: { borderRadius: Radius.md, padding: 14, borderWidth: 1, gap: 10 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepperDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  stepperText: { fontSize: 12.5, flex: 1 },
  statusBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: Radius.md, borderWidth: 1 },
  statusText: { fontSize: 13, flex: 1 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: Radius.md },
  errorText: { fontSize: 13, flex: 1, fontWeight: '600' },

  autoFillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 15,
    borderRadius: 20,
    borderWidth: 1.5,
    ...Shadow.card,
  },
  autoFillIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  autoFillTitle: { fontSize: 14.5, fontWeight: '800' },
  autoFillSub: { fontSize: 12, lineHeight: 17, marginTop: 2 },

  reviewSection: { gap: 10, marginTop: 4 },
  summaryGrid: { flexDirection: 'row', gap: 10 },
  summaryTile: { flex: 1, padding: 14, borderRadius: Radius.md, borderWidth: 1 },
  summaryLabel: { fontSize: 11.5, fontWeight: '700' },
  summaryVal: { fontSize: 19, fontWeight: '800', marginTop: 4, fontVariant: ['tabular-nums'] },
  reviewHeading: { fontSize: 12.5, fontWeight: '700' },
  txnRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: Radius.md, borderWidth: 1 },
  txnDesc: { fontSize: 13.5, fontWeight: '700', flexShrink: 1 },
  txnDate: { fontSize: 11 },
  catPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full },
  catPillText: { fontSize: 10.5, fontWeight: '700' },
  amountInput: { width: 68, textAlign: 'right', fontSize: 13.5, fontWeight: '800', borderBottomWidth: 1, paddingVertical: 2, fontVariant: ['tabular-nums'] },
  footer: { padding: Spacing.md, gap: 8, borderTopWidth: 1 },
  primaryBtn: { paddingVertical: 15, borderRadius: Radius.full, alignItems: 'center', ...Shadow.card },
  primaryBtnText: { fontSize: 15, fontWeight: '800' },
  skipBtn: { paddingVertical: 10, alignItems: 'center' },
  skipBtnText: { fontSize: 13, fontWeight: '600' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(2,6,23,0.6)', justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: Spacing.lg, maxHeight: '90%' },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  modalTitle: { fontSize: 19, fontWeight: '800' },
  modalSub: { fontSize: 12.5, lineHeight: 18, marginTop: 4, marginBottom: 12 },
  sectionTag: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, marginTop: 6 },
  verifyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  verifyLabel: { fontSize: 13.5, fontWeight: '700' },
  confPill: { alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: Radius.full },
  confText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  prefixSym: { fontSize: 14, fontWeight: '700' },
  verifyInput: { width: 92, textAlign: 'right', fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'], paddingVertical: 2 },
  checkBoxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1.5,
    marginTop: 6,
  },
  checkBoxText: { flex: 1, fontSize: 12.5, fontWeight: '700', lineHeight: 18 },
});
