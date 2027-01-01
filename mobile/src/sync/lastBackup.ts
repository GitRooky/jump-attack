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
