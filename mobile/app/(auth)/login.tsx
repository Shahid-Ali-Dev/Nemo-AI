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
import { ArrowLeft, Eye, EyeOff, Sparkles } from 'lucide-react-native';
import { NemoMascot } from '../../src/components/NemoMascot';
import { useAuthStore } from '../../src/store/authStore';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';

export default function LoginScreen() {
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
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
      const user = await login('demo@nemoai.app', 'nemo1234');
      router.replace(user.onboarding_completed ? '/(tabs)/home' : '/(onboarding)');
    } catch (err: any) {
      setError(
        err?.status === 401
          ? 'Demo account is not seeded yet. Run backend/scripts/seed_demo.py or create a new account.'
          : err.message || 'Could not load demo account.'
      );
    } finally {
      setDemoLoading(false);
    }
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
      router.replace(user.onboarding_completed ? '/(tabs)/home' : '/(onboarding)');
    } catch (err: any) {
      setError(err.message || 'Could not log in.');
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
              mood={loading ? 'thinking' : error ? 'concerned' : 'idle'}
              size={118}
              showShadow
              showEffects={!error}
              interactive
            />
          </View>

          <Text style={styles.title}>Welcome back</Text>
          <Text style={styles.subtitle}>Pick up right where you left off with Nemo.</Text>

          <View style={styles.card}>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}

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

            <Text style={styles.label}>Password</Text>
            <View style={styles.passRow}>
              <TextInput
                style={styles.passInput}
                placeholder="Enter your password"
                placeholderTextColor={Colors.textMuted}
                secureTextEntry={!showPass}
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={handleLogin}
              />
              <Pressable onPress={() => setShowPass((v) => !v)} hitSlop={8}>
                {showPass ? (
                  <EyeOff size={18} color={Colors.textMuted} />
                ) : (
                  <Eye size={18} color={Colors.textMuted} />
                )}
              </Pressable>
            </View>

            <Pressable style={styles.btn} onPress={handleLogin} disabled={loading || demoLoading}>
              {loading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={styles.btnText}>Log In</Text>
              )}
            </Pressable>

            <View style={styles.orRow}>
              <View style={styles.orLine} />
              <Text style={styles.orText}>or try instantly</Text>
              <View style={styles.orLine} />
            </View>

            <Pressable
              style={styles.demoBtn}
              onPress={handleDemoLogin}
              disabled={loading || demoLoading}
            >
              {demoLoading ? (
                <ActivityIndicator color={Colors.primary} size="small" />
              ) : (
                <>
                  <Sparkles size={15} color={Colors.primary} />
                  <Text style={styles.demoBtnText}>Explore Demo Account</Text>
                </>
              )}
            </Pressable>
          </View>

          <Pressable onPress={() => router.replace('/(auth)/signup')} style={styles.switchBtn}>
            <Text style={styles.switchText}>
              New to Nemo? <Text style={styles.link}>Create account</Text>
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
  title: { fontSize: 28, fontWeight: '800', color: Colors.heroDark, textAlign: 'center', letterSpacing: -0.4 },
  subtitle: { fontSize: 14.5, color: Colors.textSecondary, textAlign: 'center', marginTop: 4, marginBottom: 18 },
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
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  orLine: { flex: 1, height: 1, backgroundColor: Colors.border },
  orText: { fontSize: 11.5, fontWeight: '600', color: Colors.textMuted },
  demoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: Radius.full,
    marginTop: 4,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    backgroundColor: Colors.primarySoft,
  },
  demoBtnText: { color: Colors.primaryDark, fontSize: 14, fontWeight: '800' },
  switchText: { textAlign: 'center', color: Colors.textSecondary, fontSize: 14 },
  link: { color: Colors.primary, fontWeight: '800' },
});
