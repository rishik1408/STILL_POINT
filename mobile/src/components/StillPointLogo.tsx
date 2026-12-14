// ============================================================
// STILL POINT Logo Mark (Native SVG matching website & app icon)
// Renders the minimalist eye arch over stone baseline + warm clay iris
// inside an optional rounded white card frame.
// ============================================================

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import {
  CARD_SHADOW,
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
} from '@/lib/theme';

export interface StillPointLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;
  variant?: 'portal' | 'solid' | 'minimal' | 'card' | 'eye';
  color?: string;
  eyeColor?: string;
  irisColor?: string;
  showCard?: boolean;
  showWordmark?: boolean;
  subtitle?: string;
  wordmarkColor?: string;
  subtitleColor?: string;
  layout?: 'horizontal' | 'vertical';
}

const SIZE_MAP = {
  xs: 22,
  sm: 30,
  md: 40,
  lg: 56,
  xl: 76,
};

export function StillPointLogo({
  size = 'md',
  variant = 'card',
  color = COLORS.moss,
  eyeColor,
  irisColor = COLORS.clay,
  showCard,
  showWordmark = false,
  subtitle,
  wordmarkColor = COLORS.bark,
  subtitleColor = COLORS.moss,
  layout = 'horizontal',
}: StillPointLogoProps) {
  const pixelSize = typeof size === 'number' ? size : SIZE_MAP[size] || 40;
  const resolvedStroke = eyeColor || (variant === 'solid' ? COLORS.stone : color);
  const wrapInCard = showCard ?? (variant === 'card' || variant === 'portal');

  const svgWidth = wrapInCard ? Math.round(pixelSize * 0.78) : pixelSize;
  const svgHeight = Math.round(svgWidth * 0.56);

  const eyeSvg = (
    <Svg
      width={svgWidth}
      height={svgHeight}
      viewBox="0 0 120 68"
      fill="none"
    >
      {/* Arched dome eye silhouette closing flat onto horizontal baseline */}
      <Path
        d="M 12 56 Q 60 2 108 56 Z"
        stroke={resolvedStroke}
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={COLORS.white}
      />

      {/* Inner subtle stone iris ring */}
      <Circle
        cx="60"
        cy="36"
        r="16.5"
        stroke={COLORS.linen200}
        strokeWidth="3.2"
        fill="none"
      />

      {/* Warm Clay Pupil — The Still Point */}
      <Circle cx="60" cy="36" r="6.8" fill={irisColor} />
    </Svg>
  );

  const emblem = wrapInCard ? (
    <View
      style={[
        styles.cardFrame,
        {
          width: Math.round(pixelSize * 1.32),
          height: pixelSize,
          borderRadius: Math.max(10, Math.round(pixelSize * 0.28)),
        },
      ]}
    >
      {eyeSvg}
    </View>
  ) : (
    eyeSvg
  );

  if (!showWordmark) {
    return emblem;
  }

  return (
    <View
      style={[
        styles.wrapper,
        layout === 'vertical' ? styles.vertical : styles.horizontal,
      ]}
    >
      {emblem}
      <View style={layout === 'vertical' ? styles.centeredText : undefined}>
        <Text
          style={[
            styles.wordmark,
            {
              color: wordmarkColor,
              fontSize: Math.max(14, Math.round(pixelSize * 0.36)),
            },
          ]}
        >
          STILL POINT
        </Text>
        {subtitle ? (
          <Text
            style={[
              styles.subtitle,
              {
                color: subtitleColor,
                fontSize: Math.max(9, Math.round(pixelSize * 0.2)),
              },
            ]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cardFrame: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
    justifyContent: 'center',
    ...CARD_SHADOW,
  },
  wrapper: {
    alignItems: 'center',
  },
  horizontal: {
    flexDirection: 'row',
    gap: 10,
  },
  vertical: {
    flexDirection: 'column',
    gap: 10,
  },
  centeredText: {
    alignItems: 'center',
  },
  wordmark: {
    fontFamily: FONT_FAMILIES.headingExtraBold,
    fontWeight: FONT_WEIGHTS.extrabold,
    letterSpacing: -0.5,
    textTransform: 'uppercase',
  },
  subtitle: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontWeight: FONT_WEIGHTS.semibold,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    marginTop: 2,
  },
});
