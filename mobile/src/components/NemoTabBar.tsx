// mobile/src/components/NemoTabBar.tsx
import React, { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Home, PieChart, Settings, Wallet } from 'lucide-react-native';
import { NEMO_ASSETS } from './NemoMascot';
import { playFeedback } from '../services/feedback';
import { useTheme } from '../theme/useTheme';

// Matches Expo Router v58 BottomTabBarProps exactly (no deprecated `navigation` prop)
export interface NemoTabBarProps {
  state: {
    index: number;
    routes: { key: string; name: string }[];
  };
  descriptors: Record<string, { options: { title?: string } }>;
  emitter: {
    emit: (event: {
      type: 'tabPress';
      target: string;
      canPreventDefault: true;
    }) => { defaultPrevented: boolean };
  };
  navigateToTab: (routeKey: string) => void;
  insets: { top: number; right: number; bottom: number; left: number };
}

const TAB_META: Record<string, { label: string; Icon: any }> = {
  home: { label: 'Home', Icon: Home },
  money: { label: 'Money', Icon: Wallet },
  budgets: { label: 'Budgets', Icon: PieChart },
  settings: { label: 'Settings', Icon: Settings },
};

function CenterNemoButton({
  focused,
  onPress,
}: {
  focused: boolean;
  onPress: () => void;
}) {
  const { colors, isDark } = useTheme();
  const pulse = useSharedValue(1);
  const haloOp = useSharedValue(0.2);
  const pressScale = useSharedValue(1);

  useEffect(() => {
    if (focused) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.16, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.0, { duration: 1100, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      haloOp.value = withRepeat(
        withSequence(
          withTiming(0.45, { duration: 1100 }),
          withTiming(0.18, { duration: 1100 })
        ),
        -1,
        true
      );
    } else {
      pulse.value = withTiming(1, { duration: 250 });
      haloOp.value = withTiming(0.14, { duration: 250 });
    }
  }, [focused, pulse, haloOp]);

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: haloOp.value,
  }));

  const btnStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => {
        pressScale.value = withSpring(0.9, { damping: 14 });
      }}
      onPressOut={() => {
        pressScale.value = withSpring(1, { damping: 10 });
      }}
      style={styles.centerSlot}
      accessibilityRole="button"
      accessibilityLabel="Open Nemo AI Assistant"
    >
      <View style={styles.orbWrap}>
        <Animated.View
          style={[
            styles.orbHalo,
            haloStyle,
            { backgroundColor: focused ? colors.primary : '#5EEAD4' },
          ]}
        />
        <Animated.View
          style={[
            styles.orb,
            btnStyle,
            {
              backgroundColor: focused
                ? colors.primary
                : isDark
                ? '#162A44'
                : '#FFFFFF',
              borderColor: focused
                ? isDark
                  ? colors.surface
                  : '#FFFFFF'
                : colors.primary,
            },
          ]}
        >
          <Image
            source={focused ? NEMO_ASSETS.happy : NEMO_ASSETS.idle}
            style={styles.orbMascot}
            contentFit="contain"
          />
        </Animated.View>
      </View>
      <Text style={[styles.label, { color: focused ? colors.heroDark : colors.textMuted }, focused && styles.labelActive]}>Nemo</Text>
    </Pressable>
  );
}

export function NemoTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
}: NemoTabBarProps) {
  const { colors } = useTheme();
  const bottomOffset = Math.max(insets?.bottom || 0, Platform.OS === 'android' ? 12 : 10);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.outer, { paddingBottom: bottomOffset }]}
    >
      <View
        style={[
          styles.bar,
          { backgroundColor: colors.tabBarBg, borderColor: colors.tabBarBorder },
        ]}
      >
        {state.routes.map((route, index) => {
          const isFocused = state.index === index;
          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              playFeedback('tap');
              navigateToTab(route.key);
            }
          };

          if (route.name === 'nemo') {
            return (
              <CenterNemoButton
                key={route.key}
                focused={isFocused}
                onPress={onPress}
              />
            );
          }

          const meta = TAB_META[route.name] || { label: route.name, Icon: Home };
          const IconComponent = meta.Icon;
          const title = descriptors[route.key]?.options?.title || meta.label;

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              style={styles.tabItem}
              accessibilityRole="button"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={title}
            >
              <View style={[styles.iconPill, isFocused && { backgroundColor: colors.primarySoft }]}>
                <IconComponent
                  size={20}
                  color={isFocused ? colors.primary : colors.textMuted}
                  strokeWidth={isFocused ? 2.4 : 2}
                />
              </View>
              <Text
                style={[styles.label, { color: isFocused ? colors.heroDark : colors.textMuted }, isFocused && styles.labelActive]}
                numberOfLines={1}
              >
                {title}
              </Text>
              <View style={[styles.activeDot, isFocused && { backgroundColor: colors.primary }]} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    backgroundColor: 'transparent',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 70,
    borderRadius: 26,
    paddingHorizontal: 8,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 22,
    elevation: 14,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    gap: 2,
  },
  iconPill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  labelActive: {
    fontWeight: '800',
  },
  activeDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'transparent',
  },
  centerSlot: {
    flex: 1.08,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 7,
    height: '100%',
  },
  orbWrap: {
    position: 'absolute',
    top: -20,
    alignItems: 'center',
    justifyContent: 'center',
    width: 64,
    height: 64,
  },
  orbHalo: {
    position: 'absolute',
    width: 62,
    height: 62,
    borderRadius: 31,
  },
  orb: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    shadowColor: '#0EA5A4',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 10,
  },
  orbMascot: {
    width: 42,
    height: 42,
  },
});
