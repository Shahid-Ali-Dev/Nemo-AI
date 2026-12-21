// mobile/src/services/audio.ts
import { Platform } from 'react-native';
import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import * as Speech from 'expo-speech';

let activePlayer: AudioPlayer | null = null;
let activeSub: { remove: () => void } | null = null;
let activeFileUri: string | null = null;
let activeCancelCb: (() => void) | null = null;
let activeSafetyTimer: ReturnType<typeof setTimeout> | null = null;
let speechSeq = 0;

function cleanSpeechLine(text: string): string {
  return (text || '')
    .replace(/\b(?:summary|derived_metrics|overall_budget|profile|derived)\.[a-z_]+\b/gi, '')
    .replace(/\s*\((?:actual|estimated|calculated|derived|new|from snapshot)[^)]*\)/gi, '')
    .replace(/[\u2600-\u27BF\uE000-\uF8FF\u200d\ufe0f\u20e3]+/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s*/, '')
    .replace(/^\s*>\s*/, '')
    .replace(/^\s*[-*•]\s+/, '')
    .replace(/₹\s*([\d,]+(?:\.\d+)?)\s*[kK]\b/g, '$1 thousand rupees')
    .replace(/₹\s*([\d,]+(?:\.\d+)?)/g, '$1 rupees')
    .replace(/\$\s*([\d,]+(?:\.\d+)?)\s*[kK]\b/g, '$1 thousand dollars')
    .replace(/\$\s*([\d,]+(?:\.\d+)?)/g, '$1 dollars')
    .replace(/%/g, ' percent')
    .replace(/[→–—]/g, ', ')
    .replace(/\/mo\b/g, ' per month')
    .replace(/\/yr\b/g, ' per year')
    .replace(/≈/g, 'about ')
    .replace(/\(\s*\)/g, '')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[ ,;]+|[ ,;]+$/g, '');
}

export function stripMarkdownForSpeech(text: string, maxChars = 380): string {
  const raw = (text || '').replace(/```[\s\S]*?```/g, '');
  const headlines: string[] = [];
  const tips: string[] = [];
  const bullets: string[] = [];
  let hasTable = false;

  for (const line of raw.split('\n')) {
    const s = line.trim();
    if (!s || /^[-*_]{3,}$/.test(s)) continue;
    if (s.startsWith('|') || (s.match(/\|/g) || []).length >= 2) {
      hasTable = true;
      continue;
    }
    if (s.startsWith('>')) {
      const c = cleanSpeechLine(s);
      if (c) tips.push(c);
    } else if (/^#{1,6}\s+/.test(s)) {
      continue;
    } else if (/^[-*•]\s+/.test(s)) {
      const c = cleanSpeechLine(s);
      if (c && c.length <= 130) bullets.push(c);
    } else {
      const c = cleanSpeechLine(s);
      if (c && !c.toLowerCase().startsWith('numbers are calculated')) {
        headlines.push(c);
      }
    }
  }

  const chosen: string[] = [];
  if (headlines[0]) chosen.push(headlines[0]);
  if (hasTable && chosen.join(' ').length < 110) {
    chosen.push("I've put the full breakdown in a table on your screen.");
  }
  if (bullets.length > 0 && chosen.join(' ').length < 200) {
    for (const b of bullets.slice(0, 2)) {
      if (chosen.join(' ').length + b.length < maxChars - 80) chosen.push(b);
    }
  }
  if (tips[0]) chosen.push(tips[0]);
  if (headlines.length > 1) {
    const tail = headlines[headlines.length - 1];
    if (!chosen.includes(tail) && chosen.join(' ').length + tail.length <= maxChars + 40) {
      chosen.push(tail);
    }
  }

  let joined = chosen
    .filter(Boolean)
    .map((p) => (p.endsWith('?') || p.endsWith('!') ? p : p.replace(/[.!?]+$/, '')))
    .join('. ')
    .replace(/([?!])\.\s*/g, '$1 ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (joined.length > maxChars) {
    const cut = joined.slice(0, maxChars);
    const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    joined = stop > 120 ? cut.slice(0, stop + 1).trim() : `${cut.split(' ').slice(0, -1).join(' ')}.`;
  }
  return joined;
}

export async function stopNemoSpeech(opts?: { triggerCallback?: boolean }) {
  speechSeq += 1;
  if (activeSafetyTimer) {
    clearTimeout(activeSafetyTimer);
    activeSafetyTimer = null;
  }
  Speech.stop();
  const cb = activeCancelCb;
  activeCancelCb = null;
  if (activeSub) {
    try {
      activeSub.remove();
    } catch {}
    activeSub = null;
  }
  if (activePlayer) {
    try {
      activePlayer.pause();
      activePlayer.remove();
    } catch {}
    activePlayer = null;
  }
  if (activeFileUri) {
    const oldUri = activeFileUri;
    activeFileUri = null;
    FileSystem.deleteAsync(oldUri, { idempotent: true }).catch(() => {});
  }
  if (opts?.triggerCallback && cb) {
    cb();
  }
}

export async function playNemoAudio(
  audioBase64: string | null | undefined,
  fallbackText: string,
  onDone?: () => void,
  opts?: { pitch?: number; rate?: number }
) {
  await stopNemoSpeech();
  const mySeq = ++speechSeq;

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (activeSafetyTimer) {
      clearTimeout(activeSafetyTimer);
      activeSafetyTimer = null;
    }
    if (activeCancelCb === finish) {
      activeCancelCb = null;
    }
    onDone?.();
  };
  activeCancelCb = finish;

  const cleanText = stripMarkdownForSpeech(fallbackText);

  if (!audioBase64) {
    if (!cleanText) {
      if (mySeq === speechSeq) finish();
      return;
    }
    if (mySeq !== speechSeq) return;
    Speech.speak(cleanText, {
      rate: opts?.rate ?? 1.04,
      pitch: opts?.pitch ?? 1.06,
      onDone: () => {
        if (mySeq === speechSeq) finish();
      },
      onError: () => {
        if (mySeq === speechSeq) finish();
      },
    });
    return;
  }

  try {
    const safetyMs = Math.min(18000, Math.max(6000, cleanText.length * 95));

    if (Platform.OS === 'web') {
      if (mySeq !== speechSeq) return;
      const player = createAudioPlayer(`data:audio/mp3;base64,${audioBase64}`);
      activePlayer = player;
      activeSub = player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) {
          stopNemoSpeech({ triggerCallback: true });
        }
      });
      activeSafetyTimer = setTimeout(() => {
        if (mySeq === speechSeq) stopNemoSpeech({ triggerCallback: true });
      }, safetyMs);
      player.play();
      return;
    }

    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
    });
    if (mySeq !== speechSeq) return;
    const uri = `${FileSystem.cacheDirectory}nemo_tts_${Date.now()}.mp3`;
    await FileSystem.writeAsStringAsync(uri, audioBase64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (mySeq !== speechSeq) {
      FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
      return;
    }
    activeFileUri = uri;
    const player = createAudioPlayer(uri);
    activePlayer = player;
    activeSub = player.addListener('playbackStatusUpdate', (status) => {
      if (status.didJustFinish) {
        stopNemoSpeech({ triggerCallback: true });
      }
    });
    activeSafetyTimer = setTimeout(() => {
      if (mySeq === speechSeq) stopNemoSpeech({ triggerCallback: true });
    }, safetyMs);
    player.play();
  } catch {
    if (mySeq !== speechSeq) return;
    if (activeSafetyTimer) {
      clearTimeout(activeSafetyTimer);
      activeSafetyTimer = null;
    }
    Speech.speak(cleanText, {
      rate: 1.0,
      onDone: () => {
        if (mySeq === speechSeq) finish();
      },
      onError: () => {
        if (mySeq === speechSeq) finish();
      },
    });
  }
}
