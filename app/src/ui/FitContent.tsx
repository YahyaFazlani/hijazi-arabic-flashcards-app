import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { shrinkToFit } from './format';

interface FitContentProps {
  width: number;
  height: number;
  /** Draws the content with every size multiplied by `scale`. */
  children: (scale: number) => ReactNode;
}

/**
 * Centers its content and shrinks it only when it is too tall, so a long word stays inside a small card.
 * It shrinks the sizes themselves: iOS blurs text under a scale transform.
 * Key it by its size: a new size starts again from full scale.
 */
export function FitContent({ width, height, children }: FitContentProps) {
  const [scale, setScale] = useState(1);
  return (
    <View
      onLayout={(e) => setScale(shrinkToFit(scale, e.nativeEvent.layout.height, height))}
      style={[s.content, { width, gap: 10 * scale }]}
    >
      {children(scale)}
    </View>
  );
}

const s = StyleSheet.create({
  // flexShrink 0 keeps the natural height, which is what gets measured.
  content: { flexShrink: 0, alignItems: 'center' },
});
