// mobile/src/components/DonutChart.tsx
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { BreakdownSlice } from '../store/financeStore';
import { Colors, Radius } from '../theme/tokens';

export function BasisBadge({ basis }: { basis: 'actual' | 'estimated' | 'calculated' }) {
  const palette =
    basis === 'actual'
      ? { bg: Colors.successSoft, fg: Colors.success, label: 'ACTUAL' }
      : basis === 'calculated'
      ? { bg: Colors.primarySoft, fg: Colors.primary, label: 'CALCULATED' }
      : { bg: Colors.warningSoft, fg: Colors.warning, label: 'ESTIMATED' };

  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      <Text style={[styles.badgeText, { color: palette.fg }]}>{palette.label}</Text>
    </View>
  );
}

interface Props {
  data: BreakdownSlice[];
  total: number;
  size?: number;
  strokeWidth?: number;
}

export function DonutChart({ data, total, size = 160, strokeWidth = 20 }: Props) {
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  let cumulativePct = 0;
  const focused = focusedIndex !== null ? data[focusedIndex] : null;

  return (
    <View style={styles.wrap}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size} height={size}>
          <G rotation="-90" origin={`${center}, ${center}`}>
            <Circle
              cx={center}
              cy={center}
              r={radius}
              stroke={Colors.surfaceMuted}
              strokeWidth={strokeWidth}
              fill="transparent"
            />
            {data.map((slice, idx) => {
              const frac = Math.max(slice.percentage / 100, 0.01);
              const dashLength = frac * circumference;
              const offset = -cumulativePct * circumference;
              cumulativePct += frac;
              return (
                <Circle
                  key={slice.category}
                  cx={center}
                  cy={center}
                  r={radius}
                  stroke={slice.color}
                  strokeWidth={focusedIndex === idx ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={`${Math.max(dashLength - 2, 1)} ${circumference}`}
                  strokeDashoffset={offset}
                  strokeLinecap="butt"
                  fill="transparent"
                />
              );
            })}
          </G>
        </Svg>

        <View style={styles.centerLabel}>
          <Text style={styles.centerTitle} numberOfLines={1}>
            {focused ? focused.category : 'Total Spend'}
          </Text>
          <Text style={styles.centerAmount}>
            ₹{Math.round(focused ? focused.amount : total).toLocaleString()}
          </Text>
          {focused ? <Text style={styles.centerPct}>{focused.percentage}%</Text> : null}
        </View>
      </View>

      <View style={styles.legend}>
        {data.slice(0, 5).map((slice, idx) => (
          <Pressable
            key={slice.category}
            style={[styles.legendRow, focusedIndex === idx && styles.legendRowActive]}
            onPress={() => setFocusedIndex(focusedIndex === idx ? null : idx)}
          >
            <View style={[styles.dot, { backgroundColor: slice.color }]} />
            <Text style={styles.legendCat} numberOfLines={1}>{slice.category}</Text>
            <Text style={styles.legendPct}>{slice.percentage}%</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: Radius.full },
  badgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  centerLabel: { position: 'absolute', alignItems: 'center', width: 100 },
  centerTitle: { fontSize: 11, color: Colors.textSecondary, fontWeight: '600' },
  centerAmount: { fontSize: 16, fontWeight: '800', color: Colors.text, fontVariant: ['tabular-nums'], marginTop: 2 },
  centerPct: { fontSize: 11, fontWeight: '700', color: Colors.primary },
  legend: { flex: 1, gap: 8 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 3, paddingHorizontal: 6, borderRadius: 8 },
  legendRowActive: { backgroundColor: Colors.surfaceMuted },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendCat: { flex: 1, fontSize: 12, fontWeight: '600', color: Colors.text },
  legendPct: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
});