// mobile/src/components/VoiceWaveform.tsx
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/useTheme';

function Bar({ delay, minH, maxH, color }: { delay: number; minH: number; maxH: number; color: string }) {
  const h = useSharedValue(minH);

  useEffect(() => {
    h.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(maxH, { duration: 320, easing: Easing.inOut(Easing.ease) }),
          withTiming(minH, { duration: 320, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      )
    );
  }, [delay, minH, maxH, h]);

  const animStyle = useAnimatedStyle(() => ({
    height: h.value,
  }));

  return <Animated.View style={[styles.bar, { backgroundColor: color }, animStyle]} />;
}

export function VoiceWaveform() {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      <Bar delay={0} minH={8} maxH={20} color={colors.accent} />
      <Bar delay={110} minH={10} maxH={26} color={colors.accent} />
      <Bar delay={220} minH={8} maxH={22} color={colors.accent} />
      <Bar delay={90} minH={10} maxH={24} color={colors.accent} />
      <Bar delay={180} minH={7} maxH={18} color={colors.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 28,
  },
  bar: {
    width: 3.5,
    borderRadius: 2,
  },
});
