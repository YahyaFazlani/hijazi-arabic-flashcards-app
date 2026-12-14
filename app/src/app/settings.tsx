import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useKilma } from '../KilmaProvider';
import { BackLink, OutlineButton, Screen, TopBar } from '../ui/components';
import { colors, fonts } from '../ui/theme';

export default function Settings() {
  const { session, store, syncNow, signOut } = useKilma();
  const [busy, setBusy] = useState(false);

  const onSignOut = async () => {
    setBusy(true);
    // Give unsynced words and reviews one last chance to reach the server before they're cleared.
    await syncNow();
    const unsynced = await store.hasUnsyncedChanges();
    setBusy(false);
    Alert.alert(
      'Sign out?',
      unsynced
        ? 'Some changes on this phone haven’t synced yet and will be lost. Connect to the internet first to keep them.'
        : 'Your words stay safe in your account. This phone’s copy is cleared.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => { signOut(); } },
      ],
    );
  };

  return (
    <Screen>
      <TopBar left={<BackLink label="Home" onPress={() => router.back()} />} />
      <Text style={s.h1}>Settings</Text>

      <Text style={s.label}>Signed in as</Text>
      <Text style={s.value}>{session?.user.email ?? '—'}</Text>

      <View style={{ flex: 1 }} />
      <OutlineButton
        label={busy ? 'Syncing…' : 'Sign out'}
        onPress={onSignOut}
        disabled={busy}
        style={{ height: 56, borderRadius: 18 }}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  h1: { marginTop: 12, color: colors.text, fontFamily: fonts.semibold, fontSize: 32 },
  label: { marginTop: 28, color: colors.textFaint, fontFamily: fonts.medium, fontSize: 13 },
  value: { marginTop: 6, color: colors.text, fontFamily: fonts.regular, fontSize: 17 },
});
