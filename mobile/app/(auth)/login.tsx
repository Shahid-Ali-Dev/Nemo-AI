// mobile/app/(auth)/login.tsx
import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NemoMascot } from '../../src/components/NemoMascot';
import { useAuthStore } from '../../src/store/authStore';
import { Colors, Radius, Spacing } from '../../src/theme/tokens';

export default function LoginScreen() {
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    setError('');
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    try {
      setLoading(true);
      const user = await login(email.trim(), password);
      router.replace(user.onboarding_completed ? '/(tabs)/home' : '/(onboarding)');
    } catch (err: any) {
      setError(err.message || 'Could not log in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.inner}>
        <NemoMascot mood={error ? 'concerned' : 'idle'} size={96} />
        <Text style={styles.title}>Welcome back</Text>
        <Text style={styles.subtitle}>Pick up right where you left off with Nemo.</Text>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <TextInput
          style={styles.input}
          placeholder="Email address"
          placeholderTextColor={Colors.textMuted}
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <TextInput
          style={styles.input}
          placeholder="Password"
          placeholderTextColor={Colors.textMuted}
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />

        <Pressable style={styles.btn} onPress={handleLogin} disabled={loading}>
          {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.btnText}>Log In</Text>}
        </Pressable>

        <Pressable onPress={() => router.replace('/(auth)/signup')}>
          <Text style={styles.switchText}>
            New to Nemo? <Text style={styles.link}>Create account</Text>
          </Text>
        </Pressable>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  inner: { flex: 1, justifyContent: 'center', paddingHorizontal: Spacing.lg, gap: 14 },
  title: { fontSize: 28, fontWeight: '800', color: Colors.text, marginTop: 8 },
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
  btn: { backgroundColor: Colors.heroDark, paddingVertical: 17, borderRadius: Radius.md, alignItems: 'center', marginTop: 6 },
  btnText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  errorText: { color: Colors.danger, backgroundColor: Colors.dangerSoft, padding: 12, borderRadius: Radius.sm, fontSize: 13 },
  switchText: { textAlign: 'center', color: Colors.textSecondary, marginTop: 8 },
  link: { color: Colors.primary, fontWeight: '700' },
});