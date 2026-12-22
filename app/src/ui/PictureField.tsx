import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { pickPicture } from '../data/pictureFiles';
import { Picture } from './Picture';
import { colors, fonts, radii } from './theme';

interface PictureFieldProps {
  /** The picture to show, or null when the word has none. */
  uri: string | null;
  onChange: (uri: string | null) => void;
  /** True from opening the photo library until the photo is ready, so the word isn't saved without it. */
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
}

/** Adds, changes or removes a word's picture. Nothing is stored until the word is saved. */
export function PictureField({ uri, onChange, busy, onBusyChange }: PictureFieldProps) {
  const [failed, setFailed] = useState(false);

  const pick = async () => {
    setFailed(false);
    onBusyChange(true);
    try {
      const picked = await pickPicture();
      if (picked) onChange(picked);
    } catch {
      setFailed(true);
    }
    onBusyChange(false);
  };

  return (
    <View style={s.field}>
      {uri ? (
        <View style={s.preview}>
          <Picture key={uri} uri={uri} maxWidth={120} maxHeight={90} />
          <View style={s.actions}>
            <Pressable accessibilityRole="button" accessibilityLabel="Change picture" onPress={pick} disabled={busy} hitSlop={8}>
              <Text style={s.action}>{busy ? 'Adding…' : 'Change'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Remove picture" onPress={() => onChange(null)} hitSlop={8}>
              <Text style={[s.action, { color: colors.errorText }]}>Remove</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={pick} disabled={busy} hitSlop={8}>
          <Text style={s.action}>{busy ? 'Adding picture…' : '+ Add picture'}</Text>
        </Pressable>
      )}
      {failed ? <Text style={s.error}>Couldn’t use that photo. Try another one.</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  field: { gap: 8 },
  preview: {
    flexDirection: 'row', alignItems: 'center', gap: 16, padding: 12,
    borderRadius: radii.field, borderWidth: 1, borderColor: colors.border,
  },
  actions: { gap: 8 },
  action: { color: colors.accent, fontFamily: fonts.medium, fontSize: 15, paddingVertical: 4 },
  error: { color: colors.errorText, fontFamily: fonts.regular, fontSize: 14 },
});
