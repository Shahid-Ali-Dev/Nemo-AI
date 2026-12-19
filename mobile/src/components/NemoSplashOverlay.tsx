// mobile/src/components/NemoSplashOverlay.tsx
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { NEMO_ASSETS } from './NemoMascot';
import { useTheme } from '../theme/useTheme';

const SPLASH_DURATION_MS = 1850;
const EXIT_START_MS = 1480;
const WEB_STYLE_ID = 'nemo-splash-keyframes';

function injectWebKeyframes() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (document.getElementById(WEB_STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = WEB_STYLE_ID;
  style.textContent = `
    @keyframes nemoSplashExit {
      0% { opacity: 1; transform: scale3d(1, 1, 1); }
      100% { opacity: 0; transform: scale3d(1.035, 1.035, 1); }
    }
    @keyframes nemoMascotFloatIn {
      0% { opacity: 0; transform: translate3d(0, 26px, 0) scale3d(0.76, 0.76, 1) rotate(-4deg); }
      38% { opacity: 1; transform: translate3d(0, -10px, 0) scale3d(1.04, 1.04, 1) rotate(2deg); }
      62% { opacity: 1; transform: translate3d(0, 2px, 0) scale3d(0.99, 0.99, 1) rotate(-1deg); }
      82% { opacity: 1; transform: translate3d(0, -5px, 0) scale3d(1.01, 1.01, 1) rotate(0.6deg); }
      100% { opacity: 1; transform: translate3d(0, 0, 0) scale3d(1, 1, 1) rotate(0deg); }
    }
    @keyframes nemoGlowPulse {
      0% { opacity: 0.25; transform: scale3d(0.75, 0.75, 1); }
      45% { opacity: 0.9; transform: scale3d(1.08, 1.08, 1); }
      100% { opacity: 0.75; transform: scale3d(1, 1, 1); }
    }
    @keyframes nemoRippleOne {
      0% { opacity: 0; transform: scale3d(0.6, 0.6, 1); }
      20% { opacity: 0.65; }
      100% { opacity: 0; transform: scale3d(1.72, 1.72, 1); }
    }
    @keyframes nemoRippleTwo {
      0% { opacity: 0; transform: scale3d(0.56, 0.56, 1); }
      22% { opacity: 0.48; }
      100% { opacity: 0; transform: scale3d(1.88, 1.88, 1); }
    }
    @keyframes nemoOrbitSpin {
      0% { opacity: 0; transform: rotate(-40deg) scale3d(0.84, 0.84, 1); }
      25% { opacity: 0.7; }
      100% { opacity: 0.25; transform: rotate(200deg) scale3d(1.04, 1.04, 1); }
    }
    @keyframes nemoSparkleDrift1 {
      0% { opacity: 0; transform: translate3d(0, 14px, 0) scale3d(0.4, 0.4, 1); }
      35% { opacity: 0.95; transform: translate3d(-4px, -6px, 0) scale3d(1.1, 1.1, 1); }
      100% { opacity: 0; transform: translate3d(-10px, -24px, 0) scale3d(0.6, 0.6, 1); }
    }
    @keyframes nemoSparkleDrift2 {
      0% { opacity: 0; transform: translate3d(0, 10px, 0) scale3d(0.3, 0.3, 1); }
      40% { opacity: 0.88; transform: translate3d(6px, -10px, 0) scale3d(1, 1, 1); }
      100% { opacity: 0; transform: translate3d(12px, -28px, 0) scale3d(0.5, 0.5, 1); }
    }
    @keyframes nemoWordmarkReveal {
      0% { opacity: 0; transform: translate3d(0, 14px, 0); letter-spacing: 5.5px; }
      100% { opacity: 1; transform: translate3d(0, 0, 0); letter-spacing: 1.6px; }
    }
    @keyframes nemoTaglineReveal {
      0% { opacity: 0; transform: translate3d(0, 10px, 0); }
      100% { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    @keyframes nemoBarFill {
      0% { transform: scaleX(0); opacity: 0.7; }
      100% { transform: scaleX(1); opacity: 1; }
    }
    @keyframes nemoBarShimmer {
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
          ? 'radial-gradient(circle at 50% 42%, rgba(14,165,164,0.38) 0%, rgba(14,58,74,0.22) 38%, rgba(8,18,36,0) 70%), radial-gradient(circle at 82% 16%, rgba(255,107,74,0.16) 0%, rgba(8,18,36,0) 42%)'
          : 'radial-gradient(circle at 50% 42%, rgba(94,234,212,0.42) 0%, rgba(204,251,241,0.42) 38%, rgba(239,247,251,0) 72%), radial-gradient(circle at 82% 16%, rgba(255,161,140,0.26) 0%, rgba(239,247,251,0) 42%), radial-gradient(circle at 18% 72%, rgba(165,180,252,0.22) 0%, rgba(239,247,251,0) 44%)',
        pointerEvents: exiting ? 'none' : 'auto',
        willChange: 'opacity, transform',
        animation: exiting
          ? 'nemoSplashExit 370ms cubic-bezier(0.22, 1, 0.36, 1) forwards'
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
        {/* Soft breathing radial halo */}
        <div
          style={{
            position: 'absolute',
            width: 164,
            height: 164,
            borderRadius: '50%',
            background:
              'radial-gradient(circle, rgba(94,234,212,0.32) 0%, rgba(14,165,164,0.12) 55%, rgba(14,165,164,0) 78%)',
            willChange: 'transform, opacity',
            animation: 'nemoGlowPulse 1350ms cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}
        />

        {/* Rotating dashed orbital arc */}
        <div
          style={{
            position: 'absolute',
            width: 184,
            height: 184,
            borderRadius: '50%',
            border: isDark ? '1px dashed rgba(94,234,212,0.28)' : '1px dashed rgba(13,148,136,0.24)',
            willChange: 'transform, opacity',
            animation: 'nemoOrbitSpin 1650ms cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}
        />

        {/* Expanding luminous ripples */}
        <div
          style={{
            position: 'absolute',
            width: 146,
            height: 146,
            borderRadius: '50%',
            border: '2px solid rgba(94,234,212,0.75)',
            willChange: 'transform, opacity',
            animation: 'nemoRippleOne 1250ms cubic-bezier(0.16, 1, 0.3, 1) 80ms forwards',
            opacity: 0,
          }}
        />
        <div
          style={{
            position: 'absolute',
            width: 146,
            height: 146,
            borderRadius: '50%',
            border: '1.5px solid rgba(255,138,112,0.65)',
            willChange: 'transform, opacity',
            animation: 'nemoRippleTwo 1250ms cubic-bezier(0.16, 1, 0.3, 1) 260ms forwards',
            opacity: 0,
          }}
        />

        {/* Rising sparkle accents */}
        <div
          style={{
            position: 'absolute',
            top: 26,
            right: 26,
            width: 9,
            height: 9,
            borderRadius: 99,
            backgroundColor: '#7EF9E8',
            boxShadow: '0 0 12px rgba(126,249,232,0.9)',
            opacity: 0,
            animation: 'nemoSparkleDrift1 1150ms cubic-bezier(0.22, 1, 0.36, 1) 280ms forwards',
          }}
        />
        <div
          style={{
            position: 'absolute',
            top: 44,
            left: 22,
            width: 7,
            height: 7,
            borderRadius: 99,
            backgroundColor: '#FF9A80',
            boxShadow: '0 0 10px rgba(255,154,128,0.85)',
            opacity: 0,
            animation: 'nemoSparkleDrift2 1200ms cubic-bezier(0.22, 1, 0.36, 1) 420ms forwards',
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: 34,
            right: 18,
            width: 5,
            height: 5,
            borderRadius: 99,
            backgroundColor: '#FDE68A',
            boxShadow: '0 0 8px rgba(253,230,138,0.8)',
            opacity: 0,
            animation: 'nemoSparkleDrift1 1050ms cubic-bezier(0.22, 1, 0.36, 1) 540ms forwards',
          }}
        />

        {/* Continuous fluid mascot entrance */}
        <div
          style={{
            width: 146,
            height: 146,
            willChange: 'transform, opacity',
            animation: 'nemoMascotFloatIn 1280ms cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}
        >
          <Image
            source={NEMO_ASSETS.happy}
            style={styles.mascotImg}
            contentFit="contain"
          />
        </div>
      </div>

      {/* Cinema-style Wordmark & Tagline */}
      <div
        style={{
          marginTop: 8,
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
            animation: 'nemoWordmarkReveal 680ms cubic-bezier(0.22, 1, 0.36, 1) 180ms forwards',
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
            animation: 'nemoTaglineReveal 600ms cubic-bezier(0.22, 1, 0.36, 1) 340ms forwards',
          }}
        >
          Your money, decoded.
        </div>

        {/* GPU-composited scaleX progress bar with shimmer glint */}
        <div
          style={{
            position: 'relative',
            width: 132,
            height: 3.5,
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
              animation: 'nemoBarFill 1220ms cubic-bezier(0.22, 1, 0.36, 1) 120ms forwards',
              transform: 'scaleX(0)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: 44,
              height: '100%',
              background:
                'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.65) 50%, rgba(255,255,255,0) 100%)',
              willChange: 'transform',
              animation: 'nemoBarShimmer 950ms ease-in-out 280ms 2',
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
  const mascotScale = useRef(new Animated.Value(0.76)).current;
  const mascotY = useRef(new Animated.Value(26)).current;
  const mascotRot = useRef(new Animated.Value(-4)).current;

  const glowOp = useRef(new Animated.Value(0.25)).current;
  const glowScale = useRef(new Animated.Value(0.75)).current;

  const ring1Scale = useRef(new Animated.Value(0.6)).current;
  const ring1Op = useRef(new Animated.Value(0)).current;
  const ring2Scale = useRef(new Animated.Value(0.56)).current;
  const ring2Op = useRef(new Animated.Value(0)).current;

  const textOp = useRef(new Animated.Value(0)).current;
  const textY = useRef(new Animated.Value(14)).current;
  const barScaleX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const smooth = Easing.bezier(0.22, 1, 0.36, 1);

    const anim = Animated.parallel([
      Animated.timing(glowOp, { toValue: 0.8, duration: 750, easing: smooth, useNativeDriver: true }),
      Animated.timing(glowScale, { toValue: 1.05, duration: 1100, easing: smooth, useNativeDriver: true }),

      // Single continuous fluid mascot motion (zero mid-flight interruption)
      Animated.timing(mascotOp, { toValue: 1, duration: 380, easing: smooth, useNativeDriver: true }),
      Animated.sequence([
        Animated.parallel([
          Animated.timing(mascotY, { toValue: -10, duration: 500, easing: smooth, useNativeDriver: true }),
          Animated.timing(mascotScale, { toValue: 1.04, duration: 500, easing: smooth, useNativeDriver: true }),
          Animated.timing(mascotRot, { toValue: 2, duration: 500, easing: smooth, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(mascotY, { toValue: 2, duration: 320, easing: smooth, useNativeDriver: true }),
          Animated.timing(mascotScale, { toValue: 0.99, duration: 320, easing: smooth, useNativeDriver: true }),
          Animated.timing(mascotRot, { toValue: -1, duration: 320, easing: smooth, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(mascotY, { toValue: 0, duration: 380, easing: smooth, useNativeDriver: true }),
          Animated.timing(mascotScale, { toValue: 1, duration: 380, easing: smooth, useNativeDriver: true }),
          Animated.timing(mascotRot, { toValue: 0, duration: 380, easing: smooth, useNativeDriver: true }),
        ]),
      ]),

      // Dual expanding ripples
      Animated.sequence([
        Animated.delay(80),
        Animated.parallel([
          Animated.timing(ring1Scale, { toValue: 1.72, duration: 1200, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.sequence([
            Animated.timing(ring1Op, { toValue: 0.62, duration: 220, useNativeDriver: true }),
            Animated.timing(ring1Op, { toValue: 0, duration: 980, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          ]),
        ]),
      ]),
      Animated.sequence([
        Animated.delay(260),
        Animated.parallel([
          Animated.timing(ring2Scale, { toValue: 1.88, duration: 1200, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.sequence([
            Animated.timing(ring2Op, { toValue: 0.45, duration: 220, useNativeDriver: true }),
            Animated.timing(ring2Op, { toValue: 0, duration: 980, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          ]),
        ]),
      ]),

      // Wordmark & GPU scaleX bar (no layout width recalculation)
      Animated.sequence([
        Animated.delay(200),
        Animated.parallel([
          Animated.timing(textOp, { toValue: 1, duration: 540, easing: smooth, useNativeDriver: true }),
          Animated.timing(textY, { toValue: 0, duration: 540, easing: smooth, useNativeDriver: true }),
        ]),
      ]),
      Animated.sequence([
        Animated.delay(140),
        Animated.timing(barScaleX, { toValue: 1, duration: 1200, easing: smooth, useNativeDriver: true }),
      ]),
    ]);

    const tExit = setTimeout(() => {
      setExiting(true);
      Animated.parallel([
        Animated.timing(rootOp, { toValue: 0, duration: 360, easing: smooth, useNativeDriver: true }),
        Animated.timing(rootScale, { toValue: 1.035, duration: 360, easing: smooth, useNativeDriver: true }),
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
    mascotRot,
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

  const rotateStr = mascotRot.interpolate({
    inputRange: [-10, 10],
    outputRange: ['-10deg', '10deg'],
  });

  const barTranslateX = barScaleX.interpolate({
    inputRange: [0, 1],
    outputRange: [-66, 0],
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
              backgroundColor: isDark ? 'rgba(14,165,164,0.22)' : 'rgba(94,234,212,0.34)',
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
              { rotate: rotateStr },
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
    width: 164,
    height: 164,
    borderRadius: 82,
    backgroundColor: 'rgba(14,165,164,0.22)',
  },
  ring: {
    position: 'absolute',
    width: 146,
    height: 146,
    borderRadius: 73,
    borderWidth: 2,
    borderColor: '#5EEAD4',
  },
  ringAlt: {
    borderColor: '#FF8A70',
    borderWidth: 1.5,
  },
  mascotImg: {
    width: 146,
    height: 146,
  },
  wordmarkWrap: {
    alignItems: 'center',
    marginTop: 8,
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
    width: 132,
    height: 3.5,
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
