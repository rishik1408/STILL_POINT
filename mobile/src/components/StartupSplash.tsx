// ============================================================
// STILL POINT Animated Startup Splash Sequence
// 1. Center Eye logo fades & scales in smoothly in the screen center
// 2. Eye logo glides upward into hero position
// 3. Dynamic "STILL POINT" typography reveals as a terracotta
//    rectangular crosshair sweeps across the letters with live metrics
// ============================================================

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StillPointLogo } from '@/components/StillPointLogo';
import { COLORS, FONT_FAMILIES, FONT_SIZES } from '@/lib/theme';

interface StartupSplashProps {
  onFinish: () => void;
}

const BRAND_LETTERS = ['S', 'T', 'I', 'L', 'L', ' ', 'P', 'O', 'I', 'N', 'T'] as const;
const CELL_WIDTH = 24;
const CELL_HEIGHT = 40;
const FINAL_LETTER_INDEX = BRAND_LETTERS.length - 1; // Locks onto 'T'

export function StartupSplash({ onFinish }: StartupSplashProps) {
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.84)).current;
  const logoTranslateY = useRef(new Animated.Value(44)).current;
  const wordOpacity = useRef(new Animated.Value(0)).current;
  const wordTranslateY = useRef(new Animated.Value(12)).current;
  const scanProgress = useRef(new Animated.Value(0)).current;
  const crosshairOpacity = useRef(new Animated.Value(0)).current;
  const ringScale = useRef(new Animated.Value(0.86)).current;
  const containerOpacity = useRef(new Animated.Value(1)).current;

  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const listenerId = scanProgress.addListener(({ value }) => {
      const idx = Math.max(0, Math.min(FINAL_LETTER_INDEX, Math.round(value)));
      setActiveIndex(idx);
    });

    const sequence = Animated.sequence([
      // Phase 1: Eye card fades and scales smoothly in the center
      Animated.parallel([
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 480,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(logoScale, {
          toValue: 1,
          duration: 520,
          easing: Easing.out(Easing.back(1.2)),
          useNativeDriver: true,
        }),
        Animated.timing(ringScale, {
          toValue: 1,
          duration: 900,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),

      // Phase 2: Smooth upward transition + dynamic STILL POINT + moving rectangular crosshair
      Animated.parallel([
        Animated.timing(logoTranslateY, {
          toValue: 0,
          duration: 520,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(140),
          Animated.parallel([
            Animated.timing(wordOpacity, {
              toValue: 1,
              duration: 420,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(wordTranslateY, {
              toValue: 0,
              duration: 460,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(crosshairOpacity, {
              toValue: 1,
              duration: 240,
              useNativeDriver: true,
            }),
            Animated.timing(scanProgress, {
              toValue: FINAL_LETTER_INDEX,
              duration: 1320,
              easing: Easing.inOut(Easing.cubic),
              useNativeDriver: true,
            }),
          ]),
        ]),
      ]),

      // Hold momentarily locked on final 'T' like the reference design
      Animated.delay(340),

      // Phase 3: Clean fade out directly into Login
      Animated.timing(containerOpacity, {
        toValue: 0,
        duration: 340,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]);

    sequence.start(({ finished }) => {
      if (finished) {
        onFinish();
      }
    });

    return () => {
      scanProgress.removeListener(listenerId);
      sequence.stop();
    };
  }, [
    containerOpacity,
    crosshairOpacity,
    logoOpacity,
    logoScale,
    logoTranslateY,
    onFinish,
    ringScale,
    scanProgress,
    wordOpacity,
    wordTranslateY,
  ]);

  const crosshairTranslateX = scanProgress.interpolate({
    inputRange: [0, FINAL_LETTER_INDEX],
    outputRange: [0, FINAL_LETTER_INDEX * CELL_WIDTH],
  });

  const activeChar = BRAND_LETTERS[activeIndex] === ' ' ? '·' : BRAND_LETTERS[activeIndex];
  const metricWidth = activeChar === 'I' ? 14 : activeChar === 'L' ? 26 : 32;

  return (
    <Animated.View style={[styles.overlay, { opacity: containerOpacity }]}>
      {/* Subtle architectural concentric stone & clay rings matching web MagicRings */}
      <Animated.View
        pointerEvents="none"
        style={[styles.ringsWrap, { transform: [{ scale: ringScale }] }]}
      >
        <View style={[styles.ring, { width: 220, height: 220, borderColor: 'rgba(197, 138, 102, 0.22)' }]} />
        <View style={[styles.ring, { width: 320, height: 320, borderColor: 'rgba(94, 111, 99, 0.16)' }]} />
        <View style={[styles.ring, { width: 420, height: 420, borderColor: 'rgba(213, 207, 190, 0.32)' }]} />
      </Animated.View>

      <View style={styles.centerStage}>
        {/* Eye Emblem: starts centered, then glides smoothly upward */}
        <Animated.View
          style={{
            opacity: logoOpacity,
            transform: [{ translateY: logoTranslateY }, { scale: logoScale }],
          }}
        >
          <StillPointLogo size={64} variant="card" color={COLORS.moss} irisColor={COLORS.clay} />
        </Animated.View>

        {/* Dynamic STILL POINT typography with sweeping terracotta rectangular crosshair */}
        <Animated.View
          style={[
            styles.wordRowWrap,
            {
              opacity: wordOpacity,
              transform: [{ translateY: wordTranslateY }],
            },
          ]}
        >
          <View style={styles.lettersRow}>
            {BRAND_LETTERS.map((char, index) => {
              const isSpace = char === ' ';
              const isLocked = index === activeIndex && !isSpace;
              const isRevealed = index <= activeIndex;
              return (
                <View key={`${char}-${index}`} style={styles.letterCell}>
                  {isLocked ? (
                    <View style={styles.dashedGlyphBox}>
                      <Text style={styles.glyphTextDashed}>{char}</Text>
                    </View>
                  ) : (
                    <Text
                      style={[
                        styles.glyphText,
                        { opacity: isSpace ? 0 : isRevealed ? 1 : 0.25 },
                      ]}
                    >
                      {char}
                    </Text>
                  )}
                </View>
              );
            })}

            {/* Moving Terracotta Rectangular Crosshair */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.crosshairBox,
                {
                  opacity: crosshairOpacity,
                  transform: [{ translateX: crosshairTranslateX }],
                },
              ]}
            >
              {/* Floating glyph metric label */}
              <Text style={styles.crosshairMetric}>
                {activeChar}  {metricWidth} × {CELL_HEIGHT}
              </Text>

              {/* Corner handle squares matching TechText */}
              <View style={[styles.cornerHandle, styles.topLeft]} />
              <View style={[styles.cornerHandle, styles.topRight]} />
              <View style={[styles.cornerHandle, styles.bottomLeft]} />
              <View style={[styles.cornerHandle, styles.bottomRight]} />

              {/* Subtle technical perimeter specks */}
              <View style={[styles.speck, { top: -8, right: 6 }]} />
              <View style={[styles.speck, { bottom: -7, left: 7 }]} />
              <View style={[styles.speck, { top: 14, right: -8 }]} />
            </Animated.View>
          </View>

          <Text style={styles.tagline}>CIVIC INFRASTRUCTURE INTELLIGENCE</Text>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: COLORS.stone,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  ringsWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    borderRadius: 999,
    borderWidth: 1,
  },
  centerStage: {
    alignItems: 'center',
    gap: 22,
  },
  wordRowWrap: {
    alignItems: 'center',
    gap: 14,
  },
  lettersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    height: CELL_HEIGHT,
  },
  letterCell: {
    width: CELL_WIDTH,
    height: CELL_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyphText: {
    fontFamily: FONT_FAMILIES.headingExtraBold,
    fontSize: 28,
    lineHeight: 34,
    color: COLORS.bark,
    letterSpacing: -0.5,
  },
  dashedGlyphBox: {
    width: CELL_WIDTH - 2,
    height: CELL_HEIGHT - 6,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.bark,
    backgroundColor: 'rgba(255, 255, 255, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyphTextDashed: {
    fontFamily: FONT_FAMILIES.headingExtraBold,
    fontSize: 28,
    lineHeight: 34,
    color: COLORS.stone,
    textShadowColor: COLORS.bark,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 1.5,
  },
  crosshairBox: {
    position: 'absolute',
    left: -2,
    top: -3,
    width: CELL_WIDTH + 4,
    height: CELL_HEIGHT + 6,
    borderWidth: 1,
    borderColor: COLORS.clay,
    backgroundColor: 'rgba(197, 138, 102, 0.05)',
  },
  crosshairMetric: {
    position: 'absolute',
    top: -16,
    left: 0,
    width: 72,
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 9,
    color: COLORS.clay,
    letterSpacing: 0.4,
  },
  cornerHandle: {
    position: 'absolute',
    width: 5,
    height: 5,
    backgroundColor: COLORS.clay,
  },
  topLeft: { top: -3, left: -3 },
  topRight: { top: -3, right: -3 },
  bottomLeft: { bottom: -3, left: -3 },
  bottomRight: { bottom: -3, right: -3 },
  speck: {
    position: 'absolute',
    width: 3,
    height: 3,
    backgroundColor: COLORS.clay,
    opacity: 0.6,
  },
  tagline: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xxs,
    letterSpacing: 2.2,
    color: COLORS.moss,
  },
});
