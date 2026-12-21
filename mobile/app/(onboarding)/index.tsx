// mobile/app/(onboarding)/index.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  useWindowDimensions,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  FileUp,
  Keyboard,
  Mic,
  PiggyBank,
  Square,
  Target,
  User as UserIcon,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react-native';
import { NemoMascot, NemoMood } from '../../src/components/NemoMascot';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { VoiceWaveform } from '../../src/components/VoiceWaveform';
import { suppressNextAppLock } from '../../src/components/AppLockGate';
import { API_BASE_URL, apiRequest, appendFileToFormData } from '../../src/services/api';
import { playNemoAudio, stopNemoSpeech } from '../../src/services/audio';
import { useOnboardingStore } from '../../src/store/onboardingStore';
import { useAuthStore } from '../../src/store/authStore';
import { useAppPrefsStore } from '../../src/store/themeStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../../src/theme/tokens';
import { formatCurrency, getCurrencySymbol } from '../../src/utils/format';

const STEPS = [
  {
    title: 'About You',
    prompt: "Hi! I'm Nemo. Tell me your name, age range, and what you do for work.",
    hint: 'e.g., "I’m Rahul, 25, working full-time as a software engineer."',
    Icon: UserIcon,
  },
  {
    title: 'Income',
    prompt: 'What is your monthly take-home income, main source, and pay frequency?',
    hint: 'e.g., "I make 65,000 a month from my salary plus 10,000 from freelance."',
    Icon: Wallet,
  },
  {
    title: 'Expenses',
    prompt: 'Roughly how much goes toward rent, groceries, transport, and bills each month?',
    hint: 'e.g., "Rent is 15,000, groceries 6,000, transport 3,000, subscriptions 1,500."',
    Icon: Briefcase,
  },
  {
    title: 'Savings & Debt',
    prompt: 'How much do you currently have saved, and do you have any debt or monthly EMIs?',
    hint: 'e.g., "I have 80,000 saved and pay 5,000 a month on a student loan."',
    Icon: PiggyBank,
  },
  {
    title: 'Goals',
    prompt: 'What is your top money goal right now, and what feels hardest about money?',
    hint: 'e.g., "I want to build savings, but I keep spending more than planned."',
    Icon: Target,
  },
];

const AGE_RANGES = ['18-24', '25-34', '35-44', '45-54', '55+'];
const EMPLOYMENT = ['Full-time', 'Part-time', 'Freelance', 'Business', 'Student', 'Unemployed'];
const INCOME_SOURCES = ['Salary', 'Freelance', 'Business', 'Investments', 'Scholarship', 'Other'];
const PAY_FREQ = ['monthly', 'biweekly', 'weekly', 'irregular'];
const GOALS = [
  'Build savings',
  'Reduce unnecessary spending',
  'Manage monthly expenses',
  'Reduce debt',
  'Save for a major purchase',
  'Improve overall financial wellness',
];
const CHALLENGES = [
  'Difficulty saving money',
  'Spending more than planned',
  'Not knowing how to allocate a paycheck',
  'Difficulty managing expenses',
  'Not having a clear financial plan',
];
const EXPENSE_KEYS: {
  key: keyof ReturnType<typeof useOnboardingStore.getState>['draft']['estimated_expenses'];
  label: string;
  iconCat: string;
}[] = [
  { key: 'housing', label: 'Rent / Housing', iconCat: 'Housing' },
  { key: 'groceries', label: 'Groceries', iconCat: 'Groceries' },
  { key: 'transportation', label: 'Transportation', iconCat: 'Transportation' },
  { key: 'utilities', label: 'Utilities & Bills', iconCat: 'Utilities & Bills' },
  { key: 'shopping', label: 'Shopping', iconCat: 'Shopping' },
  { key: 'entertainment', label: 'Entertainment', iconCat: 'Entertainment' },
  { key: 'subscriptions', label: 'Subscriptions', iconCat: 'Subscriptions' },
  { key: 'healthcare', label: 'Healthcare', iconCat: 'Healthcare' },
  { key: 'other', label: 'Other', iconCat: 'Other' },
];

export default function OnboardingFlowScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { height: screenHeight } = useWindowDimensions();
  const nemoVoice = useAppPrefsStore((s) => s.nemoVoice);
  const user = useAuthStore((s) => s.user);
  const currency = user?.currency || 'INR';
  const symbol = getCurrencySymbol(currency);
  const onboardingMascotSize = screenHeight < 720 ? 116 : 146;

  const {
    step,
    mode,
    voiceMuted,
    draft,
    setStep,
    setMode,
    toggleMute,
    patchDraft,
    patchExpenses,
    mergeVoiceExtraction,
  } = useOnboardingStore();

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [mood, setMood] = useState<NemoMood>('idle');
  const [nemoSpeech, setNemoSpeech] = useState(STEPS[step].prompt);
  const [lastTranscript, setLastTranscript] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [autoAdvance, setAutoAdvance] = useState(true);
  const autoAdvanceRef = useRef(true);
  const [editingChip, setEditingChip] = useState<{
    key: string;
    label: string;
    numeric: boolean;
    value: string;
  } | null>(null);
  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartMsRef = useRef<number>(0);
  const spokenStepRef = useRef<number | null>(null);
  const hydratedProfileRef = useRef(false);
  const isFocusedRef = useRef(true);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const voiceStepAbortRef = useRef<AbortController | null>(null);
  const ttsReqSeqRef = useRef(0);

  const stopRecordTimer = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    setRecordSecs(0);
  }, []);

  const cancelAllVoiceActivity = useCallback(
    (opts?: { stopRecorder?: boolean }) => {
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
      if (ttsAbortRef.current) {
        ttsAbortRef.current.abort();
        ttsAbortRef.current = null;
      }
      if (voiceStepAbortRef.current) {
        voiceStepAbortRef.current.abort();
        voiceStepAbortRef.current = null;
      }
      ttsReqSeqRef.current += 1;
      stopNemoSpeech();
      if (opts?.stopRecorder) {
        stopRecordTimer();
        setRecording(false);
        try {
          if (audioRecorder.isRecording) {
            audioRecorder.stop().catch(() => {});
          }
        } catch {}
      }
    },
    [audioRecorder, stopRecordTimer]
  );

  useEffect(() => {
    autoAdvanceRef.current = autoAdvance;
  }, [autoAdvance]);

  // Stop & cancel ALL pending audio / fetches whenever the user navigates away (fixes ghost audio on Dashboard)
  useFocusEffect(
    useCallback(() => {
      isFocusedRef.current = true;
      return () => {
        isFocusedRef.current = false;
        cancelAllVoiceActivity({ stopRecorder: true });
      };
    }, [cancelAllVoiceActivity])
  );

  useEffect(() => {
    return () => {
      isFocusedRef.current = false;
      cancelAllVoiceActivity({ stopRecorder: true });
    };
  }, [cancelAllVoiceActivity]);

  const speakAsync = useCallback(
    (text: string, onDone?: () => void) => {
      if (!isFocusedRef.current || voiceMuted || mode !== 'voice' || !text.trim()) {
        onDone?.();
        return;
      }
      if (ttsAbortRef.current) {
        ttsAbortRef.current.abort();
        ttsAbortRef.current = null;
      }
      const reqId = ++ttsReqSeqRef.current;
      const controller = new AbortController();
      ttsAbortRef.current = controller;

      fetch(`${API_BASE_URL}/api/voice/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: nemoVoice }),
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : { audio_base64: null }))
        .then((res) => {
          if (!isFocusedRef.current || reqId !== ttsReqSeqRef.current || useOnboardingStore.getState().voiceMuted) {
            return;
          }
          playNemoAudio(res?.audio_base64 ?? null, text, onDone);
        })
        .catch((err) => {
          if (err?.name === 'AbortError') return;
          if (!isFocusedRef.current || reqId !== ttsReqSeqRef.current || useOnboardingStore.getState().voiceMuted) {
            return;
          }
          playNemoAudio(null, text, onDone);
        });
    },
    [mode, nemoVoice, voiceMuted]
  );

  // Hydrate saved profile when returning from Settings
  useEffect(() => {
    if (!user || hydratedProfileRef.current) return;
    hydratedProfileRef.current = true;
    apiRequest<{ profile: Record<string, any> | null }>('/api/onboarding/profile')
      .then((res) => {
        if (!res.profile) return;
        const p = res.profile;
        patchDraft({
          full_name: user.full_name || '',
          age_range: p.age_range || '',
          employment_status: p.employment_status || '',
          occupation: p.occupation || '',
          monthly_income: Number(p.monthly_income || 0),
          primary_income_source: p.primary_income_source || 'Salary',
          additional_income: Number(p.additional_income || 0),
          pay_frequency: p.pay_frequency || 'monthly',
          estimated_expenses: {
            ...draft.estimated_expenses,
            ...(p.estimated_expenses || {}),
          },
          current_savings: Number(p.current_savings || 0),
          existing_debt: Number(p.existing_debt || 0),
          monthly_debt_repayment: Number(p.monthly_debt_repayment || 0),
          other_commitments: Number(p.other_commitments || 0),
          financial_goals: Array.isArray(p.financial_goals) ? p.financial_goals : [],
          financial_challenges: Array.isArray(p.financial_challenges) ? p.financial_challenges : [],
        });
      })
      .catch(() => {});
  }, [user]);

  const currentStep = STEPS[step];

  useEffect(() => {
    setNemoSpeech(STEPS[step].prompt);
    setLastTranscript('');
    setErrorMsg('');
    setMood('idle');

    if (mode === 'voice' && !voiceMuted && isFocusedRef.current && spokenStepRef.current !== step) {
      spokenStepRef.current = step;
      speakAsync(STEPS[step].prompt);
    }
    return () => {
      cancelAllVoiceActivity();
    };
  }, [step, mode, nemoVoice, voiceMuted, speakAsync, cancelAllVoiceActivity]);

  const startRecording = async () => {
    try {
      setErrorMsg('');
      cancelAllVoiceActivity();
      suppressNextAppLock(60_000);
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        setErrorMsg('Microphone permission is needed for Voice Mode. You can switch to Manual anytime.');
        return;
      }
      if (!isFocusedRef.current) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      if (!isFocusedRef.current) return;
      audioRecorder.record();
      recordStartMsRef.current = Date.now();
      setRecordSecs(0);
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      recordTimerRef.current = setInterval(() => {
        setRecordSecs(Math.floor((Date.now() - recordStartMsRef.current) / 1000));
      }, 250);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      setRecording(true);
      setMood('listening');
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setErrorMsg('Could not start microphone recording. Check permissions or use Manual Entry.');
    }
  };

  const cancelRecording = async () => {
    if (!recording) return;
    stopRecordTimer();
    setRecording(false);
    setMood('idle');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      await audioRecorder.stop();
    } catch {}
  };

  const stopAndProcessRecording = async () => {
    if (!recording) return;
    const elapsedMs = Date.now() - recordStartMsRef.current;
    stopRecordTimer();
    setRecording(false);

    if (elapsedMs < 650) {
      try {
        await audioRecorder.stop();
      } catch {}
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setMood('idle');
      setErrorMsg('Hold and speak a little longer so Nemo can catch your answer.');
      return;
    }

    setProcessing(true);
    setMood('thinking');
    setErrorMsg('');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      await audioRecorder.stop();
      const uri = audioRecorder.uri;
      if (!uri) throw new Error('Audio recording was empty. Please try again.');
      if (!isFocusedRef.current) return;

      const currentStepIdx = useOnboardingStore.getState().step;
      const currentDraft = useOnboardingStore.getState().draft;

      const form = new FormData();
      form.append('step_index', String(currentStepIdx));
      form.append('current_draft', JSON.stringify(currentDraft));
      form.append('voice', nemoVoice);
      form.append('skip_tts', 'true');
      await appendFileToFormData(form, 'audio', { uri, name: 'onboarding.m4a', type: 'audio/m4a' });

      if (voiceStepAbortRef.current) voiceStepAbortRef.current.abort();
      const controller = new AbortController();
      voiceStepAbortRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      let response: Response;
      try {
        response = await fetch(`${API_BASE_URL}/api/onboarding/voice-step`, {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }
      if (!isFocusedRef.current) return;
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'Voice processing failed.');

      const transcriptText = (data.transcript || '').trim();
      if (!transcriptText) {
        throw new Error("I didn't catch clear speech. Try speaking a bit closer to the mic.");
      }

      setLastTranscript(transcriptText);
      mergeVoiceExtraction(data.extracted);
      setNemoSpeech(data.nemo_reply);
      setMood(data.mood || 'happy');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

      const scheduleAdvance = () => {
        if (!autoAdvanceRef.current || !data.step_complete || !isFocusedRef.current) return;
        if (useOnboardingStore.getState().step !== currentStepIdx) return;
        if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = setTimeout(() => {
          autoAdvanceTimerRef.current = null;
          if (!isFocusedRef.current || !autoAdvanceRef.current) return;
          const activeStep = useOnboardingStore.getState().step;
          if (activeStep !== currentStepIdx) return;
          if (activeStep < STEPS.length - 1) setStep(activeStep + 1);
          else router.push('/(onboarding)/statement');
        }, useOnboardingStore.getState().voiceMuted ? 1400 : 450);
      };

      if (!useOnboardingStore.getState().voiceMuted) {
        speakAsync(data.nemo_reply, scheduleAdvance);
      } else {
        scheduleAdvance();
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' && !isFocusedRef.current) return;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setMood('concerned');
      if (err?.name === 'AbortError') {
        setErrorMsg('Voice processing timed out. Please try again or switch to Manual.');
      } else {
        setErrorMsg(err.message || 'Could not process voice. Try again or switch to Manual.');
      }
    } finally {
      if (voiceStepAbortRef.current) voiceStepAbortRef.current = null;
      if (isFocusedRef.current) setProcessing(false);
    }
  };

  const toggleMulti = (field: 'financial_goals' | 'financial_challenges', item: string) => {
    Haptics.selectionAsync().catch(() => {});
    const list = draft[field];
    patchDraft({
      [field]: list.includes(item) ? list.filter((i) => i !== item) : [...list, item],
    });
  };

  const completeOnboarding = async () => {
    cancelAllVoiceActivity({ stopRecorder: true });
    if (finishing) return;
    if (user) {
      setFinishing(true);
      setErrorMsg('');
      try {
        const updatedUser = await useOnboardingStore.getState().syncToBackend(true);
        useAuthStore.getState().setUser(updatedUser);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        router.replace('/(tabs)/home');
      } catch (err: any) {
        setErrorMsg(err?.message || 'Could not save your profile right now. Please try again.');
      } finally {
        setFinishing(false);
      }
    } else {
      useAuthStore.getState().setPendingOnboarding({ ...draft });
      router.push('/(auth)/signup');
    }
  };

  const handleNext = () => {
    cancelAllVoiceActivity({ stopRecorder: true });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (step < STEPS.length - 1) setStep(step + 1);
    else completeOnboarding();
  };

  const handleBack = () => {
    cancelAllVoiceActivity({ stopRecorder: true });
    Haptics.selectionAsync().catch(() => {});
    if (step > 0) setStep(step - 1);
    else router.back();
  };

  const totalEstExpenses = Object.values(draft.estimated_expenses).reduce((s, v) => s + (v || 0), 0);
  const totalEstIncome = (draft.monthly_income || 0) + (draft.additional_income || 0);
  const estSurplus = totalEstIncome - totalEstExpenses;

  const isStepFilled = (idx: number) => {
    if (idx === 0) return Boolean(draft.full_name);
    if (idx === 1) return draft.monthly_income > 0;
    if (idx === 2) return totalEstExpenses > 0;
    if (idx === 3) return draft.current_savings > 0 || draft.existing_debt > 0;
    return draft.financial_goals.length > 0;
  };

  const saveInlineChipEdit = () => {
    if (!editingChip) return;
    Haptics.selectionAsync().catch(() => {});
    const val = editingChip.numeric
      ? Number(editingChip.value.replace(/[^0-9.]/g, '')) || 0
      : editingChip.value.trim();

    if (editingChip.key.startsWith('exp:')) {
      const expKey = editingChip.key.slice(4) as keyof typeof draft.estimated_expenses;
      patchExpenses({ [expKey]: Number(val) || 0 });
    } else {
      patchDraft({ [editingChip.key]: val } as any);
    }
    setEditingChip(null);
  };

  const getMissingFieldHints = (): string[] => {
    const missing: string[] = [];
    if (step === 0) {
      if (!draft.full_name) missing.push('name');
      if (!draft.employment_status) missing.push('employment');
    } else if (step === 1) {
      if (draft.monthly_income <= 0) missing.push('monthly income');
      if (!draft.primary_income_source) missing.push('source');
      if (!draft.pay_frequency) missing.push('pay frequency');
    } else if (step === 2) {
      if (totalEstExpenses <= 0) missing.push('monthly expenses (rent, groceries, bills)');
    } else if (step === 3) {
      if (draft.current_savings <= 0 && draft.existing_debt <= 0) missing.push('savings or debt');
    } else {
      if (draft.financial_goals.length === 0) missing.push('at least 1 goal');
    }
    return missing;
  };

  const renderCapturedSummaryChips = () => {
    const chips: { key: string; label: string; rawVal: string; numeric: boolean; editable: boolean }[] = [];
    if (step === 0) {
      if (draft.full_name) chips.push({ key: 'full_name', label: `Name: ${draft.full_name}`, rawVal: draft.full_name, numeric: false, editable: true });
      if (draft.age_range) chips.push({ key: 'age_range', label: `Age: ${draft.age_range}`, rawVal: draft.age_range, numeric: false, editable: true });
      if (draft.employment_status) chips.push({ key: 'employment_status', label: draft.employment_status, rawVal: draft.employment_status, numeric: false, editable: true });
      if (draft.occupation) chips.push({ key: 'occupation', label: draft.occupation, rawVal: draft.occupation, numeric: false, editable: true });
    } else if (step === 1) {
      if (draft.monthly_income > 0) chips.push({ key: 'monthly_income', label: `Income: ${formatCurrency(draft.monthly_income, currency)}`, rawVal: String(draft.monthly_income), numeric: true, editable: true });
      if (draft.primary_income_source) chips.push({ key: 'primary_income_source', label: draft.primary_income_source, rawVal: draft.primary_income_source, numeric: false, editable: true });
      if (draft.additional_income > 0) chips.push({ key: 'additional_income', label: `Extra: ${formatCurrency(draft.additional_income, currency)}`, rawVal: String(draft.additional_income), numeric: true, editable: true });
      if (draft.pay_frequency) chips.push({ key: 'pay_frequency', label: `Paid ${draft.pay_frequency}`, rawVal: draft.pay_frequency, numeric: false, editable: true });
    } else if (step === 2) {
      Object.entries(draft.estimated_expenses).forEach(([k, v]) => {
        if (v > 0) chips.push({ key: `exp:${k}`, label: `${k}: ${formatCurrency(v, currency)}`, rawVal: String(v), numeric: true, editable: true });
      });
    } else if (step === 3) {
      if (draft.current_savings > 0) chips.push({ key: 'current_savings', label: `Savings: ${formatCurrency(draft.current_savings, currency)}`, rawVal: String(draft.current_savings), numeric: true, editable: true });
      if (draft.existing_debt > 0) chips.push({ key: 'existing_debt', label: `Debt: ${formatCurrency(draft.existing_debt, currency)}`, rawVal: String(draft.existing_debt), numeric: true, editable: true });
      if (draft.monthly_debt_repayment > 0) chips.push({ key: 'monthly_debt_repayment', label: `EMI: ${formatCurrency(draft.monthly_debt_repayment, currency)}/mo`, rawVal: String(draft.monthly_debt_repayment), numeric: true, editable: true });
    } else {
      draft.financial_goals.forEach((g) => chips.push({ key: `goal:${g}`, label: g, rawVal: g, numeric: false, editable: false }));
      draft.financial_challenges.forEach((c) => chips.push({ key: `chal:${c}`, label: c, rawVal: c, numeric: false, editable: false }));
    }

    const missing = getMissingFieldHints();
    if (chips.length === 0 && missing.length === 0) return null;
    return (
      <View style={[styles.capturedBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.capturedTitle, { color: colors.textSecondary }]}>
          {chips.length > 0 ? 'Captured by Nemo (tap chip to quick-edit)' : 'Say any of these to auto-fill'}
        </Text>
        {chips.length > 0 ? (
          <View style={styles.chipWrap}>
            {chips.map((c) => (
              <Pressable
                key={c.key}
                style={[styles.capturedChip, { backgroundColor: colors.primarySoft }]}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  if (c.editable) {
                    setEditingChip({ key: c.key, label: c.label.split(':')[0], numeric: c.numeric, value: c.rawVal });
                  } else {
                    setMode('manual');
                  }
                }}
              >
                <Check size={12} color={colors.primary} />
                <Text style={[styles.capturedChipText, { color: colors.heroDark }]}>{c.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {missing.length > 0 ? (
          <Text style={[styles.missingHint, { color: colors.textMuted }]}>
            Still needed: {missing.join(' · ')}
          </Text>
        ) : (
          <Text style={[styles.missingHint, { color: colors.success }]}>
            Step complete — ready for next step!
          </Text>
        )}
      </View>
    );
  };

  const renderSelectChip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      style={[
        styles.selectChip,
        {
          backgroundColor: active ? colors.primary : colors.bg,
          borderColor: active ? colors.primary : colors.border,
        },
      ]}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
    >
      <Text style={[styles.selectChipText, { color: active ? colors.onPrimary : colors.text }]}>
        {label}
      </Text>
    </Pressable>
  );

  const renderManualForm = () => {
    if (step === 0) {
      return (
        <View style={{ gap: 12 }}>
          {/* Fast-track Bank PDF Auto-fill Banner */}
          <Pressable
            style={[styles.fastTrackCard, { backgroundColor: colors.bannerTealBg, borderColor: colors.bannerTealBorder }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              cancelAllVoiceActivity({ stopRecorder: true });
              router.push('/(onboarding)/statement');
            }}
          >
            <View style={[styles.fastTrackIcon, { backgroundColor: colors.primary }]}>
              <FileUp size={17} color={colors.onPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.fastTrackTitle, { color: colors.heroDark }]}>
                Fast-track: Auto-fill from Bank PDF
              </Text>
              <Text style={[styles.fastTrackSub, { color: colors.textSecondary }]}>
                Let AI extract & estimate income/expenses — you verify before saving.
              </Text>
            </View>
            <ArrowRight size={16} color={colors.primary} />
          </Pressable>

          <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Full Name</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
              placeholder="e.g. Rahul Sharma"
              placeholderTextColor={colors.textMuted}
              value={draft.full_name}
              onChangeText={(v) => patchDraft({ full_name: v })}
            />
            <Text style={[styles.label, { color: colors.textSecondary }]}>Age Range</Text>
            <View style={styles.chipWrap}>
              {AGE_RANGES.map((a) =>
                renderSelectChip(a, draft.age_range === a, () => patchDraft({ age_range: a }))
              )}
            </View>
          </View>

          <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Employment Status</Text>
            <View style={styles.chipWrap}>
              {EMPLOYMENT.map((e) =>
                renderSelectChip(e, draft.employment_status === e, () => patchDraft({ employment_status: e }))
              )}
            </View>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Occupation (optional)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
              placeholder="e.g. Software Developer"
              placeholderTextColor={colors.textMuted}
              value={draft.occupation}
              onChangeText={(v) => patchDraft({ occupation: v })}
            />
          </View>
        </View>
      );
    }

    if (step === 1) {
      return (
        <View style={{ gap: 12 }}>
          <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Monthly Take-Home Income</Text>
            <View style={[styles.moneyInputWrap, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <Text style={[styles.moneyPrefix, { color: colors.primary }]}>{symbol}</Text>
              <TextInput
                style={[styles.moneyInputBig, { color: colors.heroDark }]}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                value={draft.monthly_income ? String(draft.monthly_income) : ''}
                onChangeText={(v) => patchDraft({ monthly_income: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
              />
            </View>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Additional Monthly Income (optional)</Text>
            <View style={[styles.moneyInputWrap, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <Text style={[styles.moneyPrefix, { color: colors.textMuted }]}>{symbol}</Text>
              <TextInput
                style={[styles.moneyInput, { color: colors.text }]}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                value={draft.additional_income ? String(draft.additional_income) : ''}
                onChangeText={(v) => patchDraft({ additional_income: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
              />
            </View>
          </View>

          <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Primary Income Source</Text>
            <View style={styles.chipWrap}>
              {INCOME_SOURCES.map((src) =>
                renderSelectChip(src, draft.primary_income_source === src, () =>
                  patchDraft({ primary_income_source: src })
                )
              )}
            </View>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Pay Frequency</Text>
            <View style={styles.chipWrap}>
              {PAY_FREQ.map((f) =>
                renderSelectChip(f.charAt(0).toUpperCase() + f.slice(1), draft.pay_frequency === f, () =>
                  patchDraft({ pay_frequency: f })
                )
              )}
            </View>
          </View>
        </View>
      );
    }

    if (step === 2) {
      return (
        <View style={{ gap: 10 }}>
          {/* Live Expense Total vs Income Pill */}
          <View style={[styles.liveCalcBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.liveCalcLabel, { color: colors.textMuted }]}>EST. EXPENSES</Text>
              <Text style={[styles.liveCalcVal, { color: colors.heroDark }]}>
                {formatCurrency(totalEstExpenses, currency)}
              </Text>
            </View>
            {totalEstIncome > 0 ? (
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.liveCalcLabel, { color: colors.textMuted }]}>EST. LEFT OVER</Text>
                <Text style={[styles.liveCalcVal, { color: estSurplus >= 0 ? colors.success : colors.danger }]}>
                  {formatCurrency(estSurplus, currency, { showSign: true })}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border, gap: 0, paddingVertical: 6 }]}>
            {EXPENSE_KEYS.map(({ key, label, iconCat }, idx) => (
              <View
                key={key}
                style={[
                  styles.expenseRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: colors.surfaceMuted },
                ]}
              >
                <CategoryIcon category={iconCat} size={36} iconSize={16} />
                <Text style={[styles.expenseLabel, { color: colors.heroDark }]}>{label}</Text>
                <View style={[styles.expenseAmtWrap, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                  <Text style={[styles.expenseSym, { color: colors.textMuted }]}>{symbol}</Text>
                  <TextInput
                    style={[styles.expenseInput, { color: colors.heroDark }]}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor={colors.textMuted}
                    value={draft.estimated_expenses[key] ? String(draft.estimated_expenses[key]) : ''}
                    onChangeText={(v) =>
                      patchExpenses({ [key]: Number(v.replace(/[^0-9.]/g, '')) || 0 })
                    }
                  />
                </View>
              </View>
            ))}
          </View>
        </View>
      );
    }

    if (step === 3) {
      return (
        <View style={{ gap: 12 }}>
          <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Current Total Savings</Text>
            <View style={[styles.moneyInputWrap, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <Text style={[styles.moneyPrefix, { color: colors.success }]}>{symbol}</Text>
              <TextInput
                style={[styles.moneyInputBig, { color: colors.heroDark }]}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                value={draft.current_savings ? String(draft.current_savings) : ''}
                onChangeText={(v) => patchDraft({ current_savings: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
              />
            </View>
          </View>

          <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Total Existing Debt (optional)</Text>
            <View style={[styles.moneyInputWrap, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <Text style={[styles.moneyPrefix, { color: colors.textMuted }]}>{symbol}</Text>
              <TextInput
                style={[styles.moneyInput, { color: colors.text }]}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                value={draft.existing_debt ? String(draft.existing_debt) : ''}
                onChangeText={(v) => patchDraft({ existing_debt: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
              />
            </View>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Monthly Debt Repayments / EMIs</Text>
            <View style={[styles.moneyInputWrap, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <Text style={[styles.moneyPrefix, { color: colors.textMuted }]}>{symbol}</Text>
              <TextInput
                style={[styles.moneyInput, { color: colors.text }]}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                value={draft.monthly_debt_repayment ? String(draft.monthly_debt_repayment) : ''}
                onChangeText={(v) =>
                  patchDraft({ monthly_debt_repayment: Number(v.replace(/[^0-9.]/g, '')) || 0 })
                }
              />
            </View>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Other Monthly Commitments</Text>
            <View style={[styles.moneyInputWrap, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <Text style={[styles.moneyPrefix, { color: colors.textMuted }]}>{symbol}</Text>
              <TextInput
                style={[styles.moneyInput, { color: colors.text }]}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                value={draft.other_commitments ? String(draft.other_commitments) : ''}
                onChangeText={(v) => patchDraft({ other_commitments: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
              />
            </View>
          </View>
        </View>
      );
    }

    return (
      <View style={{ gap: 12 }}>
        <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>Financial Goals (pick all that apply)</Text>
          <View style={styles.chipWrap}>
            {GOALS.map((g) =>
              renderSelectChip(g, draft.financial_goals.includes(g), () =>
                toggleMulti('financial_goals', g)
              )
            )}
          </View>
        </View>

        <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>Current Challenges</Text>
          <View style={styles.chipWrap}>
            {CHALLENGES.map((c) =>
              renderSelectChip(c, draft.financial_challenges.includes(c), () =>
                toggleMulti('financial_challenges', c)
              )
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      {/* Header + Progress */}
      <View style={styles.header}>
        <Pressable
          onPress={handleBack}
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <ArrowLeft size={20} color={colors.heroDark} />
        </Pressable>
        <View style={[styles.progressTrack, { backgroundColor: colors.surfaceMuted }]}>
          <View
            style={[
              styles.progressFill,
              { width: `${((step + 1) / STEPS.length) * 100}%`, backgroundColor: colors.primary },
            ]}
          />
        </View>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            if (!voiceMuted) {
              cancelAllVoiceActivity();
            }
            toggleMute();
          }}
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          accessibilityLabel={voiceMuted ? 'Unmute Nemo voice' : 'Mute Nemo voice'}
        >
          {voiceMuted ? (
            <VolumeX size={20} color={colors.textMuted} />
          ) : (
            <Volume2 size={20} color={colors.primary} />
          )}
        </Pressable>
      </View>

      {/* Clickable Step Pills with Done Checkmarks */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ maxHeight: 38, marginTop: 10 }}
        contentContainerStyle={{ paddingHorizontal: Spacing.lg, gap: 6, alignItems: 'center' }}
      >
        {STEPS.map((s, idx) => {
          const active = idx === step;
          const done = isStepFilled(idx);
          return (
            <Pressable
              key={s.title}
              onPress={() => {
                cancelAllVoiceActivity({ stopRecorder: true });
                Haptics.selectionAsync().catch(() => {});
                setStep(idx);
              }}
              style={[
                styles.stepChip,
                {
                  backgroundColor: active ? colors.primary : colors.surface,
                  borderColor: active ? colors.primary : done ? colors.bannerTealBorder : colors.border,
                },
              ]}
            >
              {done && !active ? <Check size={11} color={colors.success} /> : null}
              <Text
                style={[
                  styles.stepChipText,
                  { color: active ? colors.onPrimary : colors.textSecondary },
                ]}
              >
                {idx + 1}. {s.title}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Voice vs Manual Mode Switcher (Cohesive Teal) */}
      <View style={[styles.modeSwitchWrap, { backgroundColor: colors.surfaceMuted }]}>
        <Pressable
          style={[styles.modePill, mode === 'voice' && { backgroundColor: colors.primary }]}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setMode('voice');
          }}
        >
          <Mic size={15} color={mode === 'voice' ? colors.onPrimary : colors.textSecondary} />
          <Text style={[styles.modeText, { color: mode === 'voice' ? colors.onPrimary : colors.textSecondary }]}>
            Voice with Nemo
          </Text>
        </Pressable>
        <Pressable
          style={[styles.modePill, mode === 'manual' && { backgroundColor: colors.primary }]}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            cancelAllVoiceActivity({ stopRecorder: true });
            setMode('manual');
          }}
        >
          <Keyboard size={15} color={mode === 'manual' ? colors.onPrimary : colors.textSecondary} />
          <Text style={[styles.modeText, { color: mode === 'manual' ? colors.onPrimary : colors.textSecondary }]}>
            Manual Entry
          </Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollBody}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={[styles.stepEyebrow, { color: colors.primary }]}>
            STEP {step + 1} OF {STEPS.length} · {currentStep.title.toUpperCase()}
          </Text>

          {mode === 'voice' ? (
            <View style={styles.voiceStage}>
              <NemoMascot
                mood={mood}
                size={onboardingMascotSize}
                showPulse={Boolean(recording) || processing}
                showShadow
                showEffects
                darkSurface={isDark}
                interactive
              />

              <View style={[styles.speechBubble, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.speechText, { color: colors.heroDark }]}>{nemoSpeech}</Text>
              </View>

              {lastTranscript ? (
                <Text style={[styles.transcriptText, { color: colors.textSecondary }]}>
                  You said: "{lastTranscript}"
                </Text>
              ) : (
                <Text style={[styles.hintText, { color: colors.textMuted }]}>{currentStep.hint}</Text>
              )}

              {errorMsg ? (
                <Text style={[styles.errorText, { color: colors.danger, backgroundColor: colors.dangerSoft }]}>
                  {errorMsg}
                </Text>
              ) : null}

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 12 }}>
                {recording ? (
                  <Pressable
                    onPress={cancelRecording}
                    hitSlop={10}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 22,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: colors.surfaceMuted,
                      borderWidth: 1,
                      borderColor: colors.border,
                    }}
                    accessibilityLabel="Cancel recording"
                  >
                    <X size={20} color={colors.textSecondary} />
                  </Pressable>
                ) : null}

                <Pressable
                  style={[
                    styles.micOrb,
                    { backgroundColor: recording ? colors.accent : colors.primary, marginTop: 0 },
                    processing && { opacity: 0.7 },
                  ]}
                  disabled={processing}
                  onPress={recording ? stopAndProcessRecording : startRecording}
                  accessibilityLabel={recording ? 'Finish recording' : 'Start voice answer'}
                >
                  {processing ? (
                    <ActivityIndicator color={colors.onPrimary} size="large" />
                  ) : recording ? (
                    <Square color="#FFF" size={26} fill="#FFF" />
                  ) : (
                    <Mic color={colors.onPrimary} size={30} />
                  )}
                </Pressable>
              </View>
              <Text style={[styles.micCaption, { color: colors.textSecondary }]}>
                {processing
                  ? 'Nemo is organizing your answer...'
                  : recording
                  ? `Listening · 0:${String(recordSecs).padStart(2, '0')} · Tap square to finish`
                  : 'Tap to answer by voice'}
              </Text>

              {recording ? (
                <View style={{ marginTop: 10 }}>
                  <VoiceWaveform />
                </View>
              ) : null}

              <View style={[styles.autoAdvanceRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.autoAdvanceLabel, { color: colors.textSecondary }]}>
                  Auto-continue when step completes
                </Text>
                <Switch
                  value={autoAdvance}
                  onValueChange={(v) => {
                    Haptics.selectionAsync().catch(() => {});
                    setAutoAdvance(v);
                  }}
                  trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {renderCapturedSummaryChips()}
            </View>
          ) : (
            <View>
              <Text style={[styles.manualTitle, { color: colors.heroDark }]}>
                {currentStep.prompt}
              </Text>
              {renderManualForm()}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Bottom Action Bar (Cohesive Teal) */}
      <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
        <Pressable
          style={[styles.nextBtn, { backgroundColor: colors.primary }, finishing && { opacity: 0.78 }]}
          onPress={handleNext}
          disabled={finishing}
        >
          {finishing ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <>
              <Text style={[styles.nextBtnText, { color: colors.onPrimary }]}>
                {step === STEPS.length - 1
                  ? user
                    ? 'Finish & Open Dashboard'
                    : 'Save & Create Account'
                  : 'Continue'}
              </Text>
              <ArrowRight size={18} color={colors.onPrimary} />
            </>
          )}
        </Pressable>
        {step >= 1 && step < STEPS.length - 1 && draft.monthly_income > 0 ? (
          <Pressable
            style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 2 }}
            hitSlop={6}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              completeOnboarding();
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textMuted }}>
              Finish later · Jump to Dashboard →
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Inline Quick-Edit Modal for Voice-Captured Chips */}
      <Modal
        visible={Boolean(editingChip)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingChip(null)}
      >
        <View style={styles.chipModalBackdrop}>
          <View style={[styles.chipModalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[styles.chipModalTitle, { color: colors.heroDark }]}>
                Edit {editingChip?.label || 'value'}
              </Text>
              <Pressable onPress={() => setEditingChip(null)} hitSlop={8}>
                <X size={18} color={colors.textMuted} />
              </Pressable>
            </View>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
              autoFocus
              keyboardType={editingChip?.numeric ? 'numeric' : 'default'}
              value={editingChip?.value || ''}
              onChangeText={(v) => setEditingChip((prev) => (prev ? { ...prev, value: v } : null))}
              onSubmitEditing={saveInlineChipEdit}
            />
            <Pressable style={[styles.nextBtn, { backgroundColor: colors.primary, paddingVertical: 12 }]} onPress={saveInlineChipEdit}>
              <Text style={[styles.nextBtnText, { color: colors.onPrimary }]}>Save Update</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.md, paddingTop: 8, gap: 12 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  progressTrack: { flex: 1, height: 6, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
  stepChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  stepChipText: { fontSize: 11.5, fontWeight: '700' },
  modeSwitchWrap: { flexDirection: 'row', marginHorizontal: Spacing.lg, marginTop: 12, padding: 4, borderRadius: Radius.full },
  modePill: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9.5, borderRadius: Radius.full },
  modeText: { fontSize: 13, fontWeight: '800' },
  scrollBody: { padding: Spacing.lg, paddingBottom: 32 },
  stepEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1, marginBottom: 8 },
  voiceStage: { alignItems: 'center', marginTop: 6 },
  speechBubble: { padding: 16, borderRadius: Radius.lg, borderWidth: 1, marginTop: 14, width: '100%', ...Shadow.card },
  speechText: { fontSize: 16, lineHeight: 23, fontWeight: '700', textAlign: 'center' },
  hintText: { fontSize: 13, textAlign: 'center', marginTop: 10, paddingHorizontal: 12 },
  transcriptText: { fontSize: 13, fontStyle: 'italic', marginTop: 10, textAlign: 'center' },
  micOrb: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center', marginTop: 22, ...Shadow.floating },
  micCaption: { fontSize: 13, fontWeight: '600', marginTop: 10 },
  capturedBox: { width: '100%', borderRadius: Radius.md, padding: 14, marginTop: 20, borderWidth: 1 },
  capturedTitle: { fontSize: 12, fontWeight: '700', marginBottom: 8 },
  capturedChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radius.full },
  capturedChipText: { fontSize: 12, fontWeight: '700' },
  missingHint: { fontSize: 11.5, fontWeight: '600', marginTop: 10 },
  autoAdvanceRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  autoAdvanceLabel: { fontSize: 12, fontWeight: '700' },
  chipModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8,18,36,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  chipModalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    gap: 12,
    ...Shadow.card,
  },
  chipModalTitle: { fontSize: 16, fontWeight: '800', textTransform: 'capitalize' },

  manualTitle: { fontSize: 20, fontWeight: '800', marginBottom: 14, lineHeight: 27 },
  fastTrackCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  fastTrackIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  fastTrackTitle: { fontSize: 13.5, fontWeight: '800' },
  fastTrackSub: { fontSize: 11.5, marginTop: 2, lineHeight: 16 },
  formCard: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    gap: 10,
    ...Shadow.card,
  },
  label: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  moneyInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  moneyPrefix: { fontSize: 18, fontWeight: '800', marginRight: 6 },
  moneyInputBig: { flex: 1, minWidth: 0, fontSize: 22, fontWeight: '800', paddingVertical: 12, fontVariant: ['tabular-nums'] },
  moneyInput: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '700', paddingVertical: 11, fontVariant: ['tabular-nums'] },
  liveCalcBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  liveCalcLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  liveCalcVal: { fontSize: 18, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  selectChip: { borderWidth: 1, paddingHorizontal: 13, paddingVertical: 8.5, borderRadius: Radius.full },
  selectChipText: { fontSize: 12.5, fontWeight: '700' },
  expenseRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  expenseLabel: { flex: 1, flexShrink: 1, fontSize: 14, fontWeight: '700' },
  expenseAmtWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    width: 124,
    overflow: 'hidden',
  },
  expenseSym: { fontSize: 14, fontWeight: '700', flexShrink: 0 },
  expenseInput: {
    flex: 1,
    minWidth: 0,
    textAlign: 'right',
    fontSize: 15,
    fontWeight: '800',
    paddingVertical: 8,
    fontVariant: ['tabular-nums'],
  },
  errorText: { padding: 10, borderRadius: Radius.sm, fontSize: 13, marginTop: 10, textAlign: 'center', width: '100%' },
  footer: { padding: Spacing.md, borderTopWidth: 1 },
  nextBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 15.5, borderRadius: Radius.full, ...Shadow.card },
  nextBtnText: { fontSize: 15.5, fontWeight: '800' },
});
