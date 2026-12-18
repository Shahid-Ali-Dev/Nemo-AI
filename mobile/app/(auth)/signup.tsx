// mobile/app/(auth)/signup.tsx
import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NemoMascot } from '../../src/components/NemoMascot';
import { useAuthStore } from '../../src/store/authStore';
import { Colors, Radius, Spacing } from '../../src/theme/tokens';
import { useOnboardingStore } from '../../src/store/onboardingStore';

export default function SignupScreen() {
  const router = useRouter();
  const { register, pendingOnboarding } = useAuthStore();
  const [fullName, setFullName] = useState((pendingOnboarding?.full_name as string) || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.inner}>
        <NemoMascot mood={error ? 'concerned' : 'happy'} size={96} />
        <Text style={styles.title}>
          {pendingOnboarding ? 'Save your financial snapshot' : 'Create your account'}
        </Text>
        <Text style={styles.subtitle}>
          {pendingOnboarding
            ? 'Your Nemo profile is ready. Create an account to unlock your dashboard.'
            : 'Keep your budgets, goals, and Nemo conversations synced.'}
        </Text>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <TextInput style={styles.input} placeholder="Full name" placeholderTextColor={Colors.textMuted} value={fullName} onChangeText={setFullName} />
        <TextInput style={styles.input} placeholder="Email address" placeholderTextColor={Colors.textMuted} autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
        <TextInput style={styles.input} placeholder="Password (6+ chars)" placeholderTextColor={Colors.textMuted} secureTextEntry value={password} onChangeText={setPassword} />

        <Pressable style={styles.btn} onPress={handleSignup} disabled={loading}>
          {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.btnText}>Unlock Dashboard</Text>}
        </Pressable>

        <Pressable onPress={() => router.replace('/(auth)/login')}>
          <Text style={styles.switchText}>
            Already registered? <Text style={styles.link}>Log in</Text>
          </Text>
        </Pressable>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  inner: { flex: 1, justifyContent: 'center', paddingHorizontal: Spacing.lg, gap: 14 },
  title: { fontSize: 26, fontWeight: '800', color: Colors.text, marginTop: 8 },
  subtitle: { fontSize: 15, color: Colors.textSecondary, marginBottom: 8 },
  input: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 16,
    paddingVertical: 15,
    fontSize: 15,
    color: Colors.text,
  },
  btn: { backgroundColor: Colors.primary, paddingVertical: 17, borderRadius: Radius.md, alignItems: 'center', marginTop: 6 },
  btnText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  errorText: { color: Colors.danger, backgroundColor: Colors.dangerSoft, padding: 12, borderRadius: Radius.sm, fontSize: 13 },
  switchText: { textAlign: 'center', color: Colors.textSecondary, marginTop: 8 },
  link: { color: Colors.primary, fontWeight: '700' },
});