import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { PressScale } from '@/components/motion';
import { weekdayNames, type ISODate } from '@/domain/dates';
import { FATIGUE_DROP } from '@/domain/assess';
import { measureLine } from '@/domain/measures';
import { formatItem, itemLoad, KIND_NAMES, type Adjustment, type LoggedSet, type SessionTemplate } from '@/domain/plan';
import { groupLabels } from '@/domain/sessionPlan';
import { decimal, tr } from '@/i18n';
import { colors, fonts, radius } from '@/theme';

export type DayStatus = 'rest' | 'planned' | 'started' | 'done';

export function WeekStrip({
  days,
  today,
  selected,
  statusOf,
  onSelect,
  onShift,
}: {
  days: ISODate[];
  today: ISODate;
  selected: ISODate;
  statusOf: (d: ISODate) => DayStatus;
  onSelect: (d: ISODate) => void;
  onShift: (weeks: number) => void;
}) {
  return (
    <View style={styles.strip}>
      <PressScale scale={0.94} hitSlop={{ left: 8, right: 8 }} accessibilityLabel={tr('上一周')} onPress={() => onShift(-1)} style={styles.shift}>
        <Icon name="chevronLeft" size={18} color={colors.textMuted} />
      </PressScale>
      {days.map((d, i) => {
        const status = statusOf(d);
        const isSelected = d === selected;
        return (
          <PressScale
            key={d}
            scale={0.96}
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={tr('周{day}{p}', { day: weekdayNames()[i], p: status === 'rest' ? tr(' 休息') : status === 'done' ? tr(' 已完成') : tr(' 有训练') })}
            onPress={() => onSelect(d)}
            style={[styles.day, isSelected && styles.daySelected, d === today && !isSelected && styles.dayToday]}
          >
            <Text style={[styles.dayName, isSelected && { color: colors.onAccent }]}>{weekdayNames()[i]}</Text>
            <Text style={[styles.dayNum, isSelected && { color: colors.onAccent }]}>{Number(d.slice(8))}</Text>
            {status === 'done' ? (
              <Icon name="check" size={12} strokeWidth={3} color={isSelected ? colors.onAccent : colors.good} />
            ) : (
              <View style={[styles.dot, status === 'rest' && { opacity: 0 }, status === 'started' && { backgroundColor: colors.warn }, isSelected && { backgroundColor: colors.onAccent }]} />
            )}
          </PressScale>
        );
      })}
      <PressScale scale={0.94} hitSlop={{ left: 8, right: 8 }} accessibilityLabel={tr('下一周')} onPress={() => onShift(1)} style={styles.shift}>
        <Icon name="chevronRight" size={18} color={colors.textMuted} />
      </PressScale>
    </View>
  );
}

/**
 * A session's exercises: the block letter numbers them A1, A2, B1 … like the athlete's paper log, and a day made of
 * several sessions shows each session's name above its own exercises. Each line carries its load — the weight of the
 * sets logged that day, else the weight the item was set up with, else 自重 (or 负重 for an item that takes a bar):
 * the same set log that 动作负荷 reads (domain itemLoad).
 */
export function SessionItems({ session, sets }: { session: SessionTemplate; sets?: LoggedSet[] }) {
  const labels = groupLabels(session.items);
  const logged = sets ?? EMPTY_SETS;
  return (
    <View style={{ gap: 2 }}>
      {session.items.map((p, i) => {
        const head = p.session && p.session !== session.items[i - 1]?.session ? p.session : null;
        const label = labels.get(p.code);
        return (
          <View key={p.code} style={{ gap: 2 }}>
            {head && <Text style={styles.sessionName}>{head}</Text>}
            <View style={styles.item}>
              <View style={styles.itemHead}>
                <Text style={styles.itemTag}>{KIND_NAMES[p.kind]}</Text>
                <Text style={styles.itemName}>
                  {label ? `${label} · ` : ''}
                  {p.name}
                </Text>
              </View>
              <Text style={styles.itemDose}>{formatItem(p, itemLoad(logged, p), measureLine(logged, p.code))}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** No sets logged for the day yet (while they are still loading). */
const EMPTY_SETS: LoggedSet[] = [];

/**
 * What the readiness rule changed and why. `reason` lists the fatigue signals; workouts saved before reasons
 * were kept only had the CMJ rule, so they fall back to the CMJ drop.
 */
export function AdjustmentNote({
  adjustments,
  reason,
  dropPct,
  injuryReasons = [],
}: {
  adjustments: Adjustment[];
  reason: string | null;
  dropPct: number | null;
  /** Why the injury cut the jumps; shown with the injury's own changes. */
  injuryReasons?: string[];
}) {
  const fatigue = adjustments.filter((a) => a.cause !== 'injury');
  const knee = adjustments.filter((a) => a.cause === 'injury');
  // A stored reason also lists the injury's; keep those for the injury note.
  const fatigueReason = reason
    ?.split(tr('；'))
    .filter((r) => !injuryReasons.includes(r))
    .join(tr('；'));
  const why = fatigueReason || tr('CMJ 比近期均值低 {p}（超过 {FATIGUE_DROP}%）', { p: dropPct != null ? `${decimal((dropPct * 100), 1)}%` : tr('较多'), FATIGUE_DROP: FATIGUE_DROP * 100 });
  return (
    <>
      {fatigue.length > 0 && (
        <View style={styles.note}>
          <Text style={styles.noteTitle}>{tr('已按疲劳信号减量')}</Text>
          <Text style={styles.noteReason}>{tr('{why}：今天总量减约 30%，取消最大强度练习。', { why })}</Text>
          {fatigue.map((a) => (
            <Text key={a.code} style={styles.noteLine}>{tr('· {name}：{change}', { name: a.name, change: a.change })}</Text>
          ))}
        </View>
      )}
      {knee.length > 0 && (
        <View style={styles.note}>
          <Text style={styles.noteTitle}>{tr('有伤病，已减跳跃')}</Text>
          {injuryReasons.map((r) => (
            <Text key={r} style={styles.noteReason}>
              {r}
            </Text>
          ))}
          {knee.map((a) => (
            <Text key={a.code} style={styles.noteLine}>{tr('· {name}：{change}', { name: a.name, change: a.change })}</Text>
          ))}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  shift: { width: 28, height: 64, alignItems: 'center', justifyContent: 'center' },
  day: { flex: 1, minHeight: 64, paddingVertical: 6, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2 },
  daySelected: { backgroundColor: colors.accent },
  dayToday: { borderWidth: 1, borderColor: colors.accent },
  dayName: { color: colors.textMuted, fontSize: 11 },
  dayNum: { color: colors.text, fontFamily: fonts.numeric, fontSize: 18 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accent },
  item: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  sessionName: { color: colors.textSoft, fontSize: 12, fontWeight: '600', marginTop: 8 },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  itemTag: { color: colors.textMuted, fontSize: 11, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.textMuted, borderRadius: 4, paddingHorizontal: 4, overflow: 'hidden' },
  itemName: { color: colors.text, fontSize: 14 },
  itemDose: { color: colors.textSoft, fontFamily: fonts.numeric, fontSize: 15 },
  note: { borderRadius: radius.row, borderWidth: 1, borderColor: colors.warn, padding: 12, gap: 4 },
  noteTitle: { color: colors.warn, fontSize: 13, fontWeight: '700' },
  noteReason: { color: colors.textSoft, fontSize: 12, lineHeight: 18 },
  noteLine: { color: colors.textSoft, fontSize: 12 },
});
