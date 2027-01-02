import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DragHandle } from '@/components/DragHandle';
import { ItemNote } from '@/components/ItemNote';
import { Button, Card, Chip, LoadFailed, Loading } from '@/components/ui';
import { ScoreScale } from '@/components/ScoreScale';
import { listExerciseNotes, setExerciseNote } from '@/db/notes';
import { deleteDaySession, listDaySessions, saveDaySession, saveSessionTemplate } from '@/db/sessions';
import { parseNumber } from '@/domain/entry';
import { EXERCISES, canToggleLoad, customItem, fromLibrary, type ExerciseDef } from '@/domain/exercises';
import { sessionLoad } from '@/domain/load';
import { MEASURE_UNITS, measureName, parseMeasure, unitName, type MeasureKind, type MeasureUnit } from '@/domain/measures';
import { formatPrescription, formatSets, isLoaded, itemDefaults, KIND_NAMES, planDay, type Prescription } from '@/domain/plan';
import { SESSION_LETTERS, asDaySession, groupLabels, moveItem, nextGroupLetter, sessionProblem, type SessionDef } from '@/domain/sessionPlan';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { bumpDbVersion } from '@/state/dbCache';
import { loadTraining } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, text } from '@/theme';

type Draft = { name: string; focus: string; items: Prescription[]; rpe: number | null; minutes: number | null };

/**
 * 一节课的内容: its name, what it trains, and its exercises — each in a 环节 block (A, B, C …), so an exercise reads
 * A1, A2, B1 like the athlete's paper log. The day's sessions can be deleted or kept here, and saved as a template
 * (session_template) to put on any other day.
 */
export default function SessionEdit() {
  const { date, id, fresh } = useLocalSearchParams<{ date: string; id?: string; fresh?: string }>();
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
  const [picking, setPicking] = useState(false);
  // 环节字母 (A, B, C …): a tap on a row's letter opens the whole set to pick from, instead of stepping A → B → C.
  const [letterFor, setLetterFor] = useState<string | null>(null);
  // What is typed in a loaded item's kg box as it is typed: "12." is not a number yet, so the box keeps the text while
  // the item takes 12 — otherwise the dot would vanish under the finger.
  const [kgText, setKgText] = useState<Record<string, string>>({});
  // The height of each row, measured as it is laid out: a drag of one row height moves the exercise one place.
  const rowHeights = useRef<Record<string, number>>({});
  // What is typed in a sprint's distance box as it is typed, the way the kg box keeps its text.
  const [distText, setDistText] = useState<Record<string, string>>({});
  const [edited, setEdited] = useState<Draft | null>(null);
  // 笔记 saved from here, beside the ones that came off the database: the note belongs to the exercise, not the draft.
  const [noteEdits, setNoteEdits] = useState<Record<string, string>>({});

  /**
   * What this session starts from: its saved content, or a blank page; plus the codes another session of the day has,
   * and the plan's session to put on the day first when a new one joins a day that still followed the plan.
   */
  const load = useCallback(async (): Promise<{ draft: Draft; taken: string[]; seed: SessionDef | null; notes: Record<string, string> }> => {
    const rows = await listDaySessions(db, current!.id, date);
    const row = id ? rows.find((r) => String(r.id) === id) : undefined;
    const taken = rows.filter((r) => String(r.id) !== id).flatMap((r) => r.items.map((p) => p.code));
    let seed: SessionDef | null = null;
    if (!row && rows.length === 0) {
      const data = await loadTraining(db, current!.id);
      const planned = data ? planDay(data.template, data.plan, date) : null;
      seed = planned && planned.goal !== 'test' ? asDaySession(planned.session) : null;
    }
    return {
      draft: {
        name: row?.name ?? tr('第 {n} 节课', { n: rows.length + 1 }),
        focus: row?.focus ?? '',
        items: row?.items ?? [],
        rpe: row?.rpe ?? null,
        minutes: row?.minutes ?? null,
      },
      taken,
      seed,
      notes: await listExerciseNotes(db, current!.id),
    };
  }, [db, current, date, id]);

  const { data: loaded, error, reload } = useAsyncLoad<{ draft: Draft; taken: string[]; seed: SessionDef | null; notes: Record<string, string> }>({
    enabled: current != null,
    scopeKey: current ? `${current.id}:${date}:${id ?? 'new'}` : null,
    db,
    load,
  });

  if (error) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <LoadFailed title={tr('这节课没加载出来')} error={error} onRetry={reload} />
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

  const draft = edited ?? loaded.draft;
  const setDraft = (next: (cur: Draft) => Draft) => setEdited(next(draft));
  const labels = groupLabels(draft.items);
  const isNew = !id || fresh === '1';
  /** The exercises another session of the same day already has; the set log is keyed by code, so one code, one card. */
  const taken = loaded.taken;
  /** The plan's session to put on the day first, when a new one joins a day that still followed the plan. */
  const seed = loaded.seed;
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
    setDraft((cur) => ({
      ...cur,
      items: cur.items.map((p, i) => (i === index ? { ...p, [field]: n == null ? 0 : Math.round(n) } : p)),
    }));
  }

  /** 次 / 秒: the second number of an item is reps by default, or seconds held (3 × 30 秒) when the unit is 秒. */
  function toggleSeconds(index: number) {
    setDraft((cur) => ({
      ...cur,
      items: cur.items.map((p, i) => {
        if (i !== index) return p;
        if (!p.seconds) return { ...p, seconds: true };
        const { seconds: _s, ...rest } = p;
        return rest;
      }),
    }));
  }

  /** A sprint's distance (m), as typed: blank or a nought leaves the item without one. */
  function setDistance(index: number, code: string, value: string) {
    setDistText((prev) => ({ ...prev, [code]: value }));
    const m = parseNumber(value);
    setDraft((cur) => ({
      ...cur,
      items: cur.items.map((p, i) => {
        if (i !== index) return p;
        const { distanceM: _old, ...rest } = p;
        return m != null && m > 0 ? { ...rest, distanceM: m } : rest;
      }),
    }));
  }

  /** 拖动：the handle reports how far the finger went; one row height is one place, rounded to the nearest row. */
  function moveBy(index: number, code: string, dy: number) {
    const row = rowHeights.current[code] ?? 48;
    const steps = Math.round(dy / row);
    if (steps === 0) return;
    setDraft((cur) => ({ ...cur, items: moveItem(cur.items, index, index + steps) }));
  }

  /** Puts an exercise in the block letter picked from the row its letter opens: A, B, C … */
  function setLetter(index: number, letter: string) {
    setDraft((cur) => ({ ...cur, items: cur.items.map((p, i) => (i === index ? { ...p, group: letter } : p)) }));
  }

  function addItem(def: ExerciseDef) {
    const preset = fromLibrary(def.code);
    if (!preset) return;
    // One exercise once a day: the set log is keyed by the exercise's code, so two of them would share one log.
    if (draft.items.some((p) => p.code === def.code)) {
      Alert.alert(tr('这个动作已经在这节课里'), tr('同一个动作一天只排一次，组数改一下就行。'));
      return;
    }
    if (taken.includes(def.code)) {
      Alert.alert(tr('今天另一节课已经有这个动作'), tr('同一个动作一天只排一次：把它加到那节课里，或者从那边删掉再来。'));
      return;
    }
    setDraft((cur) => ({ ...cur, items: [...cur.items, { ...preset, group: nextGroupLetter(cur.items) }] }));
  }

  function removeItem(index: number) {
    setDraft((cur) => ({ ...cur, items: cur.items.filter((_, i) => i !== index) }));
  }

  /** 自己加一个动作: whatever the library does not have, by the name the athlete writes. */
  function addCustomItem() {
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
    if (draft.items.some((p) => p.code === preset.code)) {
      Alert.alert(tr('这个动作已经在这节课里'), tr('同一个动作一天只排一次，组数改一下就行。'));
      return;
    }
    if (taken.includes(preset.code)) {
      Alert.alert(tr('今天另一节课已经有这个动作'), tr('同一个动作一天只排一次：把它加到那节课里，或者从那边删掉再来。'));
      return;
    }
    setDraft((cur) => ({ ...cur, items: [...cur.items, { ...preset, group: nextGroupLetter(cur.items) }] }));
    setCustom('');
    setCustomLoaded(false);
    setCustomKg('');
    setCustomMeasure(null);
    setCustomValue('');
    setCustomUnit('cm');
  }

  /** 负重 / 自重: a lift always takes a bar, everything else can go either way. 自重 drops the starting weight with it. */
  function toggleLoad(index: number) {
    setDraft((cur) => ({
      ...cur,
      items: cur.items.map((p, i) => {
        if (i !== index || !canToggleLoad(p)) return p;
        if (!isLoaded(p)) return { ...p, loaded: true };
        const { loaded: _loaded, loadKg: _kg, ...rest } = p;
        return rest;
      }),
    }));
  }

  /** The weight a loaded item starts at (kg), as typed: blank (or a nought) leaves it without one. */
  function setLoadKg(index: number, code: string, value: string) {
    setKgText((prev) => ({ ...prev, [code]: value }));
    const kg = parseNumber(value);
    setDraft((cur) => ({
      ...cur,
      items: cur.items.map((p, i) => {
        if (i !== index) return p;
        const { loadKg: _old, ...rest } = p;
        return kg != null && kg > 0 ? { ...rest, loadKg: kg } : rest;
      }),
    }));
  }

  /** Writes the day's session; null when the session can't be saved yet. */
  async function persist(): Promise<number | null> {
    const problem = sessionProblem(draft.name, draft.items);
    if (problem) {
      Alert.alert(tr('还不能保存'), problem);
      return null;
    }
    // A new session on a day still following the plan joins the plan's session rather than replacing it.
    if (isNew && seed) await saveDaySession(db, current!.id, date, seed);
    return saveDaySession(db, current!.id, date, {
      ...(isNew ? {} : { id: Number(id) }),
      name: draft.name.trim(),
      focus: draft.focus.trim(),
      items: draft.items,
      rpe: draft.rpe,
      minutes: draft.minutes,
    });
  }

  async function save(then?: 'template') {
    if (saving) return;
    setSaving(true);
    try {
      const saved = await persist();
      if (saved == null) return;
      if (then === 'template') {
        await saveSessionTemplate(db, current!.id, { name: draft.name.trim(), focus: draft.focus.trim(), items: draft.items });
        bumpDbVersion(db);
        Alert.alert(tr('存为模版了'), tr('「{name}」进了「我的模版」，哪天都能套用；它跟着备份文件走，另一台设备恢复后也在。', { name: draft.name.trim() }));
      }
      bumpDbVersion(db);
      router.back();
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    } finally {
      setSaving(false);
    }
  }

  function remove() {
    if (isNew) return;
    Alert.alert(tr('删掉这节课？'), tr('「{name}」从这天去掉，已经记下的组数还在。', { name: draft.name }), [
      { text: tr('取消'), style: 'cancel' },
      {
        text: tr('删除'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteDaySession(db, current!.id, Number(id));
              bumpDbVersion(db);
              router.back();
            } catch (e) {
              Alert.alert(tr('没能删除'), String(e));
            }
          })();
        },
      },
    ]);
  }

  const needle = query.trim().toLowerCase();
  const matches = EXERCISES.filter((e) => !needle || e.name.toLowerCase().includes(needle) || e.code.includes(needle));

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Card style={{ gap: 10 }}>
          <TextInput
            value={draft.name}
            onChangeText={(v) => setDraft((cur) => ({ ...cur, name: v }))}
            placeholder={tr('课的名字，比如「力量」「田径」')}
            placeholderTextColor={colors.textFaint}
            accessibilityLabel={tr('这节课的名字')}
            style={styles.name}
          />
          <TextInput
            value={draft.focus}
            onChangeText={(v) => setDraft((cur) => ({ ...cur, focus: v }))}
            placeholder={tr('这节课练什么，比如「下肢力量 + 起跳」')}
            placeholderTextColor={colors.textFaint}
            accessibilityLabel={tr('这节课练什么')}
            style={styles.focus}
          />
          <Text style={text.caption}>
            {tr('点字母展开，选这个动作放到哪个环节（A、B、C…）：同一个环节里的动作编号 A1、A2，下一个环节 B1、B2。一天可以排好几节课。')}
          </Text>
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('这节课的负荷')}</Text>
          <Text style={text.caption}>{tr('RPE × 时长就是这节课的负荷；练完在训练页也会问一次，这里随时能改。')}</Text>
          <ScoreScale
            label={tr('整节课多累（RPE）')}
            value={draft.rpe}
            onPick={(n) => setDraft((cur) => ({ ...cur, rpe: cur.rpe === n ? null : n }))}
            hint={tr('0 很轻松 · 10 用尽全力')}
          />
          <View style={styles.minutesRow}>
            <Text style={text.body}>{tr('训练时长')}</Text>
            <TextInput
              value={draft.minutes != null ? String(draft.minutes) : ''}
              onChangeText={(v) => setDraft((cur) => ({ ...cur, minutes: parseNumber(v) }))}
              keyboardType="number-pad"
              placeholder="—"
              placeholderTextColor={colors.textFaint}
              accessibilityLabel={tr('这节课的训练时长（分钟）')}
              style={styles.minutesInput}
            />
            <Text style={text.muted}>{tr('分钟')}</Text>
          </View>
          {sessionLoad(draft.minutes, draft.rpe) != null && (
            <Text style={text.caption}>{tr('这节负荷 {load}（RPE × 分钟）', { load: Math.round(sessionLoad(draft.minutes, draft.rpe)!) })}</Text>
          )}
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('这节课的动作')}</Text>
          <Text style={text.caption}>{tr('组数 × 次数；次数后面的「次」点一下换成「秒」，就是坚持多少秒（平板支撑这种）。')}</Text>
          {draft.items.length === 0 && <Text style={text.muted}>{tr('还没有动作，从下面挑。')}</Text>}
          {draft.items.map((p, i) => (
            <View key={p.code} style={{ gap: 6 }}>
              <View style={styles.row} onLayout={(e) => { rowHeights.current[p.code] = e.nativeEvent.layout.height; }}>
                <DragHandle label={tr('拖动 {name} 调整顺序', { name: p.name })} onMove={(dy) => moveBy(i, p.code, dy)} />
                <Chip
                  label={p.group ?? 'A'}
                  selected
                  accessibilityLabel={tr('{name} 的环节（点开换）', { name: p.name })}
                  onPress={() => setLetterFor(letterFor === p.code ? null : p.code)}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={text.body}>
                    {labels.get(p.code) ?? p.group ?? ''} · {p.name}
                  </Text>
                  <View style={styles.captionRow}>
                    <Text style={text.caption}>
                      {p.distanceM != null || distText[p.code] != null ? formatSets(p) : formatPrescription(p)}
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
                      // A strength lift always takes a bar: the label stays, the tap has nothing to change.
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
                  onChangeText={(v) => setField(i, 'sets', v)}
                  keyboardType="number-pad"
                  accessibilityLabel={tr('{name} 的组数', { name: p.name })}
                  style={styles.num}
                />
                <Text style={text.muted}>×</Text>
                <TextInput
                  value={String(p.reps)}
                  onChangeText={(v) => setField(i, 'reps', v)}
                  keyboardType="number-pad"
                  accessibilityLabel={tr('{name} 的次数', { name: p.name })}
                  style={styles.num}
                />
                {/* 次 / 秒: reps by default, or seconds held (a plank's 3 × 30 秒) — a tap switches the unit. */}
                <Chip
                  label={p.seconds ? tr('秒') : tr('次')}
                  selected={p.seconds === true}
                  accessibilityLabel={tr('{name} 的次数单位（次 / 秒）', { name: p.name })}
                  onPress={() => toggleSeconds(i)}
                />
                <Pressable accessibilityRole="button" accessibilityLabel={tr('去掉{name}', { name: p.name })} onPress={() => removeItem(i)} hitSlop={8}>
                  <Text style={styles.remove}>{tr('去掉')}</Text>
                </Pressable>
              </View>
              <ItemNote name={p.name} note={notes[p.code] ?? ''} onSave={(note) => saveNote(p.code, note)} />
              {letterFor === p.code && (
                <View style={styles.letterRow}>
                  <Text style={text.caption}>{tr('放到哪个环节：')}</Text>
                  {SESSION_LETTERS.map((l) => (
                    <Chip
                      key={l}
                      label={l}
                      selected={(p.group ?? 'A') === l}
                      accessibilityLabel={tr('把 {name} 放到 {letter} 环节', { name: p.name, letter: l })}
                      onPress={() => {
                        setLetter(i, l);
                        setLetterFor(null);
                      }}
                    />
                  ))}
                </View>
              )}
            </View>
          ))}
          <View style={styles.actions}>
            <Button label={picking ? tr('收起动作库') : tr('＋ 加动作')} variant="secondary" onPress={() => setPicking((v) => !v)} style={{ flex: 1 }} />
            <Button label={saving ? tr('保存中') : tr('保存')} onPress={() => void save()} busy={saving} style={{ flex: 1 }} />
          </View>
          <Button label={tr('存为模版')} variant="secondary" onPress={() => void save('template')} busy={saving} />
          {!isNew && <Button label={tr('删除这节课')} variant="ghost" onPress={remove} />}
        </Card>

        {picking && (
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
            <Text style={text.section}>{tr('自己加一个动作')}</Text>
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
              <Text style={text.caption}>{tr('动作库里没有的就自己起个名字加进来，数值留空也行：训练页上还能再改。')}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={tr('加入自定义动作')} onPress={addCustomItem} hitSlop={8} style={styles.customAdd}>
                <Text style={styles.plus}>{tr('加入')}</Text>
              </Pressable>
            </View>
            {matches.map((def) => {
              const inThis = draft.items.some((p) => p.code === def.code);
              const elsewhere = taken.includes(def.code);
              return (
                <Pressable
                  key={def.code}
                  accessibilityRole="button"
                  accessibilityLabel={tr('加入 {name}', { name: def.name })}
                  accessibilityState={{ selected: inThis }}
                  onPress={() => addItem(def)}
                  style={[styles.lib, (inThis || elsewhere) && styles.libOn]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.libName}>{def.name}</Text>
                    <Text style={text.caption}>
                      {KIND_NAMES[def.kind]}
                      {def.perSide ? tr(' · 每侧') : ''} · {isLoaded(def) ? tr('负重') : tr('自重 bw')} · {formatPrescription(def)}
                      {elsewhere ? tr(' · 今天另一节课已有') : ''}
                    </Text>
                  </View>
                  <Text style={[styles.plus, inThis && { color: colors.good }]}>{inThis ? '✓' : elsewhere ? '·' : '＋'}</Text>
                </Pressable>
              );
            })}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 16 },
  name: { color: colors.text, fontSize: 18, fontWeight: '700', paddingVertical: 6 },
  focus: { color: colors.text, fontSize: 15, paddingVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  num: { color: colors.text, fontSize: 16, width: 40, textAlign: 'center', paddingVertical: 4 },
  captionRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  letterRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, paddingLeft: 4 },
  minutesRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  minutesInput: { width: 72, color: colors.text, fontSize: 16, textAlign: 'center', paddingVertical: 4, borderRadius: 12, backgroundColor: colors.surfaceRaised },
  customRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  customNum: { width: 68, height: 36, borderRadius: 12, backgroundColor: colors.surfaceRaised, color: colors.text, textAlign: 'center', paddingHorizontal: 8 },
  kg: { width: 56, height: 32, borderRadius: 10, backgroundColor: colors.surfaceRaised, color: colors.text, textAlign: 'center', paddingHorizontal: 6, fontSize: 14 },
  customAdd: { marginLeft: 'auto', paddingHorizontal: 6, paddingVertical: 4 },
  remove: { color: colors.warn, fontSize: 13 },
  actions: { flexDirection: 'row', gap: 10 },
  search: { color: colors.text, fontSize: 15, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  lib: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  libOn: { opacity: 0.6 },
  libName: { color: colors.text, fontSize: 15 },
  plus: { color: colors.accent, fontSize: 18 },
});
