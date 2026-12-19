// mobile/app/oauthredirect.tsx
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useAuthStore } from '../src/store/authStore';
import { useTheme } from '../src/theme/useTheme';

WebBrowser.maybeCompleteAuthSession();

export default function OAuthRedirectScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);

  useEffect(() => {
    WebBrowser.maybeCompleteAuthSession();

    // Return immediately to the screen that launched Google Sign-In so its
    // expo-auth-session hook stays mounted and finishes exchanging the code.
    const timer = setTimeout(() => {
      if (router.canGoBack()) {
        router.back();
        return;
      }
      if (!hydrated) return;
      if (user?.onboarding_completed) {
        router.replace('/(tabs)/home');
      } else if (user) {
        router.replace('/(onboarding)');
      } else {
        router.replace('/(auth)/login');
      }
    }, 120);

    return () => clearTimeout(timer);
  }, [router, user, hydrated]);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[styles.label, { color: colors.textSecondary }]}>
        Completing sign-in…
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
  },
});
