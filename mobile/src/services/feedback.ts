// mobile/src/services/feedback.ts
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useAppPrefsStore } from '../store/themeStore';

export type FeedbackKind =
  | 'tap'
  | 'toggle'
  | 'connect'
  | 'disconnect'
  | 'success'
  | 'celebrate'
  | 'warning'
  | 'delete';

let sharedAudioCtx: any = null;

function getWebAudioContext(): any | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume?.().catch(() => {});
  }
  return sharedAudioCtx;
}

function playToneSequence(
  notes: { freq: number; duration: number; delay: number; gain?: number; type?: OscillatorType }[]
) {
  const ctx = getWebAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  notes.forEach((n) => {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = n.type || 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.delay);
      const peak = n.gain ?? 0.08;
      g.gain.setValueAtTime(0.0001, now + n.delay);
      g.gain.exponentialRampToValueAtTime(peak, now + n.delay + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + n.delay + n.duration);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + n.delay);
      osc.stop(now + n.delay + n.duration + 0.02);
    } catch {}
  });
}

function triggerSound(kind: FeedbackKind) {
  switch (kind) {
    case 'connect':
      // Warm ascending two-note connect chime
      playToneSequence([
        { freq: 523.25, duration: 0.14, delay: 0, gain: 0.09 },
        { freq: 783.99, duration: 0.22, delay: 0.09, gain: 0.1 },
      ]);
      break;
    case 'disconnect':
      // Gentle descending disconnect chime
      playToneSequence([
        { freq: 587.33, duration: 0.14, delay: 0, gain: 0.08 },
        { freq: 392.0, duration: 0.22, delay: 0.09, gain: 0.075 },
      ]);
      break;
    case 'success':
      // Crisp pleasant confirmation ping
      playToneSequence([
        { freq: 587.33, duration: 0.11, delay: 0, gain: 0.07 },
        { freq: 880.0, duration: 0.19, delay: 0.075, gain: 0.08 },
      ]);
      break;
    case 'celebrate':
      // Joyful 3-note arpeggio for 100% savings goal!
      playToneSequence([
        { freq: 523.25, duration: 0.14, delay: 0, gain: 0.09 },
        { freq: 659.25, duration: 0.14, delay: 0.09, gain: 0.09 },
        { freq: 1046.5, duration: 0.34, delay: 0.18, gain: 0.1 },
      ]);
      break;
    case 'warning':
      playToneSequence([
        { freq: 293.66, duration: 0.14, delay: 0, gain: 0.07, type: 'triangle' },
        { freq: 246.94, duration: 0.18, delay: 0.11, gain: 0.06, type: 'triangle' },
      ]);
      break;
    case 'delete':
      playToneSequence([
        { freq: 260, duration: 0.09, delay: 0, gain: 0.06, type: 'triangle' },
      ]);
      break;
    case 'toggle':
      playToneSequence([{ freq: 640, duration: 0.045, delay: 0, gain: 0.035 }]);
      break;
    case 'tap':
    default:
      break;
  }
}

function triggerHaptic(kind: FeedbackKind) {
  if (Platform.OS === 'web') return;
  try {
    switch (kind) {
      case 'success':
      case 'celebrate':
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        break;
      case 'warning':
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        break;
      case 'connect':
      case 'delete':
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        break;
      case 'disconnect':
      case 'tap':
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        break;
      case 'toggle':
        Haptics.selectionAsync().catch(() => {});
        break;
    }
  } catch {}
}

/** Plays subtle sound + haptic feedback respecting the user's Settings toggles. */
export function playFeedback(kind: FeedbackKind, forcePreview = false): void {
  const { soundEnabled, hapticsEnabled } = useAppPrefsStore.getState();
  if (soundEnabled || forcePreview) {
    triggerSound(kind);
  }
  if (hapticsEnabled || forcePreview) {
    triggerHaptic(kind);
  }
}
