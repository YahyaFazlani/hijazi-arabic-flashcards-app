import type { Grade } from '@kilma/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useKilma, usePractice } from '../KilmaProvider';
import { Arabic, BackLink, Icon, OutlineButton, PrimaryButton, Screen, TopBar } from '../ui/components';
import { colors, fonts, radii } from '../ui/theme';

const SWIPE_DISTANCE = 110;

export default function Practice() {
  const { deckId, deckName } = useLocalSearchParams<{ deckId?: string; deckName?: string }>();
  const { dataVersion } = useKilma();
  const { card, ready, session } = usePractice();
  // Flip state belongs to one card, so a new card always starts face down.
  const [flippedId, setFlippedId] = useState<string | null>(null);
  const flipped = card !== null && flippedId === card.id;
  const x = useSharedValue(0);

  useEffect(() => { session.start(deckId ?? null); }, [session, deckId]);
  // Words synced in from ChatGPT join the queue without interrupting the card on screen.
  const seenVersion = useRef(dataVersion);
  useEffect(() => {
    if (dataVersion === seenVersion.current) return;
    seenVersion.current = dataVersion;
    session.refresh();
  }, [session, dataVersion]);

  const grade = (g: Grade) => {
    session.grade(g).finally(() => x.set(0));
  };

  const pan = usePanGesture({
    enabled: flipped,
    activeOffsetX: [-12, 12],
    onUpdate: (e) => { x.set(e.translationX); },
    onDeactivate: (e) => {
      if (Math.abs(e.translationX) > SWIPE_DISTANCE) {
        const right = e.translationX > 0;
        x.set(withTiming(right ? 500 : -500, { duration: 160 }, () => scheduleOnRN(grade, right ? 'got_it' : 'forgot')));
      } else {
        x.set(withSpring(0));
      }
    },
  });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { rotate: `${interpolate(x.get(), [-300, 300], [-8, 8])}deg` }],
  }));

  return (
    <Screen>
      <TopBar left={<BackLink label="Home" onPress={() => router.back()} />} title={deckName ?? 'All words'} />

      {ready && !card ? (
        <View style={[s.card, s.empty]}>
          <Text style={s.emptyTitle}>No words yet</Text>
          <Text style={s.emptyBody}>Ask ChatGPT to add some Hijazi words to Kilma. They show up here next time you have signal.</Text>
        </View>
      ) : (
        <GestureDetector gesture={pan}>
          <Animated.View style={[{ flex: 1, marginTop: 20 }, cardStyle]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={flipped ? 'Card back' : 'Flip card'}
              onPress={() => card && setFlippedId(flipped ? null : card.id)}
              style={s.card}
            >
              {card ? (
                <>
                  <Arabic size={card.arabic.length > 10 ? 48 : 64} style={{ textAlign: 'center' }}>{card.arabic}</Arabic>
                  {flipped ? (
                    <View style={s.back}>
                      {card.translit ? <Text style={s.translit}>{card.translit}</Text> : null}
                      <Text style={s.english}>{card.english}</Text>
                      {card.exampleAr ? (
                        <Arabic size={20} color={colors.textArabicSoft} style={{ marginTop: 18, textAlign: 'center' }}>{card.exampleAr}</Arabic>
                      ) : null}
                      {card.exampleEn ? <Text style={s.exampleEn}>{card.exampleEn}</Text> : null}
                    </View>
                  ) : (
                    <Text style={s.hint}>Tap to flip</Text>
                  )}
                </>
              ) : null}
            </Pressable>
          </Animated.View>
        </GestureDetector>
      )}

      <View style={s.actions}>
        {card && flipped ? (
          <>
            <OutlineButton label="Forgot" onPress={() => grade('forgot')} style={{ flex: 1 }} />
            <PrimaryButton label="Got it" onPress={() => grade('got_it')} style={{ flex: 1 }} />
          </>
        ) : card ? (
          <>
            <OutlineButton
              accessibilityLabel="Type the meaning"
              onPress={() => router.push({ pathname: '/typed', params: { mode: 'type' } })}
              style={[s.ghost, { flex: 1 }]}
            >
              <Icon name="keyboard" size={20} />
              <Text style={s.ghostText}>Type it</Text>
            </OutlineButton>
            <OutlineButton
              accessibilityLabel="Say the meaning"
              onPress={() => router.push({ pathname: '/typed', params: { mode: 'say' } })}
              style={[s.ghost, { width: 64 }]}
            >
              <Icon name="mic" size={20} />
            </OutlineButton>
          </>
        ) : null}
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  card: {
    flex: 1, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radii.card,
    alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 32, paddingHorizontal: 24,
  },
  empty: { marginTop: 20, gap: 10 },
  emptyTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 20 },
  emptyBody: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  back: { alignItems: 'center', gap: 10 },
  translit: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15 },
  english: { color: colors.text, fontFamily: fonts.semibold, fontSize: 24, textAlign: 'center' },
  exampleEn: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 13, textAlign: 'center' },
  hint: { color: colors.textFaint, fontFamily: fonts.regular, fontSize: 13 },
  actions: { height: 64, marginTop: 20, flexDirection: 'row', gap: 12 },
  ghost: { borderColor: colors.border },
  ghostText: { color: colors.text, fontFamily: fonts.regular, fontSize: 15 },
});
