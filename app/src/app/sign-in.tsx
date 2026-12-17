import { useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, Text, TextInput } from 'react-native';
import { supabase } from '../sync/supabase';
import { Logo, PrimaryButton, Screen } from '../ui/components';
import { colors, fonts, radii } from '../ui/theme';

/** One-time sign-in so the phone and ChatGPT share the same deck. Not in the design; kept minimal. */
export default function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (authError) setError(authError.message);
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'center', gap: 14 }}>
        <Logo size={76} style={{ marginBottom: 8 }} />
        <Text style={s.title}>Sign in to Shwaya</Text>
        <Text style={s.sub}>Once, so your phone and ChatGPT share the same words.</Text>
        <TextInput
          style={s.input} placeholder="Email" placeholderTextColor={colors.textFaint} autoCapitalize="none"
          autoComplete="email" keyboardType="email-address" textContentType="username" value={email} onChangeText={setEmail}
        />
        <TextInput
          style={s.input} placeholder="Password" placeholderTextColor={colors.textFaint} secureTextEntry
          autoComplete="current-password" textContentType="password" value={password} onChangeText={setPassword} onSubmitEditing={submit}
        />
        {error ? <Text style={s.error}>{error}</Text> : null}
        <PrimaryButton label={busy ? 'Signing in…' : 'Sign in'} onPress={submit} disabled={busy || !email || !password} style={{ marginTop: 6 }} />
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  title: { color: colors.text, fontFamily: fonts.semibold, fontSize: 28 },
  sub: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15, marginBottom: 10 },
  input: { height: 56, borderRadius: radii.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, fontFamily: fonts.regular, fontSize: 17, paddingHorizontal: 16 },
  error: { color: colors.errorText, fontFamily: fonts.regular, fontSize: 14 },
});
