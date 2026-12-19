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
import { ArrowLeft, Eye, EyeOff } from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { useAuthStore } from '../../src/store/authStore';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';
import { useOnboardingStore } from '../../src/store/onboardingStore';

export default function SignupScreen() {
  const router = useRouter();
  const { register, pendingOnboarding } = useAuthStore();
  const [fullName, setFullName] = useState((pendingOnboarding?.full_name as string) || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { syncToBackend, resetDraft } = useOnboardingStore();

  const handleSignup = async () => {
    setError('');
    if (!fullName.trim() || !email.trim() || password.length < 6) {
      setError('Fill all fields (password must be at least 6 characters).');
      return;
    }
    try {
      setLoading(true);
      await register(fullName.trim(), email.trim(), password);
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
    <SafeAreaView style={styles.container}>
      <View style={styles.topRow}>
        <Pressable style={styles.backBtn} onPress={() => router.back()}>
          <ArrowLeft size={20} color={Colors.heroDark} />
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
              interactive
            />
          </View>

          <Text style={styles.title}>
            {pendingOnboarding ? 'Save your snapshot' : 'Create your account'}
          </Text>
          <Text style={styles.subtitle}>
            {pendingOnboarding
              ? 'Your Nemo profile is ready. Sign up to unlock your personalized dashboard.'
              : 'Keep your budgets, goals, and Nemo conversations synced everywhere.'}
          </Text>

          <View style={styles.card}>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <Text style={styles.label}>Full Name</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Rahul Sharma"
              placeholderTextColor={Colors.textMuted}
              value={fullName}
              onChangeText={setFullName}
            />

            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              placeholder="you@example.com"
              placeholderTextColor={Colors.textMuted}
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />

            <Text style={styles.label}>Password (6+ chars)</Text>
            <View style={styles.passRow}>
              <TextInput
                style={styles.passInput}
                placeholder="Create a secure password"
                placeholderTextColor={Colors.textMuted}
                secureTextEntry={!showPass}
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={handleSignup}
              />
              <Pressable onPress={() => setShowPass((v) => !v)} hitSlop={8}>
                {showPass ? (
                  <EyeOff size={18} color={Colors.textMuted} />
                ) : (
                  <Eye size={18} color={Colors.textMuted} />
                )}
              </Pressable>
            </View>

            <Pressable style={styles.btn} onPress={handleSignup} disabled={loading}>
              {loading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={styles.btnText}>
                  {pendingOnboarding ? 'Unlock Dashboard' : 'Create Account'}
                </Text>
              )}
            </Pressable>
          </View>

          <Pressable onPress={() => router.replace('/(auth)/login')} style={styles.switchBtn}>
            <Text style={styles.switchText}>
              Already registered? <Text style={styles.link}>Log in</Text>
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  topRow: { paddingHorizontal: Spacing.lg, paddingTop: 8 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  inner: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: Spacing.lg, paddingBottom: 32 },
  mascotWrap: { alignItems: 'center', marginBottom: 8 },
  title: { fontSize: 27, fontWeight: '800', color: Colors.heroDark, textAlign: 'center', letterSpacing: -0.4 },
  subtitle: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center', marginTop: 4, marginBottom: 18, lineHeight: 20 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 10,
    ...Shadow.card,
  },
  label: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary, marginTop: 2 },
  input: {
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    color: Colors.text,
  },
  passRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
  },
  passInput: { flex: 1, paddingVertical: 13, fontSize: 15, color: Colors.text },
  btn: {
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    borderRadius: Radius.full,
    alignItems: 'center',
    marginTop: 8,
  },
  btnText: { color: '#FFF', fontSize: 15.5, fontWeight: '800' },
  errorText: {
    color: Colors.danger,
    backgroundColor: Colors.dangerSoft,
    padding: 11,
    borderRadius: Radius.sm,
    fontSize: 13,
    fontWeight: '600',
  },
  switchBtn: { paddingVertical: 16 },
  switchText: { textAlign: 'center', color: Colors.textSecondary, fontSize: 14 },
  link: { color: Colors.primary, fontWeight: '800' },
});
