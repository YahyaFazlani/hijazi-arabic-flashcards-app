import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { TodaySummary } from '../data/localStore';
import { useKilma, usePractice } from '../KilmaProvider';
import { Arabic, Icon, Screen, styles as ui } from '../ui/components';
import { describeToday, plural } from '../ui/format';
import { colors, fonts, radii } from '../ui/theme';

export default function Home() {
  const { store, dataVersion } = useKilma();
  // Due counts follow the direction chosen on the practice screen.
  const { mode } = usePractice();
  const [today, setToday] = useState<TodaySummary | null>(null);

  // Recounts on every return to Home: practice changes the counts without waiting for a sync.
  useFocusEffect(useCallback(() => {
    store.todaySummary(mode).then(setToday);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataVersion says the store's contents changed
  }, [store, dataVersion, mode]));
  const decks = today?.decks ?? [];
  const left = today ? describeToday(today.total) : '';

  return (
    <Screen>
      <View style={s.header}>
        <View style={s.brand}>
          <View style={s.logo} accessible={false}>
            <Arabic size={22} color={colors.onAccent} style={{ lineHeight: 34 }}>ك</Arabic>
          </View>
          <Text style={s.brandName}>Kilma</Text>
        </View>
        <View style={s.headerActions}>
          <Link href="/words" asChild>
            <Pressable accessibilityLabel="Your words" hitSlop={8} style={s.menu}>
              <Icon name="line.3.horizontal" size={20} />
            </Pressable>
          </Link>
          <Link href="/settings" asChild>
            <Pressable accessibilityLabel="Settings" hitSlop={8} style={s.menu}>
              <Icon name="gearshape" size={20} />
            </Pressable>
          </Link>
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Practice all"
        onPress={() => router.push('/practice')}
        style={({ pressed }) => [s.yalla, pressed && { opacity: 0.9 }]}
      >
        <Arabic size={44} color={colors.onAccent} style={{ textAlign: 'right' }}>يلا</Arabic>
        <View style={s.yallaFoot}>
          <View style={{ gap: 4 }}>
            <Text style={s.yallaTitle}>Practice all</Text>
            <Text style={s.yallaSub}>
              {decks.length === 0 ? 'Today’s words from every deck' : left || 'Done for today. Keep going anyway'}
            </Text>
          </View>
          <Icon name="arrow.right" size={26} color={colors.onAccent} />
        </View>
      </Pressable>

      <Text style={[ui.label, { marginTop: 36 }]}>Decks</Text>
      <ScrollView style={{ marginTop: 6 }} contentContainerStyle={{ paddingBottom: 16 }}>
        {decks.length === 0 ? (
          <Text style={s.empty}>No decks yet. Ask ChatGPT to add words to Kilma, or add one from Your words.</Text>
        ) : (
          decks.map(({ deck, words, ...counts }) => {
            const toDo = describeToday(counts);
            return (
            <View key={deck.id} style={s.deckRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Practise ${deck.name}, ${plural(words, 'word')}, ${toDo || 'done for today'}`}
                onPress={() => router.push({ pathname: '/practice', params: { deckId: deck.id, deckName: deck.name } })}
                style={({ pressed }) => [s.deckMain, pressed && { opacity: 0.7 }]}
              >
                <Text style={s.deckName} numberOfLines={1}>{deck.name}</Text>
                <Text style={s.deckMeta}>
                  {plural(words, 'word')}
                  {toDo ? <Text style={{ color: colors.accent }}> · {toDo}</Text> : null}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Edit ${deck.name}`}
                hitSlop={8}
                onPress={() => router.push({ pathname: '/deck/[id]', params: { id: deck.id } })}
                style={s.deckMore}
              >
                <Icon name="ellipsis" size={18} color={colors.textMuted} />
              </Pressable>
            </View>
            );
          })
        )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 34, height: 34, borderRadius: radii.tile, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  brandName: { color: colors.text, fontFamily: fonts.semibold, fontSize: 20, letterSpacing: -0.2 },
  headerActions: { flexDirection: 'row' },
  menu: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  yalla: { marginTop: 24, height: 220, borderRadius: radii.card, backgroundColor: colors.accent, padding: 24, justifyContent: 'space-between' },
  yallaFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  yallaTitle: { color: colors.onAccent, fontFamily: fonts.semibold, fontSize: 24 },
  yallaSub: { color: colors.onAccentMuted, fontFamily: fonts.regular, fontSize: 14 },
  deckRow: { height: 68, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
  deckMain: { flex: 1, height: '100%', justifyContent: 'center', gap: 3 },
  deckName: { color: colors.text, fontFamily: fonts.regular, fontSize: 17 },
  deckMeta: { color: colors.textFaint, fontFamily: fonts.regular, fontSize: 13 },
  deckMore: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  empty: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, marginTop: 12 },
});
