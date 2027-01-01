/**
 * Where this platform's own server lives (see server/): accounts, teams and the whole-database backups. It is read
 * from the environment when the app is started or built, so one checkout talks to a laptop server, a staging box or
 * production without editing code:
 *   EXPO_PUBLIC_API_URL=http://192.168.1.20:8787 npm start
 * Left empty, the app runs as before and only offers backup files.
 */
export const API_URL: string = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');

export const cloudConfigured = API_URL !== '';

