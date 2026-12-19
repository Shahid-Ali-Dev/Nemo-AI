// mobile/src/services/audio.ts
import { Platform } from 'react-native';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import * as Speech from 'expo-speech';

let activeSound: Audio.Sound | null = null;
let activeCancelCb: (() => void) | null = null;

export function stripMarkdownForSpeech(text: string): string {
  return (text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*\|?[\s:\-|]+\|?\s*$/gm, ' ')
    .replace(/\|/g, ', ')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*>\s*/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, ' ')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/,\s*,+/g, ', ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export async function stopNemoSpeech() {
  Speech.stop();
  if (activeCancelCb) {
    const cb = activeCancelCb;
    activeCancelCb = null;
    cb();
  }
  if (activeSound) {
    try {
      await activeSound.stopAsync();
      await activeSound.unloadAsync();
    } catch {}
    activeSound = null;
  }
}

export async function playNemoAudio(
  audioBase64: string | null | undefined,
  fallbackText: string,
  onDone?: () => void
) {
  await stopNemoSpeech();
  activeCancelCb = onDone || null;

  const finish = () => {
    if (activeCancelCb === onDone) {
      activeCancelCb = null;
    }
    onDone?.();
  };

  const cleanText = stripMarkdownForSpeech(fallbackText);

  if (!audioBase64) {
    if (!cleanText) {
      finish();
      return;
    }
    Speech.speak(cleanText, {
      rate: 1.0,
      pitch: 1.02,
      onDone: finish,
      onStopped: finish,
      onError: finish,
    });
    return;
  }

  try {
    if (Platform.OS === 'web') {
      const { sound } = await Audio.Sound.createAsync(
        { uri: `data:audio/mp3;base64,${audioBase64}` },
        { shouldPlay: true }
      );
      activeSound = sound;
      sound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) {
          sound.unloadAsync().catch(() => {});
          if (activeSound === sound) activeSound = null;
          finish();
        }
      });
      return;
    }

    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
    });
    const uri = `${FileSystem.cacheDirectory}nemo_tts_${Date.now()}.mp3`;
    await FileSystem.writeAsStringAsync(uri, audioBase64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const { sound } = await Audio.Sound.createAsync({ uri }, { shouldPlay: true });
    activeSound = sound;
    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.isLoaded && status.didJustFinish) {
        sound.unloadAsync().catch(() => {});
        FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
        if (activeSound === sound) activeSound = null;
        finish();
      }
    });
  } catch {
    Speech.speak(cleanText, {
      rate: 1.0,
      onDone: finish,
      onStopped: finish,
      onError: finish,
    });
  }
}
