// mobile/src/components/NemoSplashOverlay.tsx
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { NEMO_ASSETS } from './NemoMascot';
import { useTheme } from '../theme/useTheme';

const SPLASH_DURATION_MS = 1620;
const EXIT_START_MS = 1280;
const WEB_STYLE_ID = 'nemo-splash-keyframes-v2';

function injectWebKeyframes() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const oldEl = document.getElementById('nemo-splash-keyframes');
  if (oldEl) oldEl.remove();
  if (document.getElementById(WEB_STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = WEB_STYLE_ID;
  style.textContent = `
    @keyframes nemoSplashDissolve {
      0% { opacity: 1; transform: scale3d(1, 1, 1); }
      100% { opacity: 0; transform: scale3d(1.018, 1.018, 1); }
    }
    @keyframes nemoIrisReveal {
      0% { opacity: 0; transform: translate3d(0, 8px, 0) scale3d(0.86, 0.86, 1); }
      100% { opacity: 1; transform: translate3d(0, 0, 0) scale3d(1, 1, 1); }
    }
    @keyframes nemoAuraBloom {
      0% { opacity: 0; transform: scale3d(0.7, 0.7, 1); }
      65% { opacity: 0.9; transform: scale3d(1.06, 1.06, 1); }
      100% { opacity: 0.78; transform: scale3d(1, 1, 1); }
    }
    @keyframes nemoHaloRingOne {
      0% { opacity: 0; transform: scale3d(0.76, 0.76, 1); }
      18% { opacity: 0.52; }
      100% { opacity: 0; transform: scale3d(1.68, 1.68, 1); }
    }
    @keyframes nemoHaloRingTwo {
      0% { opacity: 0; transform: scale3d(0.74, 0.74, 1); }
      20% { opacity: 0.36; }
      100% { opacity: 0; transform: scale3d(1.86, 1.86, 1); }
    }
    @keyframes nemoOrbitGlide {
      0% { opacity: 0; transform: rotate(-28deg) scale3d(0.9, 0.9, 1); }
      35% { opacity: 0.5; }
      100% { opacity: 0.2; transform: rotate(92deg) scale3d(1, 1, 1); }
    }
    @keyframes nemoWordmarkFade {
      0% { opacity: 0; transform: translate3d(0, 8px, 0); letter-spacing: 3.4px; }
      100% { opacity: 1; transform: translate3d(0, 0, 0); letter-spacing: 1.6px; }
    }
    @keyframes nemoTaglineFade {
      0% { opacity: 0; transform: translate3d(0, 6px, 0); }
      100% { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    @keyframes nemoBarGlide {
      0% { transform: scaleX(0); opacity: 0.6; }
      100% { transform: scaleX(1); opacity: 1; }
    }
    @keyframes nemoBarSheen {
      0% { transform: translate3d(-110%, 0, 0); }
      100% { transform: translate3d(260%, 0, 0); }
    }
  `;
  document.head.appendChild(style);
}

function WebSplashOverlay({ onDone, isDark }: { onDone?: () => void; isDark: boolean }) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    injectWebKeyframes();
    const tExit = setTimeout(() => setExiting(true), EXIT_START_MS);
    const tDone = setTimeout(() => onDone?.(), SPLASH_DURATION_MS);
    return () => {
      clearTimeout(tExit);
      clearTimeout(tDone);
    };
  }, [onDone]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: isDark ? '#081224' : '#EFF7FB',
        backgroundImage: isDark
          ? 'radial-gradient(circle at 50% 44%, rgba(14,165,164,0.34) 0%, rgba(14,58,74,0.18) 38%, rgba(8,18,36,0) 70%)'
          : 'radial-gradient(circle at 50% 44%, rgba(94,234,212,0.38) 0%, rgba(204,251,241,0.36) 38%, rgba(239,247,251,0) 72%), radial-gradient(circle at 80% 18%, rgba(255,161,140,0.2) 0%, rgba(239,247,251,0) 42%)',
        pointerEvents: exiting ? 'none' : 'auto',
        willChange: 'opacity, transform',
        animation: exiting
          ? 'nemoSplashDissolve 340ms cubic-bezier(0.16, 1, 0.3, 1) forwards'
          : 'none',
      }}
    >
      {/* Hero Mascot Stage */}
      <div
        style={{
          position: 'relative',
          width: 196,
          height: 196,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {/* Soft aurora aura bloom */}
        <div
          style={{
            position: 'absolute',
            width: 168,
            height: 168,
            borderRadius: '50%',
            background:
              'radial-gradient(circle, rgba(94,234,212,0.3) 0%, rgba(14,165,164,0.12) 55%, rgba(14,165,164,0) 78%)',
            willChange: 'transform, opacity',
            animation: 'nemoAuraBloom 1150ms cubic-bezier(0.16, 1, 0.3, 1) forwards',
          }}
        />

        {/* Calm rotating subtle ring */}
        <div
          style={{
            position: 'absolute',
            width: 180,
            height: 180,
            borderRadius: '50%',
            border: isDark ? '1px solid rgba(94,234,212,0.22)' : '1px solid rgba(13,148,136,0.18)',
            borderTopColor: isDark ? 'rgba(94,234,212,0.55)' : 'rgba(13,148,136,0.48)',
            willChange: 'transform, opacity',
            animation: 'nemoOrbitGlide 1450ms cubic-bezier(0.16, 1, 0.3, 1) forwards',
          }}
        />

        {/* Dual serene expanding ripples */}
        <div
          style={{
            position: 'absolute',
            width: 144,
            height: 144,
            borderRadius: '50%',
            border: isDark ? '1.5px solid rgba(94,234,212,0.65)' : '1.5px solid rgba(13,148,136,0.52)',
            willChange: 'transform, opacity',
            animation: 'nemoHaloRingOne 1180ms cubic-bezier(0.16, 1, 0.3, 1) 120ms forwards',
            opacity: 0,
          }}
        />
        <div
          style={{
            position: 'absolute',
            width: 144,
            height: 144,
            borderRadius: '50%',
            border: isDark ? '1px solid rgba(255,138,112,0.5)' : '1px solid rgba(240,100,73,0.42)',
            willChange: 'transform, opacity',
            animation: 'nemoHaloRingTwo 1220ms cubic-bezier(0.16, 1, 0.3, 1) 300ms forwards',
            opacity: 0,
          }}
        />

        {/* Smooth single-curve iris reveal (no bobbing, no wobbling) */}
        <div
          style={{
            width: 146,
            height: 146,
            willChange: 'transform, opacity',
            animation: 'nemoIrisReveal 760ms cubic-bezier(0.16, 1, 0.3, 1) forwards',
          }}
        >
          <Image
            source={NEMO_ASSETS.happy}
            style={styles.mascotImg}
            contentFit="contain"
          />
        </div>
      </div>

      {/* Wordmark & Tagline */}
      <div
        style={{
          marginTop: 10,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <div
          style={{
            color: isDark ? '#F0FDFA' : '#0F2942',
            fontSize: 30,
            fontWeight: 800,
            fontFamily:
              'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            textTransform: 'uppercase',
            opacity: 0,
            willChange: 'transform, opacity',
            animation: 'nemoWordmarkFade 620ms cubic-bezier(0.16, 1, 0.3, 1) 180ms forwards',
          }}
        >
          nemo ai
        </div>
        <div
          style={{
            color: isDark ? '#94A3B8' : '#4E6A80',
            fontSize: 13.5,
            fontWeight: 600,
            fontFamily:
              'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            marginTop: 6,
            opacity: 0,
            willChange: 'transform, opacity',
            animation: 'nemoTaglineFade 540ms cubic-bezier(0.16, 1, 0.3, 1) 300ms forwards',
          }}
        >
          Your money, decoded.
        </div>

        <div
          style={{
            position: 'relative',
            width: 128,
            height: 3,
            borderRadius: 99,
            backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,41,66,0.1)',
            marginTop: 22,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              borderRadius: 99,
              background: 'linear-gradient(90deg, #0EA5A4 0%, #5EEAD4 70%, #FF9A80 100%)',
              transformOrigin: 'left center',
              willChange: 'transform, opacity',
              animation: 'nemoBarGlide 1080ms cubic-bezier(0.16, 1, 0.3, 1) 120ms forwards',
              transform: 'scaleX(0)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: 40,
              height: '100%',
              background:
                'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.6) 50%, rgba(255,255,255,0) 100%)',
              willChange: 'transform',
              animation: 'nemoBarSheen 920ms ease-in-out 260ms 1',
            }}
          />
        </div>
      </div>
    </div>
  );
}

function NativeSplashOverlay({ onDone, isDark }: { onDone?: () => void; isDark: boolean }) {
  const [exiting, setExiting] = useState(false);

  const rootOp = useRef(new Animated.Value(1)).current;
  const rootScale = useRef(new Animated.Value(1)).current;

  const mascotOp = useRef(new Animated.Value(0)).current;
  const mascotScale = useRef(new Animated.Value(0.86)).current;
  const mascotY = useRef(new Animated.Value(8)).current;

  const glowOp = useRef(new Animated.Value(0)).current;
  const glowScale = useRef(new Animated.Value(0.72)).current;

  const ring1Scale = useRef(new Animated.Value(0.76)).current;
  const ring1Op = useRef(new Animated.Value(0)).current;
  const ring2Scale = useRef(new Animated.Value(0.74)).current;
  const ring2Op = useRef(new Animated.Value(0)).current;

  const textOp = useRef(new Animated.Value(0)).current;
  const textY = useRef(new Animated.Value(8)).current;
  const barScaleX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const irisEase = Easing.bezier(0.16, 1, 0.3, 1);

    const anim = Animated.parallel([
      // Soft aurora bloom
      Animated.sequence([
        Animated.parallel([
          Animated.timing(glowOp, { toValue: 0.85, duration: 700, easing: irisEase, useNativeDriver: true }),
          Animated.timing(glowScale, { toValue: 1.06, duration: 760, easing: irisEase, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(glowOp, { toValue: 0.72, duration: 480, easing: irisEase, useNativeDriver: true }),
          Animated.timing(glowScale, { toValue: 1, duration: 480, easing: irisEase, useNativeDriver: true }),
        ]),
      ]),

      // Single serene iris reveal — zero bobbing, zero tilt oscillation
      Animated.timing(mascotOp, { toValue: 1, duration: 460, easing: irisEase, useNativeDriver: true }),
      Animated.timing(mascotScale, { toValue: 1, duration: 760, easing: irisEase, useNativeDriver: true }),
      Animated.timing(mascotY, { toValue: 0, duration: 760, easing: irisEase, useNativeDriver: true }),

      // Dual calm expanding halo rings
      Animated.sequence([
        Animated.delay(120),
        Animated.parallel([
          Animated.timing(ring1Scale, { toValue: 1.68, duration: 1120, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.sequence([
            Animated.timing(ring1Op, { toValue: 0.5, duration: 200, useNativeDriver: true }),
            Animated.timing(ring1Op, { toValue: 0, duration: 920, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          ]),
        ]),
      ]),
      Animated.sequence([
        Animated.delay(300),
        Animated.parallel([
          Animated.timing(ring2Scale, { toValue: 1.86, duration: 1160, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.sequence([
            Animated.timing(ring2Op, { toValue: 0.36, duration: 220, useNativeDriver: true }),
            Animated.timing(ring2Op, { toValue: 0, duration: 940, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          ]),
        ]),
      ]),

      // Wordmark & hairline progress bar
      Animated.sequence([
        Animated.delay(180),
        Animated.parallel([
          Animated.timing(textOp, { toValue: 1, duration: 540, easing: irisEase, useNativeDriver: true }),
          Animated.timing(textY, { toValue: 0, duration: 540, easing: irisEase, useNativeDriver: true }),
        ]),
      ]),
      Animated.sequence([
        Animated.delay(120),
        Animated.timing(barScaleX, { toValue: 1, duration: 1080, easing: irisEase, useNativeDriver: true }),
      ]),
    ]);

    const tExit = setTimeout(() => {
      setExiting(true);
      Animated.parallel([
        Animated.timing(rootOp, { toValue: 0, duration: 340, easing: irisEase, useNativeDriver: true }),
        Animated.timing(rootScale, { toValue: 1.018, duration: 340, easing: irisEase, useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (finished) onDone?.();
      });
    }, EXIT_START_MS);

    anim.start();

    return () => {
      clearTimeout(tExit);
      anim.stop();
    };
  }, [
    barScaleX,
    glowOp,
    glowScale,
    mascotOp,
    mascotScale,
    mascotY,
    onDone,
    ring1Op,
    ring1Scale,
    ring2Op,
    ring2Scale,
    rootOp,
    rootScale,
    textOp,
    textY,
  ]);

  const barTranslateX = barScaleX.interpolate({
    inputRange: [0, 1],
    outputRange: [-64, 0],
  });

  return (
    <Animated.View
      pointerEvents={exiting ? 'none' : 'auto'}
      style={[
        StyleSheet.absoluteFill,
        styles.overlay,
        { backgroundColor: isDark ? '#081224' : '#EFF7FB' },
        { opacity: rootOp, transform: [{ scale: rootScale }] },
      ]}
    >
      <View style={styles.mascotStage}>
        <Animated.View
          style={[
            styles.softGlow,
            {
              backgroundColor: isDark ? 'rgba(14,165,164,0.22)' : 'rgba(94,234,212,0.3)',
              opacity: glowOp,
              transform: [{ scale: glowScale }],
            },
          ]}
        />
        <Animated.View
          style={[styles.ring, { borderColor: isDark ? '#5EEAD4' : '#0D9488', opacity: ring1Op, transform: [{ scale: ring1Scale }] }]}
        />
        <Animated.View
          style={[styles.ring, styles.ringAlt, { borderColor: isDark ? '#FF8A70' : '#F06449', opacity: ring2Op, transform: [{ scale: ring2Scale }] }]}
        />
        <Animated.View
          style={{
            opacity: mascotOp,
            transform: [
              { translateY: mascotY },
              { scale: mascotScale },
            ],
          }}
        >
          <Image source={NEMO_ASSETS.happy} style={styles.mascotImg} contentFit="contain" />
        </Animated.View>
      </View>

      <Animated.View style={[styles.wordmarkWrap, { opacity: textOp, transform: [{ translateY: textY }] }]}>
        <Text style={[styles.brand, { color: isDark ? '#F0FDFA' : '#0F2942' }]}>nemo ai</Text>
        <Text style={[styles.tagline, { color: isDark ? '#94A3B8' : '#4E6A80' }]}>Your money, decoded.</Text>
        <View style={[styles.progressTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,41,66,0.1)' }]}>
          <Animated.View
            style={[
              styles.progressFill,
              {
                backgroundColor: isDark ? '#5EEAD4' : '#0D9488',
                transform: [{ translateX: barTranslateX }, { scaleX: barScaleX }],
              },
            ]}
          />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

export function NemoSplashOverlay({ onDone }: { onDone?: () => void }) {
  const { isDark } = useTheme();
  const [visible, setVisible] = useState(true);

  if (!visible) return null;

  const handleDone = () => {
    setVisible(false);
    onDone?.();
  };

  return Platform.OS === 'web' ? (
    <WebSplashOverlay onDone={handleDone} isDark={isDark} />
  ) : (
    <NativeSplashOverlay onDone={handleDone} isDark={isDark} />
  );
}

const styles = StyleSheet.create({
  overlay: {
    backgroundColor: '#081224',
    zIndex: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mascotStage: {
    width: 196,
    height: 196,
    alignItems: 'center',
    justifyContent: 'center',
  },
  softGlow: {
    position: 'absolute',
    width: 168,
    height: 168,
    borderRadius: 84,
    backgroundColor: 'rgba(14,165,164,0.22)',
  },
  ring: {
    position: 'absolute',
    width: 144,
    height: 144,
    borderRadius: 72,
    borderWidth: 1.5,
    borderColor: '#5EEAD4',
  },
  ringAlt: {
    borderColor: '#FF8A70',
    borderWidth: 1,
  },
  mascotImg: {
    width: 146,
    height: 146,
  },
  wordmarkWrap: {
    alignItems: 'center',
    marginTop: 10,
  },
  brand: {
    color: '#F0FDFA',
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
  tagline: {
    color: '#94A3B8',
    fontSize: 13.5,
    fontWeight: '600',
    marginTop: 6,
  },
  progressTrack: {
    width: 128,
    height: 3,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.12)',
    marginTop: 22,
    overflow: 'hidden',
  },
  progressFill: {
    width: '100%',
    height: '100%',
    borderRadius: 99,
    backgroundColor: '#5EEAD4',
  },
});
