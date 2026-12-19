// mobile/src/components/DonutChart.tsx
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { BreakdownSlice } from '../store/financeStore';
import { useTheme } from '../theme/useTheme';
import { Colors, Radius } from '../theme/tokens';
import { formatCurrency } from '../utils/format';

export function BasisBadge({
  basis,
  dark = false,
}: {
  basis: 'actual' | 'estimated' | 'calculated';
  dark?: boolean;
}) {
  const palette = dark
    ? basis === 'actual'
      ? { bg: 'rgba(16,185,129,0.2)', fg: '#34D399', label: 'ACTUAL' }
      : basis === 'calculated'
      ? { bg: 'rgba(14,165,164,0.24)', fg: '#5EEAD4', label: 'CALC' }
      : { bg: 'rgba(245,158,11,0.22)', fg: '#FBBF24', label: 'EST' }
    : basis === 'actual'
    ? { bg: Colors.successSoft, fg: Colors.success, label: 'ACTUAL' }
    : basis === 'calculated'
    ? { bg: Colors.primarySoft, fg: Colors.primary, label: 'CALCULATED' }
    : { bg: Colors.warningSoft, fg: Colors.warning, label: 'ESTIMATED' };

  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      <View style={[styles.badgeDot, { backgroundColor: palette.fg }]} />
      <Text style={[styles.badgeText, { color: palette.fg }]}>{palette.label}</Text>
    </View>
  );
}

interface Props {
  data: BreakdownSlice[];
  total: number;
  currency?: string;
  masked?: boolean;
  size?: number;
  strokeWidth?: number;
}

export function DonutChart({
  data,
  total,
  currency = 'INR',
  masked = false,
  size = 152,
  strokeWidth = 20,
}: Props) {
  const { colors } = useTheme();
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  let cumulativePct = 0;
  const focused = focusedIndex !== null ? data[focusedIndex] : null;

  return (
    <View style={styles.wrap}>
      <Pressable
        style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
        onPress={() => setFocusedIndex(null)}
      >
        <Svg width={size} height={size}>
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={colors.surfaceMuted}
            strokeWidth={strokeWidth}
            fill="transparent"
          />
          {data.map((slice, idx) => {
            const frac = Math.max(slice.percentage / 100, 0.015);
            const dashLength = frac * circumference;
            const offset = -cumulativePct * circumference;
            cumulativePct += frac;
            const isFocused = focusedIndex === idx;
            const dimmed = focusedIndex !== null && !isFocused;
            return (
              <Circle
                key={slice.category}
                cx={center}
                cy={center}
                r={radius}
                stroke={slice.color}
                strokeOpacity={dimmed ? 0.28 : 1}
                strokeWidth={isFocused ? strokeWidth + 5 : strokeWidth}
                strokeDasharray={`${Math.max(dashLength - 2.5, 1)} ${circumference}`}
                strokeDashoffset={offset + circumference / 4}
                strokeLinecap="butt"
                fill="transparent"
              />
            );
          })}
        </Svg>

        <View style={styles.centerLabel}>
          <Text style={[styles.centerTitle, { color: colors.textSecondary }]} numberOfLines={1}>
            {focused ? focused.category : 'Total Spend'}
          </Text>
          <Text style={[styles.centerAmount, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatCurrency(focused ? focused.amount : total, currency, { masked, compact: (focused ? focused.amount : total) >= 100000 })}
          </Text>
          {focused ? (
            <View style={[styles.pctPill, { backgroundColor: `${focused.color}24` }]}>
              <Text style={[styles.centerPct, { color: focused.color }]}>{focused.percentage}%</Text>
            </View>
          ) : (
            <Text style={[styles.centerHint, { color: colors.textMuted }]}>Tap legend</Text>
          )}
        </View>
      </Pressable>

      <View style={styles.legend}>
        {data.slice(0, 6).map((slice, idx) => {
          const isFocused = focusedIndex === idx;
          return (
            <Pressable
              key={slice.category}
              style={[styles.legendRow, isFocused && { backgroundColor: colors.surfaceMuted }]}
              onPress={() => setFocusedIndex(isFocused ? null : idx)}
            >
              <View style={[styles.dot, { backgroundColor: slice.color }]} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.legendCat, { color: colors.text }, isFocused && { fontWeight: '800' }]} numberOfLines={1}>
                  {slice.category}
                </Text>
              </View>
              <Text style={[styles.legendAmt, { color: colors.textMuted }]}>
                {formatCurrency(slice.amount, currency, { masked, compact: true })}
              </Text>
              <Text style={[styles.legendPct, { color: isFocused ? slice.color : colors.textSecondary }]}>
                {Math.round(slice.percentage)}%
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  badgeDot: { width: 4, height: 4, borderRadius: 2 },
  badgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  centerLabel: { position: 'absolute', alignItems: 'center', width: 98 },
  centerTitle: { fontSize: 10, color: Colors.textSecondary, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  centerAmount: { fontSize: 17, fontWeight: '800', color: Colors.text, fontVariant: ['tabular-nums'], marginTop: 2 },
  centerHint: { fontSize: 10, color: Colors.textMuted, marginTop: 2, fontWeight: '600' },
  pctPill: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: Radius.full, marginTop: 3 },
  centerPct: { fontSize: 10, fontWeight: '800' },
  legend: { flex: 1, gap: 6 },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 5,
    paddingHorizontal: 7,
    borderRadius: 10,
  },
  legendRowActive: { backgroundColor: Colors.surfaceMuted },
  dot: { width: 9, height: 9, borderRadius: 4.5 },
  legendCat: { fontSize: 12, fontWeight: '600', color: Colors.text },
  legendAmt: { fontSize: 11, fontWeight: '600', color: Colors.textMuted, fontVariant: ['tabular-nums'] },
  legendPct: { fontSize: 12, fontWeight: '800', color: Colors.textSecondary, fontVariant: ['tabular-nums'], width: 32, textAlign: 'right' },
});
