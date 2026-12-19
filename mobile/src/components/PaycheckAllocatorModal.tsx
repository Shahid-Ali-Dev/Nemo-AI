// mobile/src/components/PaycheckAllocatorModal.tsx
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Minus, Plus, Wand2, X } from 'lucide-react-native';
import { useTheme } from '../theme/useTheme';
import { Radius, Shadow, Spacing } from '../theme/tokens';
import { formatCurrency } from '../utils/format';

interface Props {
  visible: boolean;
  monthlyIncome: number;
  currency: string;
  onClose: () => void;
  onApply: (plan: { needsPct: number; wantsPct: number; savingsPct: number }) => Promise<void>;
}

const PRESETS = [
  { label: '50 / 30 / 20', needs: 50, wants: 30, savings: 20 },
  { label: '60 / 20 / 20', needs: 60, wants: 20, savings: 20 },
  { label: '40 / 20 / 40', needs: 40, wants: 20, savings: 40 },
];

export function PaycheckAllocatorModal({
  visible,
  monthlyIncome,
  currency,
  onClose,
  onApply,
}: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [needsPct, setNeedsPct] = useState(50);
  const [wantsPct, setWantsPct] = useState(30);
  const [savingsPct, setSavingsPct] = useState(20);
  const [applying, setApplying] = useState(false);

  const adjust = (bucket: 'needs' | 'wants' | 'savings', delta: number) => {
    Haptics.selectionAsync().catch(() => {});
    if (bucket === 'needs') {
      const nextNeeds = Math.min(80, Math.max(20, needsPct + delta));
      const diff = nextNeeds - needsPct;
      if (diff === 0) return;
      const nextWants = Math.max(0, wantsPct - diff);
      const leftover = 100 - nextNeeds - nextWants;
      setNeedsPct(nextNeeds);
      setWantsPct(nextWants);
      setSavingsPct(Math.max(0, leftover));
    } else if (bucket === 'wants') {
      const nextWants = Math.min(60, Math.max(0, wantsPct + delta));
      const diff = nextWants - wantsPct;
      if (diff === 0) return;
      const nextSavings = Math.max(0, savingsPct - diff);
      const leftover = 100 - nextWants - nextSavings;
      setWantsPct(nextWants);
      setSavingsPct(nextSavings);
      setNeedsPct(Math.max(0, leftover));
    } else {
      const nextSavings = Math.min(70, Math.max(0, savingsPct + delta));
      const diff = nextSavings - savingsPct;
      if (diff === 0) return;
      const nextWants = Math.max(0, wantsPct - diff);
      const leftover = 100 - nextSavings - nextWants;
      setSavingsPct(nextSavings);
      setWantsPct(nextWants);
      setNeedsPct(Math.max(0, leftover));
    }
  };

  const applyPlan = async () => {
    setApplying(true);
    try {
      await onApply({ needsPct, wantsPct, savingsPct });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onClose();
    } finally {
      setApplying(false);
    }
  };

  const rows: {
    key: 'needs' | 'wants' | 'savings';
    title: string;
    sub: string;
    pct: number;
    color: string;
  }[] = [
    { key: 'needs', title: 'Essentials & Needs', sub: 'Rent, groceries, utilities, transit', pct: needsPct, color: '#0EA5A4' },
    { key: 'wants', title: 'Lifestyle & Wants', sub: 'Dining, shopping, entertainment, subs', pct: wantsPct, color: '#FF6B4A' },
    { key: 'savings', title: 'Savings & Debt Payoff', sub: 'Emergency fund, goals, investments', pct: savingsPct, color: '#10B981' },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 16) + 14 }]}>
          <View style={styles.head}>
            <View>
              <Text style={[styles.title, { color: colors.heroDark }]}>Paycheck Allocator</Text>
              <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                Split {formatCurrency(monthlyIncome, currency)}/mo into monthly budgets
              </Text>
            </View>
            <Pressable
              style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
              onPress={onClose}
            >
              <X size={18} color={colors.textSecondary} />
            </Pressable>
          </View>

          {/* Preset Strategies */}
          <View style={styles.presetRow}>
            {PRESETS.map((p) => {
              const active = needsPct === p.needs && wantsPct === p.wants && savingsPct === p.savings;
              return (
                <Pressable
                  key={p.label}
                  style={[
                    styles.presetBtn,
                    {
                      backgroundColor: active ? colors.primary : colors.bg,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setNeedsPct(p.needs);
                    setWantsPct(p.wants);
                    setSavingsPct(p.savings);
                  }}
                >
                  <Text style={[styles.presetText, { color: active ? colors.onPrimary : colors.text }]}>
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Visual Stacked Allocation Bar */}
          <View style={[styles.splitBar, { backgroundColor: colors.surfaceMuted }]}>
            {needsPct > 0 ? <View style={{ flex: needsPct, backgroundColor: '#0EA5A4' }} /> : null}
            {wantsPct > 0 ? <View style={{ flex: wantsPct, backgroundColor: '#FF6B4A' }} /> : null}
            {savingsPct > 0 ? <View style={{ flex: savingsPct, backgroundColor: '#10B981' }} /> : null}
          </View>

          {/* Adjustable Bucket Rows */}
          <View style={{ gap: 10 }}>
            {rows.map((r) => {
              const amt = Math.round((monthlyIncome * r.pct) / 100);
              return (
                <View
                  key={r.key}
                  style={[styles.bucketRow, { backgroundColor: colors.bg, borderColor: colors.border }]}
                >
                  <View style={[styles.colorDot, { backgroundColor: r.color }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.bucketTitle, { color: colors.heroDark }]}>{r.title}</Text>
                    <Text style={[styles.bucketSub, { color: colors.textMuted }]} numberOfLines={1}>
                      {r.sub}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={[styles.bucketAmt, { color: colors.heroDark }]}>
                      {formatCurrency(amt, currency, { compact: amt >= 100000 })}
                    </Text>
                    <View style={styles.stepper}>
                      <Pressable
                        hitSlop={6}
                        style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                        onPress={() => adjust(r.key, -5)}
                      >
                        <Minus size={12} color={colors.text} />
                      </Pressable>
                      <Text style={[styles.pctText, { color: r.color }]}>{r.pct}%</Text>
                      <Pressable
                        hitSlop={6}
                        style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                        onPress={() => adjust(r.key, 5)}
                      >
                        <Plus size={12} color={colors.text} />
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>

          <Pressable
            style={[styles.applyBtn, { backgroundColor: colors.primary }, applying && { opacity: 0.7 }]}
            disabled={applying || monthlyIncome <= 0}
            onPress={applyPlan}
          >
            {applying ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <>
                <Wand2 size={16} color={colors.onPrimary} />
                <Text style={[styles.applyText, { color: colors.onPrimary }]}>
                  Apply to Monthly Budgets
                </Text>
              </>
            )}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.58)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: Spacing.lg,
    paddingTop: 20,
    paddingBottom: 26,
    gap: 14,
    ...Shadow.floating,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '800' },
  subtitle: { fontSize: 12.5, fontWeight: '600', marginTop: 1 },
  closeBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  presetRow: { flexDirection: 'row', gap: 8 },
  presetBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: 'center',
  },
  presetText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  splitBar: {
    height: 12,
    borderRadius: 99,
    flexDirection: 'row',
    overflow: 'hidden',
    gap: 2,
  },
  bucketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  colorDot: { width: 10, height: 10, borderRadius: 5 },
  bucketTitle: { fontSize: 13.5, fontWeight: '800' },
  bucketSub: { fontSize: 11, marginTop: 1 },
  bucketAmt: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pctText: { fontSize: 12, fontWeight: '800', width: 32, textAlign: 'center', fontVariant: ['tabular-nums'] },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: Radius.full,
    ...Shadow.card,
  },
  applyText: { fontSize: 15, fontWeight: '800' },
});
