// mobile/src/components/TimePickerControl.tsx
import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Minus, Plus } from 'lucide-react-native';
import { useTheme } from '../theme/useTheme';
import { Radius } from '../theme/tokens';

interface Props {
  hour: number; // 0-23
  minute: number; // 0-59
  onChange: (hour: number, minute: number) => void;
}

export function formatTime12h(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${period}`;
}

export function TimePickerControl({ hour, minute, onChange }: Props) {
  const { colors } = useTheme();
  const isPM = hour >= 12;
  const h12 = hour % 12 === 0 ? 12 : hour % 12;

  const setH12 = (next12: number) => {
    const clamped = ((next12 - 1 + 12) % 12) + 1;
    const next24 = isPM ? (clamped === 12 ? 12 : clamped + 12) : clamped === 12 ? 0 : clamped;
    Haptics.selectionAsync().catch(() => {});
    onChange(next24, minute);
  };

  const setMin = (nextMin: number) => {
    const wrapped = (nextMin + 60) % 60;
    Haptics.selectionAsync().catch(() => {});
    onChange(hour, wrapped);
  };

  const togglePeriod = () => {
    Haptics.selectionAsync().catch(() => {});
    onChange((hour + 12) % 24, minute);
  };

  return (
    <View
      style={[
        styles.wrap,
        { backgroundColor: colors.bg, borderColor: colors.border },
      ]}
    >
      {/* Hour Column */}
      <View style={styles.col}>
        <Pressable
          style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => setH12(h12 - 1)}
          hitSlop={6}
        >
          <Minus size={14} color={colors.text} />
        </Pressable>
        <TextInput
          style={[styles.numInput, { color: colors.text }]}
          keyboardType="number-pad"
          maxLength={2}
          value={String(h12).padStart(2, '0')}
          onChangeText={(txt) => {
            const n = Number(txt.replace(/[^0-9]/g, ''));
            if (n >= 1 && n <= 12) setH12(n);
          }}
        />
        <Pressable
          style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => setH12(h12 + 1)}
          hitSlop={6}
        >
          <Plus size={14} color={colors.text} />
        </Pressable>
      </View>

      <Text style={[styles.colon, { color: colors.textMuted }]}>:</Text>

      {/* Minute Column */}
      <View style={styles.col}>
        <Pressable
          style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => setMin(minute - 5)}
          hitSlop={6}
        >
          <Minus size={14} color={colors.text} />
        </Pressable>
        <TextInput
          style={[styles.numInput, { color: colors.text }]}
          keyboardType="number-pad"
          maxLength={2}
          value={String(minute).padStart(2, '0')}
          onChangeText={(txt) => {
            const n = Number(txt.replace(/[^0-9]/g, ''));
            if (n >= 0 && n <= 59) onChange(hour, n);
          }}
        />
        <Pressable
          style={[styles.stepBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => setMin(minute + 5)}
          hitSlop={6}
        >
          <Plus size={14} color={colors.text} />
        </Pressable>
      </View>

      {/* AM / PM Toggle */}
      <Pressable
        style={[styles.periodBtn, { backgroundColor: colors.primary }]}
        onPress={togglePeriod}
      >
        <Text style={[styles.periodText, { color: colors.onPrimary }]}>{isPM ? 'PM' : 'AM'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 6,
  },
  col: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numInput: {
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    width: 34,
    textAlign: 'center',
    paddingVertical: 2,
  },
  colon: { fontSize: 20, fontWeight: '800' },
  periodBtn: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
  },
  periodText: { color: '#0B162C', fontSize: 13, fontWeight: '800' },
});
