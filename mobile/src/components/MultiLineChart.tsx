import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Polygon, Polyline, Rect } from 'react-native-svg';

import { dateToDayNum, shortDate, type ISODate } from '@/domain/dates';
import { decimal, tr } from '@/i18n';
import { colors, fonts } from '@/theme';

/** The shape drawn at each of a series' points, so two lines are told apart without colour (colour-blind safe). */
export type MarkerShape = 'circle' | 'square' | 'triangle' | 'diamond';

export type SeriesStyle = { color: string; dash?: string; marker: MarkerShape };

/** Colour, dash pattern and marker shape per series: never the same twice up to six at once (the chart's limit). */
export const SERIES_STYLES: SeriesStyle[] = [
  { color: '#2340C8', marker: 'circle' },
  { color: '#D9541E', dash: '8 4', marker: 'square' },
  { color: '#1A6E3D', dash: '2 3', marker: 'triangle' },
  { color: '#985100', dash: '12 4 2 4', marker: 'diamond' },
  { color: '#6A46BE', dash: '4 4', marker: 'circle' },
  { color: '#0B6F6E', dash: '14 6', marker: 'square' },
];

/** The most series one chart draws: past six the styles repeat and the picture stops being readable. */
export const MAX_SERIES = SERIES_STYLES.length;

export type ChartPoint = { date: ISODate; plot: number; value: number };

export type ChartSeries = { key: string; label: string; style: SeriesStyle; points: ChartPoint[] };

const PAD_X = 30;
const PAD_TOP = 22;
const PAD_BOTTOM = 30;

const dayLabel = (date: ISODate) => shortDate(date).split(' ')[0];

function Marker({ shape, x, y, color }: { shape: MarkerShape; x: number; y: number; color: string }) {
  const r = 4;
  if (shape === 'circle') return <Circle cx={x} cy={y} r={r} fill={colors.surface} stroke={color} strokeWidth={2} />;
  if (shape === 'square') return <Rect x={x - r} y={y - r} width={2 * r} height={2 * r} fill={colors.surface} stroke={color} strokeWidth={2} />;
  const points =
    shape === 'triangle'
      ? `${x},${y - r - 1} ${x - r - 1},${y + r} ${x + r + 1},${y + r}`
      : `${x},${y - r - 1} ${x + r + 1},${y} ${x},${y + r + 1} ${x - r - 1},${y}`;
  return <Polygon points={points} fill={colors.surface} stroke={color} strokeWidth={2} />;
}

/**
 * Several metrics over one stretch of days: one line per metric, each with its own colour, dash pattern and marker
 * shape (see {@link SERIES_STYLES}). The x axis is real dates, so two metrics tested on different days sit at their
 * own distance apart; the y axis is what `plotSeries` gave (the numbers themselves, or each series as a percentage of
 * its first value when the units differ).
 */
export function MultiLineChart({
  series,
  from,
  to,
  mode,
  height = 230,
}: {
  series: ChartSeries[];
  from: ISODate;
  to: ISODate;
  mode: 'value' | 'percent';
  height?: number;
}) {
  const [width, setWidth] = useState(0);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const next = e.nativeEvent.layout.width;
    setWidth((cur) => (cur === next ? cur : next));
  }, []);

  const chart = useMemo(() => {
    if (width <= 0 || series.length === 0) return null;
    const fromDay = dateToDayNum(from);
    const toDay = dateToDayNum(to);
    const span = Math.max(1, toDay - fromDay);
    let min = Infinity;
    let max = -Infinity;
    for (const s of series) {
      for (const p of s.points) {
        if (p.plot < min) min = p.plot;
        if (p.plot > max) max = p.plot;
      }
    }
    if (!Number.isFinite(min)) return null;
    const pad = (max - min || Math.max(1, Math.abs(max))) * 0.12;
    const lo = min - pad;
    const hi = max + pad;
    const innerH = height - PAD_TOP - PAD_BOTTOM;
    const innerW = width - 2 * PAD_X;
    const x = (date: ISODate) => PAD_X + ((dateToDayNum(date) - fromDay) / span) * innerW;
    const y = (v: number) => PAD_TOP + (1 - (v - lo) / (hi - lo)) * innerH;
    const drawn = series.map((s) => {
      const coords = s.points.map((p) => ({ x: x(p.date), y: y(p.plot), value: p.value }));
      return { ...s, coords, polyline: coords.map((c) => `${c.x},${c.y}`).join(' ') };
    });
    return { drawn, yTop: hi, yBottom: lo, top: PAD_TOP, bottom: PAD_TOP + innerH };
  }, [series, from, to, width, height]);

  const label = useMemo(() => {
    const names = series.map((s) => s.label).join(tr('、'));
    return mode === 'percent' ? tr('多指标曲线：{names}，按区间第一次的百分比', { names }) : tr('多指标曲线：{names}', { names });
  }, [series, mode]);

  return (
    <View style={[styles.box, { height }]} onLayout={onLayout} accessibilityRole="image" accessibilityLabel={label}>
      {chart && (
        <>
          <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
            <Line x1={0} x2={width} y1={chart.top} y2={chart.top} stroke={colors.border} strokeDasharray="4 4" />
            <Line x1={0} x2={width} y1={chart.bottom} y2={chart.bottom} stroke={colors.border} strokeDasharray="4 4" />
            {chart.drawn.map((s) =>
              s.coords.length > 1 ? (
                <Polyline
                  key={`line-${s.key}`}
                  points={s.polyline}
                  fill="none"
                  stroke={s.style.color}
                  strokeWidth={2.5}
                  strokeDasharray={s.style.dash}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ) : null,
            )}
            {chart.drawn.map((s) =>
              s.coords.map((c, i) => <Marker key={`${s.key}-${i}`} shape={s.style.marker} x={c.x} y={c.y} color={s.style.color} />),
            )}
          </Svg>
          <Text style={[styles.axis, { left: 4, top: chart.top - 8 }]}>{decimal(chart.yTop, 1)}</Text>
          <Text style={[styles.axis, { left: 4, top: chart.bottom - 8 }]}>{decimal(chart.yBottom, 1)}</Text>
          <Text style={[styles.axis, { left: PAD_X - 12, top: height - 22 }]}>{dayLabel(from)}</Text>
          <Text style={[styles.axis, { right: 6, top: height - 22 }]}>{dayLabel(to)}</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.surface, borderRadius: 18, overflow: 'hidden' },
  axis: { position: 'absolute', fontFamily: fonts.numeric, fontSize: 11, color: colors.textMuted, fontVariant: ['tabular-nums'] },
});

