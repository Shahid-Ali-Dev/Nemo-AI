// mobile/src/components/TrendChart.tsx
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
  onSelectMonth?: (monthKey: string) => void;
}

export function TrendChart({ data, currency = 'INR', masked = false, onSelectMonth }: Props) {
  const { colors } = useTheme();
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(data.length - 1, 0));
  if (!data || data.length === 0) return null;

  const maxVal = Math.max(
    ...data.map((d) => Math.max(d.income, d.expenses)),
    1
  );
  const active = data[Math.min(selectedIdx, data.length - 1)];

  return (
    <View style={styles.wrap}>
      {/* Active Month Detail Pill */}
      <View style={[styles.detailRow, { backgroundColor: colors.bg }]}>
        <View>
          <Text style={[styles.detailMonth, { color: colors.textMuted }]}>{active.month_key}</Text>
          <Text style={[styles.detailNet, { color: colors.heroDark }]}>
            Net{' '}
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
          const incPct = Math.max(pt.income > 0 ? (pt.income / maxVal) * 100 : 3, 3);
          const expPct = Math.max(pt.expenses > 0 ? (pt.expenses / maxVal) * 100 : 3, 3);

          return (
            <Pressable
              key={pt.month_key}
              style={styles.col}
              onPress={() => {
                setSelectedIdx(idx);
                onSelectMonth?.(pt.month_key);
              }}
            >
              <View style={[styles.barsWrap, isSel && { backgroundColor: colors.primarySoft }]}>
                <View
                  style={[
                    styles.bar,
                    {
                      height: `${incPct}%`,
                      backgroundColor: colors.primary,
                      opacity: isSel ? 1 : 0.42,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.bar,
                    {
                      height: `${expPct}%`,
                      backgroundColor: colors.accent,
                      opacity: isSel ? 1 : 0.42,
                    },
                  ]}
                />
              </View>
              <Text style={[styles.axisLabel, { color: isSel ? colors.heroDark : colors.textMuted }, isSel && styles.axisLabelActive]}>
                {pt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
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
    height: 118,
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
  },
  bar: { width: 10, borderTopLeftRadius: 5, borderTopRightRadius: 5, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  axisLabel: { fontSize: 11, fontWeight: '600' },
  axisLabelActive: { fontWeight: '800' },
});
