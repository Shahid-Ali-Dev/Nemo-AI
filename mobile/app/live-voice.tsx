// mobile/app/live-voice.tsx
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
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
import {
  CheckCircle2,
  ChevronDown,
  Mic,
  MicOff,
  PhoneOff,
  Square,
} from 'lucide-react-native';
import { NemoMascot, NemoMood } from '../src/components/NemoMascot';
import { VoiceWaveform } from '../src/components/VoiceWaveform';
import { suppressNextAppLock } from '../src/components/AppLockGate';
import { API_BASE_URL, appendFileToFormData, getStoredToken } from '../src/services/api';
import {
  playNemoAudio,
  stopNemoSpeech,
  stripMarkdownForSpeech,
} from '../src/services/audio';
import { playFeedback } from '../src/services/feedback';
import { useFinanceStore } from '../src/store/financeStore';
import {
  NEMO_VOICE_OPTIONS,
  NemoVoiceId,
  VoiceSttMode,
  useAppPrefsStore,
} from '../src/store/themeStore';
import { useTheme } from '../src/theme/useTheme';
import { Radius, Spacing } from '../src/theme/tokens';

type CallPhase = 'idle' | 'listening' | 'thinking' | 'speaking';

const SILENCE_AUTO_STOP_MS = 920; // Snappy natural turn-taking
const WEB_BARGE_IN_RMS = 0.085; // Sustained user speech over echo-cancelled mic cuts Nemo off
const WEB_BARGE_IN_HOLD_MS = 260;

function getWebSpeechRecognition(): any | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function getFallbackPitch(voiceId: NemoVoiceId): number {
  if (voiceId === 'en-US-AnaNeural') return 1.24;
  if (voiceId === 'en-GB-MaisieNeural') return 1.15;
  return 1.02;
}

export default function LiveVoiceScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const params = useLocalSearchParams<{ sessionId?: string }>();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const liveGlowId = `liveGlow_${uid}`;

  const fetchDashboard = useFinanceStore((s) => s.fetchDashboard);
  const nemoVoice = useAppPrefsStore((s) => s.nemoVoice);
  const setNemoVoice = useAppPrefsStore((s) => s.setNemoVoice);
  const voiceSttMode = useAppPrefsStore((s) => s.voiceSttMode);
  const setVoiceSttMode = useAppPrefsStore((s) => s.setVoiceSttMode);
  const setPendingLiveSessionId = useAppPrefsStore((s) => s.setPendingLiveSessionId);

  const [sessionId, setSessionId] = useState<string | null>(params.sessionId || null);
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [mood, setMood] = useState<NemoMood>('idle');
  const [paused, setPaused] = useState(false);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [userCaption, setUserCaption] = useState('');
  const [nemoCaption, setNemoCaption] = useState('Hey! Start talking anytime — I’ll reply automatically.');
  const [actionBadge, setActionBadge] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [handsFreeReady, setHandsFreeReady] = useState(true);
  const [liveCaptionsActive, setLiveCaptionsActive] = useState(false);

  const audioRecorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });

  const mountedRef = useRef(true);
  const pausedRef = useRef(false);
  const isRecordingRef = useRef(false);
  const phaseRef = useRef<CallPhase>('idle');
  const finishingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  // Native mobile metering VAD refs
  const vadTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechDetectedRef = useRef(false);
  const silenceSinceRef = useRef<number | null>(null);

  // Web real-time SpeechRecognition + Web Audio barge-in refs
  const recognitionRef = useRef<any>(null);
  const liveTranscriptRef = useRef('');
  const speechPauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const webStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const webMonitorRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const bargeStartRef = useRef<number | null>(null);

  const setPhaseSync = (p: CallPhase) => {
    phaseRef.current = p;
    if (mountedRef.current) setPhase(p);
  };

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const clearTimers = () => {
    if (vadTimerRef.current) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (speechPauseTimerRef.current) {
      clearTimeout(speechPauseTimerRef.current);
      speechPauseTimerRef.current = null;
    }
  };

  const stopWebRecognition = useCallback(() => {
    if (speechPauseTimerRef.current) {
      clearTimeout(speechPauseTimerRef.current);
      speechPauseTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    if (mountedRef.current) setLiveCaptionsActive(false);
  }, []);

  const stopWebMonitor = useCallback(() => {
    if (webMonitorRef.current) {
      clearInterval(webMonitorRef.current);
      webMonitorRef.current = null;
    }
    if (webStreamRef.current) {
      webStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      webStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    bargeStartRef.current = null;
  }, []);

  const abortInFlight = () => {
    if (abortRef.current) {
      try {
        abortRef.current.abort();
      } catch {}
      abortRef.current = null;
    }
  };

  const cleanupRecording = useCallback(async () => {
    clearTimers();
    stopWebRecognition();
    if (isRecordingRef.current) {
      isRecordingRef.current = false;
      try {
        await audioRecorder.stop();
      } catch {}
    }
  }, [audioRecorder, stopWebRecognition]);

  const sendTurnRef = useRef<(opts: { transcript?: string; audioUri?: string }) => Promise<void>>(
    async () => {}
  );
  const startListeningRef = useRef<() => Promise<void>>(async () => {});
  const stopAndProcessRef = useRef<() => Promise<void>>(async () => {});

  // Ensures Web echo-cancelled mic monitor runs continuously for hands-free barge-in + Web VAD
  const ensureWebMicMonitor = useCallback(async () => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    if (webMonitorRef.current && webStreamRef.current) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!mountedRef.current || pausedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return false;
      const ctx: AudioContext = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);

      webStreamRef.current = stream;
      audioCtxRef.current = ctx;

      webMonitorRef.current = setInterval(() => {
        if (!mountedRef.current || pausedRef.current) return;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);

        // 1. Mid-sentence Barge-In while Nemo is speaking!
        if (phaseRef.current === 'speaking') {
          if (rms > WEB_BARGE_IN_RMS) {
            if (!bargeStartRef.current) {
              bargeStartRef.current = Date.now();
            } else if (Date.now() - bargeStartRef.current >= WEB_BARGE_IN_HOLD_MS) {
              bargeStartRef.current = null;
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              stopNemoSpeech();
              setPhaseSync('idle');
              startListeningRef.current();
            }
          } else {
            bargeStartRef.current = null;
          }
          return;
        }

        // 2. Fallback Web RMS silence auto-stop when SpeechRecognition isn't active
        if (phaseRef.current === 'listening' && !recognitionRef.current && isRecordingRef.current && !finishingRef.current) {
          if (rms > 0.032) {
            speechDetectedRef.current = true;
            silenceSinceRef.current = null;
          } else if (speechDetectedRef.current) {
            if (!silenceSinceRef.current) {
              silenceSinceRef.current = Date.now();
            } else if (Date.now() - silenceSinceRef.current >= SILENCE_AUTO_STOP_MS) {
              finishingRef.current = true;
              stopAndProcessRef.current();
            }
          }
        }
      }, 90);
      return true;
    } catch {
      return false;
    }
  }, []);

  const sendTurn = useCallback(
    async ({ transcript, audioUri }: { transcript?: string; audioUri?: string }) => {
      abortInFlight();
      const controller = new AbortController();
      abortRef.current = controller;

      setPhaseSync('thinking');
      setMood('thinking');
      setActionBadge(null);

      try {
        const token = await getStoredToken();
        const form = new FormData();
        if (sessionId) form.append('session_id', sessionId);
        form.append('speak', 'true');
        form.append('fast_voice', 'true');
        form.append('voice', nemoVoice);

        if (transcript && transcript.trim()) {
          form.append('transcript_override', transcript.trim());
        } else if (audioUri) {
          await appendFileToFormData(form, 'audio', {
            uri: audioUri,
            name: 'live_voice.m4a',
            type: 'audio/m4a',
          });
        } else {
          throw new Error('No speech detected. Try speaking again.');
        }

        const res = await fetch(`${API_BASE_URL}/api/chat/voice`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Could not process voice.');
        if (!mountedRef.current || controller.signal.aborted) return;

        setSessionId(data.session_id);
        setPendingLiveSessionId(data.session_id);
        setUserCaption(data.transcript || transcript || '');
        const spokenSummary = stripMarkdownForSpeech(data.message?.content || '', 240);
        setNemoCaption(spokenSummary || 'Got it!');
        setMood(data.message?.mood || 'happy');

        if (data.message?.tool_actions?.length > 0) {
          setActionBadge(data.message.tool_actions[0].title);
        }
        if (data.did_mutate_finance) {
          fetchDashboard();
        }

        setPhaseSync('speaking');
        await playNemoAudio(
          data.audio_base64,
          spokenSummary,
          () => {
            if (!mountedRef.current) return;
            // Only auto-resume listening if we naturally finished speaking (not aborted by barge-in)
            if (phaseRef.current === 'speaking') {
              setPhaseSync('idle');
              setMood('idle');
              if (!pausedRef.current) {
                setTimeout(() => {
                  if (mountedRef.current && !pausedRef.current && phaseRef.current === 'idle') {
                    startListeningRef.current();
                  }
                }, 220);
              }
            }
          },
          { pitch: getFallbackPitch(nemoVoice), rate: 1.06 }
        );
      } catch (err: any) {
        if (err?.name === 'AbortError' || !mountedRef.current) return;
        playFeedback('warning');
        setErrorMsg(err.message || 'Voice turn failed.');
        setPhaseSync('idle');
        setMood('concerned');
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [sessionId, nemoVoice, fetchDashboard, setPendingLiveSessionId]
  );

  const startListening = useCallback(async () => {
    if (!mountedRef.current || pausedRef.current) return;
    if (phaseRef.current === 'listening') return;

    abortInFlight();
    await stopNemoSpeech();
    await cleanupRecording();
    setErrorMsg('');
    finishingRef.current = false;
    speechDetectedRef.current = false;
    silenceSinceRef.current = null;
    liveTranscriptRef.current = '';

    // Fast Real-Time Web Path: Browser SpeechRecognition (instant captions, zero Whisper latency!)
    const SpeechRec = getWebSpeechRecognition();
    if (Platform.OS === 'web' && SpeechRec && voiceSttMode === 'fast') {
      try {
        await ensureWebMicMonitor();
        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = nemoVoice === 'en-IN-NeerjaExpressiveNeural' ? 'en-IN' : 'en-US';
        recognitionRef.current = rec;
        setHandsFreeReady(true);
        setLiveCaptionsActive(true);
        setPhaseSync('listening');
        setMood('listening');

        const flushTranscript = () => {
          if (finishingRef.current) return;
          const text = liveTranscriptRef.current.trim();
          if (!text) return;
          finishingRef.current = true;
          stopWebRecognition();
          sendTurnRef.current({ transcript: text });
        };

        rec.onresult = (event: any) => {
          if (finishingRef.current) return;
          let combined = '';
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0]?.transcript || '';
          }
          const clean = combined.trim();
          if (clean) {
            liveTranscriptRef.current = clean;
            setUserCaption(clean);
            if (speechPauseTimerRef.current) clearTimeout(speechPauseTimerRef.current);
            speechPauseTimerRef.current = setTimeout(flushTranscript, SILENCE_AUTO_STOP_MS);
          }
        };

        rec.onerror = (ev: any) => {
          if (ev?.error === 'no-speech' || ev?.error === 'aborted') return;
          // Silently fall back to idle error message only on real mic block
          if (ev?.error === 'not-allowed') {
            setErrorMsg('Microphone permission required for Live Voice.');
            setPhaseSync('idle');
            setMood('concerned');
          }
        };

        rec.onend = () => {
          if (!finishingRef.current && mountedRef.current && !pausedRef.current && phaseRef.current === 'listening') {
            const text = liveTranscriptRef.current.trim();
            if (text) {
              flushTranscript();
            } else {
              // Keep call alive gracefully if browser ended recognition during silence
              try {
                rec.start();
              } catch {
                setLiveCaptionsActive(false);
                setPhaseSync('idle');
              }
            }
          }
        };

        rec.start();
        playFeedback('connect');
        return;
      } catch {
        stopWebRecognition();
        // Fall through to MediaRecorder/expo-audio recording below
      }
    }

    // Standard High-Compatibility Path: Android/iOS (and browsers without Web Speech API)
    try {
      suppressNextAppLock(60_000);
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setErrorMsg('Microphone permission required for Live Voice.');
        setPhaseSync('idle');
        setMood('concerned');
        return;
      }

      if (Platform.OS === 'web') {
        const ok = await ensureWebMicMonitor();
        setHandsFreeReady(ok);
      } else {
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
      }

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

      if (Platform.OS !== 'web') {
        clearTimers();
        vadTimerRef.current = setInterval(() => {
          if (!isRecordingRef.current || finishingRef.current) return;
          const status = audioRecorder.getStatus();
          if (!status.isRecording) return;
          if (typeof status.metering !== 'number') {
            setHandsFreeReady(false);
            return;
          }
          if (status.metering > -34) {
            speechDetectedRef.current = true;
            silenceSinceRef.current = null;
          } else if (speechDetectedRef.current) {
            if (!silenceSinceRef.current) {
              silenceSinceRef.current = Date.now();
            } else if (Date.now() - silenceSinceRef.current >= SILENCE_AUTO_STOP_MS) {
              finishingRef.current = true;
              stopAndProcessRef.current();
            }
          }
        }, 160);
      }
    } catch {
      setErrorMsg('Could not access microphone. Tap the mic to retry.');
      setPhaseSync('idle');
      setMood('concerned');
    }
  }, [audioRecorder, cleanupRecording, ensureWebMicMonitor, nemoVoice, stopWebRecognition, voiceSttMode]);

  const stopAndProcess = useCallback(async () => {
    if (recognitionRef.current) {
      const text = liveTranscriptRef.current.trim();
      finishingRef.current = true;
      stopWebRecognition();
      if (text) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        await sendTurnRef.current({ transcript: text });
      } else {
        setPhaseSync('idle');
        setMood('idle');
      }
      return;
    }

    if (!isRecordingRef.current) return;
    finishingRef.current = true;
    isRecordingRef.current = false;
    clearTimers();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      await audioRecorder.stop();
      const uri = audioRecorder.uri;
      if (!uri) throw new Error('Audio capture failed.');
      await sendTurnRef.current({ audioUri: uri });
    } catch (err: any) {
      if (!mountedRef.current) return;
      playFeedback('warning');
      setErrorMsg(err.message || 'Voice turn failed.');
      setPhaseSync('idle');
      setMood('concerned');
    }
  }, [audioRecorder, stopWebRecognition]);

  useEffect(() => {
    sendTurnRef.current = sendTurn;
  }, [sendTurn]);

  useEffect(() => {
    stopAndProcessRef.current = stopAndProcess;
  }, [stopAndProcess]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const cleanupRef = useRef(cleanupRecording);
  useEffect(() => {
    cleanupRef.current = cleanupRecording;
  }, [cleanupRecording]);

  useEffect(() => {
    mountedRef.current = true;
    const t = setTimeout(() => {
      if (mountedRef.current) startListeningRef.current();
    }, 300);
    return () => {
      mountedRef.current = false;
      clearTimeout(t);
      abortInFlight();
      cleanupRef.current();
      stopWebMonitor();
      stopNemoSpeech();
    };
  }, [stopWebMonitor]);

  const handleOrbPress = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    if (phase === 'listening') {
      await stopAndProcess();
    } else if (phase === 'speaking' || phase === 'thinking') {
      // Instant mid-sentence cutoff / interrupt and start listening immediately!
      abortInFlight();
      await stopNemoSpeech();
      setPhaseSync('idle');
      setPaused(false);
      pausedRef.current = false;
      await startListening();
    } else {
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
      abortInFlight();
      await cleanupRecording();
      stopWebMonitor();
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
    abortInFlight();
    await cleanupRecording();
    stopWebMonitor();
    await stopNemoSpeech();
    router.back();
  };

  const activeVoiceMeta =
    NEMO_VOICE_OPTIONS.find((v) => v.id === nemoVoice) || NEMO_VOICE_OPTIONS[0];

  const glowColor =
    phase === 'listening'
      ? isDark ? '#FF8062' : '#F06449'
      : phase === 'thinking'
      ? isDark ? '#818CF8' : '#4F46E5'
      : phase === 'speaking'
      ? isDark ? '#34D399' : '#059669'
      : isDark ? '#2DD4BF' : '#0D9488';

  const ambientColor =
    phase === 'listening'
      ? '#FFA18C'
      : phase === 'thinking'
      ? '#A5B4FC'
      : phase === 'speaking'
      ? '#6EE7B7'
      : '#5EEAD4';

  const statusText = paused
    ? 'Muted · Tap mic to resume'
    : phase === 'listening'
    ? handsFreeReady
      ? liveCaptionsActive
        ? 'Listening live… pause to send'
        : 'Listening… auto-sends on pause'
      : 'Listening… tap orb to send'
    : phase === 'thinking'
    ? 'Replying… tap Nemo to cancel'
    : phase === 'speaking'
    ? Platform.OS === 'web'
      ? 'Speaking… talk or tap to interrupt'
      : 'Speaking… tap Nemo to interrupt'
    : 'Tap orb to talk';

  return (
    <View style={[styles.root, { backgroundColor: isDark ? '#071321' : '#EFF7FB' }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.backdropBase,
          { backgroundColor: isDark ? '#071321' : '#EFF7FB' },
          Platform.OS === 'web' &&
            ({
              backgroundImage: isDark
                ? `radial-gradient(ellipse 68% 48% at 50% 44%, ${glowColor}55 0%, rgba(14,46,66,0.36) 55%, rgba(7,19,33,0) 100%)`
                : `radial-gradient(ellipse 72% 50% at 50% 44%, ${ambientColor}66 0%, rgba(219,244,242,0.4) 55%, rgba(239,247,251,0) 100%)`,
            } as any),
        ]}
      >
        <Svg width="100%" height="100%">
          {Platform.OS !== 'web' ? (
            <>
              <Defs>
                <RadialGradient id={liveGlowId} cx="50%" cy="44%" rx="65%" ry="46%">
                  <Stop offset="0%" stopColor={isDark ? glowColor : ambientColor} stopOpacity={isDark ? '0.34' : '0.42'} />
                  <Stop offset="55%" stopColor={isDark ? '#0E2E42' : '#CCFBF1'} stopOpacity={isDark ? '0.36' : '0.36'} />
                  <Stop offset="100%" stopColor={isDark ? '#071321' : '#EFF7FB'} stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={isDark ? '#071321' : '#EFF7FB'} />
              <Rect width="100%" height="100%" fill={`url(#${liveGlowId})`} />
            </>
          ) : null}
          <Circle cx="50%" cy="44%" r="138" stroke={colors.heroRingStroke} strokeWidth="1" fill="none" />
          <Circle cx="50%" cy="44%" r="178" stroke={colors.heroRingDashStroke} strokeWidth="1" strokeDasharray="5 9" fill="none" />
        </Svg>
      </View>

      <SafeAreaView style={styles.safe}>
        {/* Top Bar */}
        <View style={styles.topRow}>
          <View
            style={[
              styles.livePill,
              !isDark && { backgroundColor: 'rgba(255,255,255,0.86)', borderColor: 'rgba(15,41,66,0.1)' },
            ]}
          >
            <View style={[styles.liveDot, { backgroundColor: glowColor }]} />
            <Text style={[styles.livePillText, !isDark && { color: colors.onHero }]}>NEMO LIVE</Text>
          </View>

          <Pressable
            style={[
              styles.voiceChip,
              !isDark && { backgroundColor: 'rgba(255,255,255,0.86)', borderColor: 'rgba(13,148,136,0.22)' },
            ]}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setVoiceMenuOpen((v) => !v);
            }}
          >
            <Text style={[styles.voiceChipText, !isDark && { color: colors.primaryDark }]}>{activeVoiceMeta.label}</Text>
            <ChevronDown size={13} color={isDark ? '#99F6E4' : colors.primaryDark} />
          </Pressable>
        </View>

        {/* Expandable 4-Voice Personality & Listening Engine Picker */}
        {voiceMenuOpen ? (
          <View
            style={[
              styles.voicePickerRow,
              !isDark && {
                backgroundColor: 'rgba(255,255,255,0.95)',
                borderColor: 'rgba(13,148,136,0.2)',
              },
            ]}
          >
            {NEMO_VOICE_OPTIONS.map((v) => {
              const active = v.id === nemoVoice;
              return (
                <Pressable
                  key={v.id}
                  style={[
                    styles.voiceOpt,
                    !isDark && { backgroundColor: colors.surfaceMuted },
                    active && [styles.voiceOptActive, !isDark && { backgroundColor: colors.primary }],
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setNemoVoice(v.id);
                    setVoiceMenuOpen(false);
                  }}
                >
                  <Text
                    style={[
                      styles.voiceOptLabel,
                      !isDark && { color: colors.onHero },
                      active && { color: isDark ? '#071321' : '#FFFFFF' },
                    ]}
                  >
                    {v.label}
                  </Text>
                  <Text
                    style={[
                      styles.voiceOptTag,
                      !isDark && { color: colors.onHeroSubtle },
                      active && { color: isDark ? '#0F3B3E' : 'rgba(255,255,255,0.86)' },
                    ]}
                  >
                    {v.tag}
                  </Text>
                </Pressable>
              );
            })}
            {Platform.OS === 'web' ? (
              <View
                style={[
                  styles.sttToggleWrap,
                  !isDark && { borderTopColor: colors.border },
                ]}
              >
                <Text style={[styles.sttToggleLabel, !isDark && { color: colors.textMuted }]}>LISTENING ENGINE</Text>
                <View style={styles.sttToggleRow}>
                  {(
                    [
                      { id: 'fast', label: 'Instant Live' },
                      { id: 'whisper', label: 'Groq Whisper' },
                    ] as { id: VoiceSttMode; label: string }[]
                  ).map((opt) => {
                    const active = voiceSttMode === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        style={[
                          styles.sttPill,
                          !isDark && { backgroundColor: colors.surfaceMuted },
                          active && [styles.sttPillActive, !isDark && { backgroundColor: colors.primary }],
                        ]}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setVoiceSttMode(opt.id);
                          setVoiceMenuOpen(false);
                        }}
                      >
                        <Text
                          style={[
                            styles.sttPillText,
                            !isDark && { color: colors.onHero },
                            active && { color: isDark ? '#071321' : '#FFFFFF' },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Center Living Mascot Stage */}
        <View style={styles.stage}>
          <NemoMascot
            mood={mood}
            size={212}
            showPulse={phase !== 'idle' && !paused}
            showShadow
            showEffects
            darkSurface={isDark}
            interactive
            onPress={handleOrbPress}
          />

          <View style={styles.statusRow}>
            {phase === 'listening' ? <VoiceWaveform /> : null}
            {phase === 'thinking' ? <ActivityIndicator color={isDark ? '#A5B4FC' : colors.indigo} size="small" /> : null}
            <Text style={[styles.statusText, { color: glowColor }]}>{statusText}</Text>
          </View>

          {actionBadge ? (
            <View
              style={[
                styles.actionPill,
                !isDark && { backgroundColor: colors.successSoft, borderColor: colors.successBorder },
              ]}
            >
              <CheckCircle2 size={14} color={isDark ? '#34D399' : colors.success} />
              <Text style={[styles.actionPillText, !isDark && { color: colors.heroAccentGreen }]}>{actionBadge}</Text>
            </View>
          ) : null}

          <View style={styles.captions}>
            {userCaption ? (
              <Text style={[styles.userCaption, !isDark && { color: colors.onHeroMuted }]} numberOfLines={3}>
                “{userCaption}”
              </Text>
            ) : null}
            <Text style={[styles.nemoCaption, !isDark && { color: colors.onHero }]} numberOfLines={4}>
              {nemoCaption}
            </Text>
          </View>

          {errorMsg ? (
            <Text
              style={[
                styles.errText,
                !isDark && { backgroundColor: colors.dangerSoft, color: colors.danger },
              ]}
            >
              {errorMsg}
            </Text>
          ) : null}
        </View>

        {/* Bottom Controls */}
        <View style={styles.controls}>
          <Pressable
            style={[
              styles.sideBtn,
              !isDark && {
                backgroundColor: 'rgba(255,255,255,0.9)',
                borderColor: 'rgba(15,41,66,0.12)',
              },
              paused && styles.sideBtnMuted,
            ]}
            onPress={togglePause}
            accessibilityLabel={paused ? 'Unmute microphone' : 'Mute microphone'}
          >
            {paused ? (
              <MicOff size={22} color="#FFF" />
            ) : (
              <Mic size={22} color={isDark ? '#FFF' : colors.onHero} />
            )}
          </Pressable>

          <Pressable
            style={[styles.mainOrb, { backgroundColor: glowColor, shadowColor: glowColor }]}
            onPress={handleOrbPress}
          >
            {phase === 'thinking' ? (
              <ActivityIndicator color={isDark ? '#071321' : '#FFFFFF'} size="large" />
            ) : phase === 'listening' ? (
              <Square size={26} color={isDark ? '#071321' : '#FFFFFF'} fill={isDark ? '#071321' : '#FFFFFF'} />
            ) : (
              <Mic size={30} color={isDark ? '#071321' : '#FFFFFF'} />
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
  backdropBase: { backgroundColor: '#071321' },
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(45,212,191,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.3)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  voiceChipText: { color: '#99F6E4', fontSize: 12, fontWeight: '700' },
  voicePickerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    backgroundColor: 'rgba(15,29,53,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.22)',
    borderRadius: 16,
    padding: 8,
    zIndex: 20,
  },
  voiceOpt: {
    width: '48%',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  voiceOptActive: {
    backgroundColor: '#5EEAD4',
  },
  voiceOptLabel: { color: '#F8FAFC', fontSize: 12.5, fontWeight: '800' },
  voiceOptTag: { color: '#94A3B8', fontSize: 10.5, fontWeight: '600', marginTop: 1 },
  sttToggleWrap: {
    width: '100%',
    borderTopWidth: 1,
    borderTopColor: 'rgba(148,163,184,0.18)',
    paddingTop: 8,
    marginTop: 2,
    gap: 6,
  },
  sttToggleLabel: { color: '#94A3B8', fontSize: 9.5, fontWeight: '800', letterSpacing: 0.8 },
  sttToggleRow: { flexDirection: 'row', gap: 6 },
  sttPill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
  },
  sttPillActive: { backgroundColor: '#5EEAD4' },
  sttPillText: { color: '#E2E8F0', fontSize: 11.5, fontWeight: '800' },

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
  userCaption: { color: 'rgba(226,232,240,0.72)', fontSize: 14.5, fontStyle: 'italic', textAlign: 'center' },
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
