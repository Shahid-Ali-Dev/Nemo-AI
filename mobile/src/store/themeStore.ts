// mobile/src/store/themeStore.ts
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemeMode = 'system' | 'light' | 'dark';
export type NemoVoiceId =
  | 'en-US-AnaNeural'
  | 'en-GB-MaisieNeural'
  | 'en-US-AvaNeural'
  | 'en-IN-NeerjaExpressiveNeural';

export const NEMO_VOICE_OPTIONS: {
  id: NemoVoiceId;
  label: string;
  short: string;
  tag: string;
}[] = [
  { id: 'en-US-AnaNeural', label: 'Cute Nemo', short: 'Cute', tag: 'Cheerful mascot' },
  { id: 'en-GB-MaisieNeural', label: 'Peppy UK', short: 'Peppy', tag: 'Playful British' },
  { id: 'en-US-AvaNeural', label: 'Warm US', short: 'US', tag: 'Natural calm' },
  { id: 'en-IN-NeerjaExpressiveNeural', label: 'Warm India', short: 'IN', tag: 'Expressive Indian' },
];

export type VoiceSttMode = 'fast' | 'whisper';

interface AppPrefsState {
  themeMode: ThemeMode;
  hideBalancesDefault: boolean;
  nemoVoice: NemoVoiceId;
  voiceSttMode: VoiceSttMode;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  pendingLiveSessionId: string | null;
  setThemeMode: (mode: ThemeMode) => void;
  setHideBalancesDefault: (val: boolean) => void;
  setNemoVoice: (voice: NemoVoiceId) => void;
  setVoiceSttMode: (mode: VoiceSttMode) => void;
  setSoundEnabled: (val: boolean) => void;
  setHapticsEnabled: (val: boolean) => void;
  setPendingLiveSessionId: (id: string | null) => void;
  consumePendingLiveSessionId: () => string | null;
}

export const useAppPrefsStore = create<AppPrefsState>()(
  persist(
    (set, get) => ({
      themeMode: 'light',
      hideBalancesDefault: false,
      nemoVoice: 'en-US-AnaNeural',
      voiceSttMode: 'fast',
      soundEnabled: true,
      hapticsEnabled: true,
      pendingLiveSessionId: null,
      setThemeMode: (themeMode) => set({ themeMode }),
      setHideBalancesDefault: (hideBalancesDefault) => set({ hideBalancesDefault }),
      setNemoVoice: (nemoVoice) => set({ nemoVoice }),
      setVoiceSttMode: (voiceSttMode) => set({ voiceSttMode }),
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
      setHapticsEnabled: (hapticsEnabled) => set({ hapticsEnabled }),
      setPendingLiveSessionId: (pendingLiveSessionId) => set({ pendingLiveSessionId }),
      consumePendingLiveSessionId: () => {
        const id = get().pendingLiveSessionId;
        if (id) set({ pendingLiveSessionId: null });
        return id;
      },
    }),
    {
      name: 'nemo_app_prefs_v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({
        themeMode: s.themeMode,
        hideBalancesDefault: s.hideBalancesDefault,
        nemoVoice: s.nemoVoice,
        voiceSttMode: s.voiceSttMode,
        soundEnabled: s.soundEnabled,
        hapticsEnabled: s.hapticsEnabled,
      }),
    }
  )
);
