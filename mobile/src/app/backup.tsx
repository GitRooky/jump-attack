import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card } from '@/components/ui';
import { exportBackup, restoreBackup } from '@/db/backup';
import { LATEST_VERSION } from '@/db/migrations';
import { agoText, describeBackup, exportedAtText, parseBackup } from '@/domain/backup';
import { tr } from '@/i18n';
import { pickBackupFile, shareBackupFile } from '@/sync/files';
import { lastBackupAligned, rememberBackupAligned, rememberLoadedBackup } from '@/sync/lastBackup';
import { useSync } from '@/state/sync';
import { colors, text } from '@/theme';

/**
 * Backup files through iCloud Drive — export on one device, restore on another — and cloud sign-in when a server is set
 * up (sync/config.ts). Without a server this screen is the whole story, so it comes first and says when this device
 * last agreed with the file.
 */
export default function BackupScreen() {
  const db = useSQLiteContext();
  const sync = useSync();
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  /** `exported_at` of the last file this device wrote or read. */
  const [aligned, setAligned] = useState<string | null>(null);
  const exportingRef = useRef(false);
  const restoringRef = useRef(false);

  useEffect(() => {
    let live = true;
    lastBackupAligned().then((at) => {
      if (live) setAligned(at);
    });
    return () => {
      live = false;
    };
  }, []);

  async function exportFile() {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const backup = await exportBackup(db);
      await shareBackupFile(backup);
      await rememberBackupAligned(backup.exported_at);
      setAligned(backup.exported_at);
    } catch (e) {
      console.error('Could not export backup:', e);
      Alert.alert(tr('导出失败：{p}', { p: e instanceof Error ? e.message : String(e) }));
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  }

  async function restoreFile() {
    if (restoringRef.current) return;
    let picked: Awaited<ReturnType<typeof pickBackupFile>>;
    try {
      picked = await pickBackupFile();
    } catch (e) {
      console.error('Could not read backup file:', e);
      Alert.alert(tr('没有恢复'), e instanceof Error ? e.message : String(e));
      return;
    }
    if (picked == null) return;
    const parsed = parseBackup(picked.text, LATEST_VERSION);
    if (!parsed.ok) {
      Alert.alert(tr('没有恢复'), parsed.problem);
      return;
    }
    let current: Awaited<ReturnType<typeof exportBackup>>;
    try {
      current = await exportBackup(db);
    } catch (e) {
      console.error('Could not inspect current database:', e);
      Alert.alert(tr('没有恢复'), e instanceof Error ? e.message : String(e));
      return;
    }
    const made = exportedAtText(parsed.backup.exported_at);
    Alert.alert(
      tr('用这份备份替换手机上的数据？'),
      tr('备份里：{backup}{p}\n手机上现在：{current}\n\n替换后不能撤销，需要的话先导出一份现在的数据。', { backup: describeBackup(parsed.backup), p: made ? tr('（{made}）', { made }) : '', current: describeBackup(current) }),
      [
        { text: tr('取消'), style: 'cancel' },
        {
          text: tr('替换'),
          style: 'destructive',
          onPress: async () => {
            if (restoringRef.current) return;
            restoringRef.current = true;
            setRestoring(true);
            try {
              const r = await restoreBackup(db, parsed.backup);
              if (!r.ok) {
                Alert.alert(tr('没有恢复'), r.problem);
                return;
              }
              await sync.dataReplaced();
              await rememberBackupAligned(parsed.backup.exported_at);
              // 「保存全部」 writes back into this file, so its name is kept with the device.
              await rememberLoadedBackup(picked.name);
              setAligned(parsed.backup.exported_at);
              Alert.alert(tr('已恢复'), sync.email ? tr('下次同步时会把它备份到云端。') : tr('在这台设备改完后，到「我的」点「保存全部」就写回这份文件，另一台设备用它恢复就能拿到最新的。'));
            } catch (e) {
              console.error('Could not restore backup:', e);
              Alert.alert(tr('没有恢复'), e instanceof Error ? e.message : String(e));
            } finally {
              restoringRef.current = false;
              setRestoring(false);
            }
          },
        },
      ],
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={text.section}>{tr('备份到 iCloud 云盘')}</Text>
          <Card style={{ gap: 10 }}>
            <Text style={text.body}>{tr('点「导出备份文件」，在分享面板里选「存储到文件」，存进 iCloud 云盘里固定的那个文件夹。另一台设备点「从备份文件恢复」，选最新的那份。')}</Text>
            <Text style={text.caption}>{tr('录像文件不在备份里，只备份测试结果、训练记录、恢复数据和档案。')}</Text>
            <Text style={text.caption}>{tr('恢复会替换整台手机的数据，不会合并：在这台设备改完，记得再导出一次，另一台设备才能拿到最新的。')}</Text>
            <Text style={text.body}>{aligned ? tr('上次导出或恢复：{when}', { when: agoText(aligned, new Date()) }) : tr('还没有导出或恢复过。')}</Text>
            <Button label={tr('导出备份文件')} variant="secondary" onPress={exportFile} busy={exporting} />
            <Button label={tr('从备份文件恢复')} variant="ghost" onPress={restoreFile} busy={restoring} />
          </Card>

          {sync.configured ? (
            <>
              <Text style={[text.section, { paddingTop: 8 }]}>{tr('云端同步')}</Text>
              <CloudCard />
            </>
          ) : (
            <Text style={text.caption}>{tr('想自动同步的话，可以自己跑一个服务器（见 server/README.md），把地址写进 EXPO_PUBLIC_API_URL；没有服务器时就用上面的备份文件。')}</Text>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function CloudCard() {
  const sync = useSync();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'in' | 'up' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const submitting = useRef(false);

  if (sync.email) {
    return (
      <Card style={{ gap: 10 }}>
        <Text style={text.body}>{tr('已登录 {email}', { email: sync.email })}</Text>
        <Text style={text.caption}>{sync.status ?? tr('打开 App 和切到后台时会自动同步。')}</Text>
        {sync.conflict && (
          <View style={styles.conflict}>
            <Text style={text.section}>{tr('手机和云端的数据不一样，选一份保留')}</Text>
            <Text style={text.caption}>{tr('手机上：{phone}\n云端：{cloud}\n另一份会被替换。云端以前每天的备份都还在。', { phone: sync.conflict.phone, cloud: sync.conflict.cloud })}</Text>
            <View style={styles.row}>
              <Button label={tr('用云端的')} onPress={() => sync.syncNow('cloud')} busy={sync.busy} style={{ flex: 1 }} />
              <Button label={tr('用手机上的')} variant="secondary" onPress={() => sync.syncNow('phone')} busy={sync.busy} style={{ flex: 1 }} />
            </View>
          </View>
        )}
        <Button label={tr('立即同步')} variant="secondary" onPress={() => sync.syncNow()} busy={sync.busy} />
        <Button label={tr('队伍与教练')} variant="ghost" onPress={() => router.push('/roster')} />
        <Button label={tr('退出登录')} variant="ghost" onPress={sync.signOut} />
        <Text style={text.caption}>{tr('退出登录不会删除手机上的数据，也不会删除云端的备份。')}</Text>
      </Card>
    );
  }

  async function submit(kind: 'in' | 'up') {
    if (submitting.current) return;
    submitting.current = true;
    Keyboard.dismiss();
    setBusy(kind);
    try {
      setProblem(await (kind === 'in' ? sync.signIn : sync.signUp)(email, password));
    } catch (e) {
      console.error('Auth failed:', e);
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      submitting.current = false;
      setBusy(null);
    }
  }

  const ready = email.includes('@') && password.length > 0;
  return (
    <Card style={{ gap: 10 }}>
      <Text style={text.body}>{tr('登录后，手机上的全部数据会自动备份到你自己的云端账号。换手机、换电脑启动 Expo Go，或用网页版时，登录同一个邮箱就能恢复。')}</Text>
      <Text style={text.caption}>{tr('备份的内容包括测试、训练、档案和恢复数据（含从苹果健康导入的睡眠等），存在这个平台自己的服务器上，只有你登录后能读。录像文件不上传。')}</Text>
      <TextInput accessibilityLabel={tr('邮箱')} value={email} onChangeText={setEmail} placeholder={tr('邮箱')} placeholderTextColor={colors.textFaint} autoCapitalize="none" autoComplete="email" keyboardType="email-address" style={styles.input} />
      <TextInput accessibilityLabel={tr('密码')} value={password} onChangeText={setPassword} placeholder={tr('密码（至少 6 位）')} placeholderTextColor={colors.textFaint} secureTextEntry autoComplete="password" style={styles.input} />
      {problem && <Text style={styles.problem}>{problem}</Text>}
      <View style={styles.row}>
        <Button label={tr('登录')} onPress={() => submit('in')} busy={busy === 'in'} disabled={!ready || busy != null} style={{ flex: 1 }} />
        <Button label={tr('注册')} variant="secondary" onPress={() => submit('up')} busy={busy === 'up'} disabled={!ready || busy != null} style={{ flex: 1 }} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  input: { height: 48, borderRadius: 12, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: 14, fontSize: 16 },
  problem: { color: colors.warn, fontSize: 13 },
  row: { flexDirection: 'row', gap: 10 },
  conflict: { gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.warn },
});
