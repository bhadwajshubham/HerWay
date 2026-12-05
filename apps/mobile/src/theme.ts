const sharedMetrics = {
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24
  },
  radius: {
    sm: 10,
    md: 14,
    lg: 18,
    xl: 22,
    xxl: 28,
    pill: 999
  },
  layout: {
    screenPadding: 18,
    cardGap: 10,
    webMaxWidth: 430
  },
  touchTarget: 48,
  lavenderScreenShareMax: 0.1,
  typography: {
    largeTitle: { fontSize: 30, fontWeight: '700' as const, lineHeight: 35, letterSpacing: -0.6 },
    title1: { fontSize: 25, fontWeight: '700' as const, lineHeight: 30, letterSpacing: -0.45 },
    title2: { fontSize: 20, fontWeight: '600' as const, lineHeight: 25, letterSpacing: -0.35 },
    headline: { fontSize: 16, fontWeight: '600' as const, lineHeight: 21, letterSpacing: -0.2 },
    body: { fontSize: 15, fontWeight: '400' as const, lineHeight: 21, letterSpacing: 0 },
    caption: { fontSize: 13, fontWeight: '400' as const, lineHeight: 18, letterSpacing: 0.1 },
    label: { fontSize: 11, fontWeight: '600' as const, lineHeight: 15, letterSpacing: 0.6 }
  },
  font: {
    regular: 'Inter_400Regular',
    semibold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
    serif: 'Inter_700Bold'
  }
} as const;

export const darkTheme = {
  mode: 'dark' as const,
  color: {
    // Stepped Neutral Obsidian canvas & layered surfaces (no #000000 halation)
    surface: '#0B0B0D',
    surfaceRaised: '#141417',
    surfaceElevated: '#1D1D21',
    surfaceOverlay: 'rgba(20, 20, 23, 0.94)',
    surfaceDark: '#0B0B0D',
    surfaceDarkRaised: '#141417',
    webBackdrop: '#060608',

    // Apple Smoked Liquid Glass floating chrome (monochrome alabaster pill — zero orange AI glow)
    glassBg: 'rgba(22, 22, 26, 0.78)',
    glassPillActive: '#ECEBE6',
    glassBorder: 'rgba(255, 255, 255, 0.08)',
    glassSpecular: 'rgba(255, 255, 255, 0.14)',
    scrim: 'rgba(4, 4, 6, 0.72)',

    // Ultra-quiet hairline borders (depth via luminance stepping, not boxes)
    border: 'rgba(255, 255, 255, 0.055)',
    borderDark: 'rgba(255, 255, 255, 0.11)',
    borderSubtle: 'rgba(255, 255, 255, 0.03)',
    borderAccent: 'rgba(236, 235, 230, 0.16)',

    // Optical typography hierarchy (controlled off-white ink prevents dark-mode halation)
    ink: '#ECEBE6',
    inkElevated: '#F5F4F0',
    textSecondary: '#94928B',
    muted: '#716F69',
    white: '#ECEBE6',
    textOnAccent: '#0B0B0D',
    textOnSos: '#FFFFFF',
    sosSubtext: '#F87171',

    // Monochrome luxury primary CTA + restrained Champagne Titanium accent
    terracotta: '#C8B89E',
    terracottaSoft: 'rgba(200, 184, 158, 0.10)',
    champagne: '#C8B89E',
    champagneSoft: 'rgba(200, 184, 158, 0.10)',
    ctaBg: '#ECEBE6',
    ctaText: '#0B0B0D',

    // Restrained semantic aliases
    primary: '#ECEBE6',
    indigo: '#ECEBE6',
    primarySoft: 'rgba(236, 235, 230, 0.08)',
    primaryBorder: 'rgba(236, 235, 230, 0.18)',
    blush: '#ECEBE6',
    blushMuted: '#94928B',

    // Desaturated verification & crisp emergency signals
    safe: '#34C77B',
    safeSoft: 'rgba(52, 199, 123, 0.11)',
    safeBorder: 'rgba(52, 199, 123, 0.24)',
    verified: '#34C77B',
    verifiedSoft: 'rgba(52, 199, 123, 0.11)',

    warning: '#D4A359',
    warningSoft: 'rgba(212, 163, 89, 0.11)',
    warningBorder: 'rgba(212, 163, 89, 0.24)',

    sos: '#E5484D',
    sosSoft: 'rgba(229, 72, 77, 0.12)',
    sosBorder: 'rgba(229, 72, 77, 0.28)',
    sosScrim: 'rgba(4, 4, 6, 0.72)',

    // Legacy compatibility aliases
    teal: '#34C77B',
    tealSoft: 'rgba(52, 199, 123, 0.11)',
    orange: '#C8B89E',
    orangeSoft: 'rgba(200, 184, 158, 0.10)',
    danger: '#E5484D',
    dangerSoft: 'rgba(229, 72, 77, 0.12)',
    success: '#34C77B',
    lavender: '#ECEBE6'
  },
  ...sharedMetrics
};

export const lightTheme = {
  mode: 'light' as const,
  color: {
    // Warm Stone Porcelain canvas & crisp elevated white cards
    surface: '#F5F3EE',
    surfaceRaised: '#FFFFFF',
    surfaceElevated: '#ECE9E2',
    surfaceOverlay: 'rgba(255, 255, 255, 0.94)',
    surfaceDark: '#F5F3EE',
    surfaceDarkRaised: '#FFFFFF',
    webBackdrop: '#E8E5DD',

    // Apple Frosted Porcelain Glass floating chrome
    glassBg: 'rgba(255, 255, 255, 0.80)',
    glassPillActive: '#E04E20',
    glassBorder: 'rgba(18, 18, 16, 0.08)',
    glassSpecular: 'rgba(255, 255, 255, 0.96)',
    scrim: 'rgba(18, 18, 16, 0.42)',

    // Hairline borders
    border: 'rgba(18, 18, 16, 0.07)',
    borderDark: 'rgba(18, 18, 16, 0.14)',
    borderSubtle: 'rgba(18, 18, 16, 0.04)',
    borderAccent: 'rgba(224, 78, 32, 0.32)',

    // Optical typography hierarchy
    ink: '#121210',
    inkElevated: '#09090B',
    textSecondary: '#5C5A55',
    muted: '#85827B',
    white: '#121210',
    textOnAccent: '#FFFFFF',
    textOnSos: '#FFFFFF',
    sosSubtext: '#B91C1C',

    // Signature Terracotta accent
    terracotta: '#E04E20',
    terracottaSoft: 'rgba(224, 78, 32, 0.12)',
    champagne: '#E04E20',
    champagneSoft: 'rgba(224, 78, 32, 0.12)',
    ctaBg: '#E04E20',
    ctaText: '#FFFFFF',

    // Restrained semantic aliases
    primary: '#E04E20',
    indigo: '#E04E20',
    primarySoft: 'rgba(224, 78, 32, 0.12)',
    primaryBorder: 'rgba(224, 78, 32, 0.28)',
    blush: '#121210',
    blushMuted: '#5C5A55',

    // Verification & emergency signals only
    safe: '#16A34A',
    safeSoft: 'rgba(22, 163, 74, 0.11)',
    safeBorder: 'rgba(22, 163, 74, 0.26)',
    verified: '#16A34A',
    verifiedSoft: 'rgba(22, 163, 74, 0.11)',

    warning: '#E04E20',
    warningSoft: 'rgba(224, 78, 32, 0.12)',
    warningBorder: 'rgba(224, 78, 32, 0.28)',

    sos: '#DC2626',
    sosSoft: 'rgba(220, 38, 38, 0.10)',
    sosBorder: 'rgba(220, 38, 38, 0.32)',
    sosScrim: 'rgba(18, 18, 16, 0.45)',

    // Legacy compatibility aliases
    teal: '#16A34A',
    tealSoft: 'rgba(22, 163, 74, 0.11)',
    orange: '#E04E20',
    orangeSoft: 'rgba(224, 78, 32, 0.12)',
    danger: '#DC2626',
    dangerSoft: 'rgba(220, 38, 38, 0.10)',
    success: '#16A34A',
    lavender: '#E04E20'
  },
  ...sharedMetrics
};

export type AppTheme = typeof darkTheme | typeof lightTheme;
export type ThemePreference = 'auto' | 'dark' | 'light';
export type ResolvedThemeMode = 'dark' | 'light';

export const theme = darkTheme;
