import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DragHandle } from '@/components/DragHandle';
import { ItemNote } from '@/components/ItemNote';
import { Button, Card, Chip, LoadFailed, Loading } from '@/components/ui';
import { getWorkout, setWorkoutItems } from '@/db/training';
import { listExerciseNotes, setExerciseNote } from '@/db/notes';
import { listDaySessions } from '@/db/sessions';
import { parseNumber } from '@/domain/entry';
import { canToggleLoad, customItem, EXERCISES, fromLibrary, groupLetter, type ExerciseDef } from '@/domain/exercises';
import { MEASURE_UNITS, measureName, parseMeasure, unitName, type MeasureKind, type MeasureUnit } from '@/domain/measures';
import { formatPrescription, isLoaded, itemDefaults, KIND_NAMES, planDay, planWeekOf, type Prescription } from '@/domain/plan';
import { groupLabels, moveItem, plannedDayFor } from '@/domain/sessionPlan';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { bumpDbVersion } from '@/state/dbCache';
import { loadTraining } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, radius, text } from '@/theme';

/**
 * The session's exercises, picked by hand: any strength lift or track-and-field exercise in the library, the athlete's
 * own sets and reps, bodyweight unless the exercise takes a bar, numbered A1, A2, B1 … like their paper log.
 */
export default function WorkoutItems() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  // 自己加一个动作: the library is a fixed list; a name of one's own becomes an item of its own (domain/exercises.ts).
  // What it starts at — a weight, a height, a distance — is written here too, so the sets are prefilled later.
  const [custom, setCustom] = useState('');
  const [customLoaded, setCustomLoaded] = useState(false);
  const [customKg, setCustomKg] = useState('');
  const [customMeasure, setCustomMeasure] = useState<MeasureKind | null>(null);
  const [customValue, setCustomValue] = useState('');
  const [customUnit, setCustomUnit] = useState<MeasureUnit>('cm');
  // What is typed in a loaded item's kg box as it is typed: "12." is not a number yet, so the box keeps the text while
  // the item takes 12 — otherwise the dot would vanish under the finger.
  const [kgText, setKgText] = useState<Record<string, string>>({});
  // The height of each row, measured as it is laid out: a drag of one row height moves the exercise one place.
  const rowHeights = useRef<Record<string, number>>({});
  // What is typed in a sprint's distance box as it is typed, the way the kg box keeps its text.
  const [distText, setDistText] = useState<Record<string, string>>({});

  /** The workout's own list, or the plan's session as it stands; plus the 笔记 written about each exercise. */
  const load = useCallback(async (): Promise<{ items: Prescription[]; workoutId: number | null; notes: Record<string, string> }> => {
    if (!current) return { items: [], workoutId: null, notes: {} };
    const data = await loadTraining(db, current.id);
    if (!data) return { items: [], workoutId: null, notes: {} };
    const notes = await listExerciseNotes(db, current.id);
    const workout = await getWorkout(db, data.plan.id, date);
    if (workout?.items?.length) return { items: workout.items, workoutId: workout.id, notes };
    const rows = await listDaySessions(db, current.id, date);
    const planned = plannedDayFor(planDay(data.template, data.plan, date), rows, date, Math.max(0, planWeekOf(data.plan, date)));
    return { items: planned ? planned.session.items.map(({ group: _g, ...p }) => p) : [], workoutId: workout?.id ?? null, notes };
  }, [db, current, date]);

  const { data: loaded, error, reload } = useAsyncLoad<{ items: Prescription[]; workoutId: number | null; notes: Record<string, string> }>({
    enabled: current != null,
    scopeKey: current ? `${current.id}:${date}` : null,
    db,
    load,
  });
  const [edited, setEdited] = useState<Prescription[] | null>(null);
  // 笔记 saved from here, beside the ones that came off the database: the note belongs to the exercise, not the list.
  const [noteEdits, setNoteEdits] = useState<Record<string, string>>({});

  if (error) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <LoadFailed title={tr('训练项没加载出来')} error={error} onRetry={reload} />
      </SafeAreaView>
    );
  }
  if (!loaded) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <Loading />
      </SafeAreaView>
    );
  }

  const workoutId = loaded.workoutId;
  // The list being edited starts from what was loaded; every tap below keeps its own copy.
  const items = edited ?? loaded.items;
  const setItems = (next: (cur: Prescription[]) => Prescription[]) => setEdited(next(items));

  const chosen = items;
  /** 笔记 by exercise code: the saved ones, with what this screen has written since. */
  const notes = { ...loaded.notes, ...noteEdits };

  /** 笔记: writes what the athlete wants to remember about one exercise; an empty note clears it. */
  async function saveNote(code: string, note: string) {
    if (!current) return;
    try {
      await setExerciseNote(db, current.id, code, note);
      setNoteEdits((prev) => ({ ...prev, [code]: note }));
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
      throw e;
    }
  }

  function setField(index: number, field: 'sets' | 'reps', value: string) {
    const n = parseNumber(value);
    setItems((cur) => (cur ? cur.map((p, i) => (i === index ? { ...p, [field]: n == null ? 0 : Math.round(n) } : p)) : cur));
  }

  /** 次 / 秒: the second number of an item is reps by default, or seconds held (3 × 30 秒) when the unit is 秒. */
  function toggleSeconds(index: number) {
    setItems((cur) =>
      (cur ?? []).map((p, i) => {
        if (i !== index) return p;
        if (!p.seconds) return { ...p, seconds: true };
        const { seconds: _s, ...rest } = p;
        return rest;
      }),
    );
  }

  function add(def: ExerciseDef) {
    const preset = fromLibrary(def.code);
    if (!preset) return;
    setItems((cur) => {
      const list = cur ?? [];
      // The same exercise twice would share one set log (the code is its key), so it is only added once.
      if (list.some((p) => p.code === def.code)) return list;
      return [...list, { ...preset, group: groupLetter(list.length) }];
    });
  }

  /** 自己加一个动作: whatever the library does not have, by the name the athlete writes. */
  function addCustom() {
    if (custom.trim() === '') {
      Alert.alert(tr('给这个动作起个名字'), tr('写一个动作库里没有的名字，比如「地雷杆侧向弓步」。'));
      return;
    }
    // A weight, a height or a distance written beside the name is the item's starting point; left blank, both
    // boxes stay as they are (the workout screen still switches and edits them).
    const kg = parseNumber(customKg);
    if (customLoaded && customKg.trim() !== '' && (kg == null || kg <= 0)) {
      Alert.alert(tr('请检查数字'), tr('起始重量填一个大于 0 的数，或者留空。'));
      return;
    }
    const measure = customMeasure ? parseMeasure(customValue, customUnit, customMeasure) : ({ ok: true as const, cm: null });
    if (!measure.ok) {
      Alert.alert(tr('请检查数字'), measure.problem);
      return;
    }
    const preset = customItem(custom, {
      loaded: customLoaded,
      loadKg: customLoaded && kg != null && kg > 0 ? kg : undefined,
      ...(customMeasure === 'height' ? { heightCm: measure.cm ?? undefined } : {}),
      ...(customMeasure === 'distance' ? { distanceCm: measure.cm ?? undefined } : {}),
    });
    if (!preset) return;
    const list = items;
    if (list.some((p) => p.code === preset.code)) {
      Alert.alert(tr('这个动作已经在这节课里'), tr('同一个动作一天只排一次，组数改一下就行。'));
      return;
    }
    setItems((cur) => [...(cur ?? []), { ...preset, group: groupLetter((cur ?? []).length) }]);
    setCustom('');
    setCustomLoaded(false);
    setCustomKg('');
    setCustomMeasure(null);
    setCustomValue('');
    setCustomUnit('cm');
  }

  /** A sprint's distance (m), as typed: blank or a nought leaves the item without one. */
  function setDistance(index: number, code: string, value: string) {
    setDistText((prev) => ({ ...prev, [code]: value }));
    const m = parseNumber(value);
    setItems((cur) =>
      (cur ?? []).map((p, i) => {
        if (i !== index) return p;
        const { distanceM: _old, ...rest } = p;
        return m != null && m > 0 ? { ...rest, distanceM: m } : rest;
      }),
    );
  }

  /** 拖动：the handle reports how far the finger went; one row height is one place, rounded to the nearest row. The list
   * reads A, B, C … down the page, so the letters are handed out again in the new order. */
  function moveBy(index: number, code: string, dy: number) {
    const row = rowHeights.current[code] ?? 48;
    const steps = Math.round(dy / row);
    if (steps === 0) return;
    setItems((cur) => moveItem(cur ?? [], index, index + steps).map((p, i) => ({ ...p, group: groupLetter(i) })));
  }

  /** 负重 / 自重: a lift always takes a bar, everything else can go either way. 自重 drops the starting weight with it. */
  function toggleLoad(index: number) {
    setItems((cur) =>
      (cur ?? []).map((p, i) => {
        if (i !== index || !canToggleLoad(p)) return p;
        if (!isLoaded(p)) return { ...p, loaded: true };
        const { loaded: _loaded, loadKg: _kg, ...rest } = p;
        return rest;
      }),
    );
  }

  /** The weight a loaded item starts at (kg), as typed: blank (or a nought) leaves it without one. */
  function setLoadKg(index: number, code: string, value: string) {
    setKgText((prev) => ({ ...prev, [code]: value }));
    const kg = parseNumber(value);
    setItems((cur) =>
      (cur ?? []).map((p, i) => {
        if (i !== index) return p;
        const { loadKg: _old, ...rest } = p;
        return kg != null && kg > 0 ? { ...rest, loadKg: kg } : rest;
      }),
    );
  }

  async function save() {
    if (!workoutId) {
      Alert.alert(tr('这节课还没开始'), tr('先在训练页点「开始训练」，再改训练项。'));
      return;
    }
    const usable = chosen.filter((p) => p.sets > 0 && p.reps > 0);
    setSaving(true);
    try {
      await setWorkoutItems(db, workoutId, usable.length ? usable.map((p, i) => ({ ...p, group: groupLetter(i) })) : null);
      bumpDbVersion(db);
      router.back();
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    } finally {
      setSaving(false);
    }
  }

  const needle = query.trim().toLowerCase();
  const matches = EXERCISES.filter((e) => !needle || e.name.toLowerCase().includes(needle) || e.code.includes(needle));
  const labels = groupLabels(chosen);


  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('今天的训练项')}</Text>
          <Text style={text.caption}>
            {tr('组数、次数自己填；次数后面的「次」点一下换成「秒」，就是坚持多少秒（平板支撑这种）。负重动作可以写一个起始重量（kg），记到组里时会预填好，其余都是自重（bw）。A1、A2、B1 … 就是分组编号。')}
          </Text>
          {chosen.length === 0 && <Text style={text.muted}>{tr('还没有训练项，从下面挑。')}</Text>}
          {chosen.map((p, i) => (
            <View key={p.code} style={{ gap: 2 }}>
              <View style={styles.row} onLayout={(e) => { rowHeights.current[p.code] = e.nativeEvent.layout.height; }}>
                <DragHandle label={tr('拖动 {name} 调整顺序', { name: p.name })} onMove={(dy) => moveBy(i, p.code, dy)} />
                <Text style={styles.tag}>{labels.get(p.code) ?? groupLetter(i)}</Text>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.name}>{p.name}</Text>
                  <View style={styles.captionRow}>
                    <Text style={text.caption}>
                      {KIND_NAMES[p.kind]}
                      {p.perSide ? tr(' · 每侧') : ''}
                      {itemDefaults(p) ? ` · ${itemDefaults(p)}` : ''}
                    </Text>
                    {(p.distanceM != null || distText[p.code] != null) && (
                      <>
                        <TextInput
                          value={distText[p.code] ?? (p.distanceM != null ? String(p.distanceM) : '')}
                          onChangeText={(v) => setDistance(i, p.code, v)}
                          keyboardType="number-pad"
                          maxLength={4}
                          placeholder="—"
                          placeholderTextColor={colors.textFaint}
                          accessibilityLabel={tr('{name} 的距离（m）', { name: p.name })}
                          style={styles.kg}
                        />
                        <Text style={text.caption}>m</Text>
                      </>
                    )}
                    {canToggleLoad(p) ? (
                      <Chip
                        label={isLoaded(p) ? tr('负重') : tr('自重 bw')}
                        selected={isLoaded(p)}
                        accessibilityLabel={tr('{name} 负重', { name: p.name })}
                        onPress={() => toggleLoad(i)}
                      />
                    ) : (
                      // A strength lift always takes a bar: the 负重 label stays on every row, with nothing to switch.
                      <Chip label={tr('负重')} selected accessibilityLabel={tr('{name} 负重', { name: p.name })} />
                    )}
                    {isLoaded(p) && (
                      <>
                        <TextInput
                          value={kgText[p.code] ?? (p.loadKg != null ? String(p.loadKg) : '')}
                          onChangeText={(v) => setLoadKg(i, p.code, v)}
                          keyboardType="decimal-pad"
                          placeholder="—"
                          placeholderTextColor={colors.textFaint}
                          accessibilityLabel={tr('{name} 的起始重量（kg）', { name: p.name })}
                          style={styles.kg}
                        />
                        <Text style={text.caption}>kg</Text>
                      </>
                    )}
                  </View>
                </View>
                <TextInput
                  value={String(p.sets)}
                  onChangeText={(t) => setField(i, 'sets', t)}
                  keyboardType="number-pad"
                  accessibilityLabel={tr('{name} 组数', { name: p.name })}
                  style={styles.num}
                />
                <Text style={styles.x}>×</Text>
                <TextInput
                  value={String(p.reps)}
                  onChangeText={(t) => setField(i, 'reps', t)}
                  keyboardType="number-pad"
                  accessibilityLabel={tr('{name} 次数', { name: p.name })}
                  style={styles.num}
                />
                {/* 次 / 秒: reps by default, or seconds held (a plank's 3 × 30 秒) — a tap switches the unit. */}
                <Chip
                  label={p.seconds ? tr('秒') : tr('次')}
                  selected={p.seconds === true}
                  accessibilityLabel={tr('{name} 的次数单位（次 / 秒）', { name: p.name })}
                  onPress={() => toggleSeconds(i)}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tr('去掉 {name}', { name: p.name })}
                  onPress={() => setItems((cur) => (cur ?? []).filter((_, j) => j !== i))}
                >
                  <Text style={styles.remove}>✕</Text>
                </Pressable>
              </View>
              <ItemNote name={p.name} note={notes[p.code] ?? ''} onSave={(note) => saveNote(p.code, note)} />
            </View>
          ))}
          <Button label={saving ? tr('保存中') : tr('保存训练项')} onPress={save} busy={saving} disabled={!workoutId} />
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={text.section}>{tr('自己加一个动作')}</Text>
          <Text style={text.caption}>
            {tr('动作库里没有的就自己起个名字加进来；负重、高度、距离现在就能选，也能把数值写下，记到组里时会预填好。')}
          </Text>
          <TextInput
            value={custom}
            onChangeText={setCustom}
            placeholder={tr('动作名，比如「地雷杆侧向弓步」')}
            placeholderTextColor={colors.textFaint}
            accessibilityLabel={tr('自定义动作名')}
            style={styles.search}
          />
          <View style={styles.customRow}>
            <Chip label={tr('自重 bw')} selected={!customLoaded} accessibilityLabel={tr('新动作自重')} onPress={() => setCustomLoaded(false)} />
            <Chip label={tr('负重')} selected={customLoaded} accessibilityLabel={tr('新动作负重')} onPress={() => setCustomLoaded(true)} />
            {customLoaded && (
              <>
                <TextInput
                  value={customKg}
                  onChangeText={setCustomKg}
                  keyboardType="decimal-pad"
                  placeholder="—"
                  placeholderTextColor={colors.textFaint}
                  accessibilityLabel={tr('新动作起始重量（kg）')}
                  style={styles.customNum}
                />
                <Text style={text.caption}>kg</Text>
              </>
            )}
          </View>
          <View style={styles.customRow}>
            <Chip label={tr('不涉及')} selected={customMeasure == null} accessibilityLabel={tr('新动作不量高度距离')} onPress={() => setCustomMeasure(null)} />
            <Chip label={tr('高度')} selected={customMeasure === 'height'} accessibilityLabel={tr('新动作高度')} onPress={() => setCustomMeasure('height')} />
            <Chip label={tr('距离')} selected={customMeasure === 'distance'} accessibilityLabel={tr('新动作距离')} onPress={() => setCustomMeasure('distance')} />
            {customMeasure && (
              <>
                <TextInput
                  value={customValue}
                  onChangeText={setCustomValue}
                  keyboardType="decimal-pad"
                  placeholder="—"
                  placeholderTextColor={colors.textFaint}
                  accessibilityLabel={tr('新动作{name}（{unit}）', { name: measureName(customMeasure), unit: unitName(customUnit) })}
                  style={styles.customNum}
                />
                {MEASURE_UNITS.map((u) => (
                  <Chip key={u} label={unitName(u)} selected={customUnit === u} accessibilityLabel={tr('新动作单位 {unit}', { unit: unitName(u) })} onPress={() => setCustomUnit(u)} />
                ))}
              </>
            )}
          </View>
          <View style={styles.customRow}>
            <Text style={text.caption}>{tr('留空也行：训练页上还能再改。')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={tr('加入自定义动作')} onPress={addCustom} hitSlop={8} style={styles.customAdd}>
              <Text style={styles.plus}>{tr('加入')}</Text>
            </Pressable>
          </View>
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={text.section}>{tr('动作库')}</Text>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={tr('搜动作名，按字母序排')}
            placeholderTextColor={colors.textFaint}
            accessibilityLabel={tr('搜动作')}
            style={styles.search}
          />
          {matches.map((def) => {
            const added = chosen.some((p) => p.code === def.code);
            return (
              <Pressable
                key={def.code}
                accessibilityRole="button"
                accessibilityLabel={tr('加入 {name}', { name: def.name })}
                accessibilityState={{ selected: added }}
                onPress={() => add(def)}
                style={[styles.lib, added && styles.libOn]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.name}>{def.name}</Text>
                  <Text style={text.caption}>
                    {KIND_NAMES[def.kind]}
                    {def.perSide ? tr(' · 每侧') : ''} · {def.loaded ? tr('负重') : tr('自重 bw')} · {formatPrescription(def)}
                  </Text>
                </View>
                <Text style={[styles.plus, added && { color: colors.good }]}>{added ? '✓' : '＋'}</Text>
              </Pressable>
            );
          })}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  tag: { color: colors.textMuted, fontSize: 12, width: 26 },
  name: { color: colors.text, fontSize: 14, fontWeight: '600' },
  num: { width: 44, height: 38, borderRadius: radius.row, backgroundColor: colors.surfaceRaised, color: colors.text, textAlign: 'center' },
  x: { color: colors.textMuted, fontSize: 14 },
  remove: { color: colors.textMuted, fontSize: 16, paddingHorizontal: 6 },
  search: { height: 40, borderRadius: radius.row, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: 12 },
  captionRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  kg: { width: 56, height: 32, borderRadius: 10, backgroundColor: colors.surfaceRaised, color: colors.text, textAlign: 'center', paddingHorizontal: 6, fontSize: 14 },
  customRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  customNum: { width: 68, height: 36, borderRadius: radius.row, backgroundColor: colors.surfaceRaised, color: colors.text, textAlign: 'center', paddingHorizontal: 8 },
  customAdd: { marginLeft: 'auto', paddingHorizontal: 6, paddingVertical: 4 },
  lib: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  libOn: { opacity: 0.6 },
  plus: { color: colors.accent, fontSize: 18, width: 22, textAlign: 'center' },
});

