// mobile/app/(onboarding)/statement.tsx
import React, { useState } from 'react';
import {
  ActivityIndicator,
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
  ArrowLeft,
  FileText,
  UploadCloud,
  Trash2,
  Repeat,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { API_BASE_URL } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';
import { ExtractedTransaction, useOnboardingStore } from '../../src/store/onboardingStore';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';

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
  transactions: ExtractedTransaction[];
}

export default function BankStatementScreen() {
  const router = useRouter();
  const { user, setPendingOnboarding, setUser } = useAuthStore();
  const { draft, setStatementTransactions, syncToBackend } = useOnboardingStore();

  const [selectedFile, setSelectedFile] = useState<{ name: string; uri: string; size?: number } | null>(null);
  const [statusLabel, setStatusLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<StatementResult | null>(null);
  const [txns, setTxns] = useState<ExtractedTransaction[]>(draft.statement_transactions || []);

  const pickPdf = async () => {
    setError('');
    const picked = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    setSelectedFile({ name: asset.name, uri: asset.uri, size: asset.size });
    setResult(null);
  };

  const analyzePdf = async () => {
    if (!selectedFile) return;
    setError('');
    setLoading(true);
    setStatusLabel('Uploading PDF & extracting transactions with Nemo AI...');

    try {
      const form = new FormData();
      form.append('file', {
        uri: selectedFile.uri,
        name: selectedFile.name,
        type: 'application/pdf',
      } as any);

      const res = await fetch(`${API_BASE_URL}/api/statements/parse`, {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not process this PDF statement.');

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setResult(data);
      setTxns(data.transactions);
      setStatementTransactions(data.transactions);
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(err.message || 'Could not process this document.');
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  const connectSandboxBank = async () => {
    setError('');
    setLoading(true);
    setStatusLabel('Connecting to First Platypus Bank via Plaid Sandbox...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/bank/plaid-sandbox-sync`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Bank connection failed.');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setResult(data);
        setTxns(data.transactions);
        setStatementTransactions(data.transactions);
    } catch (err: any) {
        setError(err.message || 'Could not sync bank account.');
    } finally {
        setLoading(false);
        setStatusLabel('');
    }
    };

  const cycleCategory = (id: string) => {
    Haptics.selectionAsync();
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
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTxns((prev) => prev.filter((t) => t.temp_id !== id));
  };

  const finishOnboarding = async (skipStatement = false) => {
    setSaving(true);
    setError('');
    const finalTxns = skipStatement ? [] : txns;
    setStatementTransactions(finalTxns);

    try {
      if (user) {
        const updatedUser = await syncToBackend(true);
        setUser(updatedUser);
        router.replace('/(tabs)/home');
      } else {
        // Deferred Auth: snapshot is ready -> trigger Signup to unlock dashboard
        setPendingOnboarding({ ...draft, statement_transactions: finalTxns });
        router.push('/(auth)/signup');
      }
    } catch (err: any) {
      setError(err.message || 'Could not save your financial profile.');
    } finally {
      setSaving(false);
    }
  };

  const totalIncome = txns.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const totalExpenses = txns.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn}>
          <ArrowLeft size={20} color={Colors.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Bank Statement (Optional)</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <NemoMascot mood={loading ? 'thinking' : error ? 'concerned' : result ? 'happy' : 'idle'} size={90} showPulse={loading} />
          <Text style={styles.heroTitle}>
            {result ? 'Transactions Extracted!' : 'Supercharge with your Bank PDF'}
          </Text>
          <Text style={styles.heroSub}>
            {result
              ? `Review or tap any category pill below to fix before saving to your dashboard.`
              : 'Upload a recent PDF statement. Nemo auto-categorizes expenses and flags recurring subscriptions.'}
          </Text>
        </View>

        {/* Picker & File Preview */}
        <Pressable style={styles.uploadBox} onPress={pickPdf} disabled={loading}>
          <UploadCloud size={28} color={Colors.primary} />
          <Text style={styles.uploadTitle}>
            {selectedFile ? 'Choose a different PDF' : 'Select PDF Bank Statement'}
          </Text>
          <Text style={styles.uploadSub}>PDF up to 10 MB · Unprotected digital statement</Text>
        </Pressable>

        <Pressable
            style={[styles.previewCard, { justifyContent: 'center', borderColor: Colors.primary }]}
            onPress={connectSandboxBank}
            disabled={loading}
        >
            <Text style={{ color: Colors.primary, fontWeight: '800', fontSize: 14 }}>
                ⚡ Or Connect Live Test Bank (Plaid Sandbox)
            </Text>
        </Pressable>

        {selectedFile ? (
          <View style={styles.previewCard}>
            <FileText size={24} color={Colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.fileName} numberOfLines={1}>{selectedFile.name}</Text>
              <Text style={styles.fileMeta}>
                {selectedFile.size ? `${(selectedFile.size / 1024).toFixed(1)} KB · Ready` : 'PDF Selected'}
              </Text>
            </View>
            {!result ? (
              <Pressable style={styles.analyzeBtn} onPress={analyzePdf} disabled={loading}>
                {loading ? <ActivityIndicator color="#FFF" size="small" /> : <Text style={styles.analyzeBtnText}>Analyze</Text>}
              </Pressable>
            ) : (
              <CheckCircle2 size={22} color={Colors.success} />
            )}
          </View>
        ) : null}

        {loading && statusLabel ? (
          <View style={styles.statusBanner}>
            <ActivityIndicator color={Colors.primary} />
            <Text style={styles.statusText}>{statusLabel}</Text>
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <AlertCircle size={18} color={Colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {/* Extracted Summary + Editable Review List */}
        {result && txns.length > 0 ? (
          <View style={styles.reviewSection}>
            <View style={styles.summaryGrid}>
              <View style={styles.summaryTile}>
                <Text style={styles.summaryLabel}>Detected Income</Text>
                <Text style={[styles.summaryVal, { color: Colors.success }]}>
                  ₹{Math.round(totalIncome).toLocaleString()}
                </Text>
              </View>
              <View style={styles.summaryTile}>
                <Text style={styles.summaryLabel}>Detected Spend</Text>
                <Text style={[styles.summaryVal, { color: Colors.accent }]}>
                  ₹{Math.round(totalExpenses).toLocaleString()}
                </Text>
              </View>
            </View>

            <Text style={styles.reviewHeading}>
              Review Transactions ({txns.length}) · {result.summary.recurring_count} recurring flagged
            </Text>

            {txns.map((t) => (
              <View key={t.temp_id} style={styles.txnRow}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.txnDesc} numberOfLines={1}>{t.description}</Text>
                    {t.is_recurring ? <Repeat size={13} color={Colors.primary} /> : null}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={styles.txnDate}>{t.txn_date}</Text>
                    <Pressable style={styles.catPill} onPress={() => cycleCategory(t.temp_id)}>
                      <Text style={styles.catPillText}>{t.category}</Text>
                    </Pressable>
                  </View>
                </View>

                <TextInput
                  style={[styles.amountInput, { color: t.type === 'income' ? Colors.success : Colors.text }]}
                  keyboardType="numeric"
                  value={String(t.amount)}
                  onChangeText={(v) => updateAmount(t.temp_id, v)}
                />

                <Pressable onPress={() => removeTxn(t.temp_id)} style={{ padding: 6 }}>
                  <Trash2 size={16} color={Colors.textMuted} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {txns.length > 0 ? (
          <Pressable style={styles.primaryBtn} onPress={() => finishOnboarding(false)} disabled={saving}>
            {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnText}>Confirm & Build Snapshot</Text>}
          </Pressable>
        ) : null}

        <Pressable
          style={[styles.skipBtn, txns.length === 0 && styles.primaryBtn]}
          onPress={() => finishOnboarding(true)}
          disabled={saving || loading}
        >
          <Text style={txns.length === 0 ? styles.primaryBtnText : styles.skipBtnText}>
            {txns.length === 0 ? 'Continue Without Statement' : 'Skip PDF & Use Manual Info Only'}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Spacing.md },
  iconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.border },
  headerTitle: { fontSize: 16, fontWeight: '800', color: Colors.text },
  body: { padding: Spacing.lg, paddingTop: 4, gap: 14 },
  heroCard: { alignItems: 'center', backgroundColor: Colors.surface, padding: 20, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, ...Shadow.card },
  heroTitle: { fontSize: 19, fontWeight: '800', color: Colors.text, marginTop: 10 },
  heroSub: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  uploadBox: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: Colors.primary, backgroundColor: Colors.primarySoft, borderRadius: Radius.lg, padding: 22, alignItems: 'center', gap: 6 },
  uploadTitle: { fontSize: 15, fontWeight: '700', color: Colors.heroDark },
  uploadSub: { fontSize: 12, color: Colors.textSecondary },
  previewCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: Colors.surface, padding: 14, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border },
  fileName: { fontSize: 14, fontWeight: '700', color: Colors.text },
  fileMeta: { fontSize: 12, color: Colors.textSecondary },
  analyzeBtn: { backgroundColor: Colors.primary, paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radius.sm },
  analyzeBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
  statusBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.surface, padding: 14, borderRadius: Radius.md },
  statusText: { fontSize: 13, color: Colors.textSecondary, flex: 1 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.dangerSoft, padding: 14, borderRadius: Radius.md },
  errorText: { fontSize: 13, color: Colors.danger, flex: 1 },
  reviewSection: { gap: 10, marginTop: 4 },
  summaryGrid: { flexDirection: 'row', gap: 10 },
  summaryTile: { flex: 1, backgroundColor: Colors.surface, padding: 14, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border },
  summaryLabel: { fontSize: 12, color: Colors.textSecondary },
  summaryVal: { fontSize: 19, fontWeight: '800', marginTop: 4 },
  reviewHeading: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary, marginTop: 6 },
  txnRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.surface, padding: 12, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border },
  txnDesc: { fontSize: 14, fontWeight: '700', color: Colors.text, flexShrink: 1 },
  txnDate: { fontSize: 11, color: Colors.textMuted },
  catPill: { backgroundColor: Colors.surfaceMuted, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full },
  catPillText: { fontSize: 11, fontWeight: '700', color: Colors.heroDark },
  amountInput: { width: 72, textAlign: 'right', fontSize: 14, fontWeight: '800', borderBottomWidth: 1, borderBottomColor: Colors.border, paddingVertical: 2 },
  footer: { padding: Spacing.md, gap: 8, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.surface },
  primaryBtn: { backgroundColor: Colors.heroDark, paddingVertical: 16, borderRadius: Radius.md, alignItems: 'center' },
  primaryBtnText: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  skipBtn: { paddingVertical: 10, alignItems: 'center' },
  skipBtnText: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600' },
});