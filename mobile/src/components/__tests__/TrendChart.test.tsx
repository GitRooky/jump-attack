import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, Text } from 'react-native';

import { TrendChart } from '../TrendChart';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

it('shows the exact date and value when a data point is tapped, and clears on second tap', async () => {
  const points = [
    { label: '09-01', value: 42.1, display: '42.1' },
    { label: '09-08', value: 43.5, display: '43.5' },
    { label: '09-15', value: 44.8, display: '44.8' },
  ];
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<TrendChart points={points} />);
  });
  // Measure width so the SVG and point hit targets mount.
  const box = r.root.find((n) => typeof n.props.onLayout === 'function');
  await act(async () => box.props.onLayout({ nativeEvent: { layout: { width: 320, height: 200 } } }));

  const dot = r.root.find((n) => n.props.accessibilityLabel === '09-08 · 43.5' && typeof n.props.onPress === 'function');
  await act(async () => dot.props.onPress());
  expect(texts(r.root)).toContain('09-08 · 43.5');

  // Tapping the same dot again dismisses the inspection readout.
  await act(async () => dot.props.onPress());
  expect(texts(r.root)).not.toContain('09-08 · 43.5');
  await act(async () => r.unmount());
});

it('handles empty points and very large series without NaN or call-stack overflow', async () => {
  let empty!: ReactTestRenderer;
  await act(async () => {
    empty = create(<TrendChart points={[]} />);
  });
  const emptyBox = empty.root.find((n) => typeof n.props.onLayout === 'function');
  await act(async () => emptyBox.props.onLayout({ nativeEvent: { layout: { width: 320, height: 200 } } }));
  expect(empty.toJSON()).not.toBeNull();
  await act(async () => empty.unmount());

  const many = Array.from({ length: 150_000 }, (_, i) => ({
    label: String(i),
    value: 40 + (i % 20) * 0.5,
    display: String(40 + (i % 20) * 0.5),
  }));
  let large!: ReactTestRenderer;
  await act(async () => {
    large = create(<TrendChart points={many} showLabels={false} />);
  });
  const box = large.root.find((n) => typeof n.props.onLayout === 'function');
  await act(async () => box.props.onLayout({ nativeEvent: { layout: { width: 320, height: 200 } } }));
  expect(large.toJSON()).not.toBeNull();
  await act(async () => large.unmount());
});

/** The goal line's label hangs under the dashed line, so the curve and the dots above it stay clear. */
it('writes the goal line label under the line', async () => {
  const points = [
    { label: '09-01', value: 312, display: '312' },
    { label: '09-08', value: 316, display: '316' },
    { label: '09-15', value: 318, display: '318' },
  ];
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<TrendChart points={points} target={{ value: 320, label: '扣篮线 320' }} />);
  });
  const box = r.root.find((n) => typeof n.props.onLayout === 'function');
  await act(async () => box.props.onLayout({ nativeEvent: { layout: { width: 320, height: 200 } } }));

  const label = r.root.findAllByType(Text).find((t) => [t.props.children].flat().includes('扣篮线 320'));
  const line = r.root.find((n) => n.props.strokeDasharray === '6 5');
  expect(StyleSheet.flatten(label!.props.style).top).toBeGreaterThan(line.props.y1);
  // Under the line but still inside the chart's own box.
  expect(StyleSheet.flatten(label!.props.style).top).toBeLessThan(200);
  await act(async () => r.unmount());
});
