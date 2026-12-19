// mobile/src/components/AppLockGate.tsx
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import * as Haptics from 'expo-haptics';
import { Delete, Lock } from 'lucide-react-native';
import { NemoMascot } from './NemoMascot';
import { useTheme } from '../theme/useTheme';
import { Radius } from '../theme/tokens';

const PIN_KEY = 'nemo_app_pin_v1';
const LOCK_GRACE_MS = 15_000; // Ignore brief background blips (permission dialogs, notification shade, etc.)

let suppressLockUntilMs = 0;

/** Call right before launching a system dialog (permissions, document picker, OAuth sheet) so returning doesn't trigger PIN lock. */
export function suppressNextAppLock(durationMs = 60_000) {
  suppressLockUntilMs = Math.max(suppressLockUntilMs, Date.now() + durationMs);
}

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
  const insets = useSafeAreaInsets();
  const [savedPin, setSavedPin] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [entry, setEntry] = useState('');
  const [error, setError] = useState(false);
  const backgroundedAtRef = useRef<number | null>(null);

  useEffect(() => {
    getStoredAppPin().then((p) => {
      if (p) {
        setSavedPin(p);
        setLocked(true);
      }
    });
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'background') {
        if (!backgroundedAtRef.current) {
          backgroundedAtRef.current = Date.now();
        }
        return;
      }

      if (nextState === 'active') {
        const bgAt = backgroundedAtRef.current;
        backgroundedAtRef.current = null;
        if (!bgAt) return;

        // Skip locking when returning from a system permission prompt / picker
        if (Date.now() < suppressLockUntilMs) {
          suppressLockUntilMs = 0;
          return;
        }

        // Only lock if genuinely away longer than the grace period
        if (Date.now() - bgAt < LOCK_GRACE_MS) {
          return;
        }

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

  // ALWAYS keep `{children}` mounted underneath so unlocking NEVER resets navigation
  // or flashes the welcome/onboarding homepage!
  return (
    <View style={styles.root}>
      {children}

      {locked && savedPin ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.overlay,
            {
              backgroundColor: colors.bg,
              paddingTop: Math.max(insets.top, 20),
              paddingBottom: Math.max(insets.bottom, 24),
            },
          ]}
        >
          <View style={styles.headerBlock}>
            <NemoMascot mood={error ? 'concerned' : 'idle'} size={94} showShadow darkSurface={isDark} />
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
          </View>

          <View style={styles.pad}>
            {PAD_KEYS.map((k, idx) =>
              k === '' ? (
                <View key={`empty_${idx}`} style={styles.keySpacer} />
              ) : (
                <Pressable
                  key={k}
                  style={({ pressed }) => [
                    styles.key,
                    {
                      backgroundColor: k === 'del' ? 'transparent' : colors.surface,
                      borderColor: k === 'del' ? 'transparent' : colors.border,
                    },
                    pressed && {
                      backgroundColor: colors.primarySoft,
                      borderColor: colors.primary,
                      transform: [{ scale: 0.96 }],
                    },
                  ]}
                  onPress={() => handleDigit(k)}
                  accessibilityRole="button"
                  accessibilityLabel={k === 'del' ? 'Delete digit' : `Digit ${k}`}
                >
                  {k === 'del' ? (
                    <Delete size={24} color={colors.textSecondary} />
                  ) : (
                    <Text style={[styles.keyText, { color: colors.heroDark }]}>{k}</Text>
                  )}
                </Pressable>
              )
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: {
    zIndex: 9998,
    elevation: 9998,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
  },
  headerBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  lockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  lockText: { fontSize: 11.5, fontWeight: '800' },
  title: { fontSize: 20, fontWeight: '800', marginTop: 2 },
  dots: { flexDirection: 'row', gap: 18, marginTop: 10 },
  dot: { width: 15, height: 15, borderRadius: 8, borderWidth: 2 },
  pad: {
    width: '100%',
    maxWidth: 296,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 14,
    marginBottom: 16,
  },
  keySpacer: {
    width: '30%',
    height: 62,
  },
  key: {
    width: '30%',
    height: 62,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  keyText: {
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
});
