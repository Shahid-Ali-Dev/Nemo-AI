// mobile/app/(auth)/signup.tsx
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
import { ArrowLeft, Check, Eye, EyeOff } from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { GoogleAuthButton } from '../../src/components/GoogleAuthButton';
import { useAuthStore } from '../../src/store/authStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../../src/theme/tokens';
import { useOnboardingStore } from '../../src/store/onboardingStore';

export default function SignupScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { register, pendingOnboarding } = useAuthStore();
  const [fullName, setFullName] = useState((pendingOnboarding?.full_name as string) || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { syncToBackend, resetDraft } = useOnboardingStore();

  const handleSignup = async () => {
    setError('');
    if (!fullName.trim() || !email.trim() || password.length < 6) {
      setError('Fill all fields (password must be at least 6 characters).');
      return;
    }
    if (!acceptedLegal) {
      setError('Please confirm the Terms of Service and Privacy Policy to continue.');
      return;
    }
    try {
      setLoading(true);
      const res = await register(fullName.trim(), email.trim(), password);
      if (res.requiresVerification) {
        router.push({
          pathname: '/(auth)/verify-email',
          params: {
            email: res.email,
            cooldown: String(res.resendCooldownSeconds || 60),
          },
        } as any);
        return;
      }
      if (pendingOnboarding) {
        const updatedUser = await syncToBackend(true);
        useAuthStore.getState().setUser(updatedUser);
        useAuthStore.getState().setPendingOnboarding(null);
        resetDraft();
        router.replace('/(tabs)/home');
      } else {
        router.replace('/(onboarding)');
      }
    } catch (err: any) {
      setError(err.message || 'Could not create account.');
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
              mood={loading ? 'thinking' : error ? 'concerned' : 'happy'}
              size={118}
              showShadow
              showEffects={!error}
              darkSurface={isDark}
              interactive
            />
          </View>

          <Text style={[styles.title, { color: colors.heroDark }]}>
            {pendingOnboarding ? 'Save your snapshot' : 'Create your account'}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {pendingOnboarding
              ? 'Your Nemo profile is ready. Sign up to unlock your personalized dashboard.'
              : 'Keep your budgets, goals, and Nemo conversations synced everywhere.'}
          </Text>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {error ? (
              <Text style={[styles.errorText, { color: colors.danger, backgroundColor: colors.dangerSoft }]}>
                {error}
              </Text>
            ) : null}

            <Text style={[styles.label, { color: colors.textSecondary }]}>Full Name</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
              placeholder="e.g. Rahul Sharma"
              placeholderTextColor={colors.textMuted}
              value={fullName}
              onChangeText={setFullName}
            />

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

            <Text style={[styles.label, { color: colors.textSecondary }]}>Password (6+ chars)</Text>
            <View style={[styles.passRow, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <TextInput
                style={[styles.passInput, { color: colors.text }]}
                placeholder="Create a secure password"
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPass}
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={handleSignup}
              />
              <Pressable onPress={() => setShowPass((v) => !v)} hitSlop={8}>
                {showPass ? (
                  <EyeOff size={18} color={colors.textMuted} />
                ) : (
                  <Eye size={18} color={colors.textMuted} />
                )}
              </Pressable>
            </View>

            <View style={styles.legalRow}>
              <Pressable
                onPress={() => {
                  setAcceptedLegal((v) => !v);
                  if (error.includes('Terms of Service')) setError('');
                }}
                hitSlop={8}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: acceptedLegal }}
                style={[
                  styles.checkbox,
                  {
                    backgroundColor: acceptedLegal ? colors.primary : colors.bg,
                    borderColor: acceptedLegal ? colors.primary : colors.border,
                  },
                ]}
              >
                {acceptedLegal ? <Check size={13} color={colors.onPrimary} strokeWidth={3} /> : null}
              </Pressable>
              <Text style={[styles.legalText, { color: colors.textSecondary }]}>
                I agree to the{' '}
                <Text
                  style={[styles.legalLink, { color: colors.primary }]}
                  onPress={() => router.push({ pathname: '/legal', params: { tab: 'terms' } } as any)}
                >
                  Terms of Service
                </Text>{' '}
                and{' '}
                <Text
                  style={[styles.legalLink, { color: colors.primary }]}
                  onPress={() => router.push({ pathname: '/legal', params: { tab: 'privacy' } } as any)}
                >
                  Privacy Policy
                </Text>
                , and understand Nemo provides informational guidance only.
              </Text>
            </View>

            <Pressable
              style={[
                styles.btn,
                { backgroundColor: colors.primary },
                (!acceptedLegal || loading) && { opacity: 0.65 },
              ]}
              onPress={handleSignup}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={[styles.btnText, { color: colors.onPrimary }]}>
                  {pendingOnboarding ? 'Unlock Dashboard' : 'Create Account'}
                </Text>
              )}
            </Pressable>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 }}>
              <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textMuted }}>or</Text>
              <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
            </View>

            <GoogleAuthButton
              disabled={loading || !acceptedLegal}
              onError={setError}
              onSuccess={async (user) => {
                if (pendingOnboarding) {
                  try {
                    const updatedUser = await syncToBackend(true);
                    useAuthStore.getState().setUser(updatedUser);
                    useAuthStore.getState().setPendingOnboarding(null);
                    resetDraft();
                    router.replace('/(tabs)/home');
                    return;
                  } catch (err: any) {
                    setError(err?.message || 'Signed in, but could not sync onboarding draft.');
                  }
                }
                router.replace(user.onboarding_completed ? '/(tabs)/home' : '/(onboarding)');
              }}
            />
          </View>

          <Pressable onPress={() => router.replace('/(auth)/login')} style={styles.switchBtn}>
            <Text style={[styles.switchText, { color: colors.textSecondary }]}>
              Already registered? <Text style={[styles.link, { color: colors.primary }]}>Log in</Text>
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
  subtitle: { fontSize: 14, textAlign: 'center', marginTop: 4, marginBottom: 18, lineHeight: 20 },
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
  legalRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 6,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  legalText: { flex: 1, fontSize: 11.5, lineHeight: 16.5 },
  legalLink: { fontWeight: '800', textDecorationLine: 'underline' },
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
  switchText: { textAlign: 'center', fontSize: 14 },
  link: { fontWeight: '800' },
});
