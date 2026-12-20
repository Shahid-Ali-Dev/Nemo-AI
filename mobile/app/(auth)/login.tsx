// mobile/app/(auth)/login.tsx
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Eye, EyeOff, Play } from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { GoogleAuthButton } from '../../src/components/GoogleAuthButton';
import { useAuthStore } from '../../src/store/authStore';
import { useOnboardingStore } from '../../src/store/onboardingStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../../src/theme/tokens';

export default function LoginScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const login = useAuthStore((s) => s.login);
  const loginAsGuest = useAuthStore((s) => s.loginAsGuest);
  const pendingOnboarding = useAuthStore((s) => s.pendingOnboarding);
  const { syncToBackend, resetDraft } = useOnboardingStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const handleDemoLogin = async () => {
    setError('');
    try {
      setDemoLoading(true);
      const user = await loginAsGuest({ seedDemo: true });
      router.replace(user.onboarding_completed ? '/(tabs)/home' : '/(onboarding)');
    } catch (err: any) {
      setError(err?.message || 'Could not start guest demo account. Make sure the Nemo server is running.');
    } finally {
      setDemoLoading(false);
    }
  };

  const finishLoginRoute = async (user: any) => {
    if (pendingOnboarding) {
      if (!user.onboarding_completed) {
        try {
          const updatedUser = await syncToBackend(true);
          useAuthStore.getState().setUser(updatedUser);
          useAuthStore.getState().setPendingOnboarding(null);
          resetDraft();
          router.replace('/(tabs)/home');
          return;
        } catch {
          // Fall through to onboarding if draft sync fails
        }
      } else {
        // Avoid leaking/overwriting an already-onboarded account with a deferred draft
        useAuthStore.getState().setPendingOnboarding(null);
      }
    }
    router.replace(user.onboarding_completed ? '/(tabs)/home' : '/(onboarding)');
  };

  const handleLogin = async () => {
    setError('');
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    try {
      setLoading(true);
      const user = await login(email.trim(), password);
      await finishLoginRoute(user);
    } catch (err: any) {
      if (err?.data?.code === 'email_not_verified') {
        const targetEmail = err.data.email || email.trim().toLowerCase();
        useAuthStore.getState().resendVerification(targetEmail).catch(() => {});
        router.push({
          pathname: '/(auth)/verify-email',
          params: { email: targetEmail, cooldown: '60' },
        } as any);
        return;
      }
      setError(err.message || 'Could not log in.');
    } finally {
      setLoading(false);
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
              mood={loading ? 'thinking' : error ? 'concerned' : 'idle'}
              size={118}
              showShadow
              showEffects={!error}
              darkSurface={isDark}
              interactive
            />
          </View>

          <Text style={[styles.title, { color: colors.heroDark }]}>Welcome back</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Pick up right where you left off with Nemo.</Text>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {error ? (
              <Text style={[styles.errorText, { color: colors.danger, backgroundColor: colors.dangerSoft }]}>
                {error}
              </Text>
            ) : null}

            <Text style={[styles.label, { color: colors.textSecondary }]}>Email</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
              placeholder="you@example.com"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Password</Text>
            <View style={[styles.passRow, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <TextInput
                style={[styles.passInput, { color: colors.text }]}
                placeholder="Enter your password"
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPass}
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={handleLogin}
              />
              <Pressable onPress={() => setShowPass((v) => !v)} hitSlop={8}>
                {showPass ? (
                  <EyeOff size={18} color={colors.textMuted} />
                ) : (
                  <Eye size={18} color={colors.textMuted} />
                )}
              </Pressable>
            </View>

            <Pressable style={[styles.btn, { backgroundColor: colors.primary }]} onPress={handleLogin} disabled={loading || demoLoading}>
              {loading ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={[styles.btnText, { color: colors.onPrimary }]}>Log In</Text>
              )}
            </Pressable>

            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/(auth)/forgot-password',
                  params: email.trim() ? { email: email.trim() } : {},
                } as any)
              }
              style={{ alignSelf: 'flex-end', paddingTop: 2 }}
              hitSlop={6}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                Forgot or set password?
              </Text>
            </Pressable>

            <View style={styles.orRow}>
              <View style={[styles.orLine, { backgroundColor: colors.border }]} />
              <Text style={[styles.orText, { color: colors.textMuted }]}>or continue with</Text>
              <View style={[styles.orLine, { backgroundColor: colors.border }]} />
            </View>

            <GoogleAuthButton
              disabled={loading || demoLoading}
              onSuccess={(user) => {
                finishLoginRoute(user);
              }}
              onError={setError}
            />

            <Pressable
              style={[styles.demoBtn, { borderColor: colors.primary, backgroundColor: colors.primarySoft }]}
              onPress={handleDemoLogin}
              disabled={loading || demoLoading}
            >
              {demoLoading ? (
                <ActivityIndicator color={colors.primary} size="small" />
              ) : (
                <>
                  <Play size={13} color={colors.primary} fill={colors.primary} />
                  <Text style={[styles.demoBtnText, { color: colors.primaryDark }]}>Continue as Guest (Demo)</Text>
                </>
              )}
            </Pressable>
            <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'center', marginTop: 2 }}>
              Creates an instant local demo account. Connect Google later to sync.
            </Text>
          </View>

          <Pressable onPress={() => router.replace('/(auth)/signup')} style={styles.switchBtn}>
            <Text style={[styles.switchText, { color: colors.textSecondary }]}>
              New to Nemo? <Text style={[styles.link, { color: colors.primary }]}>Create account</Text>
            </Text>
          </Pressable>

          <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'center', lineHeight: 16 }}>
            By continuing, you agree to our{' '}
            <Text
              style={{ color: colors.primary, fontWeight: '700' }}
              onPress={() => router.push({ pathname: '/legal', params: { tab: 'terms' } } as any)}
            >
              Terms
            </Text>{' '}
            &{' '}
            <Text
              style={{ color: colors.primary, fontWeight: '700' }}
              onPress={() => router.push({ pathname: '/legal', params: { tab: 'privacy' } } as any)}
            >
              Privacy Policy
            </Text>
            .
          </Text>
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
  title: { fontSize: 28, fontWeight: '800', textAlign: 'center', letterSpacing: -0.4 },
  subtitle: { fontSize: 14.5, textAlign: 'center', marginTop: 4, marginBottom: 18 },
  card: {
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    gap: 10,
    ...Shadow.card,
  },
  label: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
  },
  passRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
  },
  passInput: { flex: 1, paddingVertical: 13, fontSize: 15 },
  btn: {
    paddingVertical: 16,
    borderRadius: Radius.full,
    alignItems: 'center',
    marginTop: 8,
  },
  btnText: { fontSize: 15.5, fontWeight: '800' },
  errorText: {
    padding: 11,
    borderRadius: Radius.sm,
    fontSize: 13,
    fontWeight: '600',
  },
  switchBtn: { paddingVertical: 16 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  orLine: { flex: 1, height: 1 },
  orText: { fontSize: 11.5, fontWeight: '600' },
  demoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: Radius.full,
    marginTop: 4,
    borderWidth: 1.5,
  },
  demoBtnText: { fontSize: 14, fontWeight: '800' },
  switchText: { textAlign: 'center', fontSize: 14 },
  link: { fontWeight: '800' },
});
