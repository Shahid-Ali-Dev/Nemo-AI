// mobile/app/(tabs)/settings.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  Eye,
  EyeOff,
  FileText,
  Info,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  Mic,
  Moon,
  Pencil,
  Repeat,
  Shield,
  Sliders,
  Smartphone,
  Square,
  Sun,
  Trash2,
  Volume2,
  X,
} from 'lucide-react-native';
import { apiRequest } from '../../src/services/api';
import { playNemoAudio, stopNemoSpeech } from '../../src/services/audio';
import { getStoredAppPin, setStoredAppPin } from '../../src/components/AppLockGate';
import { GoogleAuthButton } from '../../src/components/GoogleAuthButton';
import { FloatingToast, ToastTone } from '../../src/components/FloatingToast';
import { OtpCodeInput } from '../../src/components/OtpCodeInput';
import { playFeedback } from '../../src/services/feedback';
import { useAuthStore } from '../../src/store/authStore';
import { useFinanceStore } from '../../src/store/financeStore';
import { useNotificationStore } from '../../src/store/notificationStore';
import { useOnboardingStore } from '../../src/store/onboardingStore';
import {
  NEMO_VOICE_OPTIONS,
  NemoVoiceId,
  ThemeMode,
  VoiceSttMode,
  useAppPrefsStore,
} from '../../src/store/themeStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../../src/theme/tokens';
import { formatCurrency } from '../../src/utils/format';

const VOICE_PREVIEW_LINES: Record<NemoVoiceId, { text: string; pitch: number }> = {
  'en-US-AnaNeural': {
    text: "Hey there! I'm Nemo, ready to cheer you on with your savings!",
    pitch: 1.24,
  },
  'en-GB-MaisieNeural': {
    text: "Hello! Let's take a quick peek at this month's budget together.",
    pitch: 1.15,
  },
  'en-US-AvaNeural': {
    text: "Hi, I'm Nemo. Let's keep your spending calm, clear, and on track.",
    pitch: 1.02,
  },
  'en-IN-NeerjaExpressiveNeural': {
    text: "Namaste! Ready to plan your monthly budget and track your expenses?",
    pitch: 1.02,
  },
};

interface ProfileSummary {
  age_range?: string;
  employment_status?: string;
  occupation?: string;
  monthly_income?: number;
  current_savings?: number;
  existing_debt?: number;
}

const CURRENCIES: { code: string; label: string }[] = [
  { code: 'INR', label: '₹ Indian Rupee' },
  { code: 'USD', label: '$ US Dollar' },
  { code: 'EUR', label: '€ Euro' },
  { code: 'GBP', label: '£ British Pound' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const { colors, isDark, mode, setMode } = useTheme();
  const {
    hideBalancesDefault,
    setHideBalancesDefault,
    nemoVoice,
    setNemoVoice,
    voiceSttMode,
    setVoiceSttMode,
    soundEnabled,
    setSoundEnabled,
    hapticsEnabled,
    setHapticsEnabled,
  } = useAppPrefsStore();

  const { user, setUser, setPassword, logout } = useAuthStore();
  const fetchDashboard = useFinanceStore((s) => s.fetchDashboard);
  const { prefs, customReminders, fetchPrefs } = useNotificationStore();

  const [profileSummary, setProfileSummary] = useState<ProfileSummary | null>(null);
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [currency, setCurrency] = useState(user?.currency || 'INR');

  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [previewingVoice, setPreviewingVoice] = useState<NemoVoiceId | null>(null);
  const [previewLoadingVoice, setPreviewLoadingVoice] = useState<NemoVoiceId | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'logout' | 'clear_chats' | 'delete_account'>('logout');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const openConfirm = (action: 'logout' | 'clear_chats' | 'delete_account') => {
    setConfirmAction(action);
    setConfirmOpen(true);
  };
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [fxRates, setFxRates] = useState<Record<string, number> | null>(null);

  // Set / Change Password modal state
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currPw, setCurrPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');

  // Scheduled Account Deletion modal state (fixed 30-day grace period)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteMode, setDeleteMode] = useState<'password' | 'code'>('password');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteCode, setDeleteCode] = useState('');
  const [deleteCodeSent, setDeleteCodeSent] = useState(false);
  const [deleteCodeLoading, setDeleteCodeLoading] = useState(false);
  const [deleteCooldown, setDeleteCooldown] = useState(0);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [cancellingDeletion, setCancellingDeletion] = useState(false);

  useEffect(() => {
    if (deleteCooldown <= 0) return;
    const t = setTimeout(() => setDeleteCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [deleteCooldown]);

  useEffect(() => {
    getStoredAppPin().then((p) => setPinEnabled(Boolean(p))).catch(() => {});
  }, []);
  const [fxSource, setFxSource] = useState<string>('');
  const [pendingCurrency, setPendingCurrency] = useState<{ code: string; rate: number | null } | null>(null);
  const [toast, setToast] = useState('');
  const [toastTone, setToastTone] = useState<ToastTone>('success');
  const toastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [googleError, setGoogleError] = useState('');

  useEffect(() => {
    if (!currencyOpen) return;
    apiRequest<{ rates: Record<string, number>; source?: string }>(`/api/finance/fx-rates?base=${currency}`)
      .then((res) => {
        setFxRates(res.rates || null);
        setFxSource(res.source || '');
      })
      .catch(() => {});
  }, [currencyOpen, currency]);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name || '');
      setCurrency(user.currency || 'INR');
    }
  }, [user]);

  const closeVoiceModal = useCallback(() => {
    stopNemoSpeech().catch(() => {});
    setPreviewingVoice(null);
    setPreviewLoadingVoice(null);
    setVoiceModalOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      stopNemoSpeech().catch(() => {});
    };
  }, []);

  const handlePreviewVoice = useCallback(
    async (voiceId: NemoVoiceId) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      if (previewingVoice === voiceId) {
        await stopNemoSpeech();
        setPreviewingVoice(null);
        setPreviewLoadingVoice(null);
        return;
      }

      const sample = VOICE_PREVIEW_LINES[voiceId];
      await stopNemoSpeech();
      setPreviewingVoice(null);
      setPreviewLoadingVoice(voiceId);
      try {
        const res = await apiRequest<{ audio_base64: string | null }>('/api/voice/tts', {
          method: 'POST',
          body: JSON.stringify({ text: sample.text, voice: voiceId }),
        });
        setPreviewLoadingVoice(null);
        setPreviewingVoice(voiceId);
        await playNemoAudio(
          res.audio_base64,
          sample.text,
          () => setPreviewingVoice((curr) => (curr === voiceId ? null : curr)),
          { pitch: sample.pitch, rate: 1.02 }
        );
      } catch {
        setPreviewLoadingVoice(null);
        setPreviewingVoice(voiceId);
        await playNemoAudio(
          null,
          sample.text,
          () => setPreviewingVoice((curr) => (curr === voiceId ? null : curr)),
          { pitch: sample.pitch, rate: 1.02 }
        );
      }
    },
    [previewingVoice]
  );

  const showToast = (msg: string, tone: ToastTone = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastTone(tone);
    setToast(msg);
    toastTimerRef.current = setTimeout(() => setToast(''), 2800);
  };

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      fetchPrefs();
      apiRequest<{ profile: ProfileSummary | null }>('/api/onboarding/profile')
        .then((res) => setProfileSummary(res.profile))
        .catch(() => {});
    }, [fetchPrefs, user])
  );

  const saveProfile = async (
    nextName?: string,
    nextCurr?: string,
    convertOpts?: { convert_amounts: boolean; fx_rate: number | null }
  ) => {
    const cleanName = (nextName ?? fullName).trim();
    const cleanCurr = nextCurr ?? currency;
    if (!cleanName) return;
    try {
      const res = await apiRequest<{ user: any; converted?: boolean }>('/api/settings/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: cleanName,
          currency: cleanCurr,
          convert_amounts: Boolean(convertOpts?.convert_amounts),
          fx_rate: convertOpts?.convert_amounts ? convertOpts.fx_rate : null,
        }),
      });
      setUser(res.user);
      setCurrency(cleanCurr);
      setFullName(cleanName);
      fetchDashboard();
      setPendingCurrency(null);
      setEditProfileOpen(false);
      setCurrencyOpen(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(res.converted ? `Converted all amounts to ${cleanCurr}.` : 'Saved changes.');
    } catch (err: any) {
      showToast(err.message || 'Could not update profile.');
    }
  };

  const executeConfirmedAction = async () => {
    const action = confirmAction;
    setConfirmOpen(false);
    try {
      if (action === 'logout') {
        await handleLogout();
      } else if (action === 'clear_chats') {
        await apiRequest('/api/chat/sessions', { method: 'DELETE' });
        showToast('Conversation history cleared.');
      } else if (action === 'delete_account') {
        await apiRequest('/api/settings/account', { method: 'DELETE' });
        useOnboardingStore.getState().resetDraft();
        await logout();
        router.replace('/');
      }
    } catch (err: any) {
      showToast(err.message || 'Action failed. Please try again.');
    }
  };

  const saveAppPin = async () => {
    const digits = pinDraft.replace(/\D/g, '').slice(0, 4);
    if (digits.length !== 4) {
      showToast('Enter exactly 4 digits for your PIN.');
      return;
    }
    await setStoredAppPin(digits);
    setPinEnabled(true);
    setPinDraft('');
    setPinModalOpen(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    showToast('App Lock PIN enabled.');
  };

  const openPasswordModal = () => {
    setCurrPw('');
    setNewPw('');
    setConfirmPw('');
    setShowPw(false);
    setPwError('');
    setPwModalOpen(true);
  };

  const handleSavePassword = async () => {
    setPwError('');
    const hasPw = user?.has_password !== false;
    if (hasPw && !currPw) {
      setPwError('Enter your current password.');
      return;
    }
    if (newPw.length < 6) {
      setPwError('New password must be at least 6 characters.');
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('Passwords do not match.');
      return;
    }
    try {
      setPwSaving(true);
      const res = await setPassword(newPw, hasPw ? currPw : undefined);
      setPwModalOpen(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(res.message || 'Password updated.');
    } catch (err: any) {
      setPwError(err?.message || 'Could not update password.');
    } finally {
      setPwSaving(false);
    }
  };

  const openDeleteModal = () => {
    if (user?.is_guest) {
      openConfirm('delete_account');
      return;
    }
    setDeleteMode(user?.has_password === false ? 'code' : 'password');
    setDeletePassword('');
    setDeleteCode('');
    setDeleteCodeSent(false);
    setDeleteError('');
    setDeleteModalOpen(true);
  };

  const handleSendDeleteCode = async () => {
    if (deleteCooldown > 0 || deleteCodeLoading) return;
    setDeleteError('');
    try {
      setDeleteCodeLoading(true);
      await apiRequest('/api/settings/account/request-delete-code', { method: 'POST' });
      setDeleteCodeSent(true);
      setDeleteCooldown(60);
      Haptics.selectionAsync().catch(() => {});
    } catch (err: any) {
      setDeleteError(err?.message || 'Could not send confirmation code.');
    } finally {
      setDeleteCodeLoading(false);
    }
  };

  const handleScheduleDeletion = async () => {
    setDeleteError('');
    if (deleteMode === 'password') {
      if (!deletePassword) {
        setDeleteError('Enter your password to confirm deletion.');
        return;
      }
    } else if (deleteCode.replace(/\D/g, '').length !== 6) {
      setDeleteError('Enter the 6-digit confirmation code sent to your email.');
      return;
    }
    try {
      setDeleteSubmitting(true);
      const res = await apiRequest<{
        user?: any;
        message?: string;
        deletion_scheduled_for?: string;
      }>('/api/settings/account/schedule-deletion', {
        method: 'POST',
        body: JSON.stringify({
          ...(deleteMode === 'password'
            ? { password: deletePassword }
            : { code: deleteCode.replace(/\D/g, '') }),
        }),
      });
      if (res.user) setUser(res.user);
      setDeleteModalOpen(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      showToast(res.message || 'Account scheduled for deletion in 30 days.');
    } catch (err: any) {
      setDeleteError(err?.message || 'Could not schedule deletion.');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const handleCancelDeletion = async () => {
    try {
      setCancellingDeletion(true);
      const res = await apiRequest<{ user?: any; message?: string }>(
        '/api/settings/account/cancel-deletion',
        { method: 'POST' }
      );
      if (res.user) setUser(res.user);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(res.message || 'Account deletion cancelled!');
    } catch (err: any) {
      showToast(err?.message || 'Could not cancel deletion.');
    } finally {
      setCancellingDeletion(false);
    }
  };

  const toggleAppPin = async (val: boolean) => {
    if (val) {
      setPinDraft('');
      setPinModalOpen(true);
    } else {
      await setStoredAppPin(null);
      setPinEnabled(false);
      showToast('App Lock PIN removed.');
    }
  };

  const handleLogout = async () => {
    await setStoredAppPin(null);
    useOnboardingStore.getState().resetDraft();
    await logout({ deleteGuest: Boolean(user?.is_guest) });
    router.replace('/');
  };

  const initials = (user?.full_name || 'N')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const activeAlertsCount = [
    prefs.budget_reminders,
    prefs.savings_reminders,
    prefs.spending_alerts,
    prefs.monthly_summary,
  ].filter(Boolean).length;
  const activeCustomCount = customReminders.filter((r) => r.enabled).length;

  const profileSub = profileSummary
    ? `Income ${formatCurrency(profileSummary.monthly_income || 0, currency, { compact: true })} · Saved ${formatCurrency(profileSummary.current_savings || 0, currency, { compact: true })}`
    : 'Review or update onboarding answers';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.title, { color: colors.heroDark }]}>Settings</Text>

        {/* Pending Scheduled Account Deletion Banner */}
        {user?.deletion_scheduled_for ? (
          <View
            style={[
              styles.guestSyncCard,
              {
                backgroundColor: colors.dangerSoft,
                borderColor: isDark ? 'rgba(248,113,113,0.45)' : '#FECACA',
              },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Clock size={16} color={colors.danger} />
              <Text style={[styles.guestSyncTitle, { color: colors.danger }]}>
                Account deletion scheduled
              </Text>
            </View>
            <Text style={[styles.guestSyncSub, { color: colors.heroDark }]}>
              Your account and data are set to be permanently erased on{' '}
              <Text style={{ fontWeight: '800' }}>
                {new Date(user.deletion_scheduled_for).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </Text>
              . Cancel now to keep everything safe.
            </Text>
            <Pressable
              style={[
                styles.saveBtn,
                { backgroundColor: colors.primary, marginTop: 4, paddingVertical: 11 },
                cancellingDeletion && { opacity: 0.7 },
              ]}
              disabled={cancellingDeletion}
              onPress={handleCancelDeletion}
            >
              {cancellingDeletion ? (
                <ActivityIndicator color={colors.onPrimary} size="small" />
              ) : (
                <Text style={[styles.saveBtnText, { color: colors.onPrimary, fontSize: 13.5 }]}>
                  Cancel Deletion & Keep Account
                </Text>
              )}
            </Pressable>
          </View>
        ) : null}

        {/* Clean Account Identity Card (airy white in light mode, sleek slate in dark mode) */}
        <Pressable
          style={[
            styles.accountCard,
            {
              backgroundColor: colors.surface,
              borderColor: isDark ? colors.border : colors.bannerTealBorder,
            },
          ]}
          onPress={() => setEditProfileOpen(true)}
        >
          <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
            <Text style={[styles.avatarText, { color: colors.onPrimary }]}>{initials}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={[styles.accountName, { color: colors.heroDark }]} numberOfLines={1}>
                {user?.full_name || 'Nemo Member'}
              </Text>
              {user?.is_guest ? (
                <View style={{ backgroundColor: colors.warningSoft, borderColor: colors.warningBorder, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 1, borderRadius: Radius.full }}>
                  <Text style={{ fontSize: 9.5, fontWeight: '800', color: colors.warning }}>GUEST</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.accountEmail, { color: colors.textSecondary }]} numberOfLines={1}>
              {user?.is_guest ? 'Local demo session · clears if data is wiped' : user?.email}
            </Text>
          </View>
          <View style={[styles.editPill, { backgroundColor: colors.primarySoft }]}>
            <Pencil size={12} color={colors.primaryDark} />
            <Text style={[styles.editPillText, { color: colors.primaryDark }]}>Edit</Text>
          </View>
        </Pressable>

        {user?.is_guest ? (
          <View
            style={[
              styles.guestSyncCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.bannerTealBorder,
              },
            ]}
          >
            <Text style={[styles.guestSyncTitle, { color: colors.heroDark }]}>
              Keep your demo data synced
            </Text>
            <Text style={[styles.guestSyncSub, { color: colors.textSecondary }]}>
              Connect your Google account anytime to turn this guest session into a synced account without losing your transactions, budgets, or chats.
            </Text>
            <GoogleAuthButton
              label="Connect Google to Sync"
              onError={setGoogleError}
              onSuccess={async (nextUser, meta) => {
                setGoogleError('');
                setUser(nextUser);
                await fetchDashboard();
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                showToast(
                  meta?.linkedGuest
                    ? 'Google connected! Your guest data is now synced.'
                    : meta?.alreadyExists
                    ? 'Signed into your existing Google account.'
                    : 'Account synced with Google!'
                );
              }}
            />
            {googleError ? (
              <Text style={{ fontSize: 11.5, color: colors.danger, fontWeight: '600' }}>
                {googleError}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* APPEARANCE & DISPLAY */}
        <Text style={[styles.groupLabel, { color: colors.textMuted }]}>APPEARANCE & DISPLAY</Text>
        <View style={[styles.groupCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {/* Theme Mode Selector */}
          <View style={styles.themeRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={[styles.iconBox, { backgroundColor: colors.indigoSoft }]}>
                {isDark ? <Moon size={16} color={colors.indigo} /> : <Sun size={16} color={colors.indigo} />}
              </View>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Appearance</Text>
            </View>
            <View style={[styles.segPill, { backgroundColor: colors.surfaceMuted }]}>
              {(['light', 'dark', 'system'] as ThemeMode[]).map((t) => {
                const active = mode === t;
                return (
                  <Pressable
                    key={t}
                    style={[styles.segOpt, active && { backgroundColor: colors.primary }]}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setMode(t);
                    }}
                  >
                    <Text
                      style={[
                        styles.segOptText,
                        { color: active ? colors.onPrimary : colors.textSecondary },
                      ]}
                    >
                      {t === 'system' ? 'Auto' : t.charAt(0).toUpperCase() + t.slice(1)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => setCurrencyOpen(true)}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.successSoft }]}>
              <Coins size={16} color={colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Currency</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                {CURRENCIES.find((c) => c.code === currency)?.label || currency}
              </Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <View style={[styles.row, { borderTopColor: colors.surfaceMuted }]}>
            <View style={[styles.iconBox, { backgroundColor: colors.warningSoft }]}>
              <EyeOff size={16} color={colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Hide Balances on Open</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Mask amounts on dashboard launch</Text>
            </View>
            <Switch
              value={hideBalancesDefault}
              onValueChange={(v) => {
                playFeedback('toggle');
                setHideBalancesDefault(v);
              }}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>

          <View style={[styles.row, { borderTopColor: colors.surfaceMuted }]}>
            <View style={[styles.iconBox, { backgroundColor: colors.primarySoft }]}>
              <Volume2 size={16} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Sound Effects</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Connect, disconnect & success chimes</Text>
            </View>
            <Switch
              value={soundEnabled}
              onValueChange={(v) => {
                setSoundEnabled(v);
                if (v) playFeedback('connect', true);
              }}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>

          <View style={[styles.row, { borderTopColor: colors.surfaceMuted }]}>
            <View style={[styles.iconBox, { backgroundColor: colors.accentSoft }]}>
              <Smartphone size={16} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Haptic Feedback</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Subtle vibration on taps & alerts</Text>
            </View>
            <Switch
              value={hapticsEnabled}
              onValueChange={(v) => {
                setHapticsEnabled(v);
                if (v) playFeedback('toggle', true);
              }}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>
        </View>

        {/* MONEY & ALERTS */}
        <Text style={[styles.groupLabel, { color: colors.textMuted }]}>MONEY & NOTIFICATIONS</Text>
        <View style={[styles.groupCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Pressable
            style={styles.row}
            onPress={() => router.push('/notification-settings' as any)}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.primarySoft }]}>
              <Bell size={16} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Notification Preferences</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                {activeAlertsCount} active · Threshold {prefs.spending_alert_threshold}%
              </Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => router.push('/notifications' as any)}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.accentSoft }]}>
              <Clock size={16} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Alerts Inbox & Reminders</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                {activeCustomCount > 0 ? `${activeCustomCount} custom reminders active` : 'Add bill or goal reminders'}
              </Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => router.push('/subscriptions' as any)}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.dangerSoft }]}>
              <Repeat size={16} color={colors.danger} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Subscriptions & Bills</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Track & trim recurring costs</Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => router.push('/documents' as any)}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.indigoSoft }]}>
              <FileText size={16} color={colors.indigo} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Saved Documents & Receipts</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Cloud-archived PDFs & chat images</Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => router.push('/(onboarding)')}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.surfaceMuted }]}>
              <Sliders size={16} color={colors.heroDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Financial Profile</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>{profileSub}</Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => router.push('/(onboarding)/statement')}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.indigoSoft }]}>
              <FileText size={16} color={colors.indigo} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Import Bank Statement PDF</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Auto-extract & review transactions</Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>
        </View>

        {/* AI & DATA */}
        <Text style={[styles.groupLabel, { color: colors.textMuted }]}>NEMO AI & PRIVACY</Text>
        <View style={[styles.groupCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Pressable
            style={styles.row}
            onPress={() => setVoiceModalOpen(true)}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.primarySoft }]}>
              <Mic size={16} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Nemo Voice & Listening</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                {NEMO_VOICE_OPTIONS.find((v) => v.id === nemoVoice)?.label || 'Cute Nemo'} ·{' '}
                {voiceSttMode === 'whisper' ? 'Groq Whisper' : 'Fast Live STT'}
              </Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <View style={[styles.row, { borderTopColor: colors.surfaceMuted }]}>
            <View style={[styles.iconBox, { backgroundColor: colors.indigoSoft }]}>
              <Lock size={16} color={colors.indigo} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>App Lock (4-Digit PIN)</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                {pinEnabled ? 'Locks when app goes to background' : 'Protect balances on launch'}
              </Text>
            </View>
            <Switch
              value={pinEnabled}
              onValueChange={toggleAppPin}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>

          {!user?.is_guest ? (
            <Pressable
              style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
              onPress={openPasswordModal}
            >
              <View style={[styles.iconBox, { backgroundColor: colors.primarySoft }]}>
                <KeyRound size={16} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: colors.heroDark }]}>
                  {user?.has_password === false ? 'Set Account Password' : 'Change Password'}
                </Text>
                <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                  {user?.has_password === false
                    ? 'Add email + password login alongside Google'
                    : 'Update your sign-in password'}
                </Text>
              </View>
              <ChevronRight size={17} color={colors.textMuted} />
            </Pressable>
          ) : null}

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => router.push({ pathname: '/legal', params: { tab: 'privacy' } } as any)}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.successSoft }]}>
              <Shield size={16} color={colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Privacy Policy & AI Transparency</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>How Nemo protects & uses your data</Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => router.push({ pathname: '/legal', params: { tab: 'terms' } } as any)}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.indigoSoft }]}>
              <FileText size={16} color={colors.indigo} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Terms of Service</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Disclaimers, usage & account terms</Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => openConfirm('clear_chats')}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.warningSoft }]}>
              <Trash2 size={16} color={colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Clear Chat History</Text>
              <Text style={[styles.rowSub, { color: colors.textMuted }]}>Delete all saved Nemo threads</Text>
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>
        </View>

        {/* ACCOUNT & ABOUT */}
        <Text style={[styles.groupLabel, { color: colors.textMuted }]}>ACCOUNT</Text>
        <View style={[styles.groupCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.row}>
            <View style={[styles.iconBox, { backgroundColor: colors.surfaceMuted }]}>
              <Info size={16} color={colors.textSecondary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.heroDark }]}>Nemo AI Version</Text>
            </View>
            <Text style={[styles.rowSub, { color: colors.textMuted, fontWeight: '700' }]}>v1.0.0</Text>
          </View>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={() => openConfirm('logout')}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.surfaceMuted }]}>
              <LogOut size={16} color={colors.heroDark} />
            </View>
            <Text style={[styles.rowTitle, { color: colors.heroDark, flex: 1 }]}>Log Out</Text>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={[styles.row, { borderTopColor: colors.surfaceMuted }]}
            onPress={openDeleteModal}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.dangerSoft }]}>
              <Trash2 size={16} color={colors.danger} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.danger }]}>
                {user?.deletion_scheduled_for ? 'Manage Scheduled Deletion' : 'Delete Account'}
              </Text>
              {user?.deletion_scheduled_for ? (
                <Text style={[styles.rowSub, { color: colors.danger }]}>
                  Pending · tap to review or cancel above
                </Text>
              ) : null}
            </View>
            <ChevronRight size={17} color={colors.textMuted} />
          </Pressable>
        </View>
      </ScrollView>

      {/* Edit Profile Modal */}
      <Modal
        visible={editProfileOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setEditProfileOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.surface }]}>
            <View style={styles.dialogHead}>
              <Text style={[styles.dialogTitle, { color: colors.heroDark }]}>Edit Profile</Text>
              <Pressable onPress={() => setEditProfileOpen(false)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Full Name</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
              value={fullName}
              onChangeText={setFullName}
              placeholder="Your name"
              placeholderTextColor={colors.textMuted}
            />
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {user?.is_guest ? 'Account Status' : 'Email (read-only)'}
            </Text>
            <Text style={[styles.rowSub, { color: colors.textMuted, marginBottom: 4 }]}>
              {user?.is_guest ? 'Guest Demo Account (connect Google in Settings to sync)' : user?.email}
            </Text>
            <Pressable style={[styles.saveBtn, { backgroundColor: colors.primary }]} onPress={() => saveProfile()}>
              <Text style={[styles.saveBtnText, { color: isDark ? '#0B162C' : '#FFF' }]}>Save Changes</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Nemo Voice & Listening Modal */}
      <Modal
        visible={voiceModalOpen}
        transparent
        animationType="fade"
        onRequestClose={closeVoiceModal}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.surface }]}>
            <View style={styles.dialogHead}>
              <Text style={[styles.dialogTitle, { color: colors.heroDark }]}>Nemo Voice & Listening</Text>
              <Pressable onPress={closeVoiceModal} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Character Voice · Tap speaker to preview</Text>
            {NEMO_VOICE_OPTIONS.map((v) => {
              const active = nemoVoice === v.id;
              const isPlaying = previewingVoice === v.id;
              const isLoadingPreview = previewLoadingVoice === v.id;
              return (
                <Pressable
                  key={v.id}
                  style={[
                    styles.currOption,
                    {
                      backgroundColor: active ? colors.primarySoft : colors.bg,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setNemoVoice(v.id as NemoVoiceId);
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[styles.rowTitle, { color: active ? colors.primaryDark : colors.text }]}>
                        {v.label}
                      </Text>
                      {active ? (
                        <View
                          style={{
                            paddingHorizontal: 6,
                            paddingVertical: 1.5,
                            borderRadius: Radius.full,
                            backgroundColor: isDark ? 'rgba(45,212,191,0.22)' : 'rgba(13,148,136,0.14)',
                          }}
                        >
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: colors.primaryDark }}>
                            Active
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 1 }}>{v.tag}</Text>
                  </View>
                  <Pressable
                    hitSlop={8}
                    accessibilityLabel={isPlaying ? `Stop ${v.label} preview` : `Preview ${v.label} voice`}
                    style={({ pressed }) => [
                      {
                        width: 34,
                        height: 34,
                        borderRadius: 17,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderWidth: 1,
                        backgroundColor: isPlaying
                          ? colors.primary
                          : isDark
                          ? 'rgba(255,255,255,0.06)'
                          : colors.surface,
                        borderColor: isPlaying ? colors.primary : colors.border,
                      },
                      pressed && { opacity: 0.78 },
                    ]}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      handlePreviewVoice(v.id);
                    }}
                  >
                    {isLoadingPreview ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : isPlaying ? (
                      <Square size={12} color={colors.onPrimary} fill={colors.onPrimary} />
                    ) : (
                      <Volume2 size={16} color={active ? colors.primaryDark : colors.textSecondary} />
                    )}
                  </Pressable>
                </Pressable>
              );
            })}

            <Text style={[styles.label, { color: colors.textSecondary, marginTop: 6 }]}>Listening Engine (Speech-to-Text)</Text>
            <View style={[styles.segPill, { backgroundColor: colors.surfaceMuted }]}>
              {(
                [
                  { id: 'fast', label: 'Instant Live (Default)' },
                  { id: 'whisper', label: 'Groq Whisper' },
                ] as { id: VoiceSttMode; label: string }[]
              ).map((opt) => {
                const active = voiceSttMode === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    style={[styles.segOpt, { flex: 1, alignItems: 'center' }, active && { backgroundColor: colors.primary }]}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setVoiceSttMode(opt.id);
                    }}
                  >
                    <Text
                      style={[
                        styles.segOptText,
                        { color: active ? colors.onPrimary : colors.textSecondary },
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={{ fontSize: 11, color: colors.textMuted, lineHeight: 15.5 }}>
              {voiceSttMode === 'whisper'
                ? 'Higher accuracy for Hinglish, accents & noisy rooms (adds ~0.5s upload).'
                : 'Uses real-time browser captions on Web for fastest replies. Mobile always uses Whisper.'}
            </Text>

            <Pressable style={[styles.saveBtn, { backgroundColor: colors.primary }]} onPress={closeVoiceModal}>
              <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Currency Picker Modal */}
      <Modal
        visible={currencyOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCurrencyOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.surface }]}>
            <View style={styles.dialogHead}>
              <Text style={[styles.dialogTitle, { color: colors.heroDark }]}>Display Currency</Text>
              <Pressable onPress={() => setCurrencyOpen(false)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            {pendingCurrency ? (
              <View style={{ gap: 10 }}>
                <Text style={[styles.dialogBody, { color: colors.textSecondary }]}>
                  Switch from <Text style={{ fontWeight: '800', color: colors.heroDark }}>{currency}</Text> to{' '}
                  <Text style={{ fontWeight: '800', color: colors.heroDark }}>{pendingCurrency.code}</Text>
                  {pendingCurrency.rate
                    ? ` (1 ${currency} ≈ ${pendingCurrency.rate >= 10 ? pendingCurrency.rate.toFixed(2) : pendingCurrency.rate.toFixed(4)} ${pendingCurrency.code}).`
                    : '.'}
                </Text>
                {pendingCurrency.rate ? (
                  <Pressable
                    style={[styles.saveBtn, { backgroundColor: colors.primary }]}
                    onPress={() =>
                      saveProfile(undefined, pendingCurrency.code, {
                        convert_amounts: true,
                        fx_rate: pendingCurrency.rate,
                      })
                    }
                  >
                    <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>
                      Convert all amounts (Recommended)
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  style={[
                    styles.currOption,
                    { justifyContent: 'center', backgroundColor: colors.bg, borderColor: colors.border },
                  ]}
                  onPress={() =>
                    saveProfile(undefined, pendingCurrency.code, { convert_amounts: false, fx_rate: null })
                  }
                >
                  <Text style={[styles.rowTitle, { color: colors.textSecondary }]}>Change symbol only</Text>
                </Pressable>
                <Pressable onPress={() => setPendingCurrency(null)} style={{ alignItems: 'center', paddingVertical: 4 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textMuted }}>Back</Text>
                </Pressable>
              </View>
            ) : (
              <>
                {CURRENCIES.map((c) => {
                  const active = currency === c.code;
                  const rate = fxRates && c.code !== currency ? fxRates[c.code] : null;
                  return (
                    <Pressable
                      key={c.code}
                      style={[
                        styles.currOption,
                        { backgroundColor: active ? colors.primarySoft : colors.bg, borderColor: active ? colors.primary : colors.border },
                      ]}
                      onPress={() => {
                        if (c.code === currency) {
                          setCurrencyOpen(false);
                        } else {
                          setPendingCurrency({ code: c.code, rate });
                        }
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.rowTitle, { color: active ? colors.primaryDark : colors.text }]}>
                          {c.label}
                        </Text>
                        {rate ? (
                          <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 1 }}>
                            1 {currency} ≈ {rate >= 10 ? rate.toFixed(2) : rate.toFixed(4)} {c.code}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: active ? colors.primaryDark : colors.textMuted }}>
                        {c.code}
                      </Text>
                    </Pressable>
                  );
                })}
                {fxRates ? (
                  <Text style={{ fontSize: 10.5, color: colors.textMuted, textAlign: 'center', marginTop: 2 }}>
                    Rates via {fxSource === 'frankfurter' ? 'Frankfurter live FX' : 'offline estimate'}
                  </Text>
                ) : null}
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Set 4-Digit App Lock PIN Modal */}
      <Modal
        visible={pinModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPinModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.surface }]}>
            <View style={styles.dialogHead}>
              <Text style={[styles.dialogTitle, { color: colors.heroDark }]}>Set 4-Digit PIN</Text>
              <Pressable onPress={() => setPinModalOpen(false)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.dialogBody, { color: colors.textSecondary }]}>
              Stored securely on this device. You'll enter it whenever Nemo reopens from the background.
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.bg,
                  borderColor: colors.border,
                  color: colors.heroDark,
                  textAlign: 'center',
                  fontSize: 22,
                  letterSpacing: 10,
                  fontWeight: '800',
                },
              ]}
              keyboardType="numeric"
              secureTextEntry
              maxLength={4}
              placeholder="••••"
              placeholderTextColor={colors.textMuted}
              value={pinDraft}
              onChangeText={(v) => setPinDraft(v.replace(/\D/g, '').slice(0, 4))}
              onSubmitEditing={saveAppPin}
              autoFocus
            />
            <Pressable style={[styles.saveBtn, { backgroundColor: colors.primary }]} onPress={saveAppPin}>
              <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>Enable PIN Lock</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Privacy Modal */}
      <Modal
        visible={privacyOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPrivacyOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.surface }]}>
            <View style={styles.dialogHead}>
              <Text style={[styles.dialogTitle, { color: colors.heroDark }]}>Privacy & AI Transparency</Text>
              <Pressable onPress={() => setPrivacyOpen(false)}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.dialogBody, { color: colors.textSecondary }]}>
              • Your transactions, budgets, and profile are stored privately and used solely to personalize Nemo's financial answers.{'\n\n'}
              • Bank PDF statements are parsed in memory — you review and approve every line before saving.{'\n\n'}
              • Nemo is grounded strictly in your recorded data and distinguishes Actual transactions from onboarding Estimates.{'\n\n'}
              • You can wipe your conversation history or delete your entire account at any time.
            </Text>
            <Pressable style={[styles.saveBtn, { backgroundColor: colors.primary }]} onPress={() => setPrivacyOpen(false)}>
              <Text style={[styles.saveBtnText, { color: isDark ? '#0B162C' : '#FFF' }]}>Got It</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Set / Change Password Modal */}
      <Modal
        visible={pwModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPwModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.surface }]}>
            <View style={styles.dialogHead}>
              <Text style={[styles.dialogTitle, { color: colors.heroDark }]}>
                {user?.has_password === false ? 'Set Password' : 'Change Password'}
              </Text>
              <Pressable onPress={() => setPwModalOpen(false)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.dialogBody, { color: colors.textSecondary }]}>
              {user?.has_password === false
                ? 'You signed up with Google. Add a password so you can also sign in with your email address anytime.'
                : 'Enter your current password and choose a new password (6+ characters).'}
            </Text>

            {pwError ? (
              <Text
                style={{
                  color: colors.danger,
                  backgroundColor: colors.dangerSoft,
                  padding: 10,
                  borderRadius: Radius.sm,
                  fontSize: 12.5,
                  fontWeight: '600',
                }}
              >
                {pwError}
              </Text>
            ) : null}

            {user?.has_password !== false ? (
              <>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Current Password</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: Radius.md, backgroundColor: colors.bg, paddingHorizontal: 12 }}>
                  <TextInput
                    style={{ flex: 1, paddingVertical: 11, fontSize: 14.5, color: colors.text }}
                    placeholder="Current password"
                    placeholderTextColor={colors.textMuted}
                    secureTextEntry={!showPw}
                    value={currPw}
                    onChangeText={setCurrPw}
                  />
                  <Pressable onPress={() => setShowPw((v) => !v)} hitSlop={8}>
                    {showPw ? <EyeOff size={17} color={colors.textMuted} /> : <Eye size={17} color={colors.textMuted} />}
                  </Pressable>
                </View>
              </>
            ) : null}

            <Text style={[styles.label, { color: colors.textSecondary }]}>New Password</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: Radius.md, backgroundColor: colors.bg, paddingHorizontal: 12 }}>
              <TextInput
                style={{ flex: 1, paddingVertical: 11, fontSize: 14.5, color: colors.text }}
                placeholder="At least 6 characters"
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPw}
                value={newPw}
                onChangeText={setNewPw}
              />
              {user?.has_password === false ? (
                <Pressable onPress={() => setShowPw((v) => !v)} hitSlop={8}>
                  {showPw ? <EyeOff size={17} color={colors.textMuted} /> : <Eye size={17} color={colors.textMuted} />}
                </Pressable>
              ) : null}
            </View>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Confirm New Password</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
              placeholder="Re-enter new password"
              placeholderTextColor={colors.textMuted}
              secureTextEntry={!showPw}
              value={confirmPw}
              onChangeText={setConfirmPw}
              onSubmitEditing={handleSavePassword}
            />

            <Pressable
              style={[styles.saveBtn, { backgroundColor: colors.primary }, pwSaving && { opacity: 0.7 }]}
              disabled={pwSaving}
              onPress={handleSavePassword}
            >
              {pwSaving ? (
                <ActivityIndicator color={colors.onPrimary} size="small" />
              ) : (
                <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>Save Password</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Schedule Account Deletion Modal (30-day grace period + password/email verification) */}
      <Modal
        visible={deleteModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View
            style={[
              styles.dialog,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
                maxHeight: '88%',
                padding: 0,
                overflow: 'hidden',
              },
            ]}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 20, gap: 14 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1, minWidth: 0 }}>
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 12,
                      backgroundColor: colors.dangerSoft,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Trash2 size={18} color={colors.danger} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.dialogTitle, { color: colors.heroDark, fontSize: 18 }]}>
                      Delete Account
                    </Text>
                    <Text style={{ fontSize: 11.5, color: colors.danger, fontWeight: '700' }}>
                      30-day recovery window
                    </Text>
                  </View>
                </View>
                <Pressable onPress={() => setDeleteModalOpen(false)} hitSlop={8}>
                  <X size={20} color={colors.textSecondary} />
                </Pressable>
              </View>

              <View
                style={{
                  backgroundColor: isDark ? 'rgba(239,68,68,0.08)' : '#FEF2F2',
                  borderColor: isDark ? 'rgba(248,113,113,0.28)' : '#FECACA',
                  borderWidth: 1,
                  borderRadius: 14,
                  padding: 13,
                  gap: 6,
                }}
              >
                <Text style={{ fontSize: 12.5, lineHeight: 18.5, color: colors.heroDark }}>
                  Your account won’t be wiped immediately. After{' '}
                  <Text style={{ fontWeight: '800' }}>30 days</Text>, your profile, transactions, budgets, and Nemo chats will be permanently deleted.
                </Text>
                <Text style={{ fontSize: 12, lineHeight: 17.5, color: colors.textSecondary }}>
                  We’ll email <Text style={{ fontWeight: '700', color: colors.heroDark }}>{user?.email}</Text> with the exact deletion date. Log back in anytime within 30 days to restore everything.
                </Text>
              </View>

              {deleteError ? (
                <Text
                  style={{
                    color: colors.danger,
                    backgroundColor: colors.dangerSoft,
                    padding: 10,
                    borderRadius: Radius.sm,
                    fontSize: 12.5,
                    fontWeight: '600',
                    textAlign: 'center',
                  }}
                >
                  {deleteError}
                </Text>
              ) : null}

              {deleteMode === 'password' ? (
                <View style={{ gap: 8 }}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Confirm with Password</Text>
                  <TextInput
                    style={[
                      styles.input,
                      { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
                    ]}
                    placeholder="Enter your account password"
                    placeholderTextColor={colors.textMuted}
                    secureTextEntry
                    value={deletePassword}
                    onChangeText={(v) => {
                      setDeletePassword(v);
                      if (deleteError) setDeleteError('');
                    }}
                  />
                  <Pressable
                    onPress={() => {
                      setDeleteMode('code');
                      setDeleteError('');
                    }}
                    style={{ alignSelf: 'flex-start', paddingVertical: 2 }}
                    hitSlop={6}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                      Use email verification code instead
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>
                    Confirm via Email Code
                  </Text>
                  <Pressable
                    style={[
                      {
                        backgroundColor: colors.primarySoft,
                        borderColor: colors.primary,
                        borderWidth: 1,
                        borderRadius: Radius.full,
                        paddingVertical: 12,
                        paddingHorizontal: 14,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                      },
                      (deleteCooldown > 0 || deleteCodeLoading) && { opacity: 0.65 },
                    ]}
                    disabled={deleteCooldown > 0 || deleteCodeLoading}
                    onPress={handleSendDeleteCode}
                  >
                    {deleteCodeLoading ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <>
                        <MailCheck size={15} color={colors.primaryDark} />
                        <Text style={{ fontSize: 13, fontWeight: '800', color: colors.primaryDark }}>
                          {deleteCooldown > 0
                            ? `Resend code in ${deleteCooldown}s`
                            : deleteCodeSent
                            ? 'Resend 6-digit code'
                            : 'Send 6-digit email code'}
                        </Text>
                      </>
                    )}
                  </Pressable>

                  {deleteCodeSent ? (
                    <OtpCodeInput
                      value={deleteCode}
                      onChange={(next) => {
                        setDeleteCode(next);
                        if (deleteError) setDeleteError('');
                      }}
                      accentColor={colors.danger}
                    />
                  ) : null}

                  {user?.has_password !== false ? (
                    <Pressable
                      onPress={() => {
                        setDeleteMode('password');
                        setDeleteError('');
                      }}
                      style={{ alignSelf: 'flex-start', paddingVertical: 2 }}
                      hitSlop={6}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                        Confirm with password instead
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              )}

              <View style={{ gap: 10, marginTop: 6 }}>
                <Pressable
                  style={({ pressed }) => [
                    styles.stackDangerBtn,
                    { backgroundColor: colors.danger },
                    (deleteSubmitting || pressed) && { opacity: deleteSubmitting ? 0.7 : 0.9 },
                  ]}
                  disabled={deleteSubmitting}
                  onPress={handleScheduleDeletion}
                >
                  {deleteSubmitting ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={[styles.saveBtnText, { color: '#FFFFFF', fontSize: 14.5 }]}>
                      Schedule Deletion
                    </Text>
                  )}
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.stackCancelBtn,
                    {
                      backgroundColor: colors.surfaceMuted,
                      borderColor: colors.border,
                    },
                    pressed && { opacity: 0.85 },
                  ]}
                  onPress={() => setDeleteModalOpen(false)}
                >
                  <Text style={[styles.cancelBtnText, { color: colors.heroDark, fontSize: 14.5 }]}>
                    Keep My Account
                  </Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Confirmation Modal */}
      <Modal
        visible={confirmOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.surface }]}>
            <Text style={[styles.dialogTitle, { color: colors.heroDark }]}>
              {confirmAction === 'delete_account'
                ? 'Delete Account?'
                : confirmAction === 'logout'
                ? user?.is_guest
                  ? 'Clear Guest Session?'
                  : 'Log Out of Nemo AI?'
                : 'Clear All Chat History?'}
            </Text>
            <Text style={[styles.dialogBody, { color: colors.textSecondary }]}>
              {confirmAction === 'delete_account'
                ? 'This permanently removes your financial profile, transactions, budgets, and Nemo conversations.'
                : confirmAction === 'logout'
                ? user?.is_guest
                  ? 'This guest demo session is temporary. Logging out will clear your guest data unless you connect Google first to sync it.'
                  : 'You can sign back in anytime. Your financial data stays safely synced to your account.'
                : 'This deletes all saved conversations with Nemo. Your transactions and budgets stay untouched.'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                style={[styles.cancelBtn, { backgroundColor: colors.surfaceMuted }]}
                onPress={() => setConfirmOpen(false)}
              >
                <Text style={[styles.cancelBtnText, { color: colors.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.dangerBtn,
                  {
                    backgroundColor:
                      confirmAction === 'logout' && !user?.is_guest ? colors.primary : colors.danger,
                  },
                ]}
                onPress={executeConfirmedAction}
              >
                <Text
                  style={[
                    styles.saveBtnText,
                    { color: confirmAction === 'logout' && !user?.is_guest ? colors.onPrimary : '#FFF' },
                  ]}
                >
                  {confirmAction === 'logout' ? (user?.is_guest ? 'Clear & Exit' : 'Log Out') : 'Confirm'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <FloatingToast message={toast} tone={toastTone} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: 16, paddingTop: Spacing.md, gap: 10, paddingBottom: 120 },
  title: { fontSize: 25, fontWeight: '800', letterSpacing: -0.4, marginBottom: 2 },

  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 15,
    borderRadius: 22,
    borderWidth: 1,
    marginBottom: 4,
    ...Shadow.card,
  },
  guestSyncCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 9,
    marginBottom: 4,
    ...Shadow.card,
  },
  guestSyncTitle: { fontSize: 14, fontWeight: '800' },
  guestSyncSub: { fontSize: 12, lineHeight: 17.5 },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#0EA5A4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FFF', fontSize: 17, fontWeight: '800' },
  accountName: { color: '#FFF', fontSize: 16.5, fontWeight: '800' },
  accountEmail: { color: '#94A3B8', fontSize: 12, marginTop: 1 },
  editPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(94,234,212,0.16)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  editPillText: { color: '#5EEAD4', fontSize: 12, fontWeight: '800' },

  toast: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radius.full,
    alignSelf: 'center',
  },
  toastText: { fontSize: 12.5, fontWeight: '800' },

  groupLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, marginTop: 6, marginLeft: 4 },
  groupCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    ...Shadow.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: 'transparent',
  },
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  iconBox: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 14, fontWeight: '700' },
  rowSub: { fontSize: 11.5, marginTop: 1 },

  segPill: { flexDirection: 'row', padding: 3, borderRadius: Radius.full, gap: 2 },
  segOpt: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radius.full },
  segOptText: { fontSize: 11, fontWeight: '800' },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.6)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  dialog: { borderRadius: 24, padding: 20, gap: 11 },
  dialogHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dialogTitle: { fontSize: 18, fontWeight: '800' },
  dialogBody: { fontSize: 13.5, lineHeight: 20 },
  label: { fontSize: 12, fontWeight: '700' },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
  },
  currOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  saveBtn: { paddingVertical: 14, borderRadius: Radius.full, alignItems: 'center', marginTop: 4 },
  saveBtnText: { fontSize: 14.5, fontWeight: '800' },
  cancelBtn: { flex: 1, paddingVertical: 13, borderRadius: Radius.full, alignItems: 'center' },
  cancelBtnText: { fontWeight: '700' },
  dangerBtn: { flex: 1, paddingVertical: 13, borderRadius: Radius.full, alignItems: 'center' },
  stackDangerBtn: {
    width: '100%',
    minHeight: 48,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stackCancelBtn: {
    width: '100%',
    minHeight: 46,
    paddingVertical: 13,
    paddingHorizontal: 18,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
