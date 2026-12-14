// ============================================================
// STILL POINT (PIAMS) — Centralized Design System Tokens
// Mirrors web tailwind.config.js, src/index.css, index.html,
// src/components/ui/shared.tsx, and src/pages/user/UserLayout.tsx
// ============================================================

export const APP_NAME = 'STILL POINT';
export const APP_FULL_NAME = 'STILL POINT — Civic Infrastructure & Asset Intelligence';
export const APP_DESCRIPTION =
  'Architectural civic asset monitoring, photo-to-report AI triage, deterministic GIS ward routing, and verified before-and-after repair audits in stone and stillness.';

export const PALETTE = {
  stone: '#F6F4EF',       // stone / DEFAULT
  stone50: '#FAF9F6',     // stone-50
  stoneCard: '#FAF9F5',   // card / surface
  stone200: '#EDE9E0',    // stone-200 / header & tab bar chrome
  white: '#FFFFFF',
  linen: '#E4E0D6',       // linen / borders
  linenLight: '#F5F3EE',  // linen-50
  linen200: '#D5CFBE',    // linen-200 / iris ring & subtle borders
  sage: '#A3AD9C',        // sage-300 / organic accents
  sageLight: '#E6E9E4',   // sage-100
  moss: '#5E6F63',        // moss-500 / secondary slate
  mossLight: '#8CA193',   // moss-300
  mossHover: '#4D5E52',   // moss-600
  bark: '#26302A',        // bark-700 / primary timber ink
  barkLight: '#3D4B41',   // bark-500
  barkDark: '#1D2520',    // bark-800
  barkBorder: '#34423A',
  clay: '#C58A66',        // clay-400 / terracotta CTA & pupil accent
  clayHover: '#B57955',   // clay-500
  clayText: '#8A4E2D',    // clay text on tint
  high: '#B85D36',
  highText: '#7C3516',
  danger: '#A84835',
  dangerHover: '#8F3B2A',
  dangerText: '#702115',
} as const;

export const COLORS = {
  ...PALETTE,
  background: PALETTE.stone,
  foreground: PALETTE.bark,
  card: PALETTE.stoneCard,
  cardForeground: PALETTE.bark,
  chrome: PALETTE.stone200,
  muted: PALETTE.linen,
  mutedForeground: PALETTE.moss,
  border: PALETTE.linen,
  borderSubtle: PALETTE.linenLight,
  ring: PALETTE.clay,

  // Map-specific colors (matching MapView.tsx)
  mapClosed: '#15803D',
  mapConditionGood: '#15803D',
  mapConditionWarn: '#D97706',
  mapConditionBad: '#DC2626',
  wardStroke: '#1D4ED8',
  wardFill: '#3B82F6',
} as const;

// Exact Google Font faces loaded via @expo-google-fonts/* in app/_layout.tsx
// matching index.html + tailwind.config.js (Plus Jakarta Sans, Inter, JetBrains Mono)
export const FONT_FAMILIES = {
  heading: 'PlusJakartaSans_700Bold',
  headingSemiBold: 'PlusJakartaSans_600SemiBold',
  headingExtraBold: 'PlusJakartaSans_800ExtraBold',
  serif: 'PlusJakartaSans_700Bold',
  sans: 'Inter_400Regular',
  sansMedium: 'Inter_500Medium',
  sansSemiBold: 'Inter_600SemiBold',
  sansBold: 'Inter_700Bold',
  mono: 'JetBrainsMono_500Medium',
} as const;

export const FONT_SIZES = {
  xxs: 10,
  xs: 11,
  sm: 12,
  md: 14,
  base: 16,
  lg: 18,
  xl: 20,
  '2xl': 24,
  '3xl': 30,
  '4xl': 36,
} as const;

export const FONT_WEIGHTS = {
  regular: '400' as const,
  medium: '500' as const,
  semibold: '600' as const,
  bold: '700' as const,
  extrabold: '800' as const,
};

export const RADII = {
  sm: 8,
  md: 12,
  base: 14,
  lg: 16, // rounded-2xl (matches web Card)
  xl: 20,
  full: 9999,
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  '2xl': 32,
} as const;

export const SEVERITY_CONFIG = {
  1: {
    label: 'Low',
    color: '#5E6F63',
    bgColor: 'rgba(163, 173, 156, 0.25)',
    borderColor: 'rgba(163, 173, 156, 0.35)',
    textColor: '#26302A',
  },
  2: {
    label: 'Medium',
    color: '#C58A66',
    bgColor: 'rgba(197, 138, 102, 0.20)',
    borderColor: 'rgba(197, 138, 102, 0.30)',
    textColor: '#8A4E2D',
  },
  3: {
    label: 'High',
    color: '#B85D36',
    bgColor: 'rgba(197, 138, 102, 0.25)',
    borderColor: 'rgba(197, 138, 102, 0.40)',
    textColor: '#7C3516',
  },
  4: {
    label: 'Critical',
    color: '#A84835',
    bgColor: 'rgba(168, 72, 53, 0.15)',
    borderColor: 'rgba(168, 72, 53, 0.25)',
    textColor: '#702115',
  },
} as const;

export const STATUS_CONFIG: Record<
  string,
  { label: string; color: string; bgColor: string; borderColor: string; textColor: string }
> = {
  Reported: {
    label: 'Reported',
    color: '#5E6F63',
    bgColor: '#F6F4EF',
    borderColor: '#E4E0D6',
    textColor: '#26302A',
  },
  'In Progress': {
    label: 'In Progress',
    color: '#C58A66',
    bgColor: 'rgba(197, 138, 102, 0.20)',
    borderColor: 'rgba(197, 138, 102, 0.30)',
    textColor: '#8A4E2D',
  },
  'Repair Claimed': {
    label: 'Repair Claimed',
    color: '#5E6F63',
    bgColor: 'rgba(163, 173, 156, 0.25)',
    borderColor: 'rgba(163, 173, 156, 0.35)',
    textColor: '#26302A',
  },
  Escalated: {
    label: 'Escalated',
    color: '#A84835',
    bgColor: 'rgba(168, 72, 53, 0.15)',
    borderColor: 'rgba(168, 72, 53, 0.25)',
    textColor: '#702115',
  },
  'Verified Closed': {
    label: 'Verified Closed',
    color: '#26302A',
    bgColor: '#5E6F63',
    borderColor: '#5E6F63',
    textColor: '#F6F4EF',
  },
};

export const ASSET_TYPE_CONFIG: Record<string, { label: string; icon: string }> = {
  road: { label: 'Road', icon: '🛣️' },
  bus_stop: { label: 'Bus Stop', icon: '🚏' },
  footpath: { label: 'Footpath', icon: '🚶' },
  overbridge: { label: 'Overbridge', icon: '🌉' },
};

export const DEFECT_CATEGORIES = [
  'Pothole',
  'Broken Footpath Slab',
  'Damaged Bus Shelter',
  'Missing Railing',
  'Lighting Failure',
  'Drainage Blockage',
] as const;

export const SLA_CONFIG = {
  critical: 14,
  high: 14,
  medium: 30,
  low: 30,
} as const;

export const MAP_DEFAULT_CENTER: [number, number] = [12.9716, 77.5946];
export const MAP_DEFAULT_ZOOM = 12;

export const DEFAULT_COORDINATES = {
  lat: 12.9716,
  lng: 77.5946,
} as const;

export const DEFAULT_BBMP_AUTHORITY = {
  ward_name: 'BBMP East (Indiranagar / MG Road / Halasuru)',
  department_name: 'BBMP East Zone — Road Infrastructure Division',
  contact_name: 'Er. K. Ramesh (Executive Engineer - East)',
  email: 'ee.east@bbmp.gov.in',
  phone: '+91-80-2297-5801',
  portal_url: 'https://bbmp.gov.in/zone-east',
} as const;

export const CARD_SHADOW = {
  shadowColor: '#26302A',
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.05,
  shadowRadius: 3,
  elevation: 1,
} as const;

export const CARD_SHADOW_HOVER = {
  shadowColor: '#26302A',
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.08,
  shadowRadius: 16,
  elevation: 3,
} as const;
