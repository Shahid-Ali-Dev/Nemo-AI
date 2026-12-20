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
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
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
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            router.back();
          }}
        >
          <ArrowLeft size={20} color={colors.heroDark} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.heroDark }]}>Subscriptions & Bills</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Hero Annualized Cost Card (Light coastal peach-aqua / Dark midnight ocean) */}
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: colors.heroBg,
              borderColor: isDark ? colors.heroBorder : '#EADAD6',
              shadowColor: isDark ? '#020617' : '#E0533C',
              shadowOpacity: isDark ? 0.34 : 0.08,
            },
          ]}
        >
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="subHeroBg" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0%" stopColor={isDark ? '#0B1A30' : '#FFF4F1'} />
                  <Stop offset="55%" stopColor={isDark ? '#152542' : '#F4F7FE'} />
                  <Stop offset="100%" stopColor={isDark ? '#1A2D50' : '#EAF8F6'} />
                </LinearGradient>
                <RadialGradient id="subHeroGlow" cx="92%" cy="10%" rx="56%" ry="60%">
                  <Stop offset="0%" stopColor={isDark ? '#F06449' : '#FFA18C'} stopOpacity={isDark ? '0.28' : '0.32'} />
                  <Stop offset="100%" stopColor={isDark ? '#1A2D50' : '#EAF8F6'} stopOpacity="0" />
                </RadialGradient>
                <RadialGradient id="subHeroMint" cx="8%" cy="94%" rx="45%" ry="46%">
                  <Stop offset="0%" stopColor={isDark ? '#2DD4BF' : '#5EEAD4'} stopOpacity={isDark ? '0.18' : '0.24'} />
                  <Stop offset="100%" stopColor={isDark ? '#0B1A30' : '#FFF4F1'} stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" rx="24" fill="url(#subHeroBg)" />
              <Rect width="100%" height="100%" rx="24" fill="url(#subHeroGlow)" />
              <Rect width="100%" height="100%" rx="24" fill="url(#subHeroMint)" />
              <Circle cx="94%" cy="12%" r="54" stroke={isDark ? 'rgba(255,154,128,0.14)' : 'rgba(240,100,73,0.14)'} strokeWidth="1" fill="none" />
            </Svg>
          </View>

          <View style={styles.heroTop}>
            <Repeat size={15} color={colors.heroAccentCoral} />
            <Text style={[styles.heroLabel, { color: colors.onHeroMuted }]}>
              {items.length} active recurring payment{items.length === 1 ? '' : 's'}
            </Text>
          </View>

          <Text style={[styles.heroVal, { color: colors.onHero }]}>{formatCurrency(monthlyTotal, currency)}/mo</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <View
              style={[
                styles.yearBadge,
                {
                  backgroundColor: isDark ? 'rgba(255,107,74,0.2)' : 'rgba(240,100,73,0.11)',
                  borderColor: isDark ? 'rgba(255,154,128,0.3)' : 'rgba(240,100,73,0.2)',
                },
              ]}
            >
              <Text style={[styles.yearBadgeText, { color: isDark ? '#FFB4A2' : '#C2410C' }]}>
                ≈ {formatCurrency(yearlyTotal, currency)} / year
              </Text>
            </View>
            {nextBill ? (
              <View
                style={[
                  styles.nextBillBadge,
                  {
                    backgroundColor: isDark ? 'rgba(94,234,212,0.18)' : 'rgba(13,148,136,0.1)',
                    borderColor: isDark ? 'rgba(94,234,212,0.3)' : 'rgba(13,148,136,0.2)',
                  },
                ]}
              >
                <Text style={[styles.nextBillText, { color: colors.heroAccentTeal }]}>
                  Next: {nextBill.description || nextBill.category} ·{' '}
                  {nextBill.daysUntil === 0 ? 'due today' : `in ${nextBill.daysUntil}d`}
                </Text>
              </View>
            ) : null}
          </View>

          <Pressable
            style={[styles.auditBtn, { backgroundColor: colors.primary }]}
            onPress={handleAudit}
          >
            <MessageCircle size={15} color={colors.onPrimary} />
            <Text style={[styles.auditBtnText, { color: colors.onPrimary }]}>Ask Nemo to Audit & Trim</Text>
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
    borderWidth: 1,
    gap: 8,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 18,
    elevation: 3,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroLabel: { fontSize: 12.5, fontWeight: '700' },
  heroVal: { fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.6 },
  yearBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  yearBadgeText: { fontSize: 12, fontWeight: '800' },
  nextBillBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  nextBillText: { fontSize: 11.5, fontWeight: '800' },
  dueBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: Radius.full },
  dueBadgeText: { fontSize: 10, fontWeight: '800' },
  auditBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12.5,
    borderRadius: Radius.full,
  },
  auditBtnText: { fontSize: 13.5, fontWeight: '800' },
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
