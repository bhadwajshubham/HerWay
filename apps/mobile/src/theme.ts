export const theme = {
  color: {
    surface: '#F7F5F0',
    surfaceRaised: '#FFFFFF',
    surfaceElevated: '#EFEEE8',
    surfaceOverlay: 'rgba(247, 245, 240, 0.96)',
    surfaceDark: '#F7F5F0',
    surfaceDarkRaised: '#FFFFFF',
    webBackdrop: '#EAE7DF',

    border: '#E5E1D8',
    borderDark: '#D6D1C8',
    borderSubtle: '#EEEAE3',
    borderAccent: '#C8D9D0',

    ink: '#1D2925',
    inkElevated: '#293631',
    textSecondary: '#4E5B56',
    muted: '#626E68',
    // Kept as a text-color alias for existing screens; use textOnSos for white foregrounds.
    white: '#1D2925',
    textOnAccent: '#FFFFFF',
    textOnSos: '#FFFFFF',
    sosSubtext: '#8F1D2D',

    primary: '#285B49',
    primarySoft: '#E8F0EB',
    primaryBorder: '#C5D8CD',
    blush: '#A95C46',
    blushMuted: '#8E6559',

    safe: '#28754F',
    safeSoft: '#E7F2EA',
    safeBorder: '#C4DEC9',
    verified: '#28754F',
    verifiedSoft: '#E7F2EA',

    warning: '#94600E',
    warningSoft: '#FBF1DD',
    warningBorder: '#EAD6A8',

    sos: '#B3263A',
    sosSoft: '#FBEAED',
    sosBorder: '#EBC4CB',
    sosScrim: 'rgba(29, 41, 37, 0.28)',

    // Legacy compatibility aliases
    teal: '#285B49',
    tealSoft: '#E8F0EB',
    orange: '#A95C46',
    orangeSoft: '#F7ECE7',
    danger: '#B3263A',
    dangerSoft: '#FBEAED',
    success: '#28754F',
    lavender: '#655A86'
  },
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
    xxl: 26,
    pill: 999
  },
  layout: {
    screenPadding: 16,
    cardGap: 12,
    webMaxWidth: 430
  },
  touchTarget: 48,
  lavenderScreenShareMax: 0.1,
  typography: {
    largeTitle: { fontSize: 32, fontWeight: '700', lineHeight: 38 },
    title1: { fontSize: 28, fontWeight: '700', lineHeight: 34 },
    title2: { fontSize: 22, fontWeight: '600', lineHeight: 28 },
    headline: { fontSize: 17, fontWeight: '600', lineHeight: 22 },
    body: { fontSize: 15, fontWeight: '400', lineHeight: 22 },
    caption: { fontSize: 13, fontWeight: '400', lineHeight: 18 },
    label: { fontSize: 12, fontWeight: '600', lineHeight: 16 }
  },
  font: {
    regular: 'Inter_400Regular',
    semibold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
    serif: 'Inter_700Bold'
  }
} as const;
