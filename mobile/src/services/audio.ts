// mobile/src/services/audio.ts
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import * as Speech from 'expo-speech';

let activeSound: Audio.Sound | null = null;

export async function stopNemoSpeech() {
  Speech.stop();
  if (activeSound) {
    try {
      await activeSound.stopAsync();
      await activeSound.unloadAsync();
    } catch {}
    activeSound = null;
  }
}

export async function playNemoAudio(audioBase64: string | null | undefined, fallbackText: string) {
  await stopNemoSpeech();

  if (!audioBase64) {
    Speech.speak(fallbackText, { rate: 1.0, pitch: 1.02 });
    return;
  }

  try {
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
      }
    });
  } catch {
    Speech.speak(fallbackText, { rate: 1.0 });
  }
}