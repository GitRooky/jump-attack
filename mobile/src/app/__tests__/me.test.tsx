// Drives the profile screen with the real athlete provider and an in-memory database: edit the profile, save, switch athlete.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, TextInput, type AlertButton } from 'react-native';

import { listBodyHeight } from '@/db/bodyMass';
import { migrate } from '@/db/migrations';
import { addTrial, createAthlete, ensureSession, getAthlete, listAthletes, listTrials } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { deleteSavedVideos, savedVideos } from '@/media/videos';
import { AthleteProvider } from '@/state/athlete';

import Me from '../(tabs)/me';

const mockDb = openMemoryDb();
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
// 保存全部: what it wrote, and which file it was told to write over.
const mockSavedOver: { name: string; tables: string[] }[] = [];
jest.mock('@/sync/files', () => ({
  saveBackupOver: jest.fn(async (name: string, backup: { tables: Record<string, unknown> }) => {
    mockSavedOver.push({ name, tables: Object.keys(backup.tables) });
    return 'overwritten';
  }),
  pickBackupText: async () => null,
  shareAthleteFile: async () => {},
}));
let mockLoadedName: string | null = 'period-training-log-2027-01-01-en.json';
jest.mock('@/sync/lastBackup', () => ({
  loadedBackupName: async () => mockLoadedName,
  rememberBackupAligned: async () => {},
}));
// Three old copies of slow-motion clips, 94 MB in all.
jest.mock('@/media/videos', () => ({ savedVideos: jest.fn(async () => ({ count: 3, bytes: 94_000_000 })), deleteSavedVideos: jest.fn(async () => {}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

function pressable(root: ReactTestInstance, label: string): ReactTestInstance {
  return root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label));
}

const field = (root: ReactTestInstance, label: string) => root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === label)[0];

async function type(root: ReactTestInstance, label: string, value: string) {
  await act(async () => field(root, label).props.onChangeText(value));
}

async function render(): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(
      <AthleteProvider>
        <Me />
      </AthleteProvider>,
    );
  });
  return r;
}

beforeAll(async () => {
  await migrate(mockDb);
});

it('saves everything on the device back over the file it was restored from', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const r = await render();
  await act(async () => {});
  // The row names the file it will write into.
  expect(texts(r.root)).toContain('保存全部');
  expect(texts(r.root)).toContain('写回 period-training-log-2027-01-01-en.json');

  await act(async () => pressable(r.root, '保存全部').props.onPress());
  await act(async () => {});
  expect(mockSavedOver).toHaveLength(1);
  expect(mockSavedOver[0].name).toBe('period-training-log-2027-01-01-en.json');
  // Everything goes, not just the athlete's profile.
  expect(mockSavedOver[0].tables).toEqual(expect.arrayContaining(['athlete', 'plan', 'workout', 'set_log', 'test_session', 'trial']));
  expect(alert).toHaveBeenCalledWith('已保存全部', '已写进 period-training-log-2027-01-01-en.json');
  alert.mockRestore();
});

it('saves the profile the dunk diagnosis reads', async () => {
  const r = await render();
  expect(texts(r.root)).toContain('我自己');
  await type(r.root, '体重（kg）', '78,5');
  await type(r.root, '站立摸高（cm）', '242');
  await type(r.root, '篮筐高度（cm）', '300');
  // 300 cm rim + the default 15 cm clearance.
  expect(texts(r.root)).toContain('扣篮线 315 cm');
  await act(async () => pressable(r.root, '保存').props.onPress());

  expect(await getAthlete(mockDb, 1)).toMatchObject({ body_mass_kg: 78.5, standing_reach_cm: 242, rim_height_cm: 300, dunk_clearance_cm: null });
});

it('saves the target touch the home screen draws as its line, and hands the line back when cleared', async () => {
  const r = await render();
  await type(r.root, '目标摸高（cm）· 主页那条线', '330');
  expect(texts(r.root)).toContain('主页按你设的目标 330 cm 画那条线');
  await act(async () => pressable(r.root, '保存').props.onPress());
  expect(await getAthlete(mockDb, 1)).toMatchObject({ target_touch_cm: 330 });

  const again = await render();
  expect(field(again.root, '目标摸高（cm）· 主页那条线').props.value).toBe('330');
  await type(again.root, '目标摸高（cm）· 主页那条线', '');
  expect(texts(again.root)).toContain('留空就用下面的扣篮线 315 cm 顶替');
  await act(async () => pressable(again.root, '保存').props.onPress());
  expect((await getAthlete(mockDb, 1))?.target_touch_cm).toBeNull();
});

it('saves the height and keeps a reading of it for the history tab', async () => {
  const r = await render();
  await type(r.root, '身高（cm）', '178');
  await act(async () => pressable(r.root, '保存').props.onPress());
  expect(await getAthlete(mockDb, 1)).toMatchObject({ height_cm: 178 });
  expect((await listBodyHeight(mockDb, 1)).map((h) => h.cm)).toEqual([178]);

  // Saving the same height again adds no second reading for the day.
  const again = await render();
  await type(again.root, '体重（kg）', '78');
  await act(async () => pressable(again.root, '保存').props.onPress());
  expect((await listBodyHeight(mockDb, 1)).map((h) => h.cm)).toEqual([178]);
});

it('switches to another athlete with their own profile', async () => {
  await createAthlete(mockDb, '队友');
  const r = await render();
  await act(async () => r.root.find((n) => n.props.accessibilityRole === 'radio' && n.findAllByType(Text).some((t) => t.props.children === '队友')).props.onPress());
  expect(field(r.root, '名字').props.value).toBe('队友');
  expect(field(r.root, '体重（kg）').props.value).toBe('');
});

it('clears old video copies after confirming', async () => {
  await ensureSession(mockDb, 'v', 1, 'cmj');
  await addTrial(mockDb, { session_id: 'v', value: 40, video_uri: 'file:///Documents/videos/v-1.mov' });
  const r = await render();
  expect(texts(r.root)).toContain('3 段旧录像，共 94 MB');

  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons?: AlertButton[]) => {
    buttons?.find((b) => b.style === 'destructive')?.onPress?.();
  });
  await act(async () => pressable(r.root, '清理旧录像').props.onPress());
  await act(async () => {});
  expect(alert).toHaveBeenCalled();
  expect(deleteSavedVideos).toHaveBeenCalled();
  expect((await listTrials(mockDb, 'v'))[0].video_uri).toBeNull();
});

it('adds one athlete when Add is pressed and Return hit at the same time', async () => {
  const r = await render();
  const before = (await listAthletes(mockDb)).length;
  await type(r.root, '新运动员的名字', '小明');
  // A double tap, or the Return key and the button together: both fire before the name box clears.
  await act(async () => {
    const add = pressable(r.root, '添加').props.onPress;
    const submit = field(r.root, '新运动员的名字').props.onSubmitEditing;
    await Promise.all([add(), submit()]);
  });
  const after = await listAthletes(mockDb);
  expect(after.length).toBe(before + 1);
  expect(after.filter((a) => a.name === '小明')).toHaveLength(1);
});

it('does not save a profile number no one has, and says which one', async () => {
  const r = await render();
  const saved = await getAthlete(mockDb, 1);
  await type(r.root, '体重（kg）', 'Infinity');
  expect(texts(r.root)).toContain('体重要填一个数');
  expect(pressable(r.root, '保存').props.disabled).toBe(true);
  await act(async () => pressable(r.root, '保存').props.onPress());
  expect((await getAthlete(mockDb, 1))!.body_mass_kg).toBe(saved!.body_mass_kg);

  await type(r.root, '体重（kg）', '78');
  await type(r.root, '篮筐高度（cm）', '-305');
  expect(texts(r.root)).toContain('篮筐高度一般在 200–320 cm，检查一下输入');
  await type(r.root, '篮筐高度（cm）', '');
  expect(pressable(r.root, '保存').props.disabled).toBe(false);
});

describe('saving the profile', () => {
  const button = (r: ReactTestRenderer) => r.root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => ['保存', '已保存'].includes([t.props.children].flat().join(''))));

  it('answers the press: 已保存 until the profile is edited again', async () => {
    const r = await render();
    await type(r.root, '体重（kg）', '80');
    await act(async () => button(r).props.onPress());
    expect(texts(r.root)).toContain('已保存');
    expect(button(r).props.disabled).toBe(true);

    await type(r.root, '体重（kg）', '81');
    expect(texts(r.root)).not.toContain('已保存');
    expect(button(r).props.disabled).toBe(false);
  });

  it('has nothing to save until something is changed', async () => {
    const r = await render();
    expect(button(r).props.disabled).toBe(true);
    await type(r.root, '体重（kg）', '83');
    expect(button(r).props.disabled).toBe(false);
  });

  it('asks before switching athlete with changes not saved, and keeps them when the answer is no', async () => {
    const r = await render();
    const radio = (name: string) => r.root.find((n) => n.props.accessibilityRole === 'radio' && n.findAllByType(Text).some((t) => t.props.children === name));
    const before = field(r.root, '名字').props.value;
    await type(r.root, '体重（kg）', '84');
    const alert = jest.spyOn(Alert, 'alert');
    alert.mockImplementationOnce((_t, _m, buttons?: AlertButton[]) => buttons?.find((b) => b.style === 'cancel')?.onPress?.());
    await act(async () => radio('队友').props.onPress());
    expect(alert).toHaveBeenCalledWith('档案还没保存', expect.any(String), expect.any(Array));
    expect(field(r.root, '名字').props.value).toBe(before);
    expect(field(r.root, '体重（kg）').props.value).toBe('84');

    alert.mockImplementationOnce((_t, _m, buttons?: AlertButton[]) => buttons?.find((b) => b.style === 'destructive')?.onPress?.());
    await act(async () => radio('队友').props.onPress());
    expect(field(r.root, '名字').props.value).toBe('队友');
    alert.mockRestore();
    // Back to the first athlete for the tests after this one; nothing is edited, so nothing is asked.
    await act(async () => radio(before).props.onPress());
    expect(field(r.root, '名字').props.value).toBe(before);
  });

  it('says 已保存 after a save that changed nothing in the end', async () => {
    const r = await render();
    const mass = field(r.root, '体重（kg）').props.value;
    await type(r.root, '体重（kg）', `${mass}1`);
    await type(r.root, '体重（kg）', mass);
    await act(async () => button(r).props.onPress());
    expect(texts(r.root)).toContain('已保存');
    expect(button(r).props.disabled).toBe(true);
  });

  it.each(['团队总览', '导入运动员'])('asks before %s can put another athlete in front of changes not saved', async (label) => {
    const r = await render();
    await type(r.root, '体重（kg）', '85');
    const alert = jest.spyOn(Alert, 'alert');
    alert.mockImplementationOnce((_t, _m, buttons?: AlertButton[]) => buttons?.find((b) => b.style === 'cancel')?.onPress?.());
    await act(async () => pressable(r.root, label).props.onPress());
    expect(alert).toHaveBeenCalledWith('档案还没保存', expect.any(String), expect.any(Array));
    expect(field(r.root, '体重（kg）').props.value).toBe('85');
    alert.mockRestore();
  });

  it('says why a save failed and lets it be tried again', async () => {
    const repo = jest.requireActual('@/db/repo');
    const spy = jest.spyOn(repo, 'updateAthlete').mockRejectedValueOnce(new Error('disk full'));
    const r = await render();
    await type(r.root, '体重（kg）', '82');
    await act(async () => button(r).props.onPress());
    expect(texts(r.root)).toContain('没保存上：Error: disk full');
    expect(button(r).props.disabled).toBe(false);
    spy.mockRestore();
  });
});

it('catches errors and releases locks in add athlete and clearing old videos', async () => {
  const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  const alerts: { title: string; buttons?: AlertButton[] }[] = [];
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((title, _m, buttons) => {
    alerts.push({ title: title ?? '', buttons });
  });

  const repo = jest.requireActual('@/db/repo');
  const createSpy = jest.spyOn(repo, 'createAthlete').mockRejectedValueOnce(new Error('sqlite locked'));

  const r = await render();
  await type(r.root, '新运动员的名字', '小张');
  await act(async () => pressable(r.root, '添加').props.onPress());
  expect(alerts.some((a) => a.title === '保存失败')).toBe(true);

  // Lock was released in finally so retry succeeds.
  await act(async () => pressable(r.root, '添加').props.onPress());
  expect((await listAthletes(mockDb)).some((a) => a.name === '小张')).toBe(true);

  // OldVideos deletion failure alerts the user and keeps the stored count intact.
  alerts.length = 0;
  (deleteSavedVideos as jest.Mock).mockRejectedValueOnce(new Error('permission denied'));
  await act(async () => pressable(r.root, '清理旧录像').props.onPress());
  const confirm = alerts.find((a) => a.title === '清理旧录像？')?.buttons?.find((b) => b.style === 'destructive')?.onPress;
  await act(async () => {
    await confirm?.();
  });
  expect(alerts.some((a) => a.title === '出错了')).toBe(true);
  expect(texts(r.root)).toContain('3 段旧录像，共 94 MB');

  createSpy.mockRestore();
  alertSpy.mockRestore();
  errSpy.mockRestore();
});

it('passes active VBT video URIs to savedVideos and deleteSavedVideos so legacy cleanup never deletes VBT replays', async () => {
  const vbtUri = 'file:///Documents/videos/vbt-keep.mp4';
  const cmjUri = 'file:///Documents/videos/cmj-old.mov';
  await ensureSession(mockDb, 'vbt-keep', 1, 'vbt_squat');
  await addTrial(mockDb, { session_id: 'vbt-keep', value: 0.72, load_kg: 100, video_uri: vbtUri });
  await ensureSession(mockDb, 'cmj-old', 1, 'cmj');
  await addTrial(mockDb, { session_id: 'cmj-old', value: 41, video_uri: cmjUri });

  (savedVideos as jest.Mock).mockClear();
  (deleteSavedVideos as jest.Mock).mockClear();

  const r = await render();
  expect(savedVideos).toHaveBeenCalledTimes(1);
  const readKeep = (savedVideos as jest.Mock).mock.calls[0][0] as ReadonlySet<string>;
  expect(readKeep).toBeInstanceOf(Set);
  expect(readKeep.has(vbtUri)).toBe(true);
  expect(readKeep.has(cmjUri)).toBe(false);

  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons?: AlertButton[]) => {
    buttons?.find((b) => b.style === 'destructive')?.onPress?.();
  });
  await act(async () => pressable(r.root, '清理旧录像').props.onPress());
  await act(async () => {});

  expect(deleteSavedVideos).toHaveBeenCalledTimes(1);
  const deleteKeep = (deleteSavedVideos as jest.Mock).mock.calls[0][0] as ReadonlySet<string>;
  expect(deleteKeep).toBeInstanceOf(Set);
  expect(deleteKeep.has(vbtUri)).toBe(true);
  expect((await listTrials(mockDb, 'vbt-keep'))[0].video_uri).toBe(vbtUri);
  expect((await listTrials(mockDb, 'cmj-old'))[0].video_uri).toBeNull();
  alertSpy.mockRestore();
});
