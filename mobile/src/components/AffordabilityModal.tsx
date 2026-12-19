// mobile/src/components/AffordabilityModal.tsx
import React, { useMemo, useState } from 'react';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { MessageCircle, X } from 'lucide-react-native';
import { NemoMascot, NemoMood } from './NemoMascot';
import { DashboardData } from '../store/financeStore';
import { useTheme } from '../theme/useTheme';
import { Radius, Shadow, Spacing } from '../theme/tokens';
import { formatCurrency, getCurrencySymbol } from '../utils/format';

interface Props {
  visible: boolean;
  dashboard: DashboardData | null;
  daysLeft: number;
  onClose: () => void;
  onAskNemo: (prompt: string) => void;
}

export function AffordabilityModal({
  visible,
  dashboard,
  daysLeft,
  onClose,
  onAskNemo,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const currency = dashboard?.currency || 'INR';
  const symbol = getCurrencySymbol(currency);

  const [itemName, setItemName] = useState('');
  const [amountRaw, setAmountRaw] = useState('');

  const presets = useMemo(() => {
    if (currency === 'INR') return [2000, 5000, 12000, 25000];
    return [50, 150, 400, 1000];
  }, [currency]);

  const amount = Number(amountRaw.replace(/[^0-9.]/g, '')) || 0;
  const available = dashboard?.summary?.available_balance || 0;
  const totalIncome = dashboard?.summary?.total_income || 0;
  const totalExpenses = dashboard?.summary?.total_expenses || 0;
  const safeDays = Math.max(daysLeft || 15, 1);

  const remainingAfter = available - amount;
  const dailyBefore = available > 0 ? available / safeDays : 0;
  const dailyAfter = remainingAfter > 0 ? remainingAfter / safeDays : 0;

  const monthlySavingsRate = Math.max(totalIncome - totalExpenses, 0);
  const dailySavePace = monthlySavingsRate / 30;
  const goalDelayDays =
    amount > 0 && dailySavePace > 0 ? Math.max(1, Math.round(amount / dailySavePace)) : null;

  const topGoal = dashboard?.savings_goals?.[0] || null;

  let verdict: 'yes' | 'tight' | 'no' | 'idle' = 'idle';
  let mood: NemoMood = 'idle';
  let verdictTitle = 'Test any purchase before you buy';
  let verdictSub = 'I’ll check your safe-to-spend balance, daily allowance, and savings goal impact.';
  let verdictColor = colors.primary;
  let verdictBg = colors.primarySoft;

  if (amount > 0) {
    if (available <= 0 || remainingAfter < 0) {
      verdict = 'no';
      mood = 'concerned';
      verdictTitle = 'This pushes you past your balance';
      verdictSub = `You’d be ${formatCurrency(Math.abs(remainingAfter), currency)} short this month.`;
      verdictColor = colors.danger;
      verdictBg = colors.dangerSoft;
    } else if (remainingAfter < available * 0.25) {
      verdict = 'tight';
      mood = 'thinking';
      verdictTitle = 'Affordable, but leaves a tight buffer';
      verdictSub = `Uses ${Math.round((amount / Math.max(available, 1)) * 100)}% of what’s left for the next ${safeDays} days.`;
      verdictColor = colors.warning;
      verdictBg = colors.warningSoft;
    } else {
      verdict = 'yes';
      mood = 'happy';
      verdictTitle = 'Looks comfortably affordable!';
      verdictSub = `You’ll still keep ${formatCurrency(remainingAfter, currency)} safe to spend.`;
      verdictColor = colors.success;
      verdictBg = colors.successSoft;
    }
  }

  const handleAsk = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const label = itemName.trim() || 'this purchase';
    onClose();
    onAskNemo(
      `Can I afford ${label} costing ${formatCurrency(amount || presets[1], currency)} right now? Show how it affects my remaining balance, budgets, and savings goals.`
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={styles.head}>
            <View>
              <Text style={[styles.title, { color: colors.heroDark }]}>Can I Afford This?</Text>
              <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                Live impact simulator
              </Text>
            </View>
            <Pressable
              style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
              onPress={onClose}
            >
              <X size={18} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingBottom: 8 }}>
            {/* Live Nemo Verdict Banner */}
            <View style={[styles.verdictCard, { backgroundColor: verdictBg, borderColor: verdictColor }]}>
              <NemoMascot mood={mood} size={64} darkSurface={isDark && verdict === 'idle'} showShadow={false} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.verdictTitle, { color: verdict === 'idle' ? colors.heroDark : verdictColor }]}>
                  {verdictTitle}
                </Text>
                <Text style={[styles.verdictSub, { color: colors.textSecondary }]}>
                  {verdictSub}
                </Text>
              </View>
            </View>

            {/* Inputs */}
            <View style={{ gap: 8 }}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>What are you thinking of buying?</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
                placeholder="e.g. Headphones, Weekend trip, Sneakers"
                placeholderTextColor={colors.textMuted}
                value={itemName}
                onChangeText={setItemName}
              />

              <Text style={[styles.label, { color: colors.textSecondary }]}>Estimated Price</Text>
              <View style={[styles.amtWrap, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                <Text style={[styles.amtSym, { color: colors.primary }]}>{symbol}</Text>
                <TextInput
                  style={[styles.amtInput, { color: colors.heroDark }]}
                  keyboardType="numeric"
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  value={amountRaw}
                  onChangeText={setAmountRaw}
                />
              </View>

              <View style={styles.presetRow}>
                {presets.map((val) => {
                  const active = amount === val;
                  return (
                    <Pressable
                      key={val}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: active ? colors.primary : colors.surfaceMuted,
                        },
                      ]}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setAmountRaw(String(val));
                      }}
                    >
                      <Text style={[styles.presetText, { color: active ? colors.onPrimary : colors.text }]}>
                        {formatCurrency(val, currency, { compact: val >= 10000 })}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Impact Grid */}
            <View style={[styles.impactCard, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <View style={styles.impactRow}>
                <Text style={[styles.impactLabel, { color: colors.textSecondary }]}>Safe-to-spend balance</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[styles.impactOld, { color: colors.textMuted }]}>
                    {formatCurrency(available, currency, { compact: true })}
                  </Text>
                  <Text style={[styles.impactOld, { color: colors.textMuted }]}>→</Text>
                  <Text
                    style={[
                      styles.impactNew,
                      { color: remainingAfter < 0 ? colors.danger : colors.heroDark },
                    ]}
                  >
                    {formatCurrency(remainingAfter, currency, { compact: Math.abs(remainingAfter) >= 100000 })}
                  </Text>
                </View>
              </View>

              <View style={[styles.impactRow, { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }]}>
                <Text style={[styles.impactLabel, { color: colors.textSecondary }]}>
                  Daily allowance ({safeDays}d left)
                </Text>
                <Text style={[styles.impactNew, { color: colors.heroDark }]}>
                  {formatCurrency(dailyBefore, currency, { compact: true })} →{' '}
                  <Text style={{ color: dailyAfter <= 0 ? colors.danger : colors.primary }}>
                    {formatCurrency(dailyAfter, currency, { compact: true })}/d
                  </Text>
                </Text>
              </View>

              {topGoal && goalDelayDays ? (
                <View style={[styles.impactRow, { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }]}>
                  <Text style={[styles.impactLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                    “{topGoal.name}” impact
                  </Text>
                  <Text style={[styles.impactNew, { color: colors.warning }]}>
                    ~+{goalDelayDays} day{goalDelayDays > 1 ? 's' : ''}
                  </Text>
                </View>
              ) : null}
            </View>

            <Pressable
              style={[styles.ctaBtn, { backgroundColor: colors.primary }]}
              onPress={handleAsk}
            >
              <MessageCircle size={15} color={colors.onPrimary} />
              <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Ask Nemo for Advice</Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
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
    paddingBottom: 24,
    maxHeight: '90%',
    ...Shadow.floating,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  title: { fontSize: 20, fontWeight: '800' },
  subtitle: { fontSize: 12.5, fontWeight: '600', marginTop: 1 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdictCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
  },
  verdictTitle: { fontSize: 14.5, fontWeight: '800' },
  verdictSub: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14.5,
  },
  amtWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  amtSym: { fontSize: 20, fontWeight: '800', marginRight: 6 },
  amtInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 24,
    fontWeight: '800',
    paddingVertical: 10,
    fontVariant: ['tabular-nums'],
  },
  presetRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  presetChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.full,
    alignItems: 'center',
  },
  presetText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  impactCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  impactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  impactLabel: { fontSize: 12.5, fontWeight: '600', flex: 1 },
  impactOld: { fontSize: 12.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  impactNew: { fontSize: 13.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  ctaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: Radius.full,
    ...Shadow.card,
  },
  ctaText: { fontSize: 15, fontWeight: '800' },
});
