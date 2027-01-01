import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card } from '@/components/ui';
import { LATEST_VERSION } from '@/db/migrations';
import { describeBackup, parseBackupObject } from '@/domain/backup';
import { toISODateTime } from '@/domain/dates';
import { tr } from '@/i18n';
import type { AthleteSummary, Team } from '@/sync/client';
import { useSync } from '@/state/sync';
import { colors, text } from '@/theme';

/** When a teammate last synced, in the words the rest of the app uses. */
function when(iso: string | null): string {
  if (!iso) return tr('还没同步过');
  return tr('上次同步：{when}', { when: toISODateTime(new Date(iso)) });
}

/**
 * Teams on the server: a coach creates one and shares its invite code; an athlete joins with that code, which is what
 * lets the coach read their data. Nothing here touches the phone's own database.
 */
export default function RosterScreen() {
  const sync = useSync();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [athletes, setAthletes] = useState<AthleteSummary[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<{ accountId: string; summary: string } | null>(null);
  const accountId = sync.account?.id ?? null;
  const { roster } = sync;

  /** Read the roster again: after a team change, or when the screen opens on a signed-in account. */
  const reload = useCallback(async () => {
    if (!accountId) return;
    const result = await roster();
    if (result.ok) {
      setAthletes(result.athletes);
      return;
    }
    setProblem(result.problem);
  }, [accountId, roster]);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    void roster().then((result) => {
      if (cancelled) return;
      if (result.ok) setAthletes(result.athletes);
      else setProblem(result.problem);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, roster]);

  const act = useCallback(
    async (key: string, run: () => Promise<string | null>) => {
      if (busy) return;
      setBusy(key);
      setProblem(null);
      try {
        const failed = await run();
        setProblem(failed);
        if (!failed) await reload();
      } finally {
        setBusy(null);
      }
    },
    [busy, reload],
  );

  const look = useCallback(
    async (athlete: AthleteSummary) => {
      setOpen(null);
      const result = await sync.athleteBackup(athlete.accountId);
      if (!result.ok) {
        setProblem(result.problem);
        return;
      }
      const parsed = parseBackupObject(result.data, LATEST_VERSION);
      setOpen({ accountId: athlete.accountId, summary: parsed.ok ? describeBackup(parsed.backup) : parsed.problem });
    },
    [sync],
  );

  if (!sync.configured) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <View style={styles.content}>
          <Card>
            <Text style={text.body}>{tr('云端还没接好：先用备份文件保存数据，换手机时用它恢复。')}</Text>
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  if (!sync.account) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <View style={styles.content}>
          <Card style={{ gap: 10 }}>
            <Text style={text.body}>{tr('登录后才能建队或加入教练的队伍。')}</Text>
            <Button label={tr('去登录')} onPress={() => router.push('/backup')} />
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  const coaching = sync.teams.filter((t) => t.role === 'coach');
  const coachedBy = sync.teams.filter((t) => t.role === 'athlete');

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={text.section}>{tr('我带的队')}</Text>
          <Card style={{ gap: 10 }}>
            {coaching.length === 0 && <Text style={text.caption}>{tr('还没有队伍。起个名字就能开始带人。')}</Text>}
            {coaching.map((team) => (
              <TeamRow key={team.id} team={team} busy={busy} onRotate={() => act(`rotate:${team.id}`, () => sync.rotateInvite(team.id))} />
            ))}
            <TextInput
              accessibilityLabel={tr('队伍名称')}
              value={name}
              onChangeText={setName}
              placeholder={tr('队伍名称')}
              placeholderTextColor={colors.textFaint}
              style={styles.input}
            />
            <Button
              label={tr('创建队伍')}
              onPress={() =>
                act('create', async () => {
                  const failed = await sync.createTeam(name);
                  if (!failed) setName('');
                  return failed;
                })
              }
              busy={busy === 'create'}
              disabled={name.trim().length === 0 || busy != null}
            />
          </Card>

          <Text style={[text.section, { paddingTop: 8 }]}>{tr('我的教练')}</Text>
          <Card style={{ gap: 10 }}>
            {coachedBy.length === 0 && <Text style={text.caption}>{tr('还没加入任何队伍：输入教练给的邀请码就加入。')}</Text>}
            {coachedBy.map((team) => (
              <TeamRow key={team.id} team={team} busy={busy} onLeave={() => act(`leave:${team.id}`, () => sync.leaveTeam(team.id))} />
            ))}
            <TextInput
              accessibilityLabel={tr('邀请码')}
              value={code}
              onChangeText={setCode}
              placeholder={tr('邀请码')}
              placeholderTextColor={colors.textFaint}
              autoCapitalize="characters"
              style={styles.input}
            />
            <Button
              label={tr('加入队伍')}
              variant="secondary"
              onPress={() =>
                act('join', async () => {
                  const failed = await sync.joinTeam(code);
                  if (!failed) setCode('');
                  return failed;
                })
              }
              busy={busy === 'join'}
              disabled={code.trim().length === 0 || busy != null}
            />
            <Text style={text.caption}>{tr('加入后，这位教练能看到你同步到云端的测试和训练数据。退出队伍就收回这个权限。')}</Text>
          </Card>

          {coaching.length > 0 && (
            <>
              <Text style={[text.section, { paddingTop: 8 }]}>{tr('队员')}</Text>
              <Card style={{ gap: 10 }}>
                {athletes.length === 0 && <Text style={text.caption}>{tr('还没有队员。把邀请码发给运动员，让他们在自己的手机上加入。')}</Text>}
                {athletes.map((athlete) => (
                  <View key={athlete.accountId} style={styles.athlete}>
                    <View style={{ flex: 1 }}>
                      <Text style={text.body}>{athlete.name}</Text>
                      <Text style={text.caption}>{`${athlete.teamName} · ${when(athlete.latest?.updatedAt ?? null)}`}</Text>
                      {open?.accountId === athlete.accountId && <Text style={styles.summary}>{tr('最近一次同步：{summary}', { summary: open.summary })}</Text>}
                    </View>
                    <Button label={tr('查看数据')} variant="ghost" onPress={() => void look(athlete)} disabled={!athlete.latest} />
                  </View>
                ))}
              </Card>
            </>
          )}

          {problem && <Text style={styles.problem}>{problem}</Text>}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function TeamRow({ team, busy, onRotate, onLeave }: { team: Team; busy: string | null; onRotate?: () => void; onLeave?: () => void }) {
  return (
    <View style={styles.team}>
      <Text style={text.body}>{team.name}</Text>
      {team.inviteCode && <Text style={styles.code}>{tr('邀请码：{code}', { code: team.inviteCode })}</Text>}
      {onRotate && <Button label={tr('换一个邀请码')} variant="ghost" onPress={onRotate} busy={busy === `rotate:${team.id}`} />}
      {onLeave && <Button label={tr('退出队伍')} variant="ghost" onPress={onLeave} busy={busy === `leave:${team.id}`} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  input: { height: 48, borderRadius: 12, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: 14, fontSize: 16 },
  problem: { color: colors.warn, fontSize: 13 },
  team: { gap: 8 },
  athlete: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  code: { color: colors.text, fontSize: 15, fontWeight: '600', letterSpacing: 1 },
  summary: { color: colors.text, fontSize: 13, paddingTop: 4 },
});
