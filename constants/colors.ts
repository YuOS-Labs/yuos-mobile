/**
 * Design token colors — single source of truth for JS/TS usage.
 *
 * Use these when you need a color value outside of Tailwind className
 * (e.g. icon `color` props, `trackColor`, `ActivityIndicator`, etc.).
 *
 * Mirrors the tokens defined in tailwind.config.ts.
 */

export const colors = {
  primary: {
    50: '#F2F6FF',
    100: '#E8F0FF',
    200: '#C7DAFF',
    300: '#94B9FF',
    400: '#4D8BFF',
    500: '#005CFE',
    600: '#0051E0',
    700: '#0046C2',
    800: '#003791',
    900: '#002461',
  },

  ink: {
    primary: '#101114',
    secondary: '#3A3D45',
    tertiary: '#6B7080',
    muted: '#B6B6BE',
    faint: '#D6D6DC',
    inverse: '#FFFFFF',
  },

  surface: {
    page: '#FFFFFF',
    raised: '#FFFFFF',
    sunken: '#F5F6F8',
    muted: '#EFEFF2',
    active: '#E8E8EC',
    overlay: 'rgba(0, 0, 0, 0.5)',
    tooltip: '#1F2937',
  },

  border: {
    default: '#E4E6EB',
    subtle: '#EDEDF0',
    strong: '#D6D6DC',
    focus: '#005CFE',
  },

  /**
   * tokens.
   *
   * The UI has no card boxes: structure comes from hairlines, whitespace and
   * one floating frosted layer at the bottom of the screen. These are the
   * values that have no equivalent in the older card-based palette.
   */
  glass: {
    /** Hairline that separates list rows and sections. */
    hairline: '#EDEDF0',
    /** Even fainter rule, used under uppercase section labels. */
    hairlineSoft: '#F2F2F5',
    /** The single rule under a borderless text input. */
    rule: '#E4E6EB',
    /** Uppercase micro-label ink. */
    label: '#B0B0B8',
    /** Primary button / brand-neutral solid fill. */
    solid: '#101114',
    /** Secondary button fill — replaces outlined buttons on a white page. */
    fill: '#F5F6F8',
    /** Progress + meter track. */
    track: '#EBEBEF',
    /** The raised thumb that slides along a track. */
    thumb: '#FFFFFF',
    /** Translucent body of the floating tab pill and composer. */
    pane: 'rgba(255, 255, 255, 0.58)',
    /** 1px highlight along the edge of a frosted pane. */
    paneEdge: 'rgba(255, 255, 255, 0.9)',
    /** Composer sits over content, so it needs a touch more opacity. */
    composer: 'rgba(255, 255, 255, 0.76)',
    /** Soft tint behind brand accents (Live Talk chip, pills). */
    brandSoft: '#E8F0FF',
    /** Brand ink that stays legible on white and on brandSoft. */
    brandInk: '#0047C7',
  },

  status: {
    success: '#059669',
    successBg: '#ECFDF5',
    successBorder: '#A7F3D0',
    error: '#DC2626',
    errorBg: '#FEF5F5',
    errorBorder: '#FECACA',
    warning: '#D97706',
    warningBg: '#FFFBEB',
    warningBorder: '#FDE68A',
    info: '#2563EB',
    infoBg: '#EFF6FF',
    infoBorder: '#BFDBFE',
  },

  chat: {
    userBubble: '#E8F0FF',
    userText: '#141416',
    assistantBubble: 'transparent',
    assistantText: '#25252A',
    assistantBorder: 'transparent',
    streamingDot: '#005CFE',
    codeBg: '#F5F6F8',
    codeText: '#3A3D45',
    codeBorder: '#EDEDF0',
    codeBlockBg: '#1F2937',
    systemBg: '#E8F0FF',
    systemText: '#0047C7',
    timestamp: '#B6B6BE',
  },
} as const;

/**
 * Dark mode color overrides — mirrors the dark-* tokens in tailwind.config.ts.
 *
 * Warm zinc-based dark grays with slight warm undertone.
 * All combinations WCAG AA verified (see designer spec §2.8.7).
 */
export const darkModeColors = {
  primary: {
    50: '#002461',
    100: '#003791',
    200: '#0046C2',
    300: '#0051E0',
    400: '#005CFE',
    500: '#4D8BFF',
    600: '#94B9FF',
    700: '#C7DAFF',
    800: '#E8F0FF',
    900: '#F2F6FF',
  },

  ink: {
    primary: '#F4F4F5',
    secondary: '#D4D4D8',
    tertiary: '#A1A1AA',
    muted: '#71717A',
    faint: '#52525B',
    inverse: '#09090B',
  },

  surface: {
    page: '#0C0C0E',
    raised: '#18181B',
    sunken: '#101114',
    muted: '#1F1F23',
    active: '#27272B',
    overlay: 'rgba(0, 0, 0, 0.7)',
    tooltip: '#F4F4F5',
  },

  border: {
    default: '#27272A',
    subtle: '#1C1C1F',
    strong: '#3F3F46',
    focus: '#4D8BFF',
  },

  status: {
    success: '#4ADE80',
    successBg: '#052E16',
    successBorder: '#166534',
    error: '#F87171',
    errorBg: '#450A0A',
    errorBorder: '#991B1B',
    warning: '#FBBF24',
    warningBg: '#422006',
    warningBorder: '#92400E',
    info: '#60A5FA',
    infoBg: '#172554',
    infoBorder: '#1E40AF',
  },

  chat: {
    userBubble: '#0046C2',
    userText: '#FFFFFF',
    assistantBubble: 'transparent',
    assistantText: '#D4D4D8',
    assistantBorder: 'transparent',
    streamingDot: '#4D8BFF',
    codeBg: '#1C1C1F',
    codeText: '#E4E4E7',
    codeBorder: '#27272A',
    codeBlockBg: '#101114',
    systemBg: '#002461',
    systemText: '#E8F0FF',
    timestamp: '#52525B',
  },
} as const;

/**
 * Dark-mode counterparts for the tokens.
 * Same structural role, inverted surface.
 */
export const darkGlass = {
  hairline: '#232327',
  hairlineSoft: '#1B1B1F',
  rule: '#2E2E34',
  label: '#6A6A74',
  solid: '#F4F4F5',
  fill: '#1C1C20',
  track: '#2A2A30',
  thumb: '#3A3A42',
  pane: 'rgba(24, 24, 27, 0.62)',
  paneEdge: 'rgba(255, 255, 255, 0.08)',
  composer: 'rgba(18, 18, 21, 0.78)',
  brandSoft: '#0F2147',
  brandInk: '#7FA9FF',
} as const;

// Pre-computed to avoid allocating a new object on every render
const darkThemeColors = {
  ...colors,
  primary: darkModeColors.primary,
  ink: darkModeColors.ink,
  surface: darkModeColors.surface,
  border: darkModeColors.border,
  status: darkModeColors.status,
  chat: darkModeColors.chat,
  glass: darkGlass,
} as const;

/**
 * Returns the full color palette for the current color scheme.
 * Use in components that need JS color values (icon props, trackColor, etc.).
 *
 * For Tailwind className usage, use dark: prefix instead:
 *   bg-surface-page dark:bg-dark-surface-page
 */
export function getThemeColors(scheme: 'light' | 'dark' | undefined) {
  return scheme === 'dark' ? darkThemeColors : colors;
}
