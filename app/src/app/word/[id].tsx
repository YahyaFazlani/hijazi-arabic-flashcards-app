import type { Card, CardState, Direction } from '@kilma/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DuplicateWordError, type WordFields } from '../../data/localStore';
import { keepPicture } from '../../data/pictureFiles';
import { useKilma } from '../../KilmaProvider';
import { describeDue } from '../../ui/format';
import { colors, fonts } from '../../ui/theme';
import { WordForm } from '../../ui/WordForm';

interface Loaded { card: Card; states: Record<Direction, CardState>; deckName: string; deckNames: string[] }

const DIRECTION_LABELS: Record<Direction, string> = { ar_en: 'Arabic → English', en_ar: 'English → Arabic' };

/** One word: edit it, see how it's going, or delete it. */
export default function WordPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { store, dataChanged, requestSync } = useKilma();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const card = await store.card(id);
      if (!card) { router.back(); return; }
      const decks = await store.decks();
      setLoaded({
        card,
        states: { ar_en: await store.state(id, 'ar_en'), en_ar: await store.state(id, 'en_ar') },
        deckName: decks.find((d) => d.id === card.deckId)?.name ?? '',
        deckNames: decks.map((d) => d.name),
      });
    })();
  }, [store, id]);

  const changed = () => { dataChanged(); requestSync(); router.back(); };

  const save = async (word: WordFields, newPicture: string | null) => {
    try {
      await store.updateWord(id, newPicture ? { ...word, imageFile: await keepPicture(newPicture) } : word);
      changed();
    } catch (e) {
      setError(e instanceof DuplicateWordError ? e.message : 'Couldn’t save your changes.');
    }
  };

  const confirmDelete = () => {
    if (!loaded) return;
    Alert.alert(`Delete ${loaded.card.arabic}?`, 'The word and its practice history are removed everywhere, ChatGPT included.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await store.deleteWord(id); changed(); } },
    ]);
  };

  if (!loaded) return null;
  const { card, states, deckName, deckNames } = loaded;

  return (
    <ScrollView contentContainerStyle={s.sheet} keyboardShouldPersistTaps="handled">
      <WordForm
        title="Edit word"
        initial={{ ...card, deckName }}
        deckNames={deckNames}
        submitLabel="Save changes"
        error={error}
        onSubmit={save}
      >
        {/* Each direction has its own schedule, so each gets its own line. */}
        <View style={s.progress}>
          {(['ar_en', 'en_ar'] as const).map((direction) => (
            <View key={direction} style={s.progressRow} accessible accessibilityLabel={`${DIRECTION_LABELS[direction]} progress`}>
              <Text style={s.direction}>{DIRECTION_LABELS[direction]}</Text>
              <View style={s.stats}>
                <Stat label="Reviews" value={String(states[direction].reps)} />
                <Stat label="Forgot" value={String(states[direction].lapses)} />
                <Stat label="Next" value={describeDue(states[direction].due, new Date())} />
              </View>
            </View>
          ))}
        </View>
        <Pressable accessibilityRole="button" onPress={confirmDelete} style={s.delete} hitSlop={8}>
          <Text style={s.deleteText}>Delete word</Text>
        </Pressable>
      </WordForm>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statValue}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  sheet: { padding: 20, paddingTop: 28, paddingBottom: 40 },
  progress: { marginTop: 12, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, gap: 16 },
  progressRow: { gap: 8 },
  direction: { color: colors.textMuted, fontFamily: fonts.medium, fontSize: 13 },
  stats: { flexDirection: 'row' },
  stat: { flex: 1, alignItems: 'center', gap: 4 },
  statValue: { color: colors.text, fontFamily: fonts.semibold, fontSize: 17 },
  statLabel: { color: colors.textFaint, fontFamily: fonts.regular, fontSize: 13 },
  delete: { alignSelf: 'center', marginTop: 20, paddingVertical: 8 },
  deleteText: { color: colors.errorText, fontFamily: fonts.medium, fontSize: 16 },
});
