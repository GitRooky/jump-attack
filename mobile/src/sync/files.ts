import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { athleteFileName, backupFileName, type AthleteFile, type Backup } from '@/domain/backup';
import { tr } from '@/i18n';

/** Hands a JSON file to the share sheet (save to Files / iCloud Drive, AirDrop, mail); a download on the web. */
async function shareJson(name: string, data: unknown, title: string): Promise<void> {
  const json = JSON.stringify(data);
  if (Platform.OS === 'web') {
    download(name, json);
    return;
  }
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  await file.write(json);
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: title });
}

/** A download on the web: the browser's own save, into its downloads folder. */
function download(name: string, json: string): void {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function shareBackupFile(backup: Backup): Promise<void> {
  return shareJson(backupFileName(new Date()), backup, tr('保存备份文件'));
}

/** One athlete's data, to send to them or to another phone. */
export function shareAthleteFile(file: AthleteFile): Promise<void> {
  const name = file.tables.athlete[0]?.name;
  return shareJson(athleteFileName(typeof name === 'string' ? name : '', new Date()), file, tr('发送运动员数据'));
}

/** A backup file the person picked: its text and the name it has on disk. */
export type PickedBackup = { text: string; name: string };

/** The File System Access API a Chromium browser has (not Safari, not a phone). */
type WriteHandle = { name: string; createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }> };
type ReadHandle = WriteHandle & { getFile(): Promise<{ text(): Promise<string> }> };
type Picker = {
  showOpenFilePicker?: (options: { multiple?: boolean; types?: { description?: string; accept: Record<string, string[]> }[] }) => Promise<ReadHandle[]>;
  showSaveFilePicker?: (options: { suggestedName?: string; types?: { description?: string; accept: Record<string, string[]> }[] }) => Promise<WriteHandle>;
};
const JSON_TYPES = [{ description: 'JSON', accept: { 'application/json': ['.json'] } }];

/** The browser's file picker, when it has one. */
function picker(): Picker | null {
  return typeof window === 'undefined' ? null : ((window as unknown as Picker).showSaveFilePicker ? (window as unknown as Picker) : null);
}

/** The file a restore read, kept on the web so 「保存全部」 can write straight back into it without asking again. */
let writing: WriteHandle | null = null;

/** The backup file the person picks, with its name, or null if they cancel. */
export async function pickBackupFile(): Promise<PickedBackup | null> {
  const web = Platform.OS === 'web' ? picker() : null;
  if (web?.showOpenFilePicker) {
    try {
      const [handle] = await web.showOpenFilePicker({ multiple: false, types: JSON_TYPES });
      if (!handle) return null;
      const text = await (await handle.getFile()).text();
      writing = handle;
      return { text, name: handle.name };
    } catch (e) {
      // A cancelled picker is not an error; anything else falls back to the plain file input below.
      if (e instanceof Error && e.name === 'AbortError') return null;
    }
  }
  const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'public.json', 'text/plain'], copyToCacheDirectory: true });
  if (picked.canceled || !picked.assets[0]) return null;
  const asset = picked.assets[0];
  writing = null;
  return { text: asset.file ? await asset.file.text() : await new File(asset.uri).text(), name: asset.name || 'jump-attack-backup.json' };
}

/** The text of a file the person picks, or null if they cancel. */
export async function pickBackupText(): Promise<string | null> {
  const picked = await pickBackupFile();
  return picked ? picked.text : null;
}

/** How a 「保存全部」 landed: written into the file, handed to the share sheet, or downloaded. */
export type SaveHow = 'overwritten' | 'shared' | 'downloaded';

/**
 * Writes everything back over a backup file — the one this device loaded, so the file in iCloud Drive (or on the
 * computer) is brought up to date rather than a new copy appearing beside it. On the web the File System Access API
 * writes straight into that file; a phone has no way back into the picked file, so the share sheet opens on it and the
 * same file is replaced there.
 */
export async function saveBackupOver(name: string, backup: Backup): Promise<SaveHow> {
  const json = JSON.stringify(backup);
  if (Platform.OS === 'web') {
    const web = picker();
    const handle = writing ?? (web?.showSaveFilePicker ? await web.showSaveFilePicker({ suggestedName: name, types: JSON_TYPES }) : null);
    if (handle) {
      const stream = await handle.createWritable();
      await stream.write(json);
      await stream.close();
      writing = handle;
      return 'overwritten';
    }
    download(name, json);
    return 'downloaded';
  }
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  await file.write(json);
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: tr('保存全部') });
  return 'shared';
}
