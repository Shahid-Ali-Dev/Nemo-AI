// mobile/src/store/themeStore.ts
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemeMode = 'system' | 'light' | 'dark';
export type NemoVoiceId = 'en-US-AvaNeural' | 'en-IN-NeerjaExpressiveNeural';

interface AppPrefsState {
  themeMode: ThemeMode;
  hideBalancesDefault: boolean;
  nemoVoice: NemoVoiceId;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  setThemeMode: (mode: ThemeMode) => void;
  setHideBalancesDefault: (val: boolean) => void;
  setNemoVoice: (voice: NemoVoiceId) => void;
  setSoundEnabled: (val: boolean) => void;
  setHapticsEnabled: (val: boolean) => void;
}

export const useAppPrefsStore = create<AppPrefsState>()(
  persist(
    (set) => ({
      themeMode: 'light',
      hideBalancesDefault: false,
      nemoVoice: 'en-US-AvaNeural',
      soundEnabled: true,
      hapticsEnabled: true,
      setThemeMode: (themeMode) => set({ themeMode }),
      setHideBalancesDefault: (hideBalancesDefault) => set({ hideBalancesDefault }),
      setNemoVoice: (nemoVoice) => set({ nemoVoice }),
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
      setHapticsEnabled: (hapticsEnabled) => set({ hapticsEnabled }),
    }),
    {
      name: 'nemo_app_prefs_v1',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
