// mobile/app/subscriptions.tsx
import React, { useCallback, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { ArrowLeft, MessageCircle, Repeat, Trash2 } from 'lucide-react-native';
import { MerchantIcon } from '../src/components/MerchantIcon';
import { NemoMascot } from '../src/components/NemoMascot';
import { useFinanceStore } from '../src/store/financeStore';
import { useAuthStore } from '../src/store/authStore';
import { useTheme } from '../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../src/theme/tokens';
import { formatCurrency, formatShortDate } from '../src/utils/format';

export default function SubscriptionsScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const userCurrency = useAuthStore((s) => s.user?.currency);
  const { dashboard, fetchDashboard, deleteTransaction } = useFinanceStore();
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmItem, setConfirmItem] = useState<{ id: string; label: string } | null>(null);
  const [confirmItemOpen, setConfirmItemOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      fetchDashboard();
    }, [fetchDashboard])
  );

  const currency = dashboard?.currency || userCurrency || 'INR';
  const rawItems = dashboard?.recurring_transactions || [];

  const getDaysUntilRenewal = (txnDate: string): number => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const parsedDay = Number((txnDate || '').slice(8, 10)) || 1;
    const daysInThisMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    let candidate = new Date(today.getFullYear(), today.getMonth(), Math.min(parsedDay, daysInThisMonth));
    if (candidate < today) {
      const daysInNextMonth = new Date(today.getFullYear(), today.getMonth() + 2, 0).getDate();
      candidate = new Date(today.getFullYear(), today.getMonth() + 1, Math.min(parsedDay, daysInNextMonth));
    }
    return Math.round((candidate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  };

  const items = [...rawItems]
    .map((item) => ({ ...item, daysUntil: getDaysUntilRenewal(item.txn_date) }))
    .sort((a, b) => a.daysUntil - b.daysUntil);
  const nextBill = items[0] || null;
  const monthlyTotal = items.reduce((s, t) => s + t.amount, 0);
  const yearlyTotal = monthlyTotal * 12;

  const handleAudit = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({
      pathname: '/(tabs)/nemo',
      params: {
        prompt:
          'Audit all my recurring payments and subscriptions with a breakdown table showing monthly and yearly cost, and tell me which ones I could trim first.',
      },
    } as any);
  };

  const handleRemove = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setRemovingId(id);
    try {
      await deleteTransaction(id);
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <Pressable
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => router.back()}
        >
          <ArrowLeft size={20} color={colors.heroDark} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.heroDark }]}>Subscriptions & Bills</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Hero Annualized Cost Card (Refined Ocean Indigo gradient) */}
        <View style={[styles.heroCard, { backgroundColor: isDark ? '#0B1C34' : '#1E3A5F' }]}>
          <View style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="subBg" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0%" stopColor={isDark ? '#0B1C34' : '#1E3A5F'} />
                  <Stop offset="100%" stopColor={isDark ? '#1A2D50' : '#2C4B73'} />
                </LinearGradient>
                <RadialGradient id="subGlow" cx="90%" cy="15%" rx="55%" ry="60%">
                  <Stop offset="0%" stopColor="#F06449" stopOpacity="0.3" />
                  <Stop offset="100%" stopColor="#1E3A5F" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" rx="24" fill="url(#subBg)" />
              <Rect width="100%" height="100%" rx="24" fill="url(#subGlow)" />
            </Svg>
          </View>

          <View style={styles.heroTop}>
            <Repeat size={15} color="#FF9A80" />
            <Text style={styles.heroLabel}>
              {items.length} active recurring payment{items.length === 1 ? '' : 's'}
            </Text>
          </View>

          <Text style={styles.heroVal}>{formatCurrency(monthlyTotal, currency)}/mo</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <View style={styles.yearBadge}>
              <Text style={styles.yearBadgeText}>
                ≈ {formatCurrency(yearlyTotal, currency)} / year
              </Text>
            </View>
            {nextBill ? (
              <View style={styles.nextBillBadge}>
                <Text style={styles.nextBillText}>
                  Next: {nextBill.description || nextBill.category} ·{' '}
                  {nextBill.daysUntil === 0 ? 'due today' : `in ${nextBill.daysUntil}d`}
                </Text>
              </View>
            ) : null}
          </View>

          <Pressable style={styles.auditBtn} onPress={handleAudit}>
            <MessageCircle size={15} color="#091529" />
            <Text style={styles.auditBtnText}>Ask Nemo to Audit & Trim</Text>
          </Pressable>
        </View>

        {items.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 12, fontWeight: '800', color: colors.textMuted, letterSpacing: 0.7 }}>
              UPCOMING NEXT 30 DAYS
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}
            >
              {items.slice(0, 6).map((item) => {
                const urgent = item.daysUntil <= 3;
                return (
                  <View
                    key={`cal_${item.id}`}
                    style={{
                      width: 118,
                      backgroundColor: colors.surface,
                      borderColor: urgent ? colors.warningBorder : colors.border,
                      borderWidth: 1,
                      borderRadius: 16,
                      padding: 11,
                      gap: 5,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <MerchantIcon description={item.description} category={item.category} size={28} iconSize={13} />
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: '800',
                          color: urgent ? colors.warning : colors.textMuted,
                        }}
                      >
                        {item.daysUntil === 0 ? 'Today' : `${item.daysUntil}d`}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: colors.heroDark }} numberOfLines={1}>
                      {item.description || item.category}
                    </Text>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.primaryDark, fontVariant: ['tabular-nums'] }}>
                      {formatCurrency(item.amount, currency, { compact: item.amount >= 100000 })}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {items.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <NemoMascot mood="idle" size={96} showShadow darkSurface={isDark} />
            <Text style={[styles.emptyTitle, { color: colors.heroDark }]}>No recurring bills yet</Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              Mark an expense as "Recurring" on the Money tab or upload a bank PDF statement — Nemo will track your subscriptions automatically.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {items.map((item) => (
              <View key={item.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <MerchantIcon description={item.description} category={item.category} size={44} iconSize={19} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.itemTitle, { color: colors.heroDark }]} numberOfLines={1}>
                    {item.description || item.category}
                  </Text>
                  <Text style={[styles.itemMeta, { color: colors.textMuted }]}>
                    {item.category} · Last seen {formatShortDate(item.txn_date)}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
                    <Text style={[styles.itemYear, { color: colors.primaryDark, marginTop: 0 }]}>
                      {formatCurrency(item.amount * 12, currency)}/yr
                    </Text>
                    <View
                      style={[
                        styles.dueBadge,
                        {
                          backgroundColor:
                            item.daysUntil <= 3 ? colors.warningSoft : colors.surfaceMuted,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.dueBadgeText,
                          {
                            color:
                              item.daysUntil <= 3 ? colors.warning : colors.textSecondary,
                          },
                        ]}
                      >
                        {item.daysUntil === 0 ? 'Due today' : `Renews in ${item.daysUntil}d`}
                      </Text>
                    </View>
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <Text style={[styles.itemAmt, { color: colors.heroDark }]}>{formatCurrency(item.amount, currency)}</Text>
                  <Pressable
                    onPress={() => {
                      setConfirmItem({ id: item.id, label: item.description || item.category });
                      setConfirmItemOpen(true);
                    }}
                    disabled={removingId === item.id}
                    hitSlop={8}
                  >
                    <Trash2 size={15} color={colors.danger} />
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <Modal
        visible={confirmItemOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmItemOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.backdropStrong, justifyContent: 'center', padding: Spacing.lg }}>
          <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 20, gap: 12, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 17.5, fontWeight: '800', color: colors.heroDark }}>Remove recurring bill?</Text>
            <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>
              Delete "{confirmItem?.label || ''}" from your transactions and recurring bills tracker?
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 2 }}>
              <Pressable
                style={{ flex: 1, backgroundColor: colors.surfaceMuted, paddingVertical: 12, borderRadius: Radius.full, alignItems: 'center' }}
                onPress={() => setConfirmItemOpen(false)}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>Cancel</Text>
              </Pressable>
              <Pressable
                style={{ flex: 1, backgroundColor: colors.danger, paddingVertical: 12, borderRadius: Radius.full, alignItems: 'center' }}
                onPress={() => {
                  const target = confirmItem;
                  setConfirmItemOpen(false);
                  if (target) handleRemove(target.id);
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>Remove</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  scroll: { padding: 18, gap: 16, paddingBottom: 40 },
  heroCard: {
    borderRadius: 24,
    padding: 20,
    overflow: 'hidden',
    backgroundColor: '#091529',
    gap: 8,
    ...Shadow.card,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroLabel: { color: '#CBD5E1', fontSize: 12.5, fontWeight: '600' },
  heroVal: { color: '#FFF', fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.6 },
  yearBadge: {
    backgroundColor: 'rgba(255,107,74,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
    alignSelf: 'flex-start',
  },
  yearBadgeText: { color: '#FFB4A2', fontSize: 12, fontWeight: '800' },
  nextBillBadge: {
    backgroundColor: 'rgba(94,234,212,0.18)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  nextBillText: { color: '#99F6E4', fontSize: 11.5, fontWeight: '800' },
  dueBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: Radius.full },
  dueBadgeText: { fontSize: 10, fontWeight: '800' },
  auditBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#5EEAD4',
    paddingVertical: 12,
    borderRadius: Radius.full,
  },
  auditBtnText: { color: '#091529', fontSize: 13.5, fontWeight: '800' },
  list: { gap: 10 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    ...Shadow.card,
  },
  itemTitle: { fontSize: 14.5, fontWeight: '800' },
  itemMeta: { fontSize: 11.5, marginTop: 2 },
  itemYear: { fontSize: 11, fontWeight: '700', marginTop: 3 },
  itemAmt: { fontSize: 15.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  emptyCard: {
    padding: 28,
    borderRadius: 24,
    alignItems: 'center',
    borderWidth: 1,
    gap: 8,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
