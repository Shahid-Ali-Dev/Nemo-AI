// mobile/src/components/NemoMascot.tsx
import React, { useEffect } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSequence,
  Easing,
} from 'react-native-reanimated';
import { Colors } from '../theme/tokens';

export type NemoMood = 'idle' | 'listening' | 'thinking' | 'happy' | 'concerned';

// Set to true once you place idle.webp, listening.webp, thinking.webp, happy.webp, concerned.webp in assets/nemo/
const USE_WEBP_ASSETS = false;

const MOOD_COLORS: Record<NemoMood, string> = {
  idle: Colors.primary,
  listening: Colors.accent,
  thinking: '#6366F1',
  happy: Colors.success,
  concerned: Colors.warning,
};

interface Props {
  mood?: NemoMood;
  size?: number;
  showPulse?: boolean;
}

export function NemoMascot({ mood = 'idle', size = 120, showPulse = false }: Props) {
  const floatY = useSharedValue(0);
  const pulseScale = useSharedValue(1);
  const pulseOpacity = useSharedValue(0.35);

  useEffect(() => {
    floatY.value = withRepeat(
      withSequence(
        withTiming(-6, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
        withTiming(0, { duration: 1500, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      true
    );
  }, [floatY]);

  useEffect(() => {
    if (showPulse || mood === 'listening' || mood === 'thinking') {
      pulseScale.value = withRepeat(
        withTiming(1.32, { duration: 1100, easing: Easing.out(Easing.ease) }),
        -1,
        false
      );
      pulseOpacity.value = withRepeat(
        withTiming(0, { duration: 1100, easing: Easing.out(Easing.ease) }),
        -1,
        false
      );
    } else {
      pulseScale.value = withTiming(1);
      pulseOpacity.value = withTiming(0);
    }
  }, [mood, showPulse, pulseScale, pulseOpacity]);

  const floatStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }],
  }));

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
    opacity: pulseOpacity.value,
  }));

  const getAsset = () => {
    // Uncomment once the 5 WebP files exist in assets/nemo/
    // switch (mood) {
    //   case 'listening': return require('../../assets/nemo/listening.webp');
    //   case 'thinking': return require('../../assets/nemo/thinking.webp');
    //   case 'happy': return require('../../assets/nemo/happy.webp');
    //   case 'concerned': return require('../../assets/nemo/concerned.webp');
    //   default: return require('../../assets/nemo/idle.webp');
    // }
    return null;
  };

  const accent = MOOD_COLORS[mood];

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <Animated.View
        style={[
          styles.pulseRing,
          ringStyle,
          { width: size, height: size, borderRadius: size / 2, borderColor: accent },
        ]}
      />
      <Animated.View style={[floatStyle, { width: size, height: size, alignItems: 'center', justifyContent: 'center' }]}>
        {USE_WEBP_ASSETS && getAsset() ? (
          <Image
            source={getAsset()}
            style={{ width: size, height: size }}
            contentFit="contain"
            autoplay
          />
        ) : (
          <View
            style={[
              styles.fallbackOrb,
              { width: size * 0.86, height: size * 0.86, borderRadius: size / 2, backgroundColor: accent },
            ]}
          >
            <Text style={[styles.fallbackLabel, { fontSize: size * 0.22 }]}>Nemo</Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center' },
  pulseRing: { position: 'absolute', borderWidth: 3 },
  fallbackOrb: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: 'rgba(255,255,255,0.65)',
  },
  fallbackLabel: { color: '#FFFFFF', fontWeight: '800', letterSpacing: 0.5 },
});