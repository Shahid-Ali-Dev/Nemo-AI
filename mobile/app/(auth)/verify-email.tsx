// mobile/app/(auth)/verify-email.tsx
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { ArrowLeft, MailCheck, RefreshCw } from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { OtpCodeInput } from '../../src/components/OtpCodeInput';
import { useAuthStore } from '../../src/store/authStore';
import { useOnboardingStore } from '../../src/store/onboardingStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../../src/theme/tokens';

export default function VerifyEmailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string; cooldown?: string }>();
  const { colors, isDark } = useTheme();
  const { verifyEmail, resendVerification, pendingOnboarding } = useAuthStore();
  const { syncToBackend, resetDraft } = useOnboardingStore();

  const email = (params.email || '').trim().toLowerCase();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [cooldown, setCooldown] = useState(() => {
    const parsed = Number(params.cooldown);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 60;
  });

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleVerify = async (submittedCode?: string) => {
    const clean = (submittedCode ?? code).replace(/\D/g, '');
    if (!email) {
      setError('Missing email address. Please go back and sign up again.');
      return;
    }
    if (clean.length !== 6) {
      setError('Enter the 6-digit verification code sent to your email.');
      return;
    }
    setError('');
    setInfo('');
    try {
      setLoading(true);
      const user = await verifyEmail(email, clean);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (pendingOnboarding) {
        try {
          const updatedUser = await syncToBackend(true);
          useAuthStore.getState().setUser(updatedUser);
          useAuthStore.getState().setPendingOnboarding(null);
          resetDraft();
          router.replace('/(tabs)/home');
          return;
        } catch {
          // Fall through to onboarding/home
        }
      }
      router.replace(user.onboarding_completed ? '/(tabs)/home' : '/(onboarding)');
    } catch (err: any) {
      setError(err?.message || 'Could not verify code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending || !email) return;
    setError('');
    setInfo('');
    try {
      setResending(true);
      const res = await resendVerification(email);
      setInfo(res.message);
      setCooldown(res.resendCooldownSeconds || 60);
      setCode('');
      Haptics.selectionAsync().catch(() => {});
    } catch (err: any) {
      setError(err?.message || 'Could not resend verification code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.topRow}>
        <Pressable
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => router.back()}
        >
          <ArrowLeft size={20} color={colors.heroDark} />
        </Pressable>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.inner}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.mascotWrap}>
            <NemoMascot
              mood={loading ? 'thinking' : error ? 'concerned' : 'happy'}
              size={112}
              showShadow
              showEffects={!error}
              darkSurface={isDark}
              interactive
            />
          </View>

          <Text style={[styles.title, { color: colors.heroDark }]}>Verify your email</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            We sent a 6-digit code to{' '}
            <Text style={{ fontWeight: '800', color: colors.heroDark }}>{email || 'your email'}</Text>.
            Enter it below to activate your account.
          </Text>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.pillRow, { backgroundColor: colors.primarySoft }]}>
              <MailCheck size={14} color={colors.primaryDark} />
              <Text style={[styles.pillText, { color: colors.primaryDark }]}>
                Check your inbox (and spam folder)
              </Text>
            </View>

            {error ? (
              <Text style={[styles.errorText, { color: colors.danger, backgroundColor: colors.dangerSoft }]}>
                {error}
              </Text>
            ) : null}

            {info ? (
              <Text style={[styles.infoText, { color: colors.success, backgroundColor: colors.successSoft }]}>
                {info}
              </Text>
            ) : null}

            <OtpCodeInput
              value={code}
              autoFocus
              onChange={(next) => {
                setCode(next);
                if (error) setError('');
              }}
              onComplete={(full) => {
                if (!loading) handleVerify(full);
              }}
              disabled={loading}
            />

            <Pressable
              style={[
                styles.btn,
                { backgroundColor: colors.primary },
                (loading || code.length < 6) && { opacity: 0.6 },
              ]}
              onPress={() => handleVerify()}
              disabled={loading || code.length < 6}
            >
              {loading ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={[styles.btnText, { color: colors.onPrimary }]}>Verify & Continue</Text>
              )}
            </Pressable>

            <Pressable
              style={[styles.resendBtn, (cooldown > 0 || resending) && { opacity: 0.6 }]}
              onPress={handleResend}
              disabled={cooldown > 0 || resending}
            >
              {resending ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <>
                  <RefreshCw size={13} color={colors.primary} />
                  <Text style={[styles.resendText, { color: colors.primary }]}>
                    {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend verification code'}
                  </Text>
                </>
              )}
            </Pressable>
          </View>

          <Pressable onPress={() => router.replace('/(auth)/login')} style={styles.switchBtn}>
            <Text style={[styles.switchText, { color: colors.textSecondary }]}>
              Wrong email? <Text style={{ color: colors.primary, fontWeight: '800' }}>Back to login</Text>
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topRow: { paddingHorizontal: Spacing.lg, paddingTop: 8 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  inner: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: Spacing.lg, paddingBottom: 32 },
  mascotWrap: { alignItems: 'center', marginBottom: 8 },
  title: { fontSize: 27, fontWeight: '800', textAlign: 'center', letterSpacing: -0.4 },
  subtitle: { fontSize: 14, textAlign: 'center', marginTop: 6, marginBottom: 20, lineHeight: 20.5 },
  card: {
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    gap: 14,
    ...Shadow.card,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: Radius.full,
  },
  pillText: { fontSize: 12, fontWeight: '700' },
  errorText: {
    padding: 11,
    borderRadius: Radius.sm,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  infoText: {
    padding: 11,
    borderRadius: Radius.sm,
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  btn: {
    paddingVertical: 16,
    borderRadius: Radius.full,
    alignItems: 'center',
    marginTop: 2,
  },
  btnText: { fontSize: 15.5, fontWeight: '800' },
  resendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  resendText: { fontSize: 13, fontWeight: '700' },
  switchBtn: { paddingVertical: 16 },
  switchText: { textAlign: 'center', fontSize: 13.5 },
});
