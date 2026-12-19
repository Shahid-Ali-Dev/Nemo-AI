// mobile/app/live-voice.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { CheckCircle2, Mic, MicOff, PhoneOff, Square } from 'lucide-react-native';
import { NemoMascot, NemoMood } from '../src/components/NemoMascot';
import { VoiceWaveform } from '../src/components/VoiceWaveform';
import { API_BASE_URL, appendFileToFormData, getStoredToken } from '../src/services/api';
import {
  playNemoAudio,
  stopNemoSpeech,
  stripMarkdownForSpeech,
} from '../src/services/audio';
import { playFeedback } from '../src/services/feedback';
import { useFinanceStore } from '../src/store/financeStore';
import { useAppPrefsStore } from '../src/store/themeStore';
import { Radius, Spacing } from '../src/theme/tokens';

type CallPhase = 'idle' | 'listening' | 'thinking' | 'speaking';

export default function LiveVoiceScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ sessionId?: string }>();
  const fetchDashboard = useFinanceStore((s) => s.fetchDashboard);
  const nemoVoice = useAppPrefsStore((s) => s.nemoVoice);
  const setNemoVoice = useAppPrefsStore((s) => s.setNemoVoice);

  const [sessionId, setSessionId] = useState<string | null>(params.sessionId || null);
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [mood, setMood] = useState<NemoMood>('idle');
  const [paused, setPaused] = useState(false);
  const [userCaption, setUserCaption] = useState('');
  const [nemoCaption, setNemoCaption] = useState('Hey! I’m listening — ask anything about your money.');
  const [actionBadge, setActionBadge] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [autoVadHint, setAutoVadHint] = useState(Platform.OS !== 'web');

  const audioRecorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const mountedRef = useRef(true);
  const pausedRef = useRef(false);
  const isRecordingRef = useRef(false);
  const vadTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const phaseRef = useRef<CallPhase>('idle');
  const speechDetectedRef = useRef(false);
  const silenceSinceRef = useRef<number | null>(null);
  const finishingRef = useRef(false);

  const setPhaseSync = (p: CallPhase) => {
    phaseRef.current = p;
    if (mountedRef.current) setPhase(p);
  };

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const clearVadTimer = () => {
    if (vadTimerRef.current) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
  };

  const cleanupRecording = useCallback(async () => {
    clearVadTimer();
    if (isRecordingRef.current) {
      isRecordingRef.current = false;
      try {
        await audioRecorder.stop();
      } catch {}
    }
  }, [audioRecorder]);

  const stopAndProcessRef = useRef<() => Promise<void>>(async () => {});

  const startListening = useCallback(async () => {
    if (!mountedRef.current || pausedRef.current) return;
    if (phaseRef.current === 'listening' || phaseRef.current === 'thinking') return;

    try {
      setErrorMsg('');
      await stopNemoSpeech();
      await cleanupRecording();

      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setErrorMsg('Microphone permission required for Live Voice.');
        setPhaseSync('idle');
        setMood('concerned');
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      speechDetectedRef.current = false;
      silenceSinceRef.current = null;
      finishingRef.current = false;

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();

      if (!mountedRef.current || pausedRef.current) {
        await audioRecorder.stop().catch(() => {});
        return;
      }

      isRecordingRef.current = true;
      setPhaseSync('listening');
      setMood('listening');
      playFeedback('connect');

      // Hands-free Silence / End-of-Speech Detection (iOS & Android metering)
      if (Platform.OS !== 'web') {
        clearVadTimer();
        vadTimerRef.current = setInterval(() => {
          if (!isRecordingRef.current || finishingRef.current) return;
          const status = audioRecorder.getStatus();
          if (!status.isRecording) return;
          if (typeof status.metering !== 'number') {
            setAutoVadHint(false);
            return;
          }
          const levelDb = status.metering; // Typically -160 (silent) to 0 (loud)
          if (levelDb > -38) {
            speechDetectedRef.current = true;
            silenceSinceRef.current = null;
          } else if (speechDetectedRef.current) {
            if (!silenceSinceRef.current) {
              silenceSinceRef.current = Date.now();
            } else if (Date.now() - silenceSinceRef.current >= 1550) {
              finishingRef.current = true;
              stopAndProcessRef.current();
            }
          }
        }, 220);
      }
    } catch {
      setErrorMsg('Could not access microphone. Tap the mic to retry.');
      setPhaseSync('idle');
      setMood('concerned');
    }
  }, [audioRecorder, cleanupRecording]);

  const stopAndProcess = useCallback(async () => {
    if (!isRecordingRef.current) return;
    finishingRef.current = true;
    isRecordingRef.current = false;
    clearVadTimer();
    setPhaseSync('thinking');
    setMood('thinking');
    setActionBadge(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      await audioRecorder.stop();
      const uri = audioRecorder.uri;
      if (!uri) throw new Error('Audio capture failed.');

      const token = await getStoredToken();
      const form = new FormData();
      if (sessionId) form.append('session_id', sessionId);
      form.append('speak', 'true');
      form.append('voice', nemoVoice);
      await appendFileToFormData(form, 'audio', { uri, name: 'live_voice.m4a', type: 'audio/m4a' });

      const res = await fetch(`${API_BASE_URL}/api/chat/voice`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not process voice.');
      if (!mountedRef.current) return;

      setSessionId(data.session_id);
      setUserCaption(data.transcript || '');
      const spokenSummary = stripMarkdownForSpeech(data.message?.content || '');
      setNemoCaption(spokenSummary || 'Got it!');
      setMood(data.message?.mood || 'happy');

      if (data.message?.tool_actions?.length > 0) {
        setActionBadge(data.message.tool_actions[0].title);
      }
      if (data.did_mutate_finance) {
        fetchDashboard();
      }

      setPhaseSync('speaking');
      await playNemoAudio(data.audio_base64, spokenSummary, () => {
        if (!mountedRef.current) return;
        setPhaseSync('idle');
        setMood('idle');
        if (!pausedRef.current) {
          setTimeout(() => {
            if (mountedRef.current && !pausedRef.current) {
              startListening();
            }
          }, 450);
        }
      });
    } catch (err: any) {
      if (!mountedRef.current) return;
      playFeedback('warning');
      setErrorMsg(err.message || 'Voice turn failed.');
      setPhaseSync('idle');
      setMood('concerned');
    }
  }, [audioRecorder, sessionId, nemoVoice, fetchDashboard, startListening]);

  const startListeningRef = useRef<() => Promise<void>>(async () => {});
  const cleanupRecordingRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    stopAndProcessRef.current = stopAndProcess;
  }, [stopAndProcess]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  useEffect(() => {
    cleanupRecordingRef.current = cleanupRecording;
  }, [cleanupRecording]);

  useEffect(() => {
    mountedRef.current = true;
    const t = setTimeout(() => {
      if (mountedRef.current) startListeningRef.current();
    }, 350);
    return () => {
      mountedRef.current = false;
      clearTimeout(t);
      cleanupRecordingRef.current();
      stopNemoSpeech();
    };
  }, []);

  const handleOrbPress = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    if (phase === 'listening') {
      await stopAndProcess();
    } else if (phase === 'speaking') {
      // Interrupt Nemo immediately and listen again!
      await stopNemoSpeech();
      setPhaseSync('idle');
      setPaused(false);
      pausedRef.current = false;
      await startListening();
    } else if (phase === 'idle') {
      setPaused(false);
      pausedRef.current = false;
      await startListening();
    }
  };

  const togglePause = async () => {
    Haptics.selectionAsync().catch(() => {});
    if (!paused) {
      setPaused(true);
      pausedRef.current = true;
      playFeedback('disconnect');
      await cleanupRecording();
      await stopNemoSpeech();
      setPhaseSync('idle');
      setMood('idle');
    } else {
      setPaused(false);
      pausedRef.current = false;
      await startListening();
    }
  };

  const handleEndCall = async () => {
    playFeedback('disconnect');
    await cleanupRecording();
    await stopNemoSpeech();
    router.back();
  };

  const glowColor =
    phase === 'listening'
      ? '#FF8062'
      : phase === 'thinking'
      ? '#818CF8'
      : phase === 'speaking'
      ? '#34D399'
      : '#2DD4BF';

  const statusText =
    paused
      ? 'Muted · Tap mic to resume'
      : phase === 'listening'
      ? autoVadHint
        ? 'Listening… pause when done'
        : 'Listening… tap orb to send'
      : phase === 'thinking'
      ? 'Thinking & checking your finances…'
      : phase === 'speaking'
      ? 'Speaking… tap Nemo to interrupt'
      : 'Tap orb to talk';

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <View style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id="liveGlow" cx="50%" cy="44%" rx="65%" ry="46%">
              <Stop offset="0%" stopColor={glowColor} stopOpacity="0.34" />
              <Stop offset="55%" stopColor="#0E2E42" stopOpacity="0.36" />
              <Stop offset="100%" stopColor="#071321" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="#071321" />
          <Rect width="100%" height="100%" fill="url(#liveGlow)" />
          <Circle cx="50%" cy="44%" r="138" stroke="rgba(255,255,255,0.08)" strokeWidth="1" fill="none" />
          <Circle cx="50%" cy="44%" r="178" stroke="rgba(255,255,255,0.05)" strokeWidth="1" strokeDasharray="5 9" fill="none" />
        </Svg>
      </View>

      <SafeAreaView style={styles.safe}>
        {/* Top Bar */}
        <View style={styles.topRow}>
          <View style={styles.livePill}>
            <View style={[styles.liveDot, { backgroundColor: glowColor }]} />
            <Text style={styles.livePillText}>NEMO LIVE</Text>
          </View>

          <Pressable
            style={styles.voiceChip}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setNemoVoice(
                nemoVoice === 'en-US-AvaNeural'
                  ? 'en-IN-NeerjaExpressiveNeural'
                  : 'en-US-AvaNeural'
              );
            }}
          >
            <Text style={styles.voiceChipText}>
              Voice: {nemoVoice === 'en-US-AvaNeural' ? 'US' : 'India'}
            </Text>
          </Pressable>
        </View>

        {/* Center Living Mascot Stage */}
        <View style={styles.stage}>
          <NemoMascot
            mood={mood}
            size={212}
            showPulse={phase !== 'idle' && !paused}
            showShadow
            showEffects
            darkSurface
            interactive
            onPress={handleOrbPress}
          />

          <View style={styles.statusRow}>
            {phase === 'listening' ? <VoiceWaveform /> : null}
            {phase === 'thinking' ? <ActivityIndicator color="#A5B4FC" size="small" /> : null}
            <Text style={[styles.statusText, { color: glowColor }]}>{statusText}</Text>
          </View>

          {actionBadge ? (
            <View style={styles.actionPill}>
              <CheckCircle2 size={14} color="#34D399" />
              <Text style={styles.actionPillText}>{actionBadge}</Text>
            </View>
          ) : null}

          <View style={styles.captions}>
            {userCaption ? (
              <Text style={styles.userCaption} numberOfLines={2}>
                “{userCaption}”
              </Text>
            ) : null}
            <Text style={styles.nemoCaption} numberOfLines={4}>
              {nemoCaption}
            </Text>
          </View>

          {errorMsg ? <Text style={styles.errText}>{errorMsg}</Text> : null}
        </View>

        {/* Bottom Controls */}
        <View style={styles.controls}>
          <Pressable
            style={[styles.sideBtn, paused && styles.sideBtnMuted]}
            onPress={togglePause}
            accessibilityLabel={paused ? 'Unmute microphone' : 'Mute microphone'}
          >
            {paused ? <MicOff size={22} color="#FFF" /> : <Mic size={22} color="#FFF" />}
          </Pressable>

          <Pressable
            style={[styles.mainOrb, { backgroundColor: glowColor }]}
            onPress={handleOrbPress}
            disabled={phase === 'thinking'}
          >
            {phase === 'thinking' ? (
              <ActivityIndicator color="#071321" size="large" />
            ) : phase === 'listening' ? (
              <Square size={26} color="#071321" fill="#071321" />
            ) : (
              <Mic size={30} color="#071321" />
            )}
          </Pressable>

          <Pressable
            style={styles.endBtn}
            onPress={handleEndCall}
            accessibilityLabel="End live voice session"
          >
            <PhoneOff size={22} color="#FFF" />
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#071321' },
  safe: { flex: 1, paddingHorizontal: Spacing.lg, justifyContent: 'space-between' },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.09)',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  livePillText: { color: '#F8FAFC', fontSize: 11.5, fontWeight: '800', letterSpacing: 1 },
  voiceChip: {
    backgroundColor: 'rgba(45,212,191,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.3)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  voiceChipText: { color: '#99F6E4', fontSize: 12, fontWeight: '700' },

  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 },
  statusText: { fontSize: 13.5, fontWeight: '800', letterSpacing: 0.2 },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(16,185,129,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(52,211,153,0.4)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  actionPillText: { color: '#D1FAE5', fontSize: 12.5, fontWeight: '800' },
  captions: { alignItems: 'center', gap: 8, paddingHorizontal: 8, marginTop: 4 },
  userCaption: { color: 'rgba(226,232,240,0.68)', fontSize: 14, fontStyle: 'italic', textAlign: 'center' },
  nemoCaption: { color: '#F8FAFC', fontSize: 17, fontWeight: '700', lineHeight: 25, textAlign: 'center' },
  errText: {
    color: '#FCA5A5',
    backgroundColor: 'rgba(239,68,68,0.18)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.full,
    fontSize: 12.5,
    fontWeight: '600',
  },

  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingBottom: 26,
    paddingTop: 10,
  },
  sideBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  sideBtnMuted: { backgroundColor: '#475569' },
  mainOrb: {
    width: 78,
    height: 78,
    borderRadius: 39,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2DD4BF',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 18,
    elevation: 10,
  },
  endBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
