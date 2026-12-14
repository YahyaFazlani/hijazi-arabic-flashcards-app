import type { Card } from '@kilma/core';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { SectionList, StyleSheet, Text, View } from 'react-native';
import { useKilma } from '../KilmaProvider';
import { Arabic, BackLink, OutlineButton, Screen, TopBar } from '../ui/components';
import { colors, fonts } from '../ui/theme';

const isToday = (iso: string, now: Date): boolean => new Date(iso).toDateString() === now.toDateString();

export default function Words() {
  const { store, dataVersion } = useKilma();
  const [cards, setCards] = useState<Card[]>([]);

  useEffect(() => { store.cards().then(setCards); }, [store, dataVersion]);

  const sections = useMemo(() => {
    const now = new Date();
    const today = cards.filter((c) => isToday(c.createdAt, now));
    const earlier = cards.filter((c) => !isToday(c.createdAt, now));
    return [
      { title: 'Added today', data: today },
      { title: 'Earlier', data: earlier },
    ].filter((sec) => sec.data.length > 0);
  }, [cards]);

  return (
    <Screen>
      <TopBar left={<BackLink label="Home" onPress={() => router.back()} />} />
      <Text style={s.h1}>Your words</Text>
      <SectionList
        style={{ flex: 1, marginTop: 16 }}
        sections={sections}
        keyExtractor={(c) => c.id}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <Text style={s.section}>{section.title}</Text>}
        renderItem={({ item }) => (
          <View style={s.row}>
            <Text style={s.english} numberOfLines={2}>{item.english}</Text>
            <Arabic size={22}>{item.arabic}</Arabic>
          </View>
        )}
        ListEmptyComponent={<Text style={s.empty}>No words yet. Ask ChatGPT to add some, or add one here.</Text>}
      />
      <OutlineButton label="Add a word" onPress={() => router.push('/add-word')} style={{ height: 56, borderRadius: 18, marginTop: 12 }} />
    </Screen>
  );
}

const s = StyleSheet.create({
  h1: { marginTop: 12, color: colors.text, fontFamily: fonts.semibold, fontSize: 32 },
  section: { marginTop: 12, marginBottom: 6, color: colors.textFaint, fontFamily: fonts.regular, fontSize: 13 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  english: { flex: 1, color: colors.text, fontFamily: fonts.regular, fontSize: 15 },
  empty: { marginTop: 12, color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
});
