// mobile/app/index.tsx
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Svg, { Defs, RadialGradient, Rect, Stop, Circle } from 'react-native-svg';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  Mic,
  Repeat,
  Target,
  TrendingUp,
} from 'lucide-react-native';
import { NemoMascot, NemoMood } from '../src/components/NemoMascot';
import { useAuthStore } from '../src/store/authStore';
import { useTheme } from '../src/theme/useTheme';
import { Radius, Shadow, Spacing, ThemeColors } from '../src/theme/tokens';

const SHOWCASE_STATES: {
  mood: NemoMood;
  caption: string;
  accentLight: string;
  accentDark: string;
}[] = [
  {
    mood: 'happy',
    caption: "Hey! I'm Nemo, your money buddy",
    accentLight: '#059669',
    accentDark: '#34D399',
  },
  {
    mood: 'listening',
    caption: 'Tell me your income or expenses by voice',
    accentLight: '#F06449',
    accentDark: '#FF8A70',
  },
  {
    mood: 'thinking',
    caption: 'Spotting sneaky subscriptions for you',
    accentLight: '#4F46E5',
    accentDark: '#A5B4FC',
  },
  {
    mood: 'idle',
    caption: "Tap me anytime — let's plan your month",
    accentLight: '#0D9488',
    accentDark: '#5EEAD4',
  },
];

const AI_CAPABILITIES = [
  {
    title: 'Safe-to-spend balance',
    detail: 'Know what you can spend today',
    accentLight: '#059669',
    bgLight: 'rgba(5,150,105,0.11)',
    accentDark: '#34D399',
    bgDark: 'rgba(52,211,153,0.14)',
    Icon: CheckCircle2,
  },
  {
    title: 'Subscription spotting',
    detail: 'Catch recurring bills early',
    accentLight: '#E0533C',
    bgLight: 'rgba(240,100,73,0.11)',
    accentDark: '#FF8A70',
    bgDark: 'rgba(255,138,112,0.14)',
    Icon: Repeat,
  },
  {
    title: 'Goals & budget pacing',
    detail: 'Stay on track every week',
    accentLight: '#0D9488',
    bgLight: 'rgba(13,148,136,0.11)',
    accentDark: '#5EEAD4',
    bgDark: 'rgba(94,234,212,0.14)',
    Icon: Target,
  },
];

export default function SplashWelcomeScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { user, hydrated, hasToken, serverStatus, verifySession } = useAuthStore();
  const { height: screenHeight } = useWindowDimensions();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const glowTealId = `glowTeal_${uid}`;
  const glowCoralId = `glowCoral_${uid}`;
  const baseGradId = `welcomeBg_${uid}`;
  const [stageIdx, setStageIdx] = useState(0);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState('');
  const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userInteractedRef = useRef(false);

  const isCompact = screenHeight < 810;
  const isVeryCompact = screenHeight < 690;
  const mascotSize = isVeryCompact ? 96 : isCompact ? 116 : 138;

  useEffect(() => {
    if (!hydrated) return;
    if (user?.onboarding_completed) {
      router.replace('/(tabs)/home');
    } else if (user) {
      router.replace('/(onboarding)');
    }
  }, [hydrated, user, router]);

  useEffect(() => {
    if (autoTimerRef.current) {
      clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    const delayMs = userInteractedRef.current ? 12000 : 4800;
    autoTimerRef.current = setTimeout(() => {
      userInteractedRef.current = false;
      setStageIdx((prev) => (prev + 1) % SHOWCASE_STATES.length);
    }, delayMs);
    return () => {
      if (autoTimerRef.current) {
        clearTimeout(autoTimerRef.current);
        autoTimerRef.current = null;
      }
    };
  }, [stageIdx]);

  const current = SHOWCASE_STATES[stageIdx];

  const handleMascotTap = useCallback(() => {
    userInteractedRef.current = true;
    setStageIdx((prev) => (prev + 1) % SHOWCASE_STATES.length);
  }, []);

  const handleDotPress = useCallback((idx: number) => {
    Haptics.selectionAsync().catch(() => {});
    userInteractedRef.current = true;
    setStageIdx(idx);
  }, []);

  const handleStart = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    router.push('/(onboarding)');
  };

  if (!hydrated || user) {
    return <View style={styles.root} />;
  }

  if (hasToken && !user) {
    const isWaking = serverStatus === 'waking';
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }]}>
        <NemoMascot mood="thinking" size={110} showShadow darkSurface={isDark} />
        <Text style={[styles.headline, { textAlign: 'center', fontSize: 22 }]}>
          {!isWaking ? (
          <Pressable onPress={() => useAuthStore.getState().logout()} hitSlop={8}>
            <Text style={styles.secondaryBtnText}>
              Or <Text style={styles.link}>sign out</Text>
            </Text>
          </Pressable>
        ) : null}
        </Text>
        <Text style={[styles.subtitle, { textAlign: 'center' }]}>
          Your session is saved, but the server took a little longer to start.
        </Text>
        <Pressable
          style={[
            styles.primaryBtn,
            {
              justifyContent: 'center',
              paddingLeft: 28,
              paddingRight: 28,
              minWidth: 190,
              minHeight: 52,
              opacity: isWaking ? 0.7 : 1,
            },
          ]}
          disabled={isWaking}
          onPress={() => verifySession()}
        >
          {isWaking ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={styles.primaryBtnText}>Retry Connection</Text>
          )}
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Atmospheric coastal mint-sky backdrop in light mode / midnight-ocean in dark mode */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.backdropBase,
          Platform.OS === 'web' &&
            ({
              backgroundImage: isDark
                ? 'radial-gradient(ellipse 68% 40% at 50% 28%, rgba(14,165,164,0.42) 0%, rgba(14,58,74,0.28) 52%, rgba(8,18,36,0) 100%), radial-gradient(ellipse 42% 28% at 86% 12%, rgba(255,107,74,0.14) 0%, rgba(8,18,36,0) 100%)'
                : 'radial-gradient(ellipse 76% 48% at 50% 26%, rgba(94,234,212,0.42) 0%, rgba(219,244,242,0.5) 48%, rgba(242,248,252,0) 100%), radial-gradient(ellipse 48% 32% at 88% 10%, rgba(255,161,140,0.26) 0%, rgba(242,248,252,0) 100%), radial-gradient(ellipse 52% 36% at 10% 42%, rgba(165,180,252,0.2) 0%, rgba(242,248,252,0) 100%)',
            } as any),
        ]}
      >
        <Svg width="100%" height="100%">
          {Platform.OS !== 'web' ? (
            <>
              <Defs>
                <RadialGradient id={glowTealId} cx="50%" cy="28%" rx="62%" ry="38%" fx="50%" fy="28%">
                  <Stop offset="0%" stopColor={isDark ? '#0EA5A4' : '#5EEAD4'} stopOpacity={isDark ? '0.42' : '0.42'} />
                  <Stop offset="52%" stopColor={isDark ? '#0E3A4A' : '#CCFBF1'} stopOpacity={isDark ? '0.28' : '0.45'} />
                  <Stop offset="100%" stopColor={isDark ? '#081224' : '#EFF7FB'} stopOpacity="0" />
                </RadialGradient>
                <RadialGradient id={glowCoralId} cx="86%" cy="12%" rx="42%" ry="28%" fx="86%" fy="12%">
                  <Stop offset="0%" stopColor={isDark ? '#FF6B4A' : '#FFA18C'} stopOpacity={isDark ? '0.14' : '0.24'} />
                  <Stop offset="100%" stopColor={isDark ? '#081224' : '#EFF7FB'} stopOpacity="0" />
                </RadialGradient>
                <RadialGradient id={baseGradId} cx="12%" cy="42%" rx="48%" ry="34%" fx="12%" fy="42%">
                  <Stop offset="0%" stopColor={isDark ? '#4F46E5' : '#C7D2FE'} stopOpacity={isDark ? '0.14' : '0.28'} />
                  <Stop offset="100%" stopColor={isDark ? '#081224' : '#EFF7FB'} stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={isDark ? '#081224' : '#EFF7FB'} />
              <Rect width="100%" height="100%" fill={`url(#${glowTealId})`} />
              <Rect width="100%" height="100%" fill={`url(#${glowCoralId})`} />
              <Rect width="100%" height="100%" fill={`url(#${baseGradId})`} />
            </>
          ) : null}
          <Circle cx="50%" cy="29%" r="108" stroke={colors.heroRingStroke} strokeWidth="1" fill="none" />
          <Circle cx="50%" cy="29%" r="146" stroke={colors.heroRingDashStroke} strokeWidth="1" strokeDasharray="4 8" fill="none" />
        </Svg>
      </View>

      <SafeAreaView style={styles.safe} edges={['top']}>
        {/* Top Brand Bar (dedicated z-layer so stage can never overlap it) */}
        <View style={styles.brandRow}>
          <View style={styles.brandPill}>
            <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: isDark ? '#5EEAD4' : colors.primary }} />
            <Text style={styles.brandText}>nemo ai</Text>
          </View>
          <View style={styles.liveChip}>
            <View style={[styles.liveDot, { backgroundColor: isDark ? current.accentDark : current.accentLight }]} />
            <Text style={styles.liveText}>Personal AI</Text>
          </View>
        </View>

        {/* Responsive Bounded Hero Stage */}
        <View style={[styles.stage, isCompact && styles.stageCompact]}>
          <View style={styles.heroCenter}>
            {/* Speech Bubble — constrained inside stage below brandRow */}
            <View style={[styles.speechBubble, isCompact && styles.speechBubbleCompact]}>
              <Text style={[styles.speechText, isCompact && { fontSize: 12 }]} numberOfLines={2}>
                {current.caption}
              </Text>
              <View style={styles.speechTail} />
            </View>

            {/* Interactive Nemo Mascot */}
            <View style={styles.mascotWrap}>
              <NemoMascot
                mood={current.mood}
                size={mascotSize}
                showShadow
                showEffects
                darkSurface={isDark}
                interactive
                onPress={handleMascotTap}
              />
            </View>

            {/* Mood Indicator Dots */}
            <View style={[styles.moodDots, isCompact && { marginBottom: 8 }]}>
              {SHOWCASE_STATES.map((item, idx) => (
                <Pressable
                  key={item.mood}
                  hitSlop={8}
                  onPress={() => handleDotPress(idx)}
                  style={[
                    styles.moodDot,
                    idx === stageIdx && { width: 20, backgroundColor: isDark ? item.accentDark : item.accentLight },
                  ]}
                />
              ))}
            </View>
          </View>

          {/* Clean Structured Capability List (hidden on compact phones so mascot + speech stay completely clear) */}
          {!isCompact ? (
            <View style={styles.capabilityCard}>
              {AI_CAPABILITIES.map(({ title, detail, accentLight, bgLight, accentDark, bgDark, Icon }, idx) => (
                <View
                  key={title}
                  style={[
                    styles.capabilityRow,
                    idx > 0 && styles.capabilityRowBorder,
                  ]}
                >
                  <View style={[styles.capabilityIcon, { backgroundColor: isDark ? bgDark : bgLight }]}>
                    <Icon size={15} color={isDark ? accentDark : accentLight} />
                  </View>
                  <View style={styles.capabilityTextWrap}>
                    <Text style={styles.capabilityTitle} numberOfLines={1}>
                      {title}
                    </Text>
                    <Text style={styles.capabilityDetail} numberOfLines={1}>
                      {detail}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.compactCapsRow}>
              {AI_CAPABILITIES.map(({ title, accentLight, bgLight, accentDark, bgDark, Icon }) => (
                <View key={title} style={styles.compactCapPill}>
                  <View style={[styles.compactCapIcon, { backgroundColor: isDark ? bgDark : bgLight }]}>
                    <Icon size={11} color={isDark ? accentDark : accentLight} />
                  </View>
                  <Text style={styles.compactCapText} numberOfLines={1}>
                    {title.split(' ')[0]}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>
      </SafeAreaView>

      {/* Static Grounded Action Sheet */}
      <View style={styles.sheet}>
        <SafeAreaView edges={['bottom']} style={[styles.sheetInner, isCompact && styles.sheetInnerCompact]}>
          <Text style={[styles.headline, isCompact && { fontSize: 24, lineHeight: 30 }]}>
            Meet Nemo.{'\n'}
            <Text style={styles.headlineAccent}>Your money, decoded.</Text>
          </Text>
          <Text style={[styles.subtitle, isCompact && { fontSize: 13, lineHeight: 19, marginTop: 6 }]}>
            Understand where every paycheck goes, track live budgets, and chat naturally with an AI that knows your numbers.
          </Text>

          <View style={[styles.featureRow, isCompact && { marginTop: 12, marginBottom: 14 }]}>
            <View style={styles.featureTile}>
              <View style={[styles.featureIcon, { backgroundColor: colors.primarySoft }]}>
                <Mic size={16} color={colors.primary} />
              </View>
              <Text style={styles.featureLabel}>Voice Setup</Text>
            </View>
            <View style={styles.featureTile}>
              <View style={[styles.featureIcon, { backgroundColor: colors.indigoSoft }]}>
                <FileText size={16} color={colors.indigo} />
              </View>
              <Text style={styles.featureLabel}>Bank PDF AI</Text>
            </View>
            <View style={styles.featureTile}>
              <View style={[styles.featureIcon, { backgroundColor: colors.successSoft }]}>
                <TrendingUp size={16} color={colors.success} />
              </View>
              <Text style={styles.featureLabel}>Live Insights</Text>
            </View>
          </View>

          <Pressable
            style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.92 }]}
            onPress={handleStart}
          >
            <Text style={styles.primaryBtnText}>Start with Nemo</Text>
            <View style={styles.btnArrowWrap}>
              <ArrowRight size={18} color={colors.primary} />
            </View>
          </Pressable>

          {demoError ? (
            <Text style={styles.demoErrorText}>{demoError}</Text>
          ) : null}

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 12 }}>
            <Pressable onPress={() => router.push('/(auth)/login')} hitSlop={8}>
              <Text style={styles.secondaryBtnText}>
                Have an account? <Text style={styles.link}>Log in</Text>
              </Text>
            </Pressable>
            <Text style={{ color: colors.border, fontSize: 13 }}>|</Text>
            <Pressable
              hitSlop={8}
              disabled={demoLoading}
              onPress={async () => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                setDemoError('');
                try {
                  setDemoLoading(true);
                  const u = await useAuthStore.getState().loginAsGuest({ seedDemo: true });
                  router.replace(u.onboarding_completed ? '/(tabs)/home' : '/(onboarding)');
                } catch (err: any) {
                  setDemoError(err?.message || 'Could not start guest demo. Make sure the Nemo server is running.');
                } finally {
                  setDemoLoading(false);
                }
              }}
            >
              {demoLoading ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Text style={styles.link}>Try Guest Demo</Text>
              )}
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </View>
  );
}

const createStyles = (Colors: ThemeColors, isDark: boolean) => StyleSheet.create({
  root: { flex: 1, backgroundColor: isDark ? '#081224' : '#EFF7FB' },
  backdropBase: { backgroundColor: isDark ? '#081224' : '#EFF7FB' },
  demoErrorText: {
    color: Colors.danger,
    backgroundColor: Colors.dangerSoft,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    marginTop: 10,
  },
  safe: { flex: 1, paddingHorizontal: Spacing.lg },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    marginBottom: 8,
    zIndex: 10,
  },
  brandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: isDark ? 'rgba(14,165,164,0.18)' : 'rgba(255,255,255,0.86)',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(94,234,212,0.28)' : 'rgba(13,148,136,0.2)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  brandText: {
    color: isDark ? '#F0FDFA' : '#0F2942',
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  liveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.8)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,41,66,0.08)',
  },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  liveText: { color: isDark ? '#E2E8F0' : '#3E5B73', fontSize: 11, fontWeight: '700' },

  stage: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 8,
    overflow: 'visible',
  },
  stageCompact: {
    paddingVertical: 4,
    gap: 6,
    justifyContent: 'center',
  },
  heroCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    flexShrink: 0,
  },
  compactCapsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 2,
  },
  compactCapPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: isDark ? 'rgba(15, 29, 53, 0.72)' : 'rgba(255, 255, 255, 0.84)',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(13, 148, 136, 0.16)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  compactCapIcon: {
    width: 18,
    height: 18,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactCapText: {
    color: isDark ? '#E2E8F0' : '#0F2942',
    fontSize: 11,
    fontWeight: '700',
  },
  speechBubble: {
    backgroundColor: isDark ? 'rgba(255,255,255,0.96)' : '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: isDark ? 0 : 1,
    borderColor: isDark ? 'transparent' : 'rgba(13,148,136,0.16)',
    marginBottom: 6,
    position: 'relative',
    maxWidth: '94%',
    ...Shadow.card,
  },
  speechBubbleCompact: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    marginBottom: 4,
  },
  speechText: {
    color: isDark ? '#0F2942' : Colors.heroDark,
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'center',
    flexShrink: 1,
  },
  speechTail: {
    position: 'absolute',
    bottom: -5,
    left: '50%',
    marginLeft: -5,
    width: 10,
    height: 10,
    backgroundColor: isDark ? 'rgba(255,255,255,0.96)' : '#FFFFFF',
    transform: [{ rotate: '45deg' }],
  },
  mascotWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  moodDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
    marginBottom: 14,
  },
  moodDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: isDark ? 'rgba(255,255,255,0.26)' : 'rgba(15,41,66,0.16)',
  },

  capabilityCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: isDark ? 'rgba(15, 29, 53, 0.72)' : 'rgba(255, 255, 255, 0.82)',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(13, 148, 136, 0.16)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 4,
    ...Shadow.card,
  },
  capabilityCardCompact: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 2,
  },
  capabilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  capabilityRowCompact: {
    gap: 10,
    paddingVertical: 6,
  },
  capabilityRowBorder: {
    borderTopWidth: 1,
    borderTopColor: isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 41, 66, 0.06)',
  },
  capabilityIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capabilityTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  capabilityTitle: {
    color: isDark ? '#F1F5F9' : '#0F2942',
    fontSize: 13,
    fontWeight: '700',
  },
  capabilityDetail: {
    color: isDark ? '#94A3B8' : '#5C7A8E',
    fontSize: 11.5,
    fontWeight: '500',
    marginTop: 1,
  },

  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderTopWidth: 1,
    borderTopColor: isDark ? Colors.border : 'rgba(203,231,228,0.7)',
    shadowColor: isDark ? '#020617' : '#0D9488',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: isDark ? 0.28 : 0.08,
    shadowRadius: 20,
    elevation: 14,
  },
  sheetInner: {
    paddingHorizontal: Spacing.lg,
    paddingTop: 22,
    paddingBottom: 12,
  },
  sheetInnerCompact: {
    paddingTop: 16,
    paddingBottom: 8,
  },
  headline: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.heroDark,
    lineHeight: 34,
    letterSpacing: -0.6,
  },
  headlineAccent: {
    color: Colors.primary,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 21,
    color: Colors.textSecondary,
    marginTop: 8,
  },
  featureRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
    marginBottom: 18,
  },
  featureTile: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.bg,
    paddingVertical: 11,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  featureIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.text,
  },
  primaryBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    paddingLeft: 24,
    paddingRight: 12,
    borderRadius: Radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...Shadow.floating,
  },
  primaryBtnText: {
    color: Colors.onPrimary,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  btnArrowWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.onPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtn: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  secondaryBtnText: { color: Colors.textSecondary, fontSize: 13.5, fontWeight: '500' },
  link: { color: Colors.primary, fontWeight: '800' },
});
