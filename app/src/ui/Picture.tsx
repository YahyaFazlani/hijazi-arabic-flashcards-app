import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

interface PictureProps { uri: string; maxWidth: number; maxHeight: number }

/**
 * A word's whole picture, uncropped, as large as fits. The frame takes the picture's own shape once it
 * loads, so the rounded corners land on the picture and not on empty space beside it.
 */
export function Picture({ uri, maxWidth, maxHeight }: PictureProps) {
  const [ratio, setRatio] = useState<number | null>(null);
  const width = ratio === null ? maxWidth : Math.min(maxWidth, maxHeight * ratio);
  const height = ratio === null ? maxHeight : width / ratio;
  return (
    <View style={[s.space, { width: maxWidth, height: maxHeight }]}>
      <Image
        source={{ uri }}
        contentFit="contain"
        accessibilityLabel="Picture"
        onLoad={({ source }) => setRatio(source.width / source.height)}
        style={[s.image, { width, height }]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  // Holds the space before the picture loads, so nothing below it jumps.
  space: { alignItems: 'center', justifyContent: 'center' },
  image: { borderRadius: 14 },
});
