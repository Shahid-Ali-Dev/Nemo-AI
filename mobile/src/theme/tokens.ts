// mobile/src/theme/tokens.ts
export const LightColors = {
  bg: '#F4F7FA',
  surface: '#FFFFFF',
  surfaceMuted: '#EDF2F7',
  heroDark: '#172B4D',      // Refined deep ocean-slate ink (never harsh flat black)
  heroDarkSoft: '#253D66',
  heroDarkGlow: '#0F6B73',

  primary: '#0D9488',       // Crisp Nemo Teal
  primaryDark: '#0F766E',
  primarySoft: '#E6F6F5',
  onPrimary: '#FFFFFF',     // High-contrast white ink on teal buttons in light mode
  accent: '#F06449',        // Warm Nemo Coral
  accentSoft: '#FFF1EE',
  indigo: '#4F46E5',
  indigoSoft: '#EEF2FF',

  text: '#1E293B',
  textSecondary: '#475569',
  textMuted: '#64748B',
  textOnDark: '#F8FAFC',

  border: '#E5EBF1',
  success: '#059669',
  successSoft: '#EBF9F3',
  warning: '#D97706',
  warningSoft: '#FFF7E8',
  danger: '#DC2626',
  dangerSoft: '#FEF0F0',
  tabBarBg: 'rgba(255,255,255,0.97)',
  tabBarBorder: '#E5EBF1',
  bannerTealBg: '#EAF7F6',
  bannerTealBorder: '#C7E9E6',
  backdrop: 'rgba(8,18,36,0.56)',
  backdropStrong: 'rgba(8,18,36,0.68)',
  successBorder: '#A7F3D0',
  warningBorder: '#FDE68A',
  dangerBorder: '#FECACA',
  indigoBorder: '#C7D2FE',
  heroBg: '#0B2338',
  heroBorder: 'rgba(255,255,255,0.08)',
  onHero: '#FFFFFF',
  onHeroMuted: '#CBD5E1',
  onHeroSubtle: '#94A3B8',
  heroTileBg: 'rgba(255,255,255,0.065)',
  heroTileBorder: 'rgba(255,255,255,0.09)',
  heroTrackBg: 'rgba(255,255,255,0.12)',
} as const;

export const DarkColors: { [K in keyof typeof LightColors]: string } = {
  bg: '#081120',
  surface: '#101D33',
  surfaceMuted: '#182843',
  heroDark: '#F1F5F9',
  heroDarkSoft: '#223557',
  heroDarkGlow: '#0E3A4A',

  primary: '#2DD4BF',
  primaryDark: '#5EEAD4',
  primarySoft: 'rgba(45,212,191,0.16)',
  onPrimary: '#081224',     // Crisp dark ink on bright luminous teal in dark mode
  accent: '#FF8062',
  accentSoft: 'rgba(255,107,74,0.18)',
  indigo: '#818CF8',
  indigoSoft: 'rgba(129,140,248,0.18)',

  text: '#E2E8F0',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  textOnDark: '#0B162C',

  border: '#20314D',
  success: '#34D399',
  successSoft: 'rgba(16,185,129,0.16)',
  warning: '#FBBF24',
  warningSoft: 'rgba(245,158,11,0.16)',
  danger: '#F87171',
  dangerSoft: 'rgba(239,68,68,0.18)',
  tabBarBg: 'rgba(13,25,44,0.97)',
  tabBarBorder: 'rgba(45,66,99,0.9)',
  bannerTealBg: 'rgba(14,165,164,0.14)',
  bannerTealBorder: 'rgba(45,212,191,0.28)',
  backdrop: 'rgba(2,6,23,0.68)',
  backdropStrong: 'rgba(2,6,23,0.78)',
  successBorder: 'rgba(52,211,153,0.32)',
  warningBorder: 'rgba(251,191,36,0.32)',
  dangerBorder: 'rgba(248,113,113,0.32)',
  indigoBorder: 'rgba(129,140,248,0.32)',
  heroBg: '#0B1A30',
  heroBorder: 'rgba(94,234,212,0.22)',
  onHero: '#FFFFFF',
  onHeroMuted: '#CBD5E1',
  onHeroSubtle: '#94A3B8',
  heroTileBg: 'rgba(255,255,255,0.06)',
  heroTileBorder: 'rgba(255,255,255,0.09)',
  heroTrackBg: 'rgba(255,255,255,0.12)',
};

export type ThemeColors = { [K in keyof typeof LightColors]: string };

// Default export kept for backwards compatibility
export const Colors = LightColors;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const Radius = {
  sm: 10,
  md: 16,
  lg: 24,
  full: 999,
} as const;

export const Shadow = {
  card: {
    shadowColor: '#172B4D',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  floating: {
    shadowColor: '#0D9488',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 14,
    elevation: 7,
  },
} as const;
