import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, radius } from '@/theme';

/**
 * A drag handle: press it and move straight up or down to move the row it sits in — one row height is one step. Built
 * on the responder events React Native and the web both already have rather than a gesture library, so the same code
 * works on iOS, Android and the web, and a test can drive it by calling the responder callbacks.
 */
export function DragHandle({ label, onMove }: { label: string; onMove: (dy: number) => void }) {
  const start = useRef<number | null>(null);
  const last = useRef(0);
  const [dragging, setDragging] = useState(false);
  const pageY = (e: { nativeEvent?: { pageY?: number } }) => e?.nativeEvent?.pageY ?? 0;
  const stop = () => {
    start.current = null;
    last.current = 0;
    setDragging(false);
  };
  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityHint={label}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      // The row keeps the finger for the whole drag: the scroll view must not take the gesture half way.
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        start.current = pageY(e);
        last.current = 0;
        setDragging(true);
      }}
      onResponderMove={(e) => {
        if (start.current == null) return;
        last.current = pageY(e) - start.current;
      }}
      onResponderRelease={() => {
        const dy = last.current;
        stop();
        if (dy !== 0) onMove(dy);
      }}
      onResponderTerminate={stop}
      hitSlop={10}
      style={[styles.handle, dragging && styles.dragging]}
    >
      <Text style={styles.grip}>≡</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  handle: { width: 28, height: 32, borderRadius: radius.chip, alignItems: 'center', justifyContent: 'center' },
  dragging: { backgroundColor: colors.accentTile },
  grip: { color: colors.textMuted, fontSize: 18, lineHeight: 20, fontWeight: '700' },
});
