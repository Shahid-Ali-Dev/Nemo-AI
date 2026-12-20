// mobile/src/components/DonutChart.tsx
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { BreakdownSlice } from '../store/financeStore';
import { useTheme } from '../theme/useTheme';
import { Radius } from '../theme/tokens';
import { formatCurrency } from '../utils/format';
import { playHaptic } from '../services/feedback';

export function BasisBadge({
  basis,
  dark = false,
}: {
  basis: 'actual' | 'estimated' | 'calculated';
  dark?: boolean;
}) {
  const { colors } = useTheme();
  const palette = dark
    ? basis === 'actual'
      ? { bg: 'rgba(52,211,153,0.18)', fg: '#6EE7B7', label: 'LIVE' }
      : basis === 'calculated'
      ? { bg: 'rgba(94,234,212,0.18)', fg: '#7EF9E8', label: 'MIXED' }
      : { bg: 'rgba(251,191,36,0.2)', fg: '#FCD34D', label: 'EST' }
    : basis === 'actual'
    ? { bg: colors.successSoft, fg: colors.success, label: 'ACTUAL' }
    : basis === 'calculated'
    ? { bg: colors.primarySoft, fg: colors.primaryDark, label: 'MIXED' }
    : { bg: colors.warningSoft, fg: colors.warning, label: 'EST' };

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
  const { width: screenWidth } = useWindowDimensions();
  const isStacked = screenWidth < 520;
  const effectiveSize = isStacked ? Math.max(size, 168) : size;
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const focusExpansion = 6; // Headroom so expanded active slice never clips at SVG bounds
  const radius = (effectiveSize - strokeWidth - focusExpansion * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = effectiveSize / 2;
  const innerDiameter = Math.max(radius * 2 - strokeWidth - 10, 76);

  let cumulativePct = 0;
  const focused = focusedIndex !== null ? data[focusedIndex] : null;

  return (
    <View style={[styles.wrap, isStacked && styles.wrapStacked]}>
      <Pressable
        style={{ width: effectiveSize, height: effectiveSize, alignItems: 'center', justifyContent: 'center' }}
        onPress={() => {
          if (focusedIndex !== null) playHaptic('selection');
          setFocusedIndex(null);
        }}
      >
        <Svg width={effectiveSize} height={effectiveSize}>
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
                strokeWidth={isFocused ? strokeWidth + focusExpansion : strokeWidth}
                strokeDasharray={`${Math.max(dashLength - 2.5, 1)} ${circumference}`}
                strokeDashoffset={offset + circumference / 4}
                strokeLinecap="butt"
                fill="transparent"
              />
            );
          })}
        </Svg>

        <View style={[styles.centerLabel, { width: innerDiameter }]}>
          <Text style={[styles.centerTitle, { color: colors.textSecondary }]} numberOfLines={1}>
            {focused ? focused.category : 'Total Spend'}
          </Text>
          <Text style={[styles.centerAmount, { color: colors.heroDark }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatCurrency(focused ? focused.amount : total, currency, { masked, compact: (focused ? focused.amount : total) >= 100000 })}
          </Text>
          {focused ? (
            <View style={[styles.pctPill, { backgroundColor: `${focused.color}24` }]}>
              <Text style={[styles.centerPct, { color: focused.color }]}>{Math.round(focused.percentage)}%</Text>
            </View>
          ) : (
            <Text style={[styles.centerHint, { color: colors.textMuted }]}>Tap category</Text>
          )}
        </View>
      </Pressable>

      <View style={[styles.legend, isStacked && styles.legendFull]}>
        {data.slice(0, 6).map((slice, idx) => {
          const isFocused = focusedIndex === idx;
          return (
            <Pressable
              key={slice.category}
              style={[
                styles.legendRow,
                isFocused && { backgroundColor: colors.primarySoft, borderColor: `${slice.color}55`, borderWidth: 1 },
              ]}
              onPress={() => {
                playHaptic('selection');
                setFocusedIndex(isFocused ? null : idx);
              }}
            >
              <View style={[styles.dot, { backgroundColor: slice.color }]} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.legendCat, { color: colors.heroDark }, isFocused && { fontWeight: '800' }]} numberOfLines={1}>
                  {slice.category}
                </Text>
              </View>
              <Text style={[styles.legendAmt, { color: colors.textSecondary }]}>
                {formatCurrency(slice.amount, currency, { masked, compact: slice.amount >= 100000 })}
              </Text>
              <Text style={[styles.legendPct, { color: isFocused ? slice.color : colors.heroDark }]}>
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
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  wrapStacked: { flexDirection: 'column', alignItems: 'center', gap: 14 },
  centerLabel: { position: 'absolute', alignItems: 'center' },
  centerTitle: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  centerAmount: { fontSize: 16.5, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 2 },
  centerHint: { fontSize: 10, marginTop: 2, fontWeight: '600' },
  pctPill: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: Radius.full, marginTop: 3 },
  centerPct: { fontSize: 10, fontWeight: '800' },
  legend: { flex: 1, gap: 6 },
  legendFull: { flex: 0, width: '100%', gap: 4 },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendCat: { fontSize: 13, fontWeight: '600' },
  legendAmt: { fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  legendPct: { fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'], width: 38, textAlign: 'right' },
});
