// 保存全部 writes the whole database back over the file it was restored from: through the share sheet on a phone
// (pick that same file, replace), straight into it on a browser that has the File System Access API.
import { Platform } from 'react-native';

import type { Backup } from '@/domain/backup';
import { pickBackupFile, saveBackupOver } from '@/sync/files';

const written: { path: string; text: string }[] = [];
const shared: { uri: string; title?: string }[] = [];

jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache://' },
  File: class {
    uri: string;
    constructor(dir: string, name: string) {
      this.uri = `${dir}/${name}`;
    }
    create() {}
    async write(text: string) {
      written.push({ path: this.uri, text });
    }
    async text() {
      return '{"format":"jump-attack-backup"}';
    }
  },
}));
jest.mock('expo-sharing', () => ({
  shareAsync: async (uri: string, opts: { dialogTitle?: string }) => {
    shared.push({ uri, title: opts.dialogTitle });
  },
}));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: 'picked://a.json', name: 'period-training-log-2027-01-01-en.json' }] }),
}));

const backup: Backup = { format: 'jump-attack-backup', schema_version: 27, exported_at: '2027-01-01T08:00:00Z', tables: { athlete: [{ id: 1, name: '我自己' }] } };

afterEach(() => {
  written.length = 0;
  shared.length = 0;
  jest.restoreAllMocks();
});

it('keeps the name of the file it read, so it knows which file to write back into', async () => {
  const picked = await pickBackupFile();
  expect(picked).toEqual({ text: '{"format":"jump-attack-backup"}', name: 'period-training-log-2027-01-01-en.json' });
});

it('hands the whole backup to the share sheet under the loaded file’s name', async () => {
  const how = await saveBackupOver('period-training-log-2027-01-01-en.json', backup);
  expect(how).toBe('shared');
  expect(written).toEqual([{ path: 'cache:///period-training-log-2027-01-01-en.json', text: JSON.stringify(backup) }]);
  expect(shared).toEqual([{ uri: 'cache:///period-training-log-2027-01-01-en.json', title: '保存全部' }]);
});

it('writes straight into the file on a browser with a file handle', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  const chunks: string[] = [];
  const handle = {
    name: 'period-training-log-2027-01-01-en.json',
    createWritable: async () => ({ write: async (t: string) => void chunks.push(t), close: async () => {} }),
    getFile: async () => ({ text: async () => '{}' }),
  };
  const showOpenFilePicker = jest.fn(async () => [handle]);
  (globalThis as unknown as { window: unknown }).window = { showOpenFilePicker, showSaveFilePicker: jest.fn(async () => handle) };
  try {
    // The file it picked while restoring is kept, so 「保存全部」 needs no dialog the second time.
    await pickBackupFile();
    const how = await saveBackupOver('period-training-log-2027-01-01-en.json', backup);
    expect(how).toBe('overwritten');
    expect(chunks).toEqual([JSON.stringify(backup)]);
    expect(written).toEqual([]);
  } finally {
    delete (globalThis as unknown as { window?: unknown }).window;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
  }
});
