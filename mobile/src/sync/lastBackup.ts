import Storage from 'expo-sqlite/kv-store';

/**
 * The `exported_at` of the last backup file this device wrote or read — the one in iCloud Drive it agrees with. Kept in
 * the app's key-value store, not in the database: it describes this device, not the training data, and needs no
 * migration.
 */
const KEY = 'backup-last-aligned';

/** Remembers that the data now matches a file stamped `exportedAt`. Never throws: a lost note is not a failed export. */
export async function rememberBackupAligned(exportedAt: string): Promise<void> {
  try {
    await Storage.setItem(KEY, exportedAt);
  } catch (e) {
    console.error('Could not remember the last backup:', e);
  }
}

/** The `exported_at` of that file, or null for a device that has never exported or restored. */
export async function lastBackupAligned(): Promise<string | null> {
  try {
    return (await Storage.getItem(KEY)) || null;
  } catch (e) {
    console.error('Could not read the last backup:', e);
    return null;
  }
}

/**
 * The name of the backup file this device last restored from — the file in iCloud Drive it was loaded from, so
 * 「保存全部」 writes the data back into that one instead of leaving a fresh copy beside it.
 */
const NAME_KEY = 'backup-loaded-name';

/** Remembers the file a restore read. Never throws: a lost note is not a failed restore. */
export async function rememberLoadedBackup(name: string): Promise<void> {
  try {
    await Storage.setItem(NAME_KEY, name);
  } catch (e) {
    console.error('Could not remember the loaded backup:', e);
  }
}

/** That file's name, or null on a device that has never restored one. */
export async function loadedBackupName(): Promise<string | null> {
  try {
    return (await Storage.getItem(NAME_KEY)) || null;
  } catch (e) {
    console.error('Could not read the loaded backup:', e);
    return null;
  }
}
