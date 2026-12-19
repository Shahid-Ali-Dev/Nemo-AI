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
import { Colors, Radius, Shadow, Spacing } from '../src/theme/tokens';

const SHOWCASE_STATES: {
  mood: NemoMood;
  caption: string;
  accent: string;
}[] = [
  {
    mood: 'happy',
    caption: "Hey! I'm Nemo, your money buddy",
    accent: '#34D399',
  },
  {
    mood: 'listening',
    caption: 'Tell me your income or expenses by voice',
    accent: '#FF8A70',
  },
  {
    mood: 'thinking',
    caption: 'Spotting sneaky subscriptions for you',
    accent: '#A5B4FC',
  },
  {
    mood: 'idle',
    caption: "Tap me anytime — let's plan your month",
    accent: '#5EEAD4',
  },
];

const AI_CAPABILITIES = [
  {
    title: 'Safe-to-spend balance',
    detail: 'Know what you can spend today',
    accent: '#34D399',
    bg: 'rgba(52,211,153,0.14)',
    Icon: CheckCircle2,
  },
  {
    title: 'Subscription spotting',
    detail: 'Catch recurring bills early',
    accent: '#FF8A70',
    bg: 'rgba(255,138,112,0.14)',
    Icon: Repeat,
  },
  {
    title: 'Goals & budget pacing',
    detail: 'Stay on track every week',
    accent: '#5EEAD4',
    bg: 'rgba(94,234,212,0.14)',
    Icon: Target,
  },
];

export default function SplashWelcomeScreen() {
  const router = useRouter();
  const { user, hydrated } = useAuthStore();
  const { height: screenHeight } = useWindowDimensions();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const glowTealId = `glowTeal_${uid}`;
  const glowCoralId = `glowCoral_${uid}`;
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

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/* Atmospheric midnight-teal radial backdrop (CSS on Web to prevent SVG defs glitches on logout) */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.backdropBase,
          Platform.OS === 'web' &&
            ({
              backgroundImage:
                'radial-gradient(ellipse 68% 40% at 50% 28%, rgba(14,165,164,0.42) 0%, rgba(14,58,74,0.28) 52%, rgba(8,18,36,0) 100%), radial-gradient(ellipse 42% 28% at 86% 12%, rgba(255,107,74,0.14) 0%, rgba(8,18,36,0) 100%)',
            } as any),
        ]}
      >
        <Svg width="100%" height="100%">
          {Platform.OS !== 'web' ? (
            <>
              <Defs>
                <RadialGradient id={glowTealId} cx="50%" cy="28%" rx="60%" ry="36%" fx="50%" fy="28%">
                  <Stop offset="0%" stopColor="#0EA5A4" stopOpacity="0.42" />
                  <Stop offset="52%" stopColor="#0E3A4A" stopOpacity="0.28" />
                  <Stop offset="100%" stopColor="#081224" stopOpacity="0" />
                </RadialGradient>
                <RadialGradient id={glowCoralId} cx="86%" cy="12%" rx="38%" ry="24%" fx="86%" fy="12%">
                  <Stop offset="0%" stopColor="#FF6B4A" stopOpacity="0.14" />
                  <Stop offset="100%" stopColor="#081224" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="#081224" />
              <Rect width="100%" height="100%" fill={`url(#${glowTealId})`} />
              <Rect width="100%" height="100%" fill={`url(#${glowCoralId})`} />
            </>
          ) : null}
          <Circle cx="50%" cy="29%" r="108" stroke="rgba(94,234,212,0.12)" strokeWidth="1" fill="none" />
          <Circle cx="50%" cy="29%" r="146" stroke="rgba(255,255,255,0.05)" strokeWidth="1" strokeDasharray="4 8" fill="none" />
        </Svg>
      </View>

      <SafeAreaView style={styles.safe} edges={['top']}>
        {/* Top Brand Bar (dedicated z-layer so stage can never overlap it) */}
        <View style={styles.brandRow}>
          <View style={styles.brandPill}>
            <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#5EEAD4' }} />
            <Text style={styles.brandText}>nemo ai</Text>
          </View>
          <View style={styles.liveChip}>
            <View style={[styles.liveDot, { backgroundColor: current.accent }]} />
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
                darkSurface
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
                    idx === stageIdx && { width: 20, backgroundColor: item.accent },
                  ]}
                />
              ))}
            </View>
          </View>

          {/* Clean Structured Capability List (hidden on compact phones so mascot + speech stay completely clear) */}
          {!isCompact ? (
            <View style={styles.capabilityCard}>
              {AI_CAPABILITIES.map(({ title, detail, accent, bg, Icon }, idx) => (
                <View
                  key={title}
                  style={[
                    styles.capabilityRow,
                    idx > 0 && styles.capabilityRowBorder,
                  ]}
                >
                  <View style={[styles.capabilityIcon, { backgroundColor: bg }]}>
                    <Icon size={15} color={accent} />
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
              {AI_CAPABILITIES.map(({ title, accent, bg, Icon }) => (
                <View key={title} style={styles.compactCapPill}>
                  <View style={[styles.compactCapIcon, { backgroundColor: bg }]}>
                    <Icon size={11} color={accent} />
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
              <View style={[styles.featureIcon, { backgroundColor: Colors.primarySoft }]}>
                <Mic size={16} color={Colors.primary} />
              </View>
              <Text style={styles.featureLabel}>Voice Setup</Text>
            </View>
            <View style={styles.featureTile}>
              <View style={[styles.featureIcon, { backgroundColor: Colors.indigoSoft }]}>
                <FileText size={16} color={Colors.indigo} />
              </View>
              <Text style={styles.featureLabel}>Bank PDF AI</Text>
            </View>
            <View style={styles.featureTile}>
              <View style={[styles.featureIcon, { backgroundColor: Colors.successSoft }]}>
                <TrendingUp size={16} color={Colors.success} />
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
              <ArrowRight size={18} color={Colors.primary} />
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
            <Text style={{ color: Colors.border, fontSize: 13 }}>|</Text>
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
                <ActivityIndicator size="small" color={Colors.primary} />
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#081224' },
  backdropBase: { backgroundColor: '#081224' },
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
    backgroundColor: 'rgba(14,165,164,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.28)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  brandText: {
    color: '#F0FDFA',
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  liveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.07)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  liveText: { color: '#E2E8F0', fontSize: 11, fontWeight: '700' },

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
    backgroundColor: 'rgba(15, 29, 53, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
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
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '700',
  },
  speechBubble: {
    backgroundColor: 'rgba(255,255,255,0.96)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radius.full,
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
    color: Colors.heroDark,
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
    backgroundColor: 'rgba(255,255,255,0.96)',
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
    backgroundColor: 'rgba(255,255,255,0.26)',
  },

  capabilityCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: 'rgba(15, 29, 53, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 4,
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
    borderTopColor: 'rgba(148, 163, 184, 0.12)',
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
    color: '#F1F5F9',
    fontSize: 13,
    fontWeight: '700',
  },
  capabilityDetail: {
    color: '#94A3B8',
    fontSize: 11.5,
    fontWeight: '500',
    marginTop: 1,
  },

  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 16,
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
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  btnArrowWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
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
