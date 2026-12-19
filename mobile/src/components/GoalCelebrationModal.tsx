// mobile/src/components/GoalCelebrationModal.tsx
import React, { useEffect } from 'react';
import { Dimensions, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { Trophy } from 'lucide-react-native';
import { NemoMascot } from './NemoMascot';
import { playFeedback } from '../services/feedback';
import { useTheme } from '../theme/useTheme';
import { Radius, Spacing } from '../theme/tokens';

const { width: SCREEN_W } = Dimensions.get('window');

const CONFETTI_COLORS = ['#0EA5A4', '#FF6B4A', '#10B981', '#F59E0B', '#6366F1', '#EC4899', '#5EEAD4'];

function ConfettiPiece({ index }: { index: number }) {
  const startX = ((index * 53) % Math.max(SCREEN_W - 24, 280)) + 12;
  const delay = (index % 7) * 95;
  const duration = 1750 + (index % 5) * 260;
  const color = CONFETTI_COLORS[index % CONFETTI_COLORS.length];
  const size = 7 + (index % 4) * 2.5;
  const drift = (index % 2 === 0 ? 1 : -1) * (18 + (index % 4) * 10);

  const ty = useSharedValue(-30);
  const tx = useSharedValue(0);
  const rot = useSharedValue(0);
  const op = useSharedValue(1);

  useEffect(() => {
    ty.value = withDelay(
      delay,
      withTiming(560, { duration, easing: Easing.out(Easing.quad) })
    );
    tx.value = withDelay(
      delay,
      withTiming(drift, { duration, easing: Easing.inOut(Easing.ease) })
    );
    rot.value = withDelay(
      delay,
      withTiming(index % 2 === 0 ? 540 : -540, { duration })
    );
    op.value = withDelay(delay + duration * 0.65, withTiming(0, { duration: 480 }));
  }, [delay, duration, drift, index, ty, tx, rot, op]);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateY: ty.value },
      { translateX: tx.value },
      { rotate: `${rot.value}deg` },
    ],
    opacity: op.value,
  }));

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          top: -10,
          left: startX,
          width: size,
          height: size * (index % 3 === 0 ? 1.8 : 1),
          borderRadius: index % 2 === 0 ? size : 2,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
}

interface Props {
  visible: boolean;
  message: string;
  onClose: () => void;
}

export function GoalCelebrationModal({ visible, message, onClose }: Props) {
  const { colors, isDark } = useTheme();

  useEffect(() => {
    if (visible) {
      playFeedback('celebrate');
    }
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: colors.backdropStrong }]}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {visible
            ? Array.from({ length: 24 }).map((_, i) => <ConfettiPiece key={i} index={i} />)
            : null}
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.badge, { backgroundColor: colors.successSoft }]}>
            <Trophy size={13} color={colors.success} />
            <Text style={[styles.badgeText, { color: colors.success }]}>MILESTONE ACHIEVED</Text>
          </View>
          <NemoMascot mood="happy" size={148} showPulse showShadow showEffects darkSurface={isDark} interactive />
          <Text style={[styles.title, { color: colors.heroDark }]}>You did it!</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{message}</Text>
          <Pressable style={[styles.btn, { backgroundColor: colors.primary }]} onPress={onClose}>
            <Text style={[styles.btnText, { color: colors.onPrimary }]}>Keep Going!</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 28,
    padding: 26,
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  badgeText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.7 },
  title: { fontSize: 26, fontWeight: '800', marginTop: 4 },
  body: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  btn: {
    marginTop: 10,
    width: '100%',
    paddingVertical: 15,
    borderRadius: Radius.full,
    alignItems: 'center',
  },
  btnText: { fontSize: 15, fontWeight: '800' },
});
