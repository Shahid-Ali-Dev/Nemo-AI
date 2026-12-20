// mobile/app/(auth)/forgot-password.tsx
import React, { useEffect, useState } from 'react';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, RefreshCw } from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { OtpCodeInput } from '../../src/components/OtpCodeInput';
import { useAuthStore } from '../../src/store/authStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../../src/theme/tokens';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const { colors, isDark } = useTheme();
  const { forgotPassword, resetPassword } = useAuthStore();

  const [step, setStep] = useState<'email' | 'reset' | 'done'>('email');
  const [email, setEmail] = useState(params.email || '');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleSendCode = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    setError('');
    setInfo('');
    try {
      setLoading(true);
      const res = await forgotPassword(cleanEmail);
      setEmail(cleanEmail);
      setInfo(res.message);
      setCooldown(res.resendCooldownSeconds || 60);
      setStep('reset');
      Haptics.selectionAsync().catch(() => {});
    } catch (err: any) {
      setError(err?.message || 'Could not send reset code.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    setError('');
    setInfo('');
    const cleanCode = code.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Enter the 6-digit code sent to your email.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    try {
      setLoading(true);
      const msg = await resetPassword(email.trim().toLowerCase(), cleanCode, newPassword);
      setInfo(msg);
      setStep('done');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err: any) {
      setError(err?.message || 'Could not reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.topRow}>
        <Pressable
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => (step === 'reset' ? setStep('email') : router.back())}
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
              mood={loading ? 'thinking' : error ? 'concerned' : step === 'done' ? 'happy' : 'idle'}
              size={108}
              showShadow
              showEffects={!error}
              darkSurface={isDark}
              interactive
            />
          </View>

          <Text style={[styles.title, { color: colors.heroDark }]}>
            {step === 'done'
              ? 'Password updated!'
              : step === 'reset'
              ? 'Enter reset code'
              : 'Reset or set password'}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {step === 'done'
              ? 'You can now sign in using your email and new password.'
              : step === 'reset'
              ? `We sent a 6-digit code to ${email}. Enter it along with your new password.`
              : 'Enter your email and we’ll send a 6-digit code. Google users can also use this to set a password.'}
          </Text>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {error ? (
              <Text style={[styles.errorText, { color: colors.danger, backgroundColor: colors.dangerSoft }]}>
                {error}
              </Text>
            ) : null}

            {info && step !== 'done' ? (
              <Text style={[styles.infoText, { color: colors.primaryDark, backgroundColor: colors.primarySoft }]}>
                {info}
              </Text>
            ) : null}

            {step === 'email' ? (
              <>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Email Address</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
                  placeholder="you@example.com"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={email}
                  onChangeText={setEmail}
                  onSubmitEditing={handleSendCode}
                />
                <Pressable
                  style={[styles.btn, { backgroundColor: colors.primary }, loading && { opacity: 0.65 }]}
                  onPress={handleSendCode}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color={colors.onPrimary} />
                  ) : (
                    <Text style={[styles.btnText, { color: colors.onPrimary }]}>Send Reset Code</Text>
                  )}
                </Pressable>
              </>
            ) : null}

            {step === 'reset' ? (
              <>
                <Text style={[styles.label, { color: colors.textSecondary }]}>6-Digit Code</Text>
                <OtpCodeInput
                  value={code}
                  onChange={(next) => {
                    setCode(next);
                    if (error) setError('');
                  }}
                  disabled={loading}
                  accentColor={colors.indigo}
                />

                <Text style={[styles.label, { color: colors.textSecondary }]}>New Password (6+ chars)</Text>
                <View style={[styles.passRow, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                  <TextInput
                    style={[styles.passInput, { color: colors.text }]}
                    placeholder="Choose a strong password"
                    placeholderTextColor={colors.textMuted}
                    secureTextEntry={!showPass}
                    value={newPassword}
                    onChangeText={setNewPassword}
                  />
                  <Pressable onPress={() => setShowPass((v) => !v)} hitSlop={8}>
                    {showPass ? (
                      <EyeOff size={18} color={colors.textMuted} />
                    ) : (
                      <Eye size={18} color={colors.textMuted} />
                    )}
                  </Pressable>
                </View>

                <Text style={[styles.label, { color: colors.textSecondary }]}>Confirm Password</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
                  placeholder="Re-enter new password"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showPass}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  onSubmitEditing={handleReset}
                />

                <Pressable
                  style={[styles.btn, { backgroundColor: colors.primary }, loading && { opacity: 0.65 }]}
                  onPress={handleReset}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color={colors.onPrimary} />
                  ) : (
                    <Text style={[styles.btnText, { color: colors.onPrimary }]}>Update Password</Text>
                  )}
                </Pressable>

                <Pressable
                  style={[styles.resendBtn, cooldown > 0 && { opacity: 0.6 }]}
                  disabled={cooldown > 0 || loading}
                  onPress={handleSendCode}
                >
                  <RefreshCw size={13} color={colors.primary} />
                  <Text style={[styles.resendText, { color: colors.primary }]}>
                    {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
                  </Text>
                </Pressable>
              </>
            ) : null}

            {step === 'done' ? (
              <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
                <View style={[styles.doneBadge, { backgroundColor: colors.successSoft }]}>
                  <CheckCircle2 size={30} color={colors.success} />
                </View>
                <Text style={{ fontSize: 13.5, lineHeight: 20, color: colors.textSecondary, textAlign: 'center' }}>
                  {info || 'Your password has been updated. Google sign-in continues to work too if linked.'}
                </Text>
                <Pressable
                  style={[styles.btn, { backgroundColor: colors.primary, width: '100%' }]}
                  onPress={() => router.replace('/(auth)/login')}
                >
                  <Text style={[styles.btnText, { color: colors.onPrimary }]}>Back to Log In</Text>
                </Pressable>
              </View>
            ) : null}
          </View>

          {step !== 'done' ? (
            <Pressable onPress={() => router.replace('/(auth)/login')} style={styles.switchBtn}>
              <Text style={[styles.switchText, { color: colors.textSecondary }]}>
                Remembered it? <Text style={{ color: colors.primary, fontWeight: '800' }}>Log in</Text>
              </Text>
            </Pressable>
          ) : null}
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
  subtitle: { fontSize: 14, textAlign: 'center', marginTop: 6, marginBottom: 18, lineHeight: 20 },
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
    marginTop: 6,
  },
  btnText: { fontSize: 15.5, fontWeight: '800' },
  errorText: {
    padding: 11,
    borderRadius: Radius.sm,
    fontSize: 13,
    fontWeight: '600',
  },
  infoText: {
    padding: 11,
    borderRadius: Radius.sm,
    fontSize: 12.5,
    fontWeight: '700',
  },
  resendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  resendText: { fontSize: 13, fontWeight: '700' },
  doneBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchBtn: { paddingVertical: 16 },
  switchText: { textAlign: 'center', fontSize: 13.5 },
});
