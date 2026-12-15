import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useEffect, useRef, useState } from 'react';

export type SpeechLang = 'en-US' | 'ar-SA';

interface HoldToSpeak {
  listening: boolean;
  /** What has been heard so far while holding. */
  heard: string;
  error: string | null;
  pressIn: () => void;
  pressOut: () => void;
}

/**
 * Push-to-talk speech recognition: listen while the button is held, and hand the whole transcript
 * to `onDone` once it's released. English runs on the phone when it can; Arabic may need a
 * connection, because few phones can recognise it offline.
 */
export function useHoldToSpeak(lang: SpeechLang, onDone: (text: string) => void): HoldToSpeak {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [error, setError] = useState<string | null>(null);
  const holding = useRef(false);
  const transcript = useRef('');
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);
  useEffect(() => () => ExpoSpeechRecognitionModule.abort(), []);

  useSpeechRecognitionEvent('start', () => {
    setListening(true);
    // Released before the recogniser was ready (for example while the permission prompt was up).
    if (!holding.current) ExpoSpeechRecognitionModule.stop();
  });
  useSpeechRecognitionEvent('result', (e) => {
    transcript.current = e.results[0]?.transcript ?? '';
    setHeard(transcript.current);
  });
  useSpeechRecognitionEvent('end', () => {
    setListening(false);
    const text = transcript.current.trim();
    transcript.current = '';
    if (text) onDoneRef.current(text);
  });
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    setError(e.error === 'network' || e.error === 'service-not-allowed'
      ? 'Saying it needs a connection right now. Type it instead.'
      : 'Couldn’t hear that. Hold the mic and try again, or type it.');
  });

  const pressIn = (): void => {
    holding.current = true;
    transcript.current = '';
    setHeard('');
    setError(null);
    ExpoSpeechRecognitionModule.requestPermissionsAsync().then((permission) => {
      if (!permission.granted) {
        setError('Allow microphone and speech access in Settings to say it.');
        return;
      }
      if (!holding.current) return;
      ExpoSpeechRecognitionModule.start({
        lang,
        interimResults: true,
        // Keep listening through pauses for as long as the button is held.
        continuous: true,
        addsPunctuation: false,
        requiresOnDeviceRecognition: lang === 'en-US' && ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
      });
    });
  };

  const pressOut = (): void => {
    holding.current = false;
    ExpoSpeechRecognitionModule.stop();
  };

  return { listening, heard, error, pressIn, pressOut };
}
