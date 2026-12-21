// mobile/app/_layout.tsx
import React, { useCallback, useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useNotificationDeepLinks } from '../src/services/notifications';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { NemoSplashOverlay } from '../src/components/NemoSplashOverlay';
import { AppLockGate } from '../src/components/AppLockGate';
import { useAuthStore } from '../src/store/authStore';
import { registerUnauthorizedHandler, warmBackend } from '../src/services/api';
import { useTheme } from '../src/theme/useTheme';

// Hold the native launch screen until our root layout paints so there's zero blank flash
if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => {});
}

export default function RootLayout() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const logout = useAuthStore((s) => s.logout);
  const { isDark } = useTheme();
  const router = useRouter();
  useNotificationDeepLinks(router);

  useEffect(() => {
    // Remove harsh squared black browser focus outline on inputs across Web
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const id = 'nemo-web-input-fix';
      if (!document.getElementById(id)) {
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
          input, textarea, select {
            outline: none !important;
            box-shadow: none !important;
          }
          input:focus, textarea:focus, select:focus {
            outline: none !important;
            box-shadow: none !important;
          }
        `;
        document.head.appendChild(style);
      }
    }

    warmBackend();
    hydrate();
    registerUnauthorizedHandler(() => {
      logout();
      router.replace('/(auth)/login');
    });
    return () => registerUnauthorizedHandler(null);
  }, [hydrate, logout, router]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        warmBackend();
        const { user, hasToken, serverStatus, verifySession } = useAuthStore.getState();
        if ((user || hasToken) && serverStatus === 'offline') {
          verifySession();
        }
      }
    });
    return () => sub.remove();
  }, []);

  const handleLayoutRootView = useCallback(() => {
    if (Platform.OS !== 'web') {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }} onLayout={handleLayoutRootView}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AppLockGate>
        <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(onboarding)" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="subscriptions" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="documents" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="notifications" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="notification-settings" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="legal" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="live-voice" options={{ animation: 'slide_from_bottom', presentation: 'fullScreenModal' }} />
          <Stack.Screen name="oauthredirect" options={{ animation: 'none' }} />
        </Stack>
      </AppLockGate>
      <NemoSplashOverlay />
    </GestureHandlerRootView>
  );
}