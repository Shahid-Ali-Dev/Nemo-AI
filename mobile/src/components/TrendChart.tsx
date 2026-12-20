// mobile/src/components/TrendChart.tsx
import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/useTheme';
import { formatCurrency } from '../utils/format';

export interface MonthlyTrendPoint {
  month_key: string;
  label: string;
  income: number;
  expenses: number;
  savings: number;
  has_actual: boolean;
}

interface Props {
  data: MonthlyTrendPoint[];
  currency?: string;
  masked?: boolean;
  selectedMonth?: string;
  loadingMonth?: string | null;
  onSelectMonth?: (monthKey: string) => void;
}

export const TrendChart = React.memo(function TrendChart({
  data,
  currency = 'INR',
  masked = false,
  selectedMonth,
  loadingMonth,
  onSelectMonth,
}: Props) {
  const { colors } = useTheme();

  const { maxVal, selectedIdx, outsideWindow } = useMemo(() => {
    if (!data || data.length === 0) {
      return { maxVal: 1, selectedIdx: -1, outsideWindow: false };
    }
    const maxV = Math.max(...data.map((d) => Math.max(d.income, d.expenses)), 1);
    if (!selectedMonth) {
      return { maxVal: maxV, selectedIdx: data.length - 1, outsideWindow: false };
    }
    const found = data.findIndex((d) => d.month_key === selectedMonth);
    if (found >= 0) {
      return { maxVal: maxV, selectedIdx: found, outsideWindow: false };
    }
    return { maxVal: maxV, selectedIdx: -1, outsideWindow: true };
  }, [data, selectedMonth]);

  if (!data || data.length === 0) return null;

  const active = selectedIdx >= 0 ? data[selectedIdx] : data[data.length - 1];
  const isActiveLoading = Boolean(loadingMonth && active.month_key === loadingMonth);

  return (
    <View style={styles.wrap}>
      {/* Active Month Detail Pill */}
      <View style={[styles.detailRow, { backgroundColor: colors.bg }]}>
        <View style={{ flexShrink: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={[styles.detailMonth, { color: colors.textMuted }]}>
              {outsideWindow ? `VIEWING ${selectedMonth} · OUTSIDE 6-MO` : active.month_key}
            </Text>
            {isActiveLoading ? <ActivityIndicator size={10} color={colors.primary} /> : null}
          </View>
          <Text style={[styles.detailNet, { color: colors.heroDark }]}>
            {outsideWindow ? 'Latest ' : 'Net '}
            <Text style={{ color: active.savings >= 0 ? colors.success : colors.danger }}>
              {formatCurrency(active.savings, currency, { showSign: true, masked })}
            </Text>
          </Text>
        </View>
        <View style={styles.legendWrap}>
          <View style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: colors.primary }]} />
            <Text style={[styles.legendTag, { color: colors.textMuted }]}>IN</Text>
            <Text style={[styles.legendText, { color: colors.heroDark }]}>
              {formatCurrency(active.income, currency, { compact: true, masked })}
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: colors.accent }]} />
            <Text style={[styles.legendTag, { color: colors.textMuted }]}>OUT</Text>
            <Text style={[styles.legendText, { color: colors.heroDark }]}>
              {formatCurrency(active.expenses, currency, { compact: true, masked })}
            </Text>
          </View>
        </View>
      </View>

      {/* Dual Bars */}
      <View style={styles.chartArea}>
        {data.map((pt, idx) => {
          const isSel = idx === selectedIdx;
          const isPtLoading = Boolean(loadingMonth && loadingMonth === pt.month_key);
          const incPct = Math.max(pt.income > 0 ? (pt.income / maxVal) * 100 : 3, 3);
          const expPct = Math.max(pt.expenses > 0 ? (pt.expenses / maxVal) * 100 : 3, 3);

          return (
            <Pressable
              key={pt.month_key}
              style={({ pressed }) => [
                styles.col,
                pressed && { opacity: 0.72, transform: [{ scale: 0.96 }] },
              ]}
              onPress={() => {
                if (pt.month_key === selectedMonth && !isPtLoading) return;
                Haptics.selectionAsync().catch(() => {});
                onSelectMonth?.(pt.month_key);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: isSel, busy: isPtLoading }}
              accessibilityLabel={`View ${pt.label} (${pt.month_key})`}
            >
              <View
                style={[
                  styles.barsWrap,
                  isSel && {
                    backgroundColor: colors.primarySoft,
                    borderWidth: 1,
                    borderColor: colors.bannerTealBorder,
                  },
                ]}
              >
                <View
                  style={[
                    styles.bar,
                    {
                      height: `${incPct}%`,
                      backgroundColor: colors.primary,
                      opacity: isSel ? (isPtLoading ? 0.65 : 1) : 0.4,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.bar,
                    {
                      height: `${expPct}%`,
                      backgroundColor: colors.accent,
                      opacity: isSel ? (isPtLoading ? 0.65 : 1) : 0.4,
                    },
                  ]}
                />
              </View>
              <View style={styles.axisRow}>
                {isPtLoading ? (
                  <ActivityIndicator size={9} color={colors.primary} />
                ) : (
                  <Text
                    style={[
                      styles.axisLabel,
                      { color: isSel ? colors.heroDark : colors.textMuted },
                      isSel && styles.axisLabelActive,
                    ]}
                  >
                    {pt.label}
                  </Text>
                )}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    gap: 8,
  },
  detailMonth: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.5 },
  detailNet: { fontSize: 13.5, fontWeight: '800', marginTop: 1, fontVariant: ['tabular-nums'] },
  legendWrap: { flexDirection: 'row', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendTag: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.4 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  chartArea: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 120,
    gap: 6,
    paddingTop: 6,
  },
  col: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: 6 },
  barsWrap: {
    flex: 1,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 4,
    paddingTop: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  bar: { width: 10, borderTopLeftRadius: 5, borderTopRightRadius: 5, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  axisRow: { height: 15, alignItems: 'center', justifyContent: 'center' },
  axisLabel: { fontSize: 11, fontWeight: '600' },
  axisLabelActive: { fontWeight: '800' },
});
