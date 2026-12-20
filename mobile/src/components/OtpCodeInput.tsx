// mobile/src/components/OtpCodeInput.tsx
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../theme/useTheme';
import { Radius } from '../theme/tokens';

interface OtpCodeInputProps {
  value: string;
  onChange: (next: string) => void;
  onComplete?: (code: string) => void;
  length?: number;
  disabled?: boolean;
  accentColor?: string;
  autoFocus?: boolean;
}

export function OtpCodeInput({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled = false,
  accentColor,
  autoFocus = false,
}: OtpCodeInputProps) {
  const { colors, isDark } = useTheme();
  const inputRef = useRef<any>(null);
  const [isFocused, setIsFocused] = useState(false);
  const cursorOpacity = useRef(new Animated.Value(1)).current;

  const digits = value.replace(/\D/g, '').slice(0, length);
  const accent = accentColor || colors.primary;

  useEffect(() => {
    if (!isFocused || disabled || digits.length >= length) {
      cursorOpacity.stopAnimation();
      cursorOpacity.setValue(0);
      return;
    }
    cursorOpacity.setValue(1);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(cursorOpacity, {
          toValue: 1,
          duration: 420,
          useNativeDriver: true,
        }),
        Animated.timing(cursorOpacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(cursorOpacity, {
          toValue: 0,
          duration: 280,
          useNativeDriver: true,
        }),
        Animated.timing(cursorOpacity, {
          toValue: 1,
          duration: 120,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isFocused, disabled, digits.length, length, cursorOpacity]);

  const handleChange = (raw: string) => {
    // Do NOT put maxLength on the underlying TextInput — users often paste
    // "123 456", "1 2 3 4 5 6", or full text containing the 6-digit code.
    const onlyDigits = (raw || '').replace(/\D/g, '');
    const next = onlyDigits.length > length ? onlyDigits.slice(-length) : onlyDigits;
    onChange(next);
    if (next.length === length && onComplete) {
      onComplete(next);
    }
  };

  return (
    <Pressable
      onPress={() => {
        if (!disabled) inputRef.current?.focus?.();
      }}
      style={styles.wrap}
      accessibilityLabel={`${length}-digit verification code`}
    >
      <View style={styles.boxes} pointerEvents="none">
        {Array.from({ length }).map((_, idx) => {
          const ch = digits[idx] || '';
          const isActiveBox =
            isFocused &&
            !disabled &&
            (idx === digits.length || (digits.length === length && idx === length - 1));
          const showCursor = isFocused && !disabled && idx === digits.length && digits.length < length;

          return (
            <View
              key={idx}
              style={[
                styles.box,
                {
                  backgroundColor: ch
                    ? isDark
                      ? 'rgba(45,212,191,0.12)'
                      : colors.primarySoft
                    : isActiveBox
                    ? isDark
                      ? 'rgba(255,255,255,0.05)'
                      : colors.surface
                    : colors.bg,
                  borderColor: isActiveBox ? accent : ch ? accent : colors.border,
                  borderWidth: isActiveBox ? 2 : 1.25,
                },
              ]}
            >
              {showCursor ? (
                <Animated.View
                  style={[
                    styles.cursor,
                    {
                      backgroundColor: accent,
                      opacity: cursorOpacity,
                    },
                  ]}
                />
              ) : (
                <Text style={[styles.digit, { color: colors.heroDark }]}>{ch}</Text>
              )}
            </View>
          );
        })}
      </View>

      <TextInput
        ref={inputRef}
        value={digits}
        onChangeText={handleChange}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        editable={!disabled}
        autoFocus={autoFocus}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
        autoCorrect={false}
        autoCapitalize="none"
        spellCheck={false}
        caretHidden
        selection={{ start: digits.length, end: digits.length }}
        style={[
          styles.hiddenInput,
          Platform.OS === 'web' ? ({ caretColor: 'transparent', outlineStyle: 'none' } as any) : null,
        ]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative', width: '100%' },
  boxes: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  box: {
    flex: 1,
    height: 54,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  cursor: {
    width: 2.25,
    height: 24,
    borderRadius: 2,
  },
  hiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
    zIndex: 2,
    backgroundColor: 'transparent',
    color: 'transparent',
    fontSize: 18,
    padding: 0,
    margin: 0,
  },
});
