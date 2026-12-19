// mobile/src/theme/useTheme.ts
import { useColorScheme } from 'react-native';
import { DarkColors, LightColors, ThemeColors } from './tokens';
import { ThemeMode, useAppPrefsStore } from '../store/themeStore';

export function useTheme(): {
  colors: ThemeColors;
  isDark: boolean;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
} {
  const systemScheme = useColorScheme();
  const mode = useAppPrefsStore((s) => s.themeMode);
  const setMode = useAppPrefsStore((s) => s.setThemeMode);

  const isDark = mode === 'dark' || (mode === 'system' && systemScheme === 'dark');
  return {
    colors: isDark ? DarkColors : LightColors,
    isDark,
    mode,
    setMode,
  };
}
