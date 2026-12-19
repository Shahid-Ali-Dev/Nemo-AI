// mobile/src/components/AppLockGate.tsx
import React, { useEffect, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Haptics from 'expo-haptics';
import { Delete, Lock } from 'lucide-react-native';
import { NemoMascot } from './NemoMascot';
import { useTheme } from '../theme/useTheme';
import { Radius } from '../theme/tokens';

const PIN_KEY = 'nemo_app_pin_v1';

export async function getStoredAppPin(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(PIN_KEY) : null;
  }
  return SecureStore.getItemAsync(PIN_KEY);
}

export async function setStoredAppPin(pin: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof localStorage === 'undefined') return;
    if (pin) localStorage.setItem(PIN_KEY, pin);
    else localStorage.removeItem(PIN_KEY);
    return;
  }
  if (pin) await SecureStore.setItemAsync(PIN_KEY, pin);
  else await SecureStore.deleteItemAsync(PIN_KEY);
}

const PAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { colors, isDark } = useTheme();
  const [savedPin, setSavedPin] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [entry, setEntry] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    getStoredAppPin().then((p) => {
      if (p) {
        setSavedPin(p);
        setLocked(true);
      }
    });
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', async (state) => {
      if (state === 'background') {
        const p = await getStoredAppPin();
        if (p) {
          setSavedPin(p);
          setEntry('');
          setError(false);
          setLocked(true);
        }
      }
    });
    return () => sub.remove();
  }, []);

  const handleDigit = (k: string) => {
    if (!k) return;
    Haptics.selectionAsync().catch(() => {});
    if (k === 'del') {
      setError(false);
      setEntry((prev) => prev.slice(0, -1));
      return;
    }
    const next = (entry + k).slice(0, 4);
    setEntry(next);
    setError(false);
    if (next.length === 4) {
      if (next === savedPin) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setLocked(false);
        setEntry('');
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        setError(true);
        setTimeout(() => setEntry(''), 260);
      }
    }
  };

  if (!locked || !savedPin) {
    return <>{children}</>;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <NemoMascot mood={error ? 'concerned' : 'idle'} size={96} showShadow darkSurface={isDark} />
      <View style={[styles.lockBadge, { backgroundColor: colors.primarySoft }]}>
        <Lock size={13} color={colors.primaryDark} />
        <Text style={[styles.lockText, { color: colors.primaryDark }]}>Nemo AI Locked</Text>
      </View>
      <Text style={[styles.title, { color: colors.heroDark }]}>
        {error ? 'Incorrect PIN — try again' : 'Enter your 4-digit PIN'}
      </Text>

      <View style={styles.dots}>
        {[0, 1, 2, 3].map((i) => {
          const filled = i < entry.length;
          return (
            <View
              key={i}
              style={[
                styles.dot,
                {
                  borderColor: error ? colors.danger : filled ? colors.primary : colors.border,
                  backgroundColor: error && filled ? colors.danger : filled ? colors.primary : 'transparent',
                },
              ]}
            />
          );
        })}
      </View>

      <View style={styles.pad}>
        {PAD_KEYS.map((k, idx) =>
          k === '' ? (
            <View key={`empty_${idx}`} style={styles.key} />
          ) : (
            <Pressable
              key={k}
              style={({ pressed }) => [
                styles.key,
                { backgroundColor: colors.surface, borderColor: colors.border },
                pressed && { opacity: 0.7 },
              ]}
              onPress={() => handleDigit(k)}
            >
              {k === 'del' ? (
                <Delete size={20} color={colors.textSecondary} />
              ) : (
                <Text style={[styles.keyText, { color: colors.heroDark }]}>{k}</Text>
              )}
            </Pressable>
          )
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 14,
  },
  lockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  lockText: { fontSize: 11.5, fontWeight: '800' },
  title: { fontSize: 19, fontWeight: '800', marginBottom: 6 },
  dots: { flexDirection: 'row', gap: 16, marginBottom: 16 },
  dot: { width: 15, height: 15, borderRadius: 8, borderWidth: 2 },
  pad: {
    width: '100%',
    maxWidth: 280,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
  },
  key: {
    width: '30%',
    aspectRatio: 1.25,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontSize: 23, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
