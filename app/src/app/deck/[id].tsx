import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { DuplicateDeckError, type DeckSummary } from '../../data/localStore';
import { useKilma, usePractice } from '../../KilmaProvider';
import { PrimaryButton } from '../../ui/components';
import { describeToday, plural } from '../../ui/format';
import { colors, fonts, radii } from '../../ui/theme';

/** Rename a deck or delete it with its words. */
export default function DeckPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { store, dataChanged, requestSync } = useKilma();
  const { mode } = usePractice();
  const [summary, setSummary] = useState<DeckSummary | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    store.todaySummary(mode).then(({ decks }) => {
      const found = decks.find((d) => d.deck.id === id);
      if (!found) { router.back(); return; }
      setSummary(found);
      setName(found.deck.name);
    });
  }, [store, id, mode]);

  const changed = () => { dataChanged(); requestSync(); router.back(); };

  const rename = async () => {
    try {
      await store.renameDeck(id, name);
      changed();
    } catch (e) {
      setError(e instanceof DuplicateDeckError ? e.message : 'Couldn’t rename the deck.');
    }
  };

  const confirmDelete = () => {
    if (!summary) return;
    const words = plural(summary.words, 'word');
    Alert.alert(`Delete ${summary.deck.name}?`, `The deck and its ${words} are removed everywhere, ChatGPT included.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await store.deleteDeck(id); changed(); } },
    ]);
  };

  if (!summary) return null;
  const unchanged = name.trim() === summary.deck.name || name.trim() === '';

  return (
    <ScrollView contentContainerStyle={s.sheet} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>Deck</Text>
      <Text style={s.sub}>{[plural(summary.words, 'word'), describeToday(summary)].filter(Boolean).join(' · ')}</Text>
      <TextInput
        style={s.input} value={name} onChangeText={(t) => { setName(t); setError(null); }}
        accessibilityLabel="Deck name" placeholder="Deck name" placeholderTextColor={colors.textFaint}
        returnKeyType="done" onSubmitEditing={() => { if (!unchanged) rename(); }}
      />
      {error ? <Text style={s.error}>{error}</Text> : null}
      <PrimaryButton label="Rename" onPress={rename} disabled={unchanged} />
      <Pressable accessibilityRole="button" onPress={confirmDelete} style={s.delete} hitSlop={8}>
        <Text style={s.deleteText}>
          {summary.words > 0 ? `Delete deck and its ${plural(summary.words, 'word')}` : 'Delete deck'}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  sheet: { padding: 20, paddingTop: 28, gap: 12 },
  title: { color: colors.text, fontFamily: fonts.semibold, fontSize: 22 },
  sub: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15, marginBottom: 4 },
  input: {
    height: 56, borderRadius: radii.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg,
    color: colors.text, fontFamily: fonts.regular, fontSize: 17, paddingHorizontal: 16,
  },
  error: { color: colors.errorText, fontFamily: fonts.regular, fontSize: 14 },
  delete: { alignSelf: 'center', marginTop: 12, paddingVertical: 8 },
  deleteText: { color: colors.errorText, fontFamily: fonts.medium, fontSize: 16 },
});
