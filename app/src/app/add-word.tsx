import type { Deck } from '@kilma/core';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { DuplicateWordError } from '../data/localStore';
import { useKilma } from '../KilmaProvider';
import { PrimaryButton } from '../ui/components';
import { colors, fonts, radii } from '../ui/theme';

const DEFAULT_DECK = 'My words';

export default function AddWord() {
  const { store, dataChanged, requestSync } = useKilma();
  const [decks, setDecks] = useState<Deck[]>([]);
  const [deckName, setDeckName] = useState(DEFAULT_DECK);
  const [arabic, setArabic] = useState('');
  const [english, setEnglish] = useState('');
  const [translit, setTranslit] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    store.decks().then((list) => {
      setDecks(list);
      if (list[0]) setDeckName(list[0].name);
    });
  }, [store]);

  const save = async () => {
    try {
      await store.addWord({ deckName, arabic, english, translit });
      dataChanged();
      requestSync();
      router.back();
    } catch (e) {
      setError(e instanceof DuplicateWordError ? e.message : 'Couldn’t save that word.');
    }
  };

  const deckOptions = decks.length > 0 ? decks.map((d) => d.name) : [DEFAULT_DECK];

  return (
    <ScrollView contentContainerStyle={s.sheet} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>Add a word</Text>
      <TextInput
        style={[s.input, s.arabic]} placeholder="الكلمة" placeholderTextColor={colors.textFaint}
        value={arabic} onChangeText={setArabic} textAlign="right" autoFocus accessibilityLabel="Arabic"
      />
      <TextInput
        style={s.input} placeholder="Meaning in English" placeholderTextColor={colors.textFaint}
        value={english} onChangeText={setEnglish} accessibilityLabel="English meaning"
      />
      <TextInput
        style={s.input} placeholder="Transliteration (optional)" placeholderTextColor={colors.textFaint}
        value={translit} onChangeText={setTranslit} autoCapitalize="none" accessibilityLabel="Transliteration"
      />
      <View style={s.chips}>
        {deckOptions.map((name) => (
          <Pressable
            key={name}
            accessibilityRole="radio"
            accessibilityState={{ selected: name === deckName }}
            onPress={() => setDeckName(name)}
            style={[s.chip, name === deckName && s.chipOn]}
          >
            <Text style={[s.chipText, name === deckName && { color: colors.onAccent }]}>{name}</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}
      <PrimaryButton label="Save" onPress={save} disabled={!arabic.trim() || !english.trim()} style={{ marginTop: 8 }} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  sheet: { padding: 20, paddingTop: 28, gap: 12 },
  title: { color: colors.text, fontFamily: fonts.semibold, fontSize: 22, marginBottom: 4 },
  input: {
    height: 56, borderRadius: radii.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg,
    color: colors.text, fontFamily: fonts.regular, fontSize: 17, paddingHorizontal: 16,
  },
  arabic: { fontFamily: fonts.arabic, fontSize: 22, height: 64 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
  error: { color: colors.errorText, fontFamily: fonts.regular, fontSize: 14 },
});
