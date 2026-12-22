import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { DuplicateWordError, type WordFields } from '../data/localStore';
import { keepPicture } from '../data/pictureFiles';
import { useKilma } from '../KilmaProvider';
import { WordForm } from '../ui/WordForm';

export default function AddWord() {
  const { store, dataChanged, requestSync } = useKilma();
  const [deckNames, setDeckNames] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { store.decks().then((list) => setDeckNames(list.map((d) => d.name))); }, [store]);

  const save = async (word: WordFields, newPicture: string | null) => {
    try {
      await store.addWord(newPicture ? { ...word, imageFile: await keepPicture(newPicture) } : word);
      dataChanged();
      requestSync();
      router.back();
    } catch (e) {
      setError(e instanceof DuplicateWordError ? e.message : 'Couldn’t save that word.');
    }
  };

  return (
    <ScrollView contentContainerStyle={s.sheet} keyboardShouldPersistTaps="handled">
      {deckNames ? <WordForm title="Add a word" deckNames={deckNames} submitLabel="Save" error={error} onSubmit={save} /> : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  sheet: { padding: 20, paddingTop: 28 },
});
