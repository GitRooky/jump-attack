import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { ScoreScale } from '@/components/ScoreScale';
import { Button, Chip } from '@/components/ui';
import { deleteInjury, saveInjury } from '@/db/injury';
import { addDays, shortDate, type ISODate } from '@/domain/dates';
import {
  IMPACT_NAMES,
  INJURY_SITES,
  INJURY_WINDOW_DAYS,
  KIND_NAMES,
  ONSET_NAMES,
  PAIN_HINT,
  PAIN_LIMIT,
  painProblem,
  siteName,
  type InjuryEntry,
  type InjuryImpact,
  type InjuryKind,
  type InjuryOnset,
  type InjurySite,
} from '@/domain/injury';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { bumpDbVersion } from '@/state/dbCache';
import { colors, text } from '@/theme';

const IMPACTS: InjuryImpact[] = [0, 1, 2, 3];
const ONSETS: InjuryOnset[] = ['acute', 'overuse'];
const COLOR = colors.warn;

/** The record being added or changed: the row it came from (null for a new one) and what the box holds. */
type Draft = {
  of: { date: ISODate; kind: InjuryKind; site: InjurySite } | null;
  site: InjurySite;
  pain: number | null;
  impact: InjuryImpact;
  onset: InjuryOnset;
};

/**
 * 伤病清单: the injury records as rows, each added one at a time and edited or deleted on the row itself — body site,
 * pain 0–10, how much it changes training and how it came on (OSTRC's shape, domain/injury.ts). Everything is written
 * to the same `injury` table the advice, the workout screen and the 历史 trend read, and `onChange` reloads the screen
 * that shows this list. The training tab shows the last week (`all` off); a site's own history page shows every record
 * (`all` on, `showSite` off, with that site as the one a new record starts on).
 */
export function InjuryList({
  entries,
  today,
  onChange,
  all = false,
  showSite = true,
  addSite,
}: {
  entries: InjuryEntry[];
  today: ISODate;
  onChange: () => void;
  /** Every record the list is given, not only the last week's. */
  all?: boolean;
  /** Whether a row names its body site — left off on a site's own page, where the rows say how it was taken instead. */
  showSite?: boolean;
  /** The site a new record starts on; the first site with no record yet when left out. */
  addSite?: InjurySite;
}) {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const from = addDays(today, -INJURY_WINDOW_DAYS);
  const rows = entries
    .filter((e) => all || (e.date >= from && e.date <= today))
    .sort((a, b) => (a.date === b.date ? (a.site === b.site ? (a.kind === b.kind ? 0 : a.kind === 'session' ? -1 : 1) : a.site < b.site ? -1 : 1) : a.date < b.date ? 1 : -1));

  function edit(e: InjuryEntry) {
    setProblem(null);
    setDraft({ of: { date: e.date, kind: e.kind, site: e.site }, site: e.site, pain: e.pain, impact: e.impact, onset: e.onset });
  }

  /** 加一个部位: today's session, on the site given (a site's own page) or the first site with no record yet. */
  function add() {
    setProblem(null);
    const used = new Set(rows.map((e) => e.site));
    const site = addSite ?? INJURY_SITES.find((s) => !used.has(s.code))?.code ?? 'other';
    setDraft({ of: null, site, pain: null, impact: 0, onset: 'overuse' });
  }

  async function write() {
    if (!current || !draft || saving) return;
    if (draft.pain == null) return setProblem(tr('先选现在最疼几分'));
    const why = painProblem(draft.pain);
    if (why) return setProblem(why);
    setSaving(true);
    setProblem(null);
    try {
      const of = draft.of;
      // A site changed on an existing record: the old one goes and the new one takes its place (one record per site
      // and day, so nothing is counted twice).
      if (of && of.site !== draft.site) await deleteInjury(db, current.id, of);
      await saveInjury(db, current.id, {
        date: of?.date ?? today,
        kind: of?.kind ?? 'session',
        site: draft.site,
        pain: draft.pain,
        impact: draft.impact,
        onset: draft.onset,
      });
      bumpDbVersion(db);
      setDraft(null);
      onChange();
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    } finally {
      setSaving(false);
    }
  }

  function remove(e: InjuryEntry) {
    const label = `${shortDate(e.date)} · ${siteName(e.site)} · ${tr('{pain} 分', { pain: e.pain })}`;
    Alert.alert(tr('删掉这条伤病？'), tr('{label}，删掉之后训练建议和伤病走势都跟着变。', { label }), [
      { text: tr('取消'), style: 'cancel' },
      {
        text: tr('删掉'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            if (!current) return;
            try {
              await deleteInjury(db, current.id, e);
              bumpDbVersion(db);
              onChange();
            } catch (err) {
              Alert.alert(tr('保存失败'), String(err));
            }
          })();
        },
      },
    ]);
  }

  if (draft) {
    return (
      <View style={{ gap: 10 }}>
        <Text style={styles.label}>{tr('部位')}</Text>
        <View style={styles.chips}>
          {INJURY_SITES.map((s) => (
            <Chip key={s.code} label={s.name} selected={draft.site === s.code} onPress={() => setDraft({ ...draft, site: s.code })} color={COLOR} />
          ))}
        </View>
        <ScoreScale
          label={tr('现在最疼几分')}
          value={draft.pain}
          onPick={(pain) => setDraft({ ...draft, pain })}
          hint={tr(PAIN_HINT)}
          warnAbove={PAIN_LIMIT}
        />
        <Text style={styles.label}>{tr('对训练的影响')}</Text>
        <View style={styles.chips}>
          {IMPACTS.map((i) => (
            <Chip key={i} label={IMPACT_NAMES[i]} selected={draft.impact === i} onPress={() => setDraft({ ...draft, impact: i })} color={COLOR} />
          ))}
        </View>
        <Text style={styles.label}>{tr('怎么来的')}</Text>
        <View style={styles.chips}>
          {ONSETS.map((o) => (
            <Chip key={o} label={ONSET_NAMES[o]} selected={draft.onset === o} onPress={() => setDraft({ ...draft, onset: o })} color={COLOR} />
          ))}
        </View>
        {problem && <Text style={styles.problem}>{problem}</Text>}
        <View style={styles.actions}>
          <Button label={saving ? tr('保存中') : tr('保存')} accessibilityLabel={tr('保存这条伤病')} onPress={() => void write()} busy={saving} style={{ flex: 1 }} />
          <Button label={tr('取消')} accessibilityLabel={tr('取消这条伤病')} variant="ghost" onPress={() => setDraft(null)} style={{ flex: 1 }} />
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 6 }}>
      {rows.length === 0 && <Text style={text.muted}>{tr('最近一周没有伤病记录。加一个部位，明天的训练会按它调整。')}</Text>}
      {rows.map((e) => (
        <View key={`${e.date}-${e.kind}-${e.site}`} style={styles.row}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.rowTitle}>
              {shortDate(e.date)} · {showSite ? `${siteName(e.site)} · ` : `${KIND_NAMES[e.kind]} · `}
              {tr('{pain} 分', { pain: e.pain })}
            </Text>
            <Text style={text.caption}>
              {IMPACT_NAMES[e.impact]} · {ONSET_NAMES[e.onset]}
              {showSite && e.kind === 'morning' ? ` · ${tr('次日早上')}` : ''}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('改 {site} {date} 这条伤病', { site: siteName(e.site), date: shortDate(e.date) })} hitSlop={8} onPress={() => edit(e)}>
            <Text style={styles.act}>{tr('改')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('删掉 {site} {date} 这条伤病', { site: siteName(e.site), date: shortDate(e.date) })} hitSlop={8} onPress={() => remove(e)}>
            <Text style={styles.gone}>{tr('删掉')}</Text>
          </Pressable>
        </View>
      ))}
      <Pressable accessibilityRole="button" accessibilityLabel={tr('加一个伤病部位')} onPress={add} hitSlop={8}>
        <Text style={styles.add}>{tr('＋ 加一个部位')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  rowTitle: { color: colors.textSoft, fontSize: 13, fontVariant: ['tabular-nums'] },
  act: { color: colors.accent, fontSize: 13 },
  gone: { color: colors.warn, fontSize: 13 },
  add: { color: colors.accent, fontSize: 14, paddingVertical: 4 },
  label: { color: colors.text, fontSize: 14, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  problem: { color: colors.warn, fontSize: 13 },
  actions: { flexDirection: 'row', gap: 10 },
});
