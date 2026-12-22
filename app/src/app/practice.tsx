import { checkAnswer, checkArabicAnswer, itemKey, type Grade, type PracticeMode } from '@kilma/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { pictureUri } from '../data/pictureFiles';
import { useKilma, usePractice } from '../KilmaProvider';
import { AnswerBar } from '../ui/AnswerBar';
import { BackLink, Icon, OutlineButton, PrimaryButton, Screen, TopBar } from '../ui/components';
import { Flashcard, SWIPE_DISTANCE } from '../ui/Flashcard';
import { plural } from '../ui/format';
import { colors, fonts, radii } from '../ui/theme';

export default function Practice() {
  const { deckId, deckName } = useLocalSearchParams<{ deckId?: string; deckName?: string }>();
  const { dataVersion } = useKilma();
  const { item, turn, mode, ready, caughtUp, session, finished, left, missed, more, canUndo } = usePractice();
  const card = item?.card ?? null;
  // One showing of a card: a word that comes back for a second try is a new key, dealt face down.
  const cardKey = item ? `${itemKey(item.card.id, item.direction)}#${turn}` : null;
  // Flip state belongs to one card, so a new card always starts face down.
  const [flippedKey, setFlippedKey] = useState<string | null>(null);
  const flipped = cardKey !== null && flippedKey === cardKey;
  // A typed or spoken answer, checked offline. Like flipping, it belongs to one card.
  const [checked, setChecked] = useState<{ key: string; correct: boolean } | null>(null);
  const result = checked !== null && checked.key === cardKey ? checked : null;
  const answerInArabic = item?.direction === 'en_ar';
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

  const check = (answer: string) => {
    if (!card || !cardKey || result || !answer.trim()) return;
    const correct = answerInArabic
      ? checkArabicAnswer(answer, card.arabic, card.translit)
      : checkAnswer(answer, card.acceptedAnswers.length ? card.acceptedAnswers : [card.english]);
    Keyboard.dismiss();
    setChecked({ key: cardKey, correct });
    setFlippedKey(cardKey);
  };

  const undo = () => {
    setFlippedKey(null);
    setChecked(null);
    x.set(0);
    session.undo();
  };

  const pan = usePanGesture({
    // After a typed answer the result decides the grade, so swiping is off.
    enabled: flipped && !result,
    activeOffsetX: [-12, 12],
    onUpdate: (e) => { x.set(e.translationX); },
    onDeactivate: (e) => {
      if (Math.abs(e.translationX) > SWIPE_DISTANCE) {
        const right = e.translationX > 0;
        x.set(withTiming(right ? 600 : -600, { duration: 180 }, () => scheduleOnRN(grade, right ? 'got_it' : 'forgot')));
      } else {
        x.set(withSpring(0));
      }
    },
  });

  const dragStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { rotate: `${interpolate(x.get(), [-300, 300], [-10, 10])}deg` }],
  }));

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <TopBar
          left={<BackLink label="Home" onPress={() => router.back()} />}
          title={deckName ?? 'All words'}
          right={canUndo ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Undo last card" hitSlop={12} onPress={undo} style={s.undo}>
              <Icon name="arrow.uturn.backward" size={16} color={colors.textMuted} />
              <Text style={s.undoText}>Undo</Text>
            </Pressable>
          ) : null}
        />

        <DirectionPicker mode={mode} onChange={(m) => { setFlippedKey(null); setChecked(null); x.set(0); session.setMode(m); }} />

        {card ? (
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={`${finished} done, ${left} left`}
            style={s.progress}
          >
            <View style={s.track}>
              <View style={[s.fill, { width: `${(finished / (finished + left)) * 100}%` }]} />
            </View>
            <Text style={s.leftText}>{left} left</Text>
          </View>
        ) : null}

        {ready && caughtUp ? (
          <View style={s.empty}>
            <Text style={s.emptyTitle}>Done for today</Text>
            {finished > 0 ? (
              <Text style={s.emptyBody}>
                {plural(finished, 'word')} practised{missed > 0 ? `, ${missed} needed another try` : ', all first time'}.
              </Text>
            ) : null}
            <Text style={s.emptyBody}>
              {more === null
                ? 'You’ve practised every word today. Come back tomorrow.'
                : more.kind === 'new'
                  ? 'Come back tomorrow, or learn a few more new words now.'
                  : 'Come back tomorrow, or get ahead on words that aren’t due yet.'}
            </Text>
          </View>
        ) : ready && !card ? (
          <View style={s.empty}>
            <Text style={s.emptyTitle}>No words yet</Text>
            <Text style={s.emptyBody}>Ask ChatGPT to add some Hijazi words to Shwaya, or add one from Your words.</Text>
          </View>
        ) : card ? (
          <GestureDetector gesture={pan}>
            <Animated.View style={[{ flex: 1, marginTop: 12 }, dragStyle]}>
              <Flashcard
                key={cardKey}
                card={card}
                direction={item?.direction}
                pictureUri={pictureUri(card.imageFile)}
                flipped={flipped}
                onFlip={result ? undefined : () => setFlippedKey(flipped ? null : cardKey)}
                dragX={x}
              />
            </Animated.View>
          </GestureDetector>
        ) : <View style={{ flex: 1 }} />}

        {/* Stays up after checking, so what you typed sits next to the answer on the card. */}
        {card && (!flipped || result) ? (
          <View style={s.answer}>
            <AnswerBar key={cardKey} answerInArabic={answerInArabic} locked={result !== null} onCheck={check} />
          </View>
        ) : null}

        {card && result ? (
          <View style={[s.result, !result.correct && { backgroundColor: colors.errorBg }]}>
            <Icon name={result.correct ? 'checkmark' : 'xmark'} size={20} color={result.correct ? colors.accent : colors.errorText} />
            <Text style={[s.resultTitle, !result.correct && { color: colors.errorText }]}>
              {result.correct ? 'Got it' : 'Not quite. The answer is on the card.'}
            </Text>
          </View>
        ) : null}

        {card && flipped ? (
          <View style={s.actions}>
            {result ? (
              <>
                {/* The offline check can't know every synonym, so the person has the last word. */}
                {result.correct ? null : <OutlineButton label="I was right" onPress={() => grade('got_it')} style={{ flex: 1 }} />}
                <PrimaryButton label="Next card" onPress={() => grade(result.correct ? 'got_it' : 'forgot')} style={{ flex: 1 }} />
              </>
            ) : (
              <>
                <OutlineButton label="Forgot" onPress={() => grade('forgot')} style={{ flex: 1 }} />
                <PrimaryButton label="Got it" onPress={() => grade('got_it')} style={{ flex: 1 }} />
              </>
            )}
          </View>
        ) : ready && caughtUp && more ? (
          <View style={s.actions}>
            <PrimaryButton
              label={more.kind === 'new' ? `Learn ${more.count} more` : `Practise ${more.count} ahead`}
              onPress={() => session.keepGoing()}
              style={{ flex: 1 }}
            />
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </Screen>
  );
}

const MODES: { mode: PracticeMode; label: string; a11y: string }[] = [
  { mode: 'ar_en', label: 'AR → EN', a11y: 'Arabic to English' },
  { mode: 'en_ar', label: 'EN → AR', a11y: 'English to Arabic' },
  { mode: 'mixed', label: 'Mixed', a11y: 'Both directions mixed' },
];

/** Which way practice asks. Each direction keeps its own schedule, so switching never resets progress. */
function DirectionPicker({ mode, onChange }: { mode: PracticeMode; onChange: (mode: PracticeMode) => void }) {
  return (
    <View style={s.picker} accessibilityRole="tablist">
      {MODES.map((m) => {
        const selected = m.mode === mode;
        return (
          <Pressable
            key={m.mode}
            accessibilityRole="tab"
            accessibilityLabel={m.a11y}
            accessibilityState={{ selected }}
            onPress={() => onChange(m.mode)}
            style={[s.segment, selected && s.segmentOn]}
          >
            <Text style={[s.segmentText, selected && s.segmentTextOn]}>{m.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  picker: {
    marginTop: 4, flexDirection: 'row', padding: 3, gap: 3, borderRadius: 12,
    backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  segment: { flex: 1, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { backgroundColor: colors.borderStrong },
  segmentText: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 14 },
  segmentTextOn: { color: colors.text, fontFamily: fonts.semibold },
  undo: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  undoText: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15 },
  progress: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3, backgroundColor: colors.accent },
  leftText: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 13 },
  empty: {
    flex: 1, marginTop: 20, gap: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    borderRadius: radii.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 20 },
  emptyBody: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  answer: { marginTop: 20 },
  actions: { height: 64, marginTop: 20, flexDirection: 'row', gap: 12 },
  result: {
    marginTop: 16, borderRadius: 16, backgroundColor: colors.successBg, paddingVertical: 14, paddingHorizontal: 18,
    flexDirection: 'row', gap: 12, alignItems: 'center',
  },
  resultTitle: { color: colors.successText, fontFamily: fonts.semibold, fontSize: 17 },
});
