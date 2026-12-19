// mobile/src/components/SkeletonCard.tsx
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/useTheme';
import { Radius } from '../theme/tokens';

function ShimmerBlock({ height, width = '100%', radius = 12, bg }: { height: number; width?: any; radius?: number; bg: string }) {
  const opacity = useSharedValue(0.45);
  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.95, { duration: 750, easing: Easing.inOut(Easing.ease) }),
        withTiming(0.45, { duration: 750, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      true
    );
  }, [opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      style={[
        {
          height,
          width,
          borderRadius: radius,
          backgroundColor: bg,
        },
        style,
      ]}
    />
  );
}

export function DashboardSkeleton() {
  const { colors, isDark } = useTheme();
  const blockBg = isDark ? '#1A2B48' : '#E2E8F0';
  return (
    <View style={[styles.wrap, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <View style={{ gap: 6, flex: 1 }}>
          <ShimmerBlock height={12} width="32%" radius={6} bg={blockBg} />
          <ShimmerBlock height={24} width="52%" radius={8} bg={blockBg} />
        </View>
        <ShimmerBlock height={40} width={40} radius={20} bg={blockBg} />
      </View>
      <ShimmerBlock height={34} width="46%" radius={999} bg={blockBg} />
      <ShimmerBlock height={212} radius={26} bg={blockBg} />
      <View style={styles.row}>
        <ShimmerBlock height={54} width="22%" radius={18} bg={blockBg} />
        <ShimmerBlock height={54} width="22%" radius={18} bg={blockBg} />
        <ShimmerBlock height={54} width="22%" radius={18} bg={blockBg} />
        <ShimmerBlock height={54} width="22%" radius={18} bg={blockBg} />
      </View>
      <View style={styles.row}>
        <ShimmerBlock height={116} width="48%" radius={20} bg={blockBg} />
        <ShimmerBlock height={116} width="48%" radius={20} bg={blockBg} />
      </View>
      <ShimmerBlock height={150} radius={22} bg={blockBg} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 18,
    gap: 15,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, borderRadius: Radius.md },
});
