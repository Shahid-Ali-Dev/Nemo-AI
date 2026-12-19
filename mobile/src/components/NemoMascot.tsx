// mobile/src/components/NemoMascot.tsx
import React, { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import Svg, { Path } from 'react-native-svg';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/useTheme';
import { ThemeColors } from '../theme/tokens';

export type NemoMood = 'idle' | 'listening' | 'thinking' | 'happy' | 'concerned';

export const NEMO_ASSETS: Record<NemoMood, any> = {
  idle: require('../../assets/nemo/idle.png'),
  listening: require('../../assets/nemo/listening.png'),
  thinking: require('../../assets/nemo/thinking.png'),
  happy: require('../../assets/nemo/happy.png'),
  concerned: require('../../assets/nemo/concerned.png'),
};

const DARK_MOOD_GLOW: Record<NemoMood, string> = {
  idle: '#5EEAD4',
  listening: '#FF8A70',
  thinking: '#A5B4FC',
  happy: '#34D399',
  concerned: '#FBBF24',
};

const getMoodGlow = (colors: ThemeColors, darkSurface: boolean): Record<NemoMood, string> =>
  darkSurface
    ? DARK_MOOD_GLOW
    : {
        idle: colors.primary,
        listening: colors.accent,
        thinking: colors.indigo,
        happy: colors.success,
        concerned: colors.warning,
      };

function SparkleStar({ size = 14, color = '#5EEAD4' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 1L14.8 9.2L23 12L14.8 14.8L12 23L9.2 14.8L1 12L9.2 9.2L12 1Z"
        fill={color}
      />
    </Svg>
  );
}

interface Props {
  mood?: NemoMood;
  size?: number;
  showPulse?: boolean;
  showShadow?: boolean;
  showEffects?: boolean;
  darkSurface?: boolean;
  interactive?: boolean;
  onPress?: () => void;
}

export function NemoMascot({
  mood = 'idle',
  size = 120,
  showPulse = false,
  showShadow = true,
  showEffects = false,
  darkSurface = false,
  interactive = false,
  onPress,
}: Props) {
  const { colors } = useTheme();
  const scaleX = useSharedValue(1);
  const scaleY = useSharedValue(1);
  const rotate = useSharedValue(0);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);

  const pulseScale = useSharedValue(0.92);
  const pulseOpacity = useSharedValue(0);
  const pulse2Scale = useSharedValue(0.92);
  const pulse2Opacity = useSharedValue(0);
  const auraScale = useSharedValue(1);
  const tapBurstScale = useSharedValue(0.6);
  const tapBurstOpacity = useSharedValue(0);

  // Floating accent sparkles/dots
  const fx1Y = useSharedValue(0);
  const fx1Op = useSharedValue(0.75);
  const fx2Y = useSharedValue(0);
  const fx2Op = useSharedValue(0.65);
  const fx3Y = useSharedValue(0);
  const fx3Op = useSharedValue(0.5);

  const playMoodAnimation = useCallback(() => {
    cancelAnimation(scaleX);
    cancelAnimation(scaleY);
    cancelAnimation(rotate);
    cancelAnimation(translateX);
    cancelAnimation(translateY);

    translateX.value = withTiming(0, { duration: 140 });
    rotate.value = withTiming(0, { duration: 140 });

    if (mood === 'idle') {
      // Cozy alive breathing + gentle bob
      scaleY.value = withRepeat(
        withSequence(
          withTiming(1.045, { duration: 1650, easing: Easing.inOut(Easing.ease) }),
          withTiming(0.985, { duration: 1650, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      scaleX.value = withRepeat(
        withSequence(
          withTiming(0.985, { duration: 1650, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.02, { duration: 1650, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      translateY.value = withRepeat(
        withSequence(
          withTiming(-size * 0.035, { duration: 1650, easing: Easing.inOut(Easing.ease) }),
          withTiming(0, { duration: 1650, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      rotate.value = withRepeat(
        withSequence(
          withTiming(-2.2, { duration: 2400, easing: Easing.inOut(Easing.ease) }),
          withTiming(2.2, { duration: 2400, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
    } else if (mood === 'happy') {
      // Joyful looping hop with realistic squash-and-stretch!
      const hopHeight = -size * 0.085;
      translateY.value = withRepeat(
        withSequence(
          withTiming(0, { duration: 130 }),
          withTiming(hopHeight, { duration: 290, easing: Easing.out(Easing.cubic) }),
          withTiming(0, { duration: 270, easing: Easing.in(Easing.cubic) }),
          withTiming(hopHeight * 0.45, { duration: 180, easing: Easing.out(Easing.cubic) }),
          withTiming(0, { duration: 180, easing: Easing.in(Easing.cubic) }),
          withDelay(1100, withTiming(0, { duration: 100 }))
        ),
        -1,
        false
      );
      scaleY.value = withRepeat(
        withSequence(
          withTiming(0.92, { duration: 120 }),
          withTiming(1.08, { duration: 260 }),
          withTiming(0.9, { duration: 160 }),
          withTiming(1.05, { duration: 200 }),
          withTiming(0.96, { duration: 140 }),
          withTiming(1.0, { duration: 220 }),
          withDelay(1050, withTiming(1.0, { duration: 100 }))
        ),
        -1,
        false
      );
      scaleX.value = withRepeat(
        withSequence(
          withTiming(1.07, { duration: 120 }),
          withTiming(0.94, { duration: 260 }),
          withTiming(1.09, { duration: 160 }),
          withTiming(0.96, { duration: 200 }),
          withTiming(1.04, { duration: 140 }),
          withTiming(1.0, { duration: 220 }),
          withDelay(1050, withTiming(1.0, { duration: 100 }))
        ),
        -1,
        false
      );
      rotate.value = withRepeat(
        withSequence(
          withTiming(-5.5, { duration: 220 }),
          withTiming(5.5, { duration: 260 }),
          withTiming(-3, { duration: 180 }),
          withTiming(0, { duration: 200 }),
          withDelay(1290, withTiming(0, { duration: 100 }))
        ),
        -1,
        false
      );
    } else if (mood === 'listening') {
      // Attentive lean + alert rhythmic bob
      scaleX.value = withSpring(1.05, { damping: 12 });
      scaleY.value = withSpring(1.05, { damping: 12 });
      translateY.value = withRepeat(
        withSequence(
          withTiming(-size * 0.04, { duration: 550, easing: Easing.inOut(Easing.ease) }),
          withTiming(0, { duration: 550, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      rotate.value = withRepeat(
        withSequence(
          withTiming(-4.5, { duration: 680, easing: Easing.inOut(Easing.ease) }),
          withTiming(4.5, { duration: 680, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
    } else if (mood === 'thinking') {
      // Curious ponder hover + head tilt
      scaleX.value = withSpring(1.01);
      scaleY.value = withSpring(1.03);
      translateY.value = withRepeat(
        withSequence(
          withTiming(-size * 0.055, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
          withTiming(-size * 0.015, { duration: 1100, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      rotate.value = withRepeat(
        withSequence(
          withTiming(7.5, { duration: 1050, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.5, { duration: 1050, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
    } else if (mood === 'concerned') {
      // Gentle empathetic droop + small shake
      scaleX.value = withSpring(1.02);
      scaleY.value = withSpring(0.96);
      translateY.value = withTiming(size * 0.02, { duration: 300 });
      translateX.value = withSequence(
        withTiming(-5, { duration: 90 }),
        withTiming(5, { duration: 90 }),
        withTiming(-3, { duration: 90 }),
        withTiming(0, { duration: 90 })
      );
    }
  }, [mood, size, scaleX, scaleY, rotate, translateX, translateY]);

  useEffect(() => {
    playMoodAnimation();
  }, [playMoodAnimation]);

  useEffect(() => {
    auraScale.value = withRepeat(
      withSequence(
        withTiming(1.09, { duration: 1900, easing: Easing.inOut(Easing.ease) }),
        withTiming(0.96, { duration: 1900, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      true
    );

    if (showEffects) {
      fx1Y.value = withRepeat(
        withSequence(
          withTiming(-10, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
          withTiming(4, { duration: 1500, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      fx1Op.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 1200 }),
          withTiming(0.35, { duration: 1200 })
        ),
        -1,
        true
      );
      fx2Y.value = withDelay(
        400,
        withRepeat(
          withSequence(
            withTiming(-12, { duration: 1700, easing: Easing.inOut(Easing.ease) }),
            withTiming(2, { duration: 1700, easing: Easing.inOut(Easing.ease) })
          ),
          -1,
          true
        )
      );
      fx2Op.value = withDelay(
        350,
        withRepeat(
          withSequence(
            withTiming(0.95, { duration: 1400 }),
            withTiming(0.25, { duration: 1400 })
          ),
          -1,
          true
        )
      );
      fx3Y.value = withDelay(
        700,
        withRepeat(
          withSequence(
            withTiming(-8, { duration: 1350, easing: Easing.inOut(Easing.ease) }),
            withTiming(5, { duration: 1350, easing: Easing.inOut(Easing.ease) })
          ),
          -1,
          true
        )
      );
      fx3Op.value = withDelay(
        600,
        withRepeat(
          withSequence(
            withTiming(0.9, { duration: 1100 }),
            withTiming(0.2, { duration: 1100 })
          ),
          -1,
          true
        )
      );
    }
  }, [auraScale, showEffects, fx1Y, fx1Op, fx2Y, fx2Op, fx3Y, fx3Op]);

  useEffect(() => {
    const activePulse = showPulse || mood === 'listening' || mood === 'thinking';
    if (activePulse) {
      pulseScale.value = 0.88;
      pulseOpacity.value = darkSurface ? 0.58 : 0.45;
      pulseScale.value = withRepeat(
        withTiming(1.28, { duration: 1450, easing: Easing.out(Easing.ease) }),
        -1,
        false
      );
      pulseOpacity.value = withRepeat(
        withTiming(0, { duration: 1450, easing: Easing.out(Easing.ease) }),
        -1,
        false
      );

      pulse2Scale.value = 0.88;
      pulse2Opacity.value = 0;
      pulse2Scale.value = withDelay(
        680,
        withRepeat(
          withTiming(1.32, { duration: 1450, easing: Easing.out(Easing.ease) }),
          -1,
          false
        )
      );
      pulse2Opacity.value = withDelay(
        680,
        withRepeat(
          withSequence(
            withTiming(darkSurface ? 0.42 : 0.32, { duration: 120 }),
            withTiming(0, { duration: 1330, easing: Easing.out(Easing.ease) })
          ),
          -1,
          false
        )
      );
    } else {
      cancelAnimation(pulseScale);
      cancelAnimation(pulseOpacity);
      cancelAnimation(pulse2Scale);
      cancelAnimation(pulse2Opacity);
      pulseScale.value = withTiming(1, { duration: 200 });
      pulseOpacity.value = withTiming(0, { duration: 200 });
      pulse2Opacity.value = withTiming(0, { duration: 200 });
    }
  }, [mood, showPulse, darkSurface, pulseScale, pulseOpacity, pulse2Scale, pulse2Opacity]);

  const tapResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastMoodRef = useRef<NemoMood>(mood);

  useEffect(() => {
    lastMoodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    return () => {
      if (tapResetTimerRef.current) {
        clearTimeout(tapResetTimerRef.current);
        tapResetTimerRef.current = null;
      }
    };
  }, []);

  const handlePress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (tapResetTimerRef.current) {
      clearTimeout(tapResetTimerRef.current);
      tapResetTimerRef.current = null;
    }

    const moodBeforeTap = lastMoodRef.current;

    // Joyful squish-boop + burst ring (cancel any competing transform loop first)
    cancelAnimation(scaleX);
    cancelAnimation(scaleY);
    cancelAnimation(rotate);

    scaleX.value = withSequence(
      withTiming(1.16, { duration: 90 }),
      withSpring(0.92, { damping: 7, stiffness: 260 }),
      withSpring(1.0, { damping: 10, stiffness: 180 })
    );
    scaleY.value = withSequence(
      withTiming(0.84, { duration: 90 }),
      withSpring(1.12, { damping: 7, stiffness: 260 }),
      withSpring(1.0, { damping: 10, stiffness: 180 })
    );
    rotate.value = withSequence(
      withTiming(-9, { duration: 80 }),
      withTiming(9, { duration: 100 }),
      withSpring(0, { damping: 9 })
    );
    tapBurstScale.value = 0.72;
    tapBurstOpacity.value = 0.75;
    tapBurstScale.value = withTiming(1.28, { duration: 460, easing: Easing.out(Easing.cubic) });
    tapBurstOpacity.value = withTiming(0, { duration: 480, easing: Easing.out(Easing.ease) });

    onPress?.();

    // Only resume the current mood loop if the tap didn't switch mood (mood switch triggers its own effect cleanly)
    tapResetTimerRef.current = setTimeout(() => {
      tapResetTimerRef.current = null;
      if (lastMoodRef.current === moodBeforeTap) {
        playMoodAnimation();
      }
    }, 480);
  };

  const characterStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scaleX: scaleX.value },
      { scaleY: scaleY.value },
      { rotate: `${rotate.value}deg` },
    ],
  }));

  const shadowStyle = useAnimatedStyle(() => {
    // As translateY goes negative (jumping up), shadow shrinks & fades slightly
    const lift = Math.max(0, -translateY.value / (size * 0.12 || 1));
    return {
      transform: [{ scaleX: 1 - lift * 0.25 }, { scaleY: 1 - lift * 0.15 }],
      opacity: (darkSurface ? 0.45 : 0.18) * (1 - lift * 0.42),
    };
  });

  const auraStyle = useAnimatedStyle(() => ({
    transform: [{ scale: auraScale.value }],
  }));

  const ring1Style = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
    opacity: pulseOpacity.value,
  }));

  const ring2Style = useAnimatedStyle(() => ({
    transform: [{ scale: pulse2Scale.value }],
    opacity: pulse2Opacity.value,
  }));

  const tapBurstStyle = useAnimatedStyle(() => ({
    transform: [{ scale: tapBurstScale.value }],
    opacity: tapBurstOpacity.value,
  }));

  const fx1Style = useAnimatedStyle(() => ({
    transform: [{ translateY: fx1Y.value }, { scale: 0.9 + fx1Op.value * 0.2 }],
    opacity: fx1Op.value,
  }));

  const fx2Style = useAnimatedStyle(() => ({
    transform: [{ translateY: fx2Y.value }, { scale: 0.85 + fx2Op.value * 0.25 }],
    opacity: fx2Op.value,
  }));

  const fx3Style = useAnimatedStyle(() => ({
    transform: [{ translateY: fx3Y.value }],
    opacity: fx3Op.value,
  }));

  const glow = getMoodGlow(colors, darkSurface)[mood];
  const sparkleColor = darkSurface ? '#7EF9E8' : glow;
  const accentColor = mood === 'listening' ? '#FF9A80' : mood === 'thinking' ? '#A5B4FC' : '#FCD34D';

  const content = (
    <View style={[styles.container, { width: size, height: size }]}>
      {/* Soft breathing outer aura */}
      <Animated.View
        style={[
          styles.ambientGlow,
          auraStyle,
          {
            width: size * 0.96,
            height: size * 0.96,
            borderRadius: size,
            backgroundColor: darkSurface ? `${glow}30` : `${glow}16`,
          },
        ]}
      />

      {/* Inner core glow on dark hero surfaces */}
      {darkSurface ? (
        <View
          style={[
            styles.ambientGlow,
            {
              width: size * 0.68,
              height: size * 0.68,
              borderRadius: size,
              backgroundColor: `${glow}38`,
            },
          ]}
        />
      ) : null}

      {/* Dual expanding pulse rings */}
      <Animated.View
        style={[
          styles.pulseRing,
          ring1Style,
          { width: size * 0.95, height: size * 0.95, borderRadius: size, borderColor: glow },
        ]}
      />
      <Animated.View
        style={[
          styles.pulseRing,
          ring2Style,
          { width: size * 0.95, height: size * 0.95, borderRadius: size, borderColor: glow },
        ]}
      />

      {/* Tap boop burst ring */}
      <Animated.View
        style={[
          styles.pulseRing,
          tapBurstStyle,
          {
            width: size * 0.92,
            height: size * 0.92,
            borderRadius: size,
            borderColor: sparkleColor,
            borderWidth: 3,
          },
        ]}
      />

      {/* Floating ambient mood sparkles */}
      {showEffects ? (
        <>
          <Animated.View style={[styles.fx, { top: size * 0.04, right: size * 0.02 }, fx1Style]}>
            <SparkleStar size={Math.max(12, size * 0.1)} color={sparkleColor} />
          </Animated.View>
          <Animated.View style={[styles.fx, { top: size * 0.18, left: -size * 0.03 }, fx2Style]}>
            <SparkleStar size={Math.max(9, size * 0.075)} color={accentColor} />
          </Animated.View>
          <Animated.View style={[styles.fx, { bottom: size * 0.24, right: -size * 0.02 }, fx3Style]}>
            <View
              style={{
                width: Math.max(6, size * 0.048),
                height: Math.max(6, size * 0.048),
                borderRadius: 99,
                backgroundColor: darkSurface ? '#7EF9E8' : glow,
              }}
            />
          </Animated.View>
        </>
      ) : null}

      {/* Grounded dynamic contact shadow under Nemo's feet */}
      {showShadow && size >= 64 ? (
        <Animated.View
          style={[
            styles.groundShadow,
            shadowStyle,
            {
              width: size * 0.48,
              height: Math.max(6, size * 0.075),
              bottom: size * 0.08,
              backgroundColor: darkSurface ? '#020617' : '#0F172A',
            },
          ]}
        />
      ) : null}

      {/* Glossy animated Nemo mascot */}
      <Animated.View style={[characterStyle, { width: size, height: size }]}>
        <Image
          source={NEMO_ASSETS[mood]}
          style={{ width: size, height: size }}
          contentFit="contain"
          transition={180}
        />
      </Animated.View>
    </View>
  );

  if (interactive || onPress) {
    return (
      <Pressable onPress={handlePress} hitSlop={10}>
        {content}
      </Pressable>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  ambientGlow: { position: 'absolute' },
  pulseRing: { position: 'absolute', borderWidth: 2 },
  groundShadow: { position: 'absolute', borderRadius: 999 },
  fx: { position: 'absolute', zIndex: 10 },
});
