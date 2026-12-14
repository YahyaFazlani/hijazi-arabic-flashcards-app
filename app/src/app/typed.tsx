import { checkAnswer, type Card } from '@kilma/core';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { usePractice } from '../KilmaProvider';
import { Arabic, BackLink, Icon, PrimaryButton, Screen, TopBar } from '../ui/components';
import { colors, fonts, radii } from '../ui/theme';

type Result = { correct: boolean } | null;

const OFFLINE_UNSUPPORTED = 'Offline speech isn’t available on this phone. Type it instead.';

/** Asks for permission and starts on-device English recognition. Resolves an error message, if any. */
async function startRecognition(): Promise<string | null> {
  const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  if (!permission.granted) return 'Allow microphone and speech access in Settings to say it.';
  ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: true, requiresOnDeviceRecognition: true, continuous: false });
  return null;
}

/** Type or say the English meaning before flipping. Graded offline: right = Got it, wrong = Forgot. */
export default function Typed() {
  const { mode } = useLocalSearchParams<{ mode?: 'type' | 'say' }>();
  const { card: current, session } = usePractice();
  // Freeze the card: grading advances the session, but this screen keeps showing what was asked.
  const [card] = useState<Card | null>(current);
  const [answer, setAnswer] = useState('');
  const [result, setResult] = useState<Result>(null);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(() =>
    mode === 'say' && !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition() ? OFFLINE_UNSUPPORTED : null);

  const check = (text: string) => {
    if (!card || result || !text.trim()) return;
    setResult({ correct: checkAnswer(text, card.acceptedAnswers.length ? card.acceptedAnswers : [card.english]) });
  };

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results[0]?.transcript ?? '';
    setAnswer(text);
    if (e.isFinal) check(text);
  });
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    if (e.error !== 'no-speech' && e.error !== 'aborted') setVoiceError('Couldn’t hear that. Try again or type it.');
  });

  const beginListening = () => { startRecognition().then((err) => { if (err) setVoiceError(err); }); };

  const onMicPress = () => {
    if (listening) { ExpoSpeechRecognitionModule.stop(); return; }
    if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) { setVoiceError(OFFLINE_UNSUPPORTED); return; }
    setVoiceError(null);
    beginListening();
  };

  useEffect(() => {
    if (mode === 'say' && ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
      startRecognition().then((err) => { if (err) setVoiceError(err); });
    }
    return () => ExpoSpeechRecognitionModule.abort();
    // Runs once on open: the mic button handles later starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const next = async () => {
    if (result) await session.grade(result.correct ? 'got_it' : 'forgot');
    router.back();
  };

  if (!card) {
    return <Screen><TopBar left={<BackLink label="Cards" onPress={() => router.back()} />} /></Screen>;
  }

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <TopBar left={<BackLink label="Cards" onPress={() => router.back()} />} />

        <View style={s.card}>
          <Arabic size={card.arabic.length > 10 ? 44 : 56} style={{ textAlign: 'center' }}>{card.arabic}</Arabic>
          {card.translit ? <Text style={s.translit}>{card.translit}</Text> : null}
        </View>

        <Text style={s.label} nativeID="answerLabel">What does it mean?</Text>
        <View style={s.row}>
          <TextInput
            autoFocus={mode !== 'say'}
            accessibilityLabelledBy="answerLabel"
            style={[s.input, result === null && answer ? { borderColor: colors.accent } : null]}
            value={answer}
            onChangeText={setAnswer}
            onSubmitEditing={() => check(answer)}
            editable={result === null}
            returnKeyType="done"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={listening ? 'Listening…' : 'In English'}
            placeholderTextColor={colors.textFaint}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={listening ? 'Stop listening' : 'Say it instead'}
            onPress={onMicPress}
            disabled={result !== null}
            style={[s.mic, listening && { borderColor: colors.accent, backgroundColor: colors.successBg }]}
          >
            <Icon name={listening ? 'waveform' : 'mic'} size={20} color={listening ? colors.accent : colors.text} />
          </Pressable>
        </View>
        {voiceError ? <Text style={s.voiceError}>{voiceError}</Text> : null}

        {result ? (
          <View style={[s.result, !result.correct && { backgroundColor: colors.errorBg }]}>
            <Icon name={result.correct ? 'checkmark' : 'xmark'} size={20} color={result.correct ? colors.accent : colors.errorText} />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={[s.resultTitle, !result.correct && { color: colors.errorText }]}>
                {result.correct ? 'Got it' : 'Not quite'}
              </Text>
              <Text style={s.resultEnglish}>{card.english}</Text>
              {card.exampleAr ? <Arabic size={18} color={colors.textArabicSoft}>{card.exampleAr}</Arabic> : null}
            </View>
          </View>
        ) : null}

        <View style={{ flex: 1 }} />
        {result ? (
          <PrimaryButton label="Next card" onPress={next} />
        ) : (
          <PrimaryButton label="Check" onPress={() => check(answer)} disabled={!answer.trim()} />
        )}
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  card: {
    marginTop: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radii.card,
    alignItems: 'center', gap: 10, paddingVertical: 40, paddingHorizontal: 24,
  },
  translit: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15 },
  label: { marginTop: 24, color: colors.textFaint, fontFamily: fonts.regular, fontSize: 13 },
  row: { marginTop: 8, flexDirection: 'row', gap: 10 },
  input: {
    flex: 1, height: 56, borderRadius: radii.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    color: colors.text, fontFamily: fonts.regular, fontSize: 17, paddingHorizontal: 16,
  },
  mic: { width: 56, height: 56, borderRadius: radii.field, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  voiceError: { marginTop: 8, color: colors.textMuted, fontFamily: fonts.regular, fontSize: 13 },
  result: { marginTop: 20, borderRadius: 20, backgroundColor: colors.successBg, paddingVertical: 18, paddingHorizontal: 20, flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  resultTitle: { color: colors.successText, fontFamily: fonts.semibold, fontSize: 17 },
  resultEnglish: { color: colors.text, fontFamily: fonts.regular, fontSize: 15 },
});
