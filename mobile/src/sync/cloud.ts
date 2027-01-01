import type { Backup } from '@/domain/backup';
import type { ISODate } from '@/domain/dates';

import { api, type BackupMeta } from './http';

export type CloudMeta = BackupMeta;

/** The signed-in person's backups in the cloud: one row per day, the newest is what sync compares with. */
export interface CloudBackups {
  latest(): Promise<CloudMeta | null>;
  /** The newest backup's data, as stored (checked by parseBackup before use). */
  download(): Promise<{ data: unknown; hash: string } | null>;
  upload(b: { backup: Backup; hash: string; device: string; date: ISODate }): Promise<void>;
}

/**
 * The account's snapshots on this platform's own server (see server/), over plain JSON.
 *
 * `upload` sends the hash the last `latest()` saw, so the server can refuse a write that would silently replace a
 * snapshot another device stored in the meantime: it answers 409 with the hash it holds, which the next sync reads
 * as a conflict for the person to settle. Nothing is lost either way — the phone still has its own data.
 */
export function apiBackups(token: string): CloudBackups {
  let compared: string | null = null;
  return {
    async latest() {
      const meta = await api<CloudMeta | null>('GET', '/api/v1/backups/latest', { token });
      compared = meta?.hash ?? null;
      return meta;
    },
    async download() {
      const found = await api<{ hash: string; data: unknown } | null>('GET', '/api/v1/backups/latest/data', { token });
      return found ? { data: found.data, hash: found.hash } : null;
    },
    async upload({ backup, hash, device, date }) {
      await api('POST', '/api/v1/backups', {
        token,
        body: { date, hash, device, schemaVersion: backup.schema_version, data: backup, expectedHash: compared },
      });
    },
  };
}
