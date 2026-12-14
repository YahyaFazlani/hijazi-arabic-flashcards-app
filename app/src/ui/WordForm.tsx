import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { WordFields } from '../data/localStore';
import { PrimaryButton } from './components';
import { colors, fonts, radii } from './theme';

export const DEFAULT_DECK = 'My words';

interface WordFormProps {
  title: string;
  initial?: Partial<WordFields>;
  deckNames: string[];
  submitLabel: string;
  error?: string | null;
  onSubmit: (word: WordFields) => void;
  /** Extra content under the Save button, e.g. progress and Delete on the edit sheet. */
  children?: ReactNode;
}

const splitAnswers = (text: string): string[] => text.split(',').map((a) => a.trim()).filter(Boolean);

/** The fields of one word, shared by Add a word and the word page. */
export function WordForm({ title, initial, deckNames, submitLabel, error, onSubmit, children }: WordFormProps) {
  const [arabic, setArabic] = useState(initial?.arabic ?? '');
  const [english, setEnglish] = useState(initial?.english ?? '');
  const [translit, setTranslit] = useState(initial?.translit ?? '');
  const [exampleAr, setExampleAr] = useState(initial?.exampleAr ?? '');
  const [exampleEn, setExampleEn] = useState(initial?.exampleEn ?? '');
  // The main meaning is always accepted, so only the extras are edited here.
  const [answers, setAnswers] = useState(
    (initial?.acceptedAnswers ?? []).filter((a) => a !== initial?.english).join(', '),
  );
  const [deckName, setDeckName] = useState(initial?.deckName ?? deckNames[0] ?? DEFAULT_DECK);
  const [showMore, setShowMore] = useState(Boolean(initial?.exampleAr || initial?.exampleEn || answers));

  const canSave = arabic.trim() !== '' && english.trim() !== '' && deckName.trim() !== '';
  const submit = () => onSubmit({
    deckName, arabic, english, translit, exampleAr, exampleEn, acceptedAnswers: splitAnswers(answers),
  });

  return (
    <View style={s.form}>
      <Text style={s.title}>{title}</Text>
      <TextInput
        style={[s.input, s.arabic]} placeholder="الكلمة" placeholderTextColor={colors.textFaint}
        value={arabic} onChangeText={setArabic} textAlign="right" autoFocus={!initial} accessibilityLabel="Arabic"
      />
      <TextInput
        style={s.input} placeholder="Meaning in English" placeholderTextColor={colors.textFaint}
        value={english} onChangeText={setEnglish} accessibilityLabel="English meaning"
      />
      <TextInput
        style={s.input} placeholder="Transliteration (optional)" placeholderTextColor={colors.textFaint}
        value={translit} onChangeText={setTranslit} autoCapitalize="none" accessibilityLabel="Transliteration"
      />

      {showMore ? (
        <>
          <TextInput
            style={[s.input, s.arabicSmall]} placeholder="جملة مثال (optional)" placeholderTextColor={colors.textFaint}
            value={exampleAr} onChangeText={setExampleAr} textAlign="right" accessibilityLabel="Example sentence in Arabic"
          />
          <TextInput
            style={s.input} placeholder="Example in English (optional)" placeholderTextColor={colors.textFaint}
            value={exampleEn} onChangeText={setExampleEn} accessibilityLabel="Example sentence in English"
          />
          <TextInput
            style={s.input} placeholder="Other right answers, comma-separated" placeholderTextColor={colors.textFaint}
            value={answers} onChangeText={setAnswers} autoCapitalize="none" accessibilityLabel="Other accepted answers"
          />
        </>
      ) : (
        <Pressable accessibilityRole="button" onPress={() => setShowMore(true)} hitSlop={8}>
          <Text style={s.more}>+ Example and other answers</Text>
        </Pressable>
      )}

      <Text style={s.label}>Deck</Text>
      <DeckPicker deckNames={deckNames} value={deckName} onChange={setDeckName} />

      {error ? <Text style={s.error}>{error}</Text> : null}
      <PrimaryButton label={submitLabel} onPress={submit} disabled={!canSave} style={{ marginTop: 8 }} />
      {children}
    </View>
  );
}

/** Existing decks as chips, plus "+ New deck" which turns into a name field. */
function DeckPicker({ deckNames, value, onChange }: { deckNames: string[]; value: string; onChange: (name: string) => void }) {
  const options = deckNames.length > 0 ? deckNames : [DEFAULT_DECK];
  const isNew = !options.some((n) => n.toLowerCase() === value.trim().toLowerCase());
  const [typing, setTyping] = useState(false);

  return (
    <View style={s.chips}>
      {options.map((name) => {
        const on = !typing && name.toLowerCase() === value.trim().toLowerCase();
        return (
          <Pressable
            key={name}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => { setTyping(false); onChange(name); }}
            style={[s.chip, on && s.chipOn]}
          >
            <Text style={[s.chipText, on && { color: colors.onAccent }]}>{name}</Text>
          </Pressable>
        );
      })}
      {typing || (isNew && value.trim() !== '') ? (
        <TextInput
          style={[s.chip, s.chipOn, s.chipInput]} value={isNew ? value : ''} onChangeText={onChange} autoFocus={typing}
          placeholder="New deck name" placeholderTextColor={colors.onAccentMuted} accessibilityLabel="New deck name"
        />
      ) : (
        <Pressable accessibilityRole="button" onPress={() => { setTyping(true); onChange(''); }} style={s.chip}>
          <Text style={s.chipText}>+ New deck</Text>
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  form: { gap: 12 },
  title: { color: colors.text, fontFamily: fonts.semibold, fontSize: 22, marginBottom: 4 },
  input: {
    height: 56, borderRadius: radii.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg,
    color: colors.text, fontFamily: fonts.regular, fontSize: 17, paddingHorizontal: 16,
  },
  arabic: { fontFamily: fonts.arabic, fontSize: 22, height: 64 },
  arabicSmall: { fontFamily: fonts.arabicMedium, fontSize: 18 },
  more: { color: colors.accent, fontFamily: fonts.medium, fontSize: 15, paddingVertical: 4 },
  label: { color: colors.textFaint, fontFamily: fonts.medium, fontSize: 13, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
  chipInput: { minWidth: 150, color: colors.onAccent, fontFamily: fonts.medium, fontSize: 14, paddingVertical: 0 },
  error: { color: colors.errorText, fontFamily: fonts.regular, fontSize: 14 },
});
