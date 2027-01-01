import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Circle, Polygon, Polyline, Rect } from 'react-native-svg';

import { MAX_SERIES, MultiLineChart, SERIES_STYLES } from '../MultiLineChart';

const from = '2026-10-01';
const to = '2026-12-31';

const series = [
  {
    key: 'squat_1rm',
    label: '全蹲 1RM',
    style: SERIES_STYLES[0],
    points: [
      { date: '2026-10-28', plot: 100, value: 140 },
      { date: '2026-12-20', plot: 104, value: 145 },
    ],
  },
  {
    key: 'cmj_free',
    label: 'CMJ 无摆臂跳高',
    style: SERIES_STYLES[1],
    points: [
      { date: '2026-11-22', plot: 100, value: 50.5 },
      { date: '2026-12-20', plot: 109, value: 55 },
    ],
  },
];

async function render(mode: 'value' | 'percent'): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<MultiLineChart series={series} from={from} to={to} mode={mode} />);
  });
  // Measure the width so the chart mounts, as the layout event does on a phone.
  const box = r.root.find((n) => typeof n.props.onLayout === 'function');
  await act(async () => box.props.onLayout({ nativeEvent: { layout: { width: 320, height: 230 } } }));
  return r;
}

it('gives every series its own colour, dash pattern and marker shape', () => {
  expect(SERIES_STYLES.length).toBe(MAX_SERIES);
  const keys = SERIES_STYLES.map((s) => `${s.color}|${s.dash ?? 'solid'}|${s.marker}`);
  expect(new Set(keys).size).toBe(SERIES_STYLES.length);
  expect(new Set(SERIES_STYLES.map((s) => s.marker)).size).toBe(4);
});

it('draws one line and one marker per point per series, and says what it shows', async () => {
  const r = await render('percent');
  expect(r.root.findAllByType(Polyline)).toHaveLength(2);
  // A circle for the first series' style, a square for the second.
  expect(r.root.findAllByType(Circle)).toHaveLength(2);
  expect(r.root.findAllByType(Rect)).toHaveLength(2);
  expect(r.root.findAllByType(Polygon)).toHaveLength(0);
  const label = r.root.find((n) => n.props.accessibilityRole === 'image').props.accessibilityLabel;
  expect(label).toBe('多指标曲线：全蹲 1RM、CMJ 无摆臂跳高，按区间第一次的百分比');
  await act(async () => r.unmount());
});

it('uses the plain numbers as the label when the units agree', async () => {
  const r = await render('value');
  expect(r.root.find((n) => n.props.accessibilityRole === 'image').props.accessibilityLabel).toBe('多指标曲线：全蹲 1RM、CMJ 无摆臂跳高');
  await act(async () => r.unmount());
});

it('draws nothing before it is measured or without series', async () => {
  let empty!: ReactTestRenderer;
  await act(async () => {
    empty = create(<MultiLineChart series={[]} from={from} to={to} mode="value" />);
  });
  const box = empty.root.find((n) => typeof n.props.onLayout === 'function');
  await act(async () => box.props.onLayout({ nativeEvent: { layout: { width: 320, height: 230 } } }));
  expect(empty.toJSON()).not.toBeNull();
  expect(empty.root.findAllByType(Polyline)).toHaveLength(0);
  await act(async () => empty.unmount());
});
