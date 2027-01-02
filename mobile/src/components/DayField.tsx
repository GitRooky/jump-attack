import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { PressScale } from '@/components/motion';
import { addDays, isoOfParts, shortDate, toISODate, type ISODate } from '@/domain/dates';
import { tr } from '@/i18n';
import { colors, radius, text } from '@/theme';

/**
 * The day a record belongs to: step a day at a time with 前一天 / 后一天, or type it — 年 月 日 — when the day is
 * further back than a few taps (a test from last month written up today). The three boxes are read when one of them
 * loses focus, so a half-typed year never lands as a day of its own, and nothing later than `max` (today) is taken.
 */
export function DayField({
  date,
  onChange,
  max = null,
  arrows = true,
  caption,
}: {
  date: ISODate;
  onChange: (d: ISODate) => void;
  /** The latest day it can be (a test cannot be from tomorrow); null for no limit. */
  max?: ISODate | null;
  /** The 前一天 / 后一天 arrows; a screen that steps some other way can leave them off and keep only the boxes. */
  arrows?: boolean;
  /** One line under the field, like 「往前翻可以补记前几天的成绩」. */
  caption?: string | null;
}) {
  const today = toISODate(new Date());
  const [parts, setParts] = useState(() => partsOf(date));
  const [shown, setShown] = useState(date);
  const [problem, setProblem] = useState<string | null>(null);
  // The day moved from outside (an arrow, 回到今天, the screen loading another one): the boxes follow it.
  if (shown !== date) {
    setShown(date);
    setParts(partsOf(date));
    setProblem(null);
  }
  const atMax = max != null && date >= max;

  const edit = (part: 'y' | 'm' | 'd', value: string) => {
    setParts((p) => ({ ...p, [part]: value.replace(/[^0-9]/g, '') }));
    setProblem(null);
  };

  /** Reads the three boxes: a real day, no later than `max`. Says what is wrong instead when it isn't one. */
  function commit() {
    const iso = isoOfParts(Number(parts.y), Number(parts.m), Number(parts.d));
    if (!iso || parts.y.length !== 4) {
      setProblem(tr('年、月、日填全，像 2026 年 11 月 8 日这样'));
      return;
    }
    if (max != null && iso > max) {
      setProblem(max === today ? tr('最早只能填到今天') : tr('只能填到 {max} 这一天', { max: shortDate(max) }));
      return;
    }
    setProblem(null);
    if (iso !== date) onChange(iso);
  }

  return (
    <View style={{ gap: 8 }}>
      {arrows && (
        <View style={styles.row}>
          <PressScale accessibilityLabel={tr('前一天')} hitSlop={8} scale={0.94} onPress={() => onChange(addDays(date, -1))} style={styles.step}>
            <Text style={styles.stepText}>{tr('‹ 前一天')}</Text>
          </PressScale>
          <Text style={text.heading}>{date === today ? tr('今天') : shortDate(date)}</Text>
          <PressScale
            accessibilityLabel={tr('后一天')}
            hitSlop={8}
            scale={0.94}
            disabled={atMax}
            onPress={() => onChange(addDays(date, 1))}
            style={styles.step}
          >
            <Text style={[styles.stepText, atMax && { color: colors.textFaint }]}>{tr('后一天 ›')}</Text>
          </PressScale>
        </View>
      )}
      <View style={styles.typed}>
        <TextInput
          value={parts.y}
          onChangeText={(v) => edit('y', v)}
          onBlur={commit}
          keyboardType="number-pad"
          maxLength={4}
          accessibilityLabel={tr('年')}
          style={[styles.box, styles.boxYear]}
        />
        <Text style={text.caption}>{tr('年')}</Text>
        <TextInput
          value={parts.m}
          onChangeText={(v) => edit('m', v)}
          onBlur={commit}
          keyboardType="number-pad"
          maxLength={2}
          accessibilityLabel={tr('月')}
          style={styles.box}
        />
        <Text style={text.caption}>{tr('月')}</Text>
        <TextInput
          value={parts.d}
          onChangeText={(v) => edit('d', v)}
          onBlur={commit}
          keyboardType="number-pad"
          maxLength={2}
          accessibilityLabel={tr('日')}
          style={styles.box}
        />
        <Text style={text.caption}>{tr('日')}</Text>
      </View>
      {problem ? <Text style={styles.problem}>{problem}</Text> : caption ? <Text style={text.caption}>{caption}</Text> : null}
    </View>
  );
}

/** A day as the three boxes show it: 2026-11-08 → 2026, 11, 08. */
function partsOf(date: ISODate): { y: string; m: string; d: string } {
  const [y = '', m = '', d = ''] = date.split('-');
  return { y, m, d };
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  step: { paddingVertical: 6, paddingHorizontal: 4 },
  stepText: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  typed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  box: {
    width: 44,
    height: 38,
    borderRadius: radius.row,
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    textAlign: 'center',
    paddingHorizontal: 6,
  },
  boxYear: { width: 64 },
  problem: { color: colors.warn, fontSize: 13 },
});
