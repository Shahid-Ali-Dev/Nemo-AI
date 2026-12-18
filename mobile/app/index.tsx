// mobile/app/index.tsx
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Mic, Sparkles, ShieldCheck } from 'lucide-react-native';
import { NemoMascot } from '../src/components/NemoMascot';
import { useAuthStore } from '../src/store/authStore';
import { Colors, Radius, Shadow, Spacing } from '../src/theme/tokens';

export default function SplashWelcomeScreen() {
  const router = useRouter();
  const { user, hydrated } = useAuthStore();

  useEffect(() => {
    if (!hydrated) return;
    if (user?.onboarding_completed) {
      router.replace('/(tabs)/home');
    } else if (user) {
      router.replace('/(onboarding)');
    }
  }, [hydrated, user, router]);

  const handleStart = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // Deferred Auth: experience Nemo onboarding first, sign up before unlocking dashboard
    router.push('/(onboarding)');
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.hero}>
        <View style={styles.badge}>
          <Sparkles size={14} color={Colors.primary} />
          <Text style={styles.badgeText}>Your AI Finance Companion</Text>
        </View>

        <NemoMascot mood="happy" size={168} showPulse />

        <Text style={styles.title}>Meet Nemo.</Text>
        <Text style={styles.subtitle}>
          Know exactly where your paycheck goes, what is safe to spend, and how to grow your savings — just by talking.
        </Text>
      </View>

      <View style={styles.highlights}>
        <View style={styles.pill}>
          <Mic size={16} color={Colors.primary} />
          <Text style={styles.pillText}>2-minute Voice or Manual setup</Text>
        </View>
        <View style={styles.pill}>
          <ShieldCheck size={16} color={Colors.primary} />
          <Text style={styles.pillText}>Bank PDF auto-categorization & live AI actions</Text>
        </View>
      </View>

      <View style={styles.footer}>
        <Pressable style={styles.primaryBtn} onPress={handleStart}>
          <Text style={styles.primaryBtnText}>Start with Nemo</Text>
        </Pressable>

        <Pressable
          style={styles.secondaryBtn}
          onPress={() => router.push('/(auth)/login')}
        >
          <Text style={styles.secondaryBtnText}>
            Already have an account? <Text style={styles.link}>Log in</Text>
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg, paddingHorizontal: Spacing.lg, justifyContent: 'space-between' },
  hero: { alignItems: 'center', marginTop: Spacing.xl },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: Radius.full,
    marginBottom: Spacing.lg,
  },
  badgeText: { color: Colors.primary, fontWeight: '700', fontSize: 13 },
  title: { fontSize: 34, fontWeight: '800', color: Colors.text, marginTop: Spacing.md, letterSpacing: -0.5 },
  subtitle: { fontSize: 16, lineHeight: 24, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.sm },
  highlights: { gap: 10 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.surface,
    padding: 14,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  pillText: { color: Colors.text, fontSize: 14, fontWeight: '600', flex: 1 },
  footer: { marginBottom: Spacing.md, gap: 12 },
  primaryBtn: {
    backgroundColor: Colors.heroDark,
    paddingVertical: 18,
    borderRadius: Radius.md,
    alignItems: 'center',
    ...Shadow.card,
  },
  primaryBtnText: { color: Colors.textOnDark, fontSize: 16, fontWeight: '700' },
  secondaryBtn: { alignItems: 'center', paddingVertical: 8 },
  secondaryBtnText: { color: Colors.textSecondary, fontSize: 14 },
  link: { color: Colors.primary, fontWeight: '700' },
});