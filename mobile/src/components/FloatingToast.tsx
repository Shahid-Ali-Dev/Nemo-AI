// mobile/src/components/FloatingToast.tsx
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertCircle, CheckCircle2, Trash2 } from 'lucide-react-native';
import { useTheme } from '../theme/useTheme';
import { Radius } from '../theme/tokens';

export type ToastTone = 'success' | 'error' | 'delete' | 'info';

interface Props {
  message: string | null | undefined;
  tone?: ToastTone;
}

export function FloatingToast({ message, tone = 'success' }: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  const lastMsgRef = useRef('');

  if (message) {
    lastMsgRef.current = message;
  }

  useEffect(() => {
    Animated.spring(anim, {
      toValue: message ? 1 : 0,
      useNativeDriver: true,
      damping: 20,
      stiffness: 260,
    }).start();
  }, [message, anim]);

  if (!message) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.overlay,
        {
          top: insets.top + 8,
          opacity: anim,
          transform: [
            {
              translateY: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [-12, 0],
              }),
            },
          ],
        },
      ]}
    >
      <View
        style={[
          styles.pill,
          {
            backgroundColor:
              tone === 'error'
                ? colors.danger
                : isDark
                ? '#16263F'
                : colors.heroDark,
            borderColor:
              tone === 'error'
                ? 'rgba(255,255,255,0.2)'
                : isDark
                ? 'rgba(148,163,184,0.28)'
                : 'rgba(255,255,255,0.12)',
          },
        ]}
      >
        {tone === 'delete' ? (
          <Trash2 size={14} color={isDark ? '#FCA5A5' : '#FDA4AF'} />
        ) : tone === 'error' ? (
          <AlertCircle size={14} color="#FFFFFF" />
        ) : (
          <CheckCircle2 size={14} color={isDark ? colors.primary : '#5EEAD4'} />
        )}
        <Text style={styles.text} numberOfLines={2}>
          {message}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 999,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: Radius.full,
    borderWidth: 1,
    maxWidth: '92%',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 8,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
    flexShrink: 1,
  },
});
