import { Image, type ImageStyle } from 'expo-image';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radii } from './theme';

export function Screen({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 16) + 16 }, style]}>
      {children}
    </View>
  );
}

export function TopBar({ left, title, right }: { left?: ReactNode; title?: string; right?: ReactNode }) {
  return (
    <View style={styles.topBar}>
      <View style={styles.topSide}>{left}</View>
      {title ? <Text style={styles.topTitle} numberOfLines={1}>{title}</Text> : null}
      <View style={[styles.topSide, { alignItems: 'flex-end' }]}>{right}</View>
    </View>
  );
}

export function BackLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button" style={styles.backLink}>
      <Text style={styles.backText}>‹ {label}</Text>
    </Pressable>
  );
}

/** Noto Kufi Arabic's own line height. Anything shorter cuts off hamzas and vowel marks on iOS. */
const ARABIC_LINE_HEIGHT = 1.9;

export function Arabic({ children, size, color = colors.text, style }: {
  children: ReactNode; size: number; color?: string; style?: StyleProp<TextStyle>;
}) {
  return (
    <Text
      style={[{ fontFamily: fonts.arabic, fontSize: size, lineHeight: size * ARABIC_LINE_HEIGHT, color, writingDirection: 'rtl' }, style]}
    >
      {children}
    </Text>
  );
}

/** The app icon as a rounded tile. Decorative: the app's name always sits beside it. */
export function Logo({ size, style }: { size: number; style?: StyleProp<ImageStyle> }) {
  return (
    <Image
      source={require('../../assets/images/icon.png')}
      accessible={false}
      style={[{ width: size, height: size, borderRadius: size * 0.225 }, style]}
    />
  );
}

export function Icon({ name, size = 20, color = colors.text }: { name: SFSymbol; size?: number; color?: string }) {
  return <SymbolView name={name} size={size} tintColor={color} weight="medium" />;
}

type ButtonProps = Omit<PressableProps, 'style' | 'children'> & { label?: string; children?: ReactNode; style?: StyleProp<ViewStyle> };

export function PrimaryButton({ label, children, style, disabled, ...rest }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      style={({ pressed }) => [styles.button, styles.primary, pressed && styles.pressed, disabled && styles.disabled, style]}
      {...rest}
    >
      {children ?? <Text style={styles.primaryText}>{label}</Text>}
    </Pressable>
  );
}

export function OutlineButton({ label, children, style, ...rest }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, styles.outline, pressed && styles.pressed, style]}
      {...rest}
    >
      {children ?? <Text style={styles.outlineText}>{label}</Text>}
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20 },
  topBar: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topSide: { minWidth: 72 },
  topTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15, flexShrink: 1, textAlign: 'center' },
  backLink: { height: 44, justifyContent: 'center' },
  backText: { color: colors.textMuted, fontFamily: fonts.regular, fontSize: 15 },
  button: { height: 64, borderRadius: radii.button, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 },
  primary: { backgroundColor: colors.accent },
  primaryText: { color: colors.onAccent, fontFamily: fonts.semibold, fontSize: 17 },
  outline: { borderWidth: 1, borderColor: colors.borderStrong },
  outlineText: { color: colors.text, fontFamily: fonts.medium, fontSize: 17 },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.5 },
  label: { color: colors.textFaint, fontFamily: fonts.medium, fontSize: 13 },
  body: { color: colors.text, fontFamily: fonts.regular, fontSize: 15 },
});
