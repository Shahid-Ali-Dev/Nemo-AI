// mobile/app/(onboarding)/index.tsx
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Audio } from 'expo-av';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Mic,
  Square,
  Volume2,
  VolumeX,
  Keyboard,
} from 'lucide-react-native';
import { NemoMascot, NemoMood } from '../../src/components/NemoMascot';
import { API_BASE_URL, apiRequest } from '../../src/services/api';
import { playNemoAudio, stopNemoSpeech } from '../../src/services/audio';
import { useOnboardingStore } from '../../src/store/onboardingStore';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';

const STEPS = [
  {
    title: 'About You',
    prompt: "Hi! I'm Nemo. Tell me your name, age range, and what you do for work.",
    hint: 'e.g., "I’m Rahul, 25, working full-time as a software engineer."',
  },
  {
    title: 'Monthly Income',
    prompt: 'What is your monthly take-home income, main source, and how often are you paid?',
    hint: 'e.g., "I make 65,000 a month from my salary plus 10,000 from freelance."',
  },
  {
    title: 'Monthly Expenses',
    prompt: 'Roughly how much goes toward rent, groceries, transport, and subscriptions each month?',
    hint: 'e.g., "Rent is 15,000, groceries 6,000, transport 3,000, subscriptions 1,500."',
  },
  {
    title: 'Savings & Debt',
    prompt: 'How much do you currently have saved, and do you have any debt or monthly EMIs?',
    hint: 'e.g., "I have 80,000 saved and pay 5,000 a month on a student loan."',
  },
  {
    title: 'Goals & Challenges',
    prompt: 'What is your top money goal right now, and what feels hardest about managing money?',
    hint: 'e.g., "I want to build savings, but I keep spending more than planned."',
  },
];

const AGE_RANGES = ['18-24', '25-34', '35-44', '45-54', '55+'];
const EMPLOYMENT = ['Full-time', 'Part-time', 'Freelance', 'Business', 'Student', 'Unemployed'];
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
const EXPENSE_KEYS: { key: keyof ReturnType<typeof useOnboardingStore.getState>['draft']['estimated_expenses']; label: string }[] = [
  { key: 'housing', label: 'Rent / Housing' },
  { key: 'groceries', label: 'Groceries' },
  { key: 'transportation', label: 'Transportation' },
  { key: 'utilities', label: 'Utilities & Bills' },
  { key: 'shopping', label: 'Shopping' },
  { key: 'entertainment', label: 'Entertainment' },
  { key: 'subscriptions', label: 'Subscriptions' },
  { key: 'healthcare', label: 'Healthcare' },
  { key: 'other', label: 'Other' },
];

export default function OnboardingFlowScreen() {
  const router = useRouter();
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

  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [processing, setProcessing] = useState(false);
  const [mood, setMood] = useState<NemoMood>('idle');
  const [nemoSpeech, setNemoSpeech] = useState(STEPS[step].prompt);
  const [lastTranscript, setLastTranscript] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const spokenStepRef = useRef<number | null>(null);

  const currentStep = STEPS[step];

  // Speak Nemo's question when entering a new step in Voice mode
  useEffect(() => {
    setNemoSpeech(STEPS[step].prompt);
    setLastTranscript('');
    setErrorMsg('');
    setMood('idle');

    if (mode === 'voice' && !voiceMuted && spokenStepRef.current !== step) {
      spokenStepRef.current = step;
      apiRequest<{ audio_base64: string | null }>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({ text: STEPS[step].prompt }),
      })
        .then((res) => playNemoAudio(res.audio_base64, STEPS[step].prompt))
        .catch(() => playNemoAudio(null, STEPS[step].prompt));
    }
    return () => {
      stopNemoSpeech();
    };
  }, [step, mode]);

  const startRecording = async () => {
    try {
      setErrorMsg('');
      await stopNemoSpeech();
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        setErrorMsg('Microphone permission is needed for Voice Mode. You can switch to Manual anytime.');
        return;
      }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording: rec } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setRecording(rec);
      setMood('listening');
    } catch {
      setErrorMsg('Could not start microphone recording.');
    }
  };

  const stopAndProcessRecording = async () => {
    if (!recording) return;
    setProcessing(true);
    setMood('thinking');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      setRecording(null);
      if (!uri) throw new Error('Audio file missing.');

      const form = new FormData();
      form.append('step_index', String(step));
      form.append('current_draft', JSON.stringify(draft));
      form.append('audio', {
        uri,
        name: 'onboarding.m4a',
        type: 'audio/m4a',
      } as any);

      const response = await fetch(`${API_BASE_URL}/api/onboarding/voice-step`, {
        method: 'POST',
        body: form,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Voice processing failed.');

      setLastTranscript(data.transcript);
      mergeVoiceExtraction(data.extracted);
      setNemoSpeech(data.nemo_reply);
      setMood(data.mood || 'happy');

      if (!voiceMuted) {
        await playNemoAudio(data.audio_base64, data.nemo_reply);
      }
    } catch (err: any) {
      setMood('concerned');
      setErrorMsg(err.message || 'Could not process voice. Try again or switch to Manual.');
    } finally {
      setProcessing(false);
    }
  };

  const toggleMulti = (field: 'financial_goals' | 'financial_challenges', item: string) => {
    Haptics.selectionAsync();
    const list = draft[field];
    patchDraft({
      [field]: list.includes(item) ? list.filter((i) => i !== item) : [...list, item],
    });
  };

  const handleNext = () => {
    stopNemoSpeech();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (step < STEPS.length - 1) {
      setStep(step + 1);
    } else {
      router.push('/(onboarding)/statement');
    }
  };

  const handleBack = () => {
    stopNemoSpeech();
    if (step > 0) setStep(step - 1);
    else router.back();
  };

  const renderCapturedSummaryChips = () => {
    const chips: string[] = [];
    if (step === 0) {
      if (draft.full_name) chips.push(`Name: ${draft.full_name}`);
      if (draft.age_range) chips.push(`Age: ${draft.age_range}`);
      if (draft.employment_status) chips.push(draft.employment_status);
      if (draft.occupation) chips.push(draft.occupation);
    } else if (step === 1) {
      if (draft.monthly_income > 0) chips.push(`Income: ₹${draft.monthly_income.toLocaleString()}`);
      if (draft.primary_income_source) chips.push(draft.primary_income_source);
      if (draft.additional_income > 0) chips.push(`Extra: ₹${draft.additional_income.toLocaleString()}`);
      if (draft.pay_frequency) chips.push(`Paid ${draft.pay_frequency}`);
    } else if (step === 2) {
      Object.entries(draft.estimated_expenses).forEach(([k, v]) => {
        if (v > 0) chips.push(`${k}: ₹${v.toLocaleString()}`);
      });
    } else if (step === 3) {
      if (draft.current_savings > 0) chips.push(`Savings: ₹${draft.current_savings.toLocaleString()}`);
      if (draft.existing_debt > 0) chips.push(`Debt: ₹${draft.existing_debt.toLocaleString()}`);
      if (draft.monthly_debt_repayment > 0) chips.push(`EMI: ₹${draft.monthly_debt_repayment.toLocaleString()}/mo`);
    } else if (step === 4) {
      draft.financial_goals.forEach((g) => chips.push(`Goal: ${g}`));
      draft.financial_challenges.forEach((c) => chips.push(`Challenge: ${c}`));
    }

    if (chips.length === 0) return null;
    return (
      <View style={styles.capturedBox}>
        <View style={styles.capturedHeader}>
          <Text style={styles.capturedTitle}>Captured by Nemo (tap Manual to tweak)</Text>
        </View>
        <View style={styles.chipWrap}>
          {chips.map((label) => (
            <Pressable key={label} style={styles.capturedChip} onPress={() => setMode('manual')}>
              <Check size={13} color={Colors.primary} />
              <Text style={styles.capturedChipText}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  };

  const renderManualForm = () => {
    if (step === 0) {
      return (
        <View style={styles.formBlock}>
          <Text style={styles.label}>Your Name</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Shahid Ali"
            placeholderTextColor={Colors.textMuted}
            value={draft.full_name}
            onChangeText={(v) => patchDraft({ full_name: v })}
          />
          <Text style={styles.label}>Age Range</Text>
          <View style={styles.chipWrap}>
            {AGE_RANGES.map((a) => (
              <Pressable
                key={a}
                style={[styles.selectChip, draft.age_range === a && styles.selectChipActive]}
                onPress={() => patchDraft({ age_range: a })}
              >
                <Text style={[styles.selectChipText, draft.age_range === a && styles.selectChipTextActive]}>{a}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Employment Status</Text>
          <View style={styles.chipWrap}>
            {EMPLOYMENT.map((e) => (
              <Pressable
                key={e}
                style={[styles.selectChip, draft.employment_status === e && styles.selectChipActive]}
                onPress={() => patchDraft({ employment_status: e })}
              >
                <Text style={[styles.selectChipText, draft.employment_status === e && styles.selectChipTextActive]}>{e}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Occupation (optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Software Developer"
            placeholderTextColor={Colors.textMuted}
            value={draft.occupation}
            onChangeText={(v) => patchDraft({ occupation: v })}
          />
        </View>
      );
    }

    if (step === 1) {
      return (
        <View style={styles.formBlock}>
          <Text style={styles.label}>Monthly Take-Home Income (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            placeholder="e.g. 65000"
            placeholderTextColor={Colors.textMuted}
            value={draft.monthly_income ? String(draft.monthly_income) : ''}
            onChangeText={(v) => patchDraft({ monthly_income: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
          />
          <Text style={styles.label}>Primary Income Source</Text>
          <TextInput
            style={styles.input}
            placeholder="Salary, Freelance, Business..."
            placeholderTextColor={Colors.textMuted}
            value={draft.primary_income_source}
            onChangeText={(v) => patchDraft({ primary_income_source: v })}
          />
          <Text style={styles.label}>Additional Monthly Income (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            placeholder="0"
            placeholderTextColor={Colors.textMuted}
            value={draft.additional_income ? String(draft.additional_income) : ''}
            onChangeText={(v) => patchDraft({ additional_income: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
          />
          <Text style={styles.label}>Pay Frequency</Text>
          <View style={styles.chipWrap}>
            {PAY_FREQ.map((f) => (
              <Pressable
                key={f}
                style={[styles.selectChip, draft.pay_frequency === f && styles.selectChipActive]}
                onPress={() => patchDraft({ pay_frequency: f })}
              >
                <Text style={[styles.selectChipText, draft.pay_frequency === f && styles.selectChipTextActive]}>{f}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      );
    }

    if (step === 2) {
      return (
        <View style={styles.formBlock}>
          <Text style={styles.helperNote}>Rough monthly estimates are fine — you can also upload a bank PDF next.</Text>
          {EXPENSE_KEYS.map(({ key, label }) => (
            <View key={key} style={styles.expenseRow}>
              <Text style={styles.expenseLabel}>{label}</Text>
              <TextInput
                style={styles.expenseInput}
                keyboardType="numeric"
                placeholder="₹0"
                placeholderTextColor={Colors.textMuted}
                value={draft.estimated_expenses[key] ? String(draft.estimated_expenses[key]) : ''}
                onChangeText={(v) =>
                  patchExpenses({ [key]: Number(v.replace(/[^0-9.]/g, '')) || 0 })
                }
              />
            </View>
          ))}
        </View>
      );
    }

    if (step === 3) {
      return (
        <View style={styles.formBlock}>
          <Text style={styles.label}>Current Total Savings (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            placeholder="e.g. 100000"
            value={draft.current_savings ? String(draft.current_savings) : ''}
            onChangeText={(v) => patchDraft({ current_savings: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
          />
          <Text style={styles.label}>Total Existing Debt (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            placeholder="0"
            value={draft.existing_debt ? String(draft.existing_debt) : ''}
            onChangeText={(v) => patchDraft({ existing_debt: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
          />
          <Text style={styles.label}>Monthly Debt Repayments / EMIs (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            placeholder="0"
            value={draft.monthly_debt_repayment ? String(draft.monthly_debt_repayment) : ''}
            onChangeText={(v) => patchDraft({ monthly_debt_repayment: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
          />
          <Text style={styles.label}>Other Monthly Commitments (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            placeholder="0"
            value={draft.other_commitments ? String(draft.other_commitments) : ''}
            onChangeText={(v) => patchDraft({ other_commitments: Number(v.replace(/[^0-9.]/g, '')) || 0 })}
          />
        </View>
      );
    }

    return (
      <View style={styles.formBlock}>
        <Text style={styles.label}>Financial Goals (select all that apply)</Text>
        <View style={styles.chipWrap}>
          {GOALS.map((g) => {
            const active = draft.financial_goals.includes(g);
            return (
              <Pressable
                key={g}
                style={[styles.selectChip, active && styles.selectChipActive]}
                onPress={() => toggleMulti('financial_goals', g)}
              >
                <Text style={[styles.selectChipText, active && styles.selectChipTextActive]}>{g}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.label, { marginTop: 12 }]}>Current Challenges</Text>
        <View style={styles.chipWrap}>
          {CHALLENGES.map((c) => {
            const active = draft.financial_challenges.includes(c);
            return (
              <Pressable
                key={c}
                style={[styles.selectChip, active && styles.selectChipActive]}
                onPress={() => toggleMulti('financial_challenges', c)}
              >
                <Text style={[styles.selectChipText, active && styles.selectChipTextActive]}>{c}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header + Progress */}
      <View style={styles.header}>
        <Pressable onPress={handleBack} style={styles.iconBtn}>
          <ArrowLeft size={20} color={Colors.text} />
        </Pressable>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${((step + 1) / (STEPS.length + 1)) * 100}%` }]} />
        </View>
        <Pressable onPress={toggleMute} style={styles.iconBtn}>
          {voiceMuted ? <VolumeX size={20} color={Colors.textMuted} /> : <Volume2 size={20} color={Colors.primary} />}
        </Pressable>
      </View>

      {/* Voice vs Manual Switcher */}
      <View style={styles.modeSwitchWrap}>
        <Pressable
          style={[styles.modePill, mode === 'voice' && styles.modePillActive]}
          onPress={() => setMode('voice')}
        >
          <Mic size={15} color={mode === 'voice' ? '#FFF' : Colors.textSecondary} />
          <Text style={[styles.modeText, mode === 'voice' && styles.modeTextActive]}>Voice with Nemo</Text>
        </Pressable>
        <Pressable
          style={[styles.modePill, mode === 'manual' && styles.modePillActive]}
          onPress={() => {
            stopNemoSpeech();
            setMode('manual');
          }}
        >
          <Keyboard size={15} color={mode === 'manual' ? '#FFF' : Colors.textSecondary} />
          <Text style={[styles.modeText, mode === 'manual' && styles.modeTextActive]}>Manual Entry</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
        <Text style={styles.stepEyebrow}>
          STEP {step + 1} OF {STEPS.length + 1} · {currentStep.title.toUpperCase()}
        </Text>

        {mode === 'voice' ? (
          <View style={styles.voiceStage}>
            <NemoMascot mood={mood} size={136} showPulse={Boolean(recording) || processing} />

            <View style={styles.speechBubble}>
              <Text style={styles.speechText}>{nemoSpeech}</Text>
            </View>

            {lastTranscript ? (
              <Text style={styles.transcriptText}>You said: "{lastTranscript}"</Text>
            ) : (
              <Text style={styles.hintText}>{currentStep.hint}</Text>
            )}

            {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

            {/* Tap-to-Speak / Tap-to-Stop Orb */}
            <Pressable
              style={[
                styles.micOrb,
                recording && styles.micOrbRecording,
                processing && { opacity: 0.7 },
              ]}
              disabled={processing}
              onPress={recording ? stopAndProcessRecording : startRecording}
            >
              {processing ? (
                <ActivityIndicator color="#FFF" size="large" />
              ) : recording ? (
                <Square color="#FFF" size={26} fill="#FFF" />
              ) : (
                <Mic color="#FFF" size={30} />
              )}
            </Pressable>
            <Text style={styles.micCaption}>
              {processing ? 'Nemo is organizing your answer...' : recording ? 'Tap to finish speaking' : 'Tap to answer by voice'}
            </Text>

            {renderCapturedSummaryChips()}
          </View>
        ) : (
          <View>
            <Text style={styles.manualTitle}>{currentStep.prompt}</Text>
            {renderManualForm()}
          </View>
        )}
      </ScrollView>

      {/* Bottom Bar */}
      <View style={styles.footer}>
        <Pressable style={styles.nextBtn} onPress={handleNext}>
          <Text style={styles.nextBtnText}>
            {step === STEPS.length - 1 ? 'Next: Bank Statement (Optional)' : 'Continue'}
          </Text>
          <ArrowRight size={18} color="#FFF" />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.md, paddingTop: 8, gap: 12 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.border },
  progressTrack: { flex: 1, height: 6, backgroundColor: Colors.surfaceMuted, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: Colors.primary, borderRadius: 4 },
  modeSwitchWrap: { flexDirection: 'row', backgroundColor: Colors.surfaceMuted, marginHorizontal: Spacing.lg, marginTop: 14, padding: 4, borderRadius: Radius.full },
  modePill: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: Radius.full },
  modePillActive: { backgroundColor: Colors.heroDark },
  modeText: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary },
  modeTextActive: { color: '#FFF' },
  scrollBody: { padding: Spacing.lg, paddingBottom: 32 },
  stepEyebrow: { fontSize: 11, fontWeight: '800', color: Colors.primary, letterSpacing: 1, marginBottom: 10 },
  voiceStage: { alignItems: 'center', marginTop: 6 },
  speechBubble: { backgroundColor: Colors.surface, padding: 16, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, marginTop: 14, width: '100%', ...Shadow.card },
  speechText: { fontSize: 16, lineHeight: 23, color: Colors.text, fontWeight: '600', textAlign: 'center' },
  hintText: { fontSize: 13, color: Colors.textMuted, textAlign: 'center', marginTop: 10, paddingHorizontal: 12 },
  transcriptText: { fontSize: 13, color: Colors.textSecondary, fontStyle: 'italic', marginTop: 10, textAlign: 'center' },
  micOrb: { width: 78, height: 78, borderRadius: 39, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 22, ...Shadow.floating },
  micOrbRecording: { backgroundColor: Colors.accent },
  micCaption: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary, marginTop: 10 },
  capturedBox: { width: '100%', backgroundColor: Colors.surface, borderRadius: Radius.md, padding: 14, marginTop: 20, borderWidth: 1, borderColor: Colors.border },
  capturedHeader: { marginBottom: 8 },
  capturedTitle: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
  capturedChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: Colors.primarySoft, paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radius.full },
  capturedChipText: { fontSize: 12, fontWeight: '700', color: Colors.heroDark },
  manualTitle: { fontSize: 20, fontWeight: '800', color: Colors.text, marginBottom: 16, lineHeight: 27 },
  formBlock: { gap: 10 },
  label: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary, marginTop: 4 },
  helperNote: { fontSize: 13, color: Colors.textSecondary, marginBottom: 6 },
  input: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, color: Colors.text },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  selectChip: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 13, paddingVertical: 9, borderRadius: Radius.full },
  selectChipActive: { backgroundColor: Colors.heroDark, borderColor: Colors.heroDark },
  selectChipText: { fontSize: 13, fontWeight: '600', color: Colors.text },
  selectChipTextActive: { color: '#FFF' },
  expenseRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Colors.surface, paddingHorizontal: 14, paddingVertical: 10, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border },
  expenseLabel: { fontSize: 14, fontWeight: '600', color: Colors.text },
  expenseInput: { width: 110, textAlign: 'right', fontSize: 15, fontWeight: '700', color: Colors.text },
  errorText: { color: Colors.danger, backgroundColor: Colors.dangerSoft, padding: 10, borderRadius: Radius.sm, fontSize: 13, marginTop: 10, textAlign: 'center', width: '100%' },
  footer: { padding: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.surface },
  nextBtn: { backgroundColor: Colors.heroDark, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16, borderRadius: Radius.md },
  nextBtnText: { color: '#FFF', fontSize: 15, fontWeight: '700' },
});