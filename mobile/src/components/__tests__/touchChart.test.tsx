import { StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { TouchChart } from '../TouchChart';

/** The goal line's label is written under the dashed line, where it covers no touch point. */
it('writes the dunk line label under the line', async () => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<TouchChart approach={[{ at: '2026-12-01', value: 322 }]} standing={[]} line={320} />);
  });
  const box = r.root.find((n) => n.props.accessibilityRole === 'image' && typeof n.props.onLayout === 'function');
  await act(async () => box.props.onLayout({ nativeEvent: { layout: { width: 320, height: 170 } } }));

  const label = r.root.findAllByType(Text).find((t) => [t.props.children].flat().includes('扣篮线 320'));
  const line = r.root.find((n) => n.props.y1 != null && n.props.y2 != null && n.props.strokeDasharray != null);
  expect(StyleSheet.flatten(label!.props.style).top).toBeGreaterThan(line.props.y1);
  // Still inside the chart's box: the label is not pushed off the bottom edge.
  expect(StyleSheet.flatten(label!.props.style).top).toBeLessThan(170);
  await act(async () => r.unmount());
});

it('names the line a target when one is set', async () => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<TouchChart approach={[{ at: '2026-12-01', value: 318 }]} standing={[]} line={325} target />);
  });
  const box = r.root.find((n) => n.props.accessibilityRole === 'image' && typeof n.props.onLayout === 'function');
  await act(async () => box.props.onLayout({ nativeEvent: { layout: { width: 320, height: 170 } } }));
  const label = r.root.findAllByType(Text).find((t) => [t.props.children].flat().includes('目标 325'));
  expect(label).toBeDefined();
  await act(async () => r.unmount());
});
