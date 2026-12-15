import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useHoldToSpeak } from '../practice/useHoldToSpeak';
import { Icon } from './components';
import { colors, fonts, radii } from './theme';

interface AnswerBarProps {
  /** English → Arabic cards are answered in Arabic (script or transliteration); the rest in English. */
  answerInArabic: boolean;
  /** Set once the answer has been checked: the field locks and keeps what was given. */
  locked: boolean;
  onCheck: (answer: string) => void;
}

/**
 * Answer under the card without leaving practice: type and press return, or hold the mic, say it,
 * and let go. Key it by card so each card starts with an empty field.
 */
export function AnswerBar({ answerInArabic, locked, onCheck }: AnswerBarProps) {
  const [answer, setAnswer] = useState('');
  const speech = useHoldToSpeak(answerInArabic ? 'ar-SA' : 'en-US', (said) => {
    setAnswer(said);
    onCheck(said);
  });
  const shown = speech.listening ? speech.heard : answer;

  return (
    <View>
      <View style={s.row}>
        <TextInput
          accessibilityLabel={answerInArabic ? 'Your answer in Hijazi' : 'Your answer in English'}
          style={[s.input, !locked && shown ? { borderColor: colors.accent } : null]}
          value={shown}
          onChangeText={setAnswer}
          onSubmitEditing={() => { if (answer.trim()) onCheck(answer); }}
          editable={!locked && !speech.listening}
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={speech.listening ? 'Listening…' : answerInArabic ? 'Type it, or hold the mic' : 'Type the meaning, or hold the mic'}
          placeholderTextColor={colors.textFaint}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={answerInArabic ? 'Hold to say it in Hijazi' : 'Hold to say the meaning'}
          accessibilityState={{ disabled: locked, busy: speech.listening }}
          disabled={locked}
          onPressIn={speech.pressIn}
          onPressOut={speech.pressOut}
          style={[s.mic, speech.listening && s.micOn, locked && { opacity: 0.4 }]}
        >
          <Icon name={speech.listening ? 'waveform' : 'mic'} size={22} color={speech.listening ? colors.accent : colors.text} />
        </Pressable>
      </View>
      {speech.error ? <Text style={s.error}>{speech.error}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  input: {
    flex: 1, height: 56, borderRadius: radii.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    color: colors.text, fontFamily: fonts.regular, fontSize: 17, paddingHorizontal: 16,
  },
  mic: { width: 64, height: 56, borderRadius: radii.field, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  micOn: { borderColor: colors.accent, backgroundColor: colors.successBg, transform: [{ scale: 1.06 }] },
  error: { marginTop: 8, color: colors.textMuted, fontFamily: fonts.regular, fontSize: 13 },
});
