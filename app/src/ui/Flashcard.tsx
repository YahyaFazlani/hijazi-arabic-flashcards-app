import type { Card, Direction } from '@kilma/core';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing, Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { Arabic } from './components';
import { FitContent } from './FitContent';
import { flashcardArabicSize, flashcardPictureHeight } from './format';
import { Picture } from './Picture';
import { colors, fonts } from './theme';

/** A paper flashcard is taller than wide; 5:7 reads as a card on any phone. */
const ASPECT = 7 / 5;
const FLIP_MS = 360;
/** How far a drag has to go before the "Got it" / "Forgot" stamp is fully shown. */
export const SWIPE_DISTANCE = 110;

interface FlashcardProps {
  card: Card;
  /** Arabic on the front (ar_en) or English on the front (en_ar). */
  direction?: Direction;
  /** The word's picture on this phone, shown with the question. */
  pictureUri?: string | null;
  flipped: boolean;
  onFlip?: () => void;
  /** Horizontal drag of the card, for the swipe stamps. */
  dragX?: SharedValue<number>;
  /** Show only the meaning on the back (no example), for tight layouts. */
  compactBack?: boolean;
}

/**
 * A two-sided card that flips in 3D. The prompt is on the front (Arabic, or English when asking the
 * other way); with the picture if there is one;
 * the back shows the whole word: Arabic, transliteration, meaning, example and memory cue.
 * It sizes itself to the largest 5:7 card that fits the space it's given, and long content shrinks to stay inside.
 * Key it by card id, so the next card never shows its back while it resets.
 */
export function Flashcard({ card, direction = 'ar_en', pictureUri, flipped, onFlip, dragX, compactBack = false }: FlashcardProps) {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const flip = useSharedValue(flipped ? 1 : 0);
  const enter = useSharedValue(0);

  // Mounts once per card (callers key it by card id), so a new card is dealt face down with a small pop.
  useEffect(() => { enter.set(withSpring(1, { damping: 18, stiffness: 220 })); }, [enter]);
  useEffect(() => {
    flip.set(withTiming(flipped ? 1 : 0, { duration: FLIP_MS, easing: Easing.inOut(Easing.cubic) }));
  }, [flipped, flip]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const w = Math.min(width, height / ASPECT);
    setBox({ width: w, height: w * ASPECT });
  };

  const cardStyle = useAnimatedStyle(() => ({
    opacity: enter.get(),
    transform: [{ scale: interpolate(enter.get(), [0, 1], [0.94, 1]) }],
  }));
  const frontStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 1200 }, { rotateY: `${interpolate(flip.get(), [0, 1], [0, 180])}deg` }],
  }));
  const backStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 1200 }, { rotateY: `${interpolate(flip.get(), [0, 1], [180, 360])}deg` }],
  }));
  const gotItStyle = useAnimatedStyle(() => ({
    opacity: interpolate(dragX?.get() ?? 0, [0, SWIPE_DISTANCE], [0, 1], Extrapolation.CLAMP),
  }));
  const forgotStyle = useAnimatedStyle(() => ({
    opacity: interpolate(dragX?.get() ?? 0, [-SWIPE_DISTANCE, 0], [1, 0], Extrapolation.CLAMP),
  }));

  const arabicSize = flashcardArabicSize(card.arabic);
  const englishFirst = direction === 'en_ar';
  const prompt = englishFirst ? card.english : card.arabic;
  const answer = englishFirst ? card.arabic : card.english;
  const pictureHeight = box && pictureUri ? flashcardPictureHeight(box.height) : 0;
  const sizeKey = box ? `${box.width}x${box.height}` : '';
  const contentWidth = box ? box.width - 2 * FACE_PADDING : 0;
  const cue = compactBack ? '' : card.memoryCue;

  return (
    <View style={s.area} onLayout={onLayout}>
      {box ? (
        <Animated.View style={[box, cardStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={flipped
              ? `${answer}.${cue ? ` Memory cue: ${cue}.` : ''} Tap to flip back`
              : `${prompt}.${pictureHeight > 0 ? ' Picture.' : ''} Tap to flip`}
            onPress={onFlip}
            disabled={!onFlip}
            style={StyleSheet.absoluteFill}
          >
            <Animated.View style={[s.face, frontStyle]}>
              <FitContent key={sizeKey} width={contentWidth} height={box.height - 2 * HINT_SPACE}>
                {(scale) => (
                  <>
                    {pictureUri && pictureHeight > 0 ? (
                      <Picture uri={pictureUri} maxWidth={contentWidth} maxHeight={pictureHeight * scale} />
                    ) : null}
                    {englishFirst ? (
                      <>
                        <Text style={[s.prompt, { fontSize: 32 * scale, lineHeight: 40 * scale }]}>{card.english}</Text>
                        <Text style={[s.ask, { fontSize: 15 * scale }]}>In Hijazi?</Text>
                      </>
                    ) : (
                      <Arabic size={arabicSize * scale} style={s.center}>{card.arabic}</Arabic>
                    )}
                  </>
                )}
              </FitContent>
              {onFlip ? <Text style={s.hint}>Tap to flip</Text> : null}
            </Animated.View>

            <Animated.View style={[s.face, backStyle]}>
              <FitContent key={sizeKey} width={contentWidth} height={box.height - 2 * FACE_PADDING}>
                {(scale) => (
                  <>
                    {englishFirst ? (
                      <Arabic size={arabicSize * scale} style={s.center}>{card.arabic}</Arabic>
                    ) : (
                      <Arabic size={26 * scale} color={colors.textArabicSoft} style={s.center}>{card.arabic}</Arabic>
                    )}
                    {card.translit ? <Text style={[s.translit, { fontSize: 15 * scale }]}>{card.translit}</Text> : null}
                    <View style={[s.rule, { marginVertical: 6 * scale }]} />
                    <Text style={[englishFirst ? s.englishSoft : s.english, { fontSize: (englishFirst ? 18 : 26) * scale }]}>
                      {card.english}
                    </Text>
                    {!compactBack && card.exampleAr ? (
                      <Arabic size={19 * scale} color={colors.textArabicSoft} style={[s.center, { marginTop: 14 * scale }]}>
                        {card.exampleAr}
                      </Arabic>
                    ) : null}
                    {!compactBack && card.exampleEn ? (
                      <Text style={[s.exampleEn, { fontSize: 14 * scale }]}>{card.exampleEn}</Text>
                    ) : null}
                    {cue ? (
                      <View style={[s.cueArea, { marginTop: 8 * scale, paddingTop: 14 * scale }]}>
                        <Text style={[s.cue, { fontSize: 13 * scale, lineHeight: 19 * scale }]} numberOfLines={4}>{cue}</Text>
                      </View>
                    ) : null}
                  </>
                )}
              </FitContent>
            </Animated.View>
          </Pressable>

          {dragX ? (
            <>
              <Animated.View pointerEvents="none" style={[s.stampFrame, { borderColor: colors.accent }, gotItStyle]}>
                <Text style={[s.stamp, s.stampLeft, { color: colors.accent, borderColor: colors.accent }]}>Got it</Text>
              </Animated.View>
              <Animated.View pointerEvents="none" style={[s.stampFrame, { borderColor: colors.errorText }, forgotStyle]}>
                <Text style={[s.stamp, s.stampRight, { color: colors.errorText, borderColor: colors.errorText }]}>Forgot</Text>
              </Animated.View>
            </>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

const RADIUS = 22;
const FACE_PADDING = 24;
/** Kept clear at the bottom of the front for "Tap to flip", and at the top to stay centered. */
const HINT_SPACE = 44;

const s = StyleSheet.create({
  area: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  face: {
    ...StyleSheet.absoluteFill,
    backfaceVisibility: 'hidden',
    borderRadius: RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 14 },
    elevation: 10,
  },
  center: { textAlign: 'center' },
  hint: { position: 'absolute', bottom: 22, color: colors.textFaint, fontFamily: fonts.regular, fontSize: 13 },
  translit: { color: colors.textMuted, fontFamily: fonts.regular, textAlign: 'center' },
  rule: { width: 40, height: 2, borderRadius: 1, backgroundColor: colors.border },
  english: { color: colors.text, fontFamily: fonts.semibold, textAlign: 'center' },
  englishSoft: { color: colors.textMuted, fontFamily: fonts.regular, textAlign: 'center' },
  prompt: { color: colors.text, fontFamily: fonts.semibold, textAlign: 'center' },
  ask: { color: colors.textFaint, fontFamily: fonts.regular },
  exampleEn: { color: colors.textMuted, fontFamily: fonts.regular, textAlign: 'center' },
  cueArea: { alignSelf: 'stretch', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderStrong },
  cue: { color: colors.textFaint, fontFamily: fonts.regular, textAlign: 'center' },
  stampFrame: { ...StyleSheet.absoluteFill, borderRadius: RADIUS, borderWidth: 3 },
  stamp: {
    position: 'absolute', top: 22, fontFamily: fonts.semibold, fontSize: 20, letterSpacing: 0.5,
    borderWidth: 2, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 4, overflow: 'hidden',
  },
  stampLeft: { left: 22, transform: [{ rotate: '-10deg' }] },
  stampRight: { right: 22, transform: [{ rotate: '10deg' }] },
});
