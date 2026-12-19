// mobile/src/components/GoogleAuthButton.tsx
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import Svg, { Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { useAuthStore, User } from '../store/authStore';
import { suppressNextAppLock } from './AppLockGate';
import { useTheme } from '../theme/useTheme';
import { Radius } from '../theme/tokens';

WebBrowser.maybeCompleteAuthSession();

const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '';
const GOOGLE_ANDROID_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '';
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '';

const isConfigured =
  Platform.OS === 'android'
    ? Boolean(GOOGLE_ANDROID_CLIENT_ID || GOOGLE_WEB_CLIENT_ID)
    : Platform.OS === 'ios'
    ? Boolean(GOOGLE_IOS_CLIENT_ID || GOOGLE_WEB_CLIENT_ID)
    : Boolean(GOOGLE_WEB_CLIENT_ID);

function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <Path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <Path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
        fill="#FBBC05"
      />
      <Path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </Svg>
  );
}

interface Props {
  label?: string;
  disabled?: boolean;
  onSuccess: (user: User, meta?: { linkedGuest?: boolean; alreadyExists?: boolean }) => Promise<void> | void;
  onError: (message: string) => void;
}

function ConfiguredGoogleButton({ label, disabled, onSuccess, onError }: Props) {
  const { colors } = useTheme();
  const loginWithGoogle = useAuthStore((s) => s.loginWithGoogle);
  const [busy, setBusy] = useState(false);

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: GOOGLE_WEB_CLIENT_ID || undefined,
    androidClientId: GOOGLE_ANDROID_CLIENT_ID || undefined,
    iosClientId: GOOGLE_IOS_CLIENT_ID || undefined,
    scopes: ['openid', 'profile', 'email'],
  });

  useEffect(() => {
    if (!response) return;
    if (response.type === 'success') {
      const idToken = response.params?.id_token || response.authentication?.idToken;
      const accessToken = response.authentication?.accessToken || response.params?.access_token;
      if (!idToken && !accessToken) {
        onError('Google sign-in did not return a valid token.');
        return;
      }
      setBusy(true);
      loginWithGoogle({ id_token: idToken || undefined, access_token: accessToken || undefined })
        .then((res) =>
          onSuccess(res.user, {
            linkedGuest: res.linkedGuest,
            alreadyExists: res.alreadyExists,
          })
        )
        .catch((err: any) => onError(err?.message || 'Google sign-in failed.'))
        .finally(() => setBusy(false));
    } else if (response.type === 'error') {
      onError(response.error?.message || 'Google sign-in was interrupted.');
    }
  }, [response, loginWithGoogle, onSuccess, onError]);

  return (
    <Pressable
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: colors.bg, borderColor: colors.border },
        (disabled || busy || !request) && { opacity: 0.65 },
        pressed && { opacity: 0.86 },
      ]}
      disabled={disabled || busy || !request}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onError('');
        suppressNextAppLock(120_000);
        promptAsync();
      }}
      accessibilityRole="button"
      accessibilityLabel={label || 'Continue with Google'}
    >
      {busy ? (
        <ActivityIndicator size="small" color={colors.primary} />
      ) : (
        <View style={styles.inner}>
          <GoogleLogo size={18} />
          <Text style={[styles.text, { color: colors.heroDark }]}>
            {label || 'Continue with Google'}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function GoogleAuthButton(props: Props) {
  const { colors } = useTheme();

  if (!isConfigured) {
    return (
      <Pressable
        style={({ pressed }) => [
          styles.btn,
          { backgroundColor: colors.bg, borderColor: colors.border },
          props.disabled && { opacity: 0.65 },
          pressed && { opacity: 0.86 },
        ]}
        disabled={props.disabled}
        onPress={() => {
          Haptics.selectionAsync().catch(() => {});
          props.onError(
            'Add EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID / EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID to mobile/.env (or eas.json) to activate Google Sign-In.'
          );
        }}
        accessibilityRole="button"
        accessibilityLabel={props.label || 'Continue with Google'}
      >
        <View style={styles.inner}>
          <GoogleLogo size={18} />
          <Text style={[styles.text, { color: colors.heroDark }]}>
            {props.label || 'Continue with Google'}
          </Text>
        </View>
      </Pressable>
    );
  }

  return <ConfiguredGoogleButton {...props} />;
}

const styles = StyleSheet.create({
  btn: {
    width: '100%',
    paddingVertical: 13.5,
    paddingHorizontal: 16,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  text: {
    fontSize: 14.5,
    fontWeight: '700',
  },
});
