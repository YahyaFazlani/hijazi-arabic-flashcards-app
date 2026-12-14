import type { Deck } from '@kilma/core';
import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useKilma } from '../KilmaProvider';
import { Arabic, Icon, Screen, styles as ui } from '../ui/components';
import { colors, fonts, radii } from '../ui/theme';

export default function Home() {
  const { store, dataVersion } = useKilma();
  const [decks, setDecks] = useState<Deck[]>([]);

  useEffect(() => { store.decks().then(setDecks); }, [store, dataVersion]);

  return (
    <Screen>
      <View style={s.header}>
        <View style={s.brand}>
          <View style={s.logo} accessible={false}>
            <Arabic size={22} color={colors.onAccent} style={{ lineHeight: 34 }}>ك</Arabic>
          </View>
          <Text style={s.brandName}>Kilma</Text>
        </View>
        <Link href="/words" asChild>
          <Pressable accessibilityLabel="Your words" hitSlop={8} style={s.menu}>
            <Icon name="line.3.horizontal" size={20} />
          </Pressable>
        </Link>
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
            <Text style={s.yallaSub}>Due cards from every deck</Text>
          </View>
          <Icon name="arrow.right" size={26} color={colors.onAccent} />
        </View>
      </Pressable>

      <Text style={[ui.label, { marginTop: 36 }]}>Decks</Text>
      <ScrollView style={{ marginTop: 6 }} contentContainerStyle={{ paddingBottom: 16 }}>
        {decks.length === 0 ? (
          <Text style={s.empty}>No decks yet. Ask ChatGPT to add words to Kilma, or add one from Your words.</Text>
        ) : (
          decks.map((deck) => (
            <Pressable
              key={deck.id}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/practice', params: { deckId: deck.id, deckName: deck.name } })}
              style={({ pressed }) => [s.deckRow, pressed && { opacity: 0.7 }]}
            >
              <Text style={s.deckName}>{deck.name}</Text>
              <Text style={s.chevron}>›</Text>
            </Pressable>
          ))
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
  menu: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  yalla: { marginTop: 24, height: 220, borderRadius: radii.card, backgroundColor: colors.accent, padding: 24, justifyContent: 'space-between' },
  yallaFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  yallaTitle: { color: colors.onAccent, fontFamily: fonts.semibold, fontSize: 24 },
  yallaSub: { color: colors.onAccentMuted, fontFamily: fonts.regular, fontSize: 14 },
  deckRow: { height: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.border },
  deckName: { color: colors.text, fontFamily: fonts.regular, fontSize: 17 },
  chevron: { color: colors.textFaint, fontSize: 17 },
  empty: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, marginTop: 12 },
});
