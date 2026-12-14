import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { NotoNaskhArabic_500Medium, NotoNaskhArabic_700Bold } from '@expo-google-fonts/noto-naskh-arabic';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { migrate } from '../data/schema';
import { KilmaProvider, useKilma } from '../KilmaProvider';
import { colors } from '../ui/theme';

SplashScreen.preventAutoHideAsync();

const sheet = (detents: number[]) => ({
  presentation: 'formSheet' as const,
  sheetAllowedDetents: detents,
  sheetGrabberVisible: true,
  contentStyle: { backgroundColor: colors.surface },
});

function Navigator() {
  const { session, authReady } = useKilma();
  useEffect(() => { if (authReady) SplashScreen.hideAsync(); }, [authReady]);
  if (!authReady) return null;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'default' }}>
      <Stack.Protected guard={session !== null}>
        <Stack.Screen name="index" />
        <Stack.Screen name="practice" />
        <Stack.Screen name="typed" />
        <Stack.Screen name="words" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="add-word" options={sheet([0.75, 1])} />
        <Stack.Screen name="word/[id]" options={sheet([0.85, 1])} />
        <Stack.Screen name="deck/[id]" options={sheet([0.5])} />
      </Stack.Protected>
      <Stack.Protected guard={session === null}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, NotoNaskhArabic_500Medium, NotoNaskhArabic_700Bold,
  });
  if (!fontsLoaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      <SQLiteProvider databaseName="kilma.db" onInit={migrate}>
        <KilmaProvider>
          <Navigator />
        </KilmaProvider>
      </SQLiteProvider>
    </GestureHandlerRootView>
  );
}
