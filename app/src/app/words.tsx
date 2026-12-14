import { arabicKey, normalize, type Card } from '@kilma/core';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useKilma } from '../KilmaProvider';
import { Arabic, BackLink, Icon, OutlineButton, Screen, TopBar } from '../ui/components';
import { colors, fonts, radii } from '../ui/theme';

const isToday = (iso: string, now: Date): boolean => new Date(iso).toDateString() === now.toDateString();

/** Matches English and transliteration loosely, Arabic without diacritics. */
function matches(card: Card, query: string): boolean {
  const q = normalize(query);
  const qAr = arabicKey(query);
  return normalize(card.english).includes(q) || normalize(card.translit).includes(q)
    || (qAr !== '' && arabicKey(card.arabic).includes(qAr));
}

export default function Words() {
  const { store, dataVersion } = useKilma();
  const [cards, setCards] = useState<Card[]>([]);
  const [deckNames, setDeckNames] = useState<Map<string, string>>(new Map());
  const [query, setQuery] = useState('');

  useEffect(() => {
    store.cards().then(setCards);
    store.decks().then((decks) => setDeckNames(new Map(decks.map((d) => [d.id, d.name]))));
  }, [store, dataVersion]);

  const sections = useMemo(() => {
    const now = new Date();
    const shown = query.trim() ? cards.filter((c) => matches(c, query)) : cards;
    return [
      { title: 'Added today', data: shown.filter((c) => isToday(c.createdAt, now)) },
      { title: 'Earlier', data: shown.filter((c) => !isToday(c.createdAt, now)) },
    ].filter((sec) => sec.data.length > 0);
  }, [cards, query]);

  return (
    <Screen>
      <TopBar left={<BackLink label="Home" onPress={() => router.back()} />} />
      <Text style={s.h1}>Your words</Text>
      <View style={s.search}>
        <Icon name="magnifyingglass" size={16} color={colors.textFaint} />
        <TextInput
          style={s.searchInput} value={query} onChangeText={setQuery} placeholder="Search Arabic or English"
          placeholderTextColor={colors.textFaint} autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing"
          returnKeyType="search" accessibilityLabel="Search words"
        />
      </View>
      <SectionList
        style={{ flex: 1, marginTop: 8 }}
        sections={sections}
        keyExtractor={(c) => c.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderSectionHeader={({ section }) => <Text style={s.section}>{section.title}</Text>}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Opens the word to edit or delete it"
            onPress={() => router.push({ pathname: '/word/[id]', params: { id: item.id } })}
            style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.english} numberOfLines={2}>{item.english}</Text>
              <Text style={s.deck} numberOfLines={1}>{deckNames.get(item.deckId) ?? ''}</Text>
            </View>
            <Arabic size={22}>{item.arabic}</Arabic>
          </Pressable>
        )}
        ListEmptyComponent={
          <Text style={s.empty}>
            {query.trim() ? 'No words match that.' : 'No words yet. Ask ChatGPT to add some, or add one here.'}
          </Text>
        }
      />
      <OutlineButton label="Add a word" onPress={() => router.push('/add-word')} style={{ height: 56, borderRadius: 18, marginTop: 12 }} />
    </Screen>
  );
}

const s = StyleSheet.create({
  h1: { marginTop: 12, color: colors.text, fontFamily: fonts.semibold, fontSize: 32 },
  search: {
    marginTop: 16, height: 44, borderRadius: radii.field, backgroundColor: colors.surface, borderWidth: 1,
    borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12,
  },
  searchInput: { flex: 1, height: 44, color: colors.text, fontFamily: fonts.regular, fontSize: 16 },
  section: { marginTop: 12, marginBottom: 6, color: colors.textFaint, fontFamily: fonts.regular, fontSize: 13 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  english: { color: colors.text, fontFamily: fonts.regular, fontSize: 15 },
  deck: { color: colors.textFaint, fontFamily: fonts.regular, fontSize: 12 },
  empty: { marginTop: 12, color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
});
