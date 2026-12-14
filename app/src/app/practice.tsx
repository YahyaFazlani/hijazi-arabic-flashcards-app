import { itemKey, type Grade, type PracticeMode } from '@kilma/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useKilma, usePractice } from '../KilmaProvider';
import { BackLink, Icon, OutlineButton, PrimaryButton, Screen, TopBar } from '../ui/components';
import { Flashcard, SWIPE_DISTANCE } from '../ui/Flashcard';
import { colors, fonts, radii } from '../ui/theme';

export default function Practice() {
  const { deckId, deckName } = useLocalSearchParams<{ deckId?: string; deckName?: string }>();
  const { dataVersion } = useKilma();
  const { item, mode, ready, session, gotIt, forgot, dueLeft, canUndo } = usePractice();
  const card = item?.card ?? null;
  const cardKey = item ? itemKey(item.card.id, item.direction) : null;
  // Flip state belongs to one card, so a new card always starts face down.
  const [flippedKey, setFlippedKey] = useState<string | null>(null);
  const flipped = cardKey !== null && flippedKey === cardKey;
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

  const undo = () => {
    setFlippedKey(null);
    x.set(0);
    session.undo();
  };

  const pan = usePanGesture({
    enabled: flipped,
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

      <DirectionPicker mode={mode} onChange={(m) => { setFlippedKey(null); x.set(0); session.setMode(m); }} />

      {ready && card ? (
        <View style={s.tally} accessibilityLabel={`${forgot} forgot, ${gotIt} got it, ${dueLeft} due`}>
          <Text style={[s.tallyNum, { color: colors.errorText }]}>{forgot} <Text style={s.tallyLabel}>Forgot</Text></Text>
          <Text style={s.tallyDue}>{dueLeft === 0 ? 'All caught up' : `${dueLeft} due`}</Text>
          <Text style={[s.tallyNum, { color: colors.accent }]}><Text style={s.tallyLabel}>Got it</Text> {gotIt}</Text>
        </View>
      ) : null}

      {ready && !card ? (
        <View style={s.empty}>
          <Text style={s.emptyTitle}>No words yet</Text>
          <Text style={s.emptyBody}>Ask ChatGPT to add some Hijazi words to Kilma, or add one from Your words.</Text>
        </View>
      ) : card ? (
        <GestureDetector gesture={pan}>
          <Animated.View style={[{ flex: 1, marginTop: 12 }, dragStyle]}>
            <Flashcard
              key={cardKey}
              card={card}
              direction={item?.direction}
              flipped={flipped}
              onFlip={() => setFlippedKey(flipped ? null : cardKey)}
              dragX={x}
            />
          </Animated.View>
        </GestureDetector>
      ) : <View style={{ flex: 1 }} />}

      <View style={s.actions}>
        {card && flipped ? (
          <>
            <OutlineButton label="Forgot" onPress={() => grade('forgot')} style={{ flex: 1 }} />
            <PrimaryButton label="Got it" onPress={() => grade('got_it')} style={{ flex: 1 }} />
          </>
        ) : card ? (
          <>
            <OutlineButton
              accessibilityLabel={item?.direction === 'en_ar' ? 'Type the Hijazi word' : 'Type the meaning'}
              onPress={() => router.push({ pathname: '/typed', params: { mode: 'type' } })}
              style={[s.ghost, { flex: 1 }]}
            >
              <Icon name="keyboard" size={20} />
              <Text style={s.ghostText}>Type it</Text>
            </OutlineButton>
            {/* Speech is recognised in English only, so it's offered when the answer is English. */}
            {item?.direction === 'ar_en' ? (
              <OutlineButton
                accessibilityLabel="Say the meaning"
                onPress={() => router.push({ pathname: '/typed', params: { mode: 'say' } })}
                style={[s.ghost, { width: 64 }]}
              >
                <Icon name="mic" size={20} />
              </OutlineButton>
            ) : null}
          </>
        ) : null}
      </View>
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
  tally: { marginTop: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tallyNum: { fontFamily: fonts.semibold, fontSize: 15 },
  tallyLabel: { fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted },
  tallyDue: { color: colors.textFaint, fontFamily: fonts.regular, fontSize: 13 },
  empty: {
    flex: 1, marginTop: 20, gap: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    borderRadius: radii.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24,
  },
  emptyTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 20 },
  emptyBody: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  actions: { height: 64, marginTop: 20, flexDirection: 'row', gap: 12 },
  ghost: { borderColor: colors.border },
  ghostText: { color: colors.text, fontFamily: fonts.regular, fontSize: 15 },
});
