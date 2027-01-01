import { API_URL } from './config';

/** The hash, time and device of a snapshot the server holds. */
export type BackupMeta = { hash: string; updatedAt: string; device: string };

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * A failed call. `status` is the HTTP status, or 0 when the phone could not reach the server at all, and `code` is
 * the server's word for what went wrong — never a sentence, so the app decides what to say in the person's language.
 */
export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** One call to the server. Signs the request with `token` when given; throws ApiError for anything but 2xx. */
export async function api<T>(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  options: { token?: string | null; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(`${API_URL}${path}`, {
        method,
        headers: {
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (e) {
      throw new ApiError(0, 'network', e instanceof Error ? e.message : String(e));
    }
    const raw = await response.text();
    let parsed: unknown = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        // A proxy or a captive portal answered with a web page: report it like an unreachable server.
        throw new ApiError(response.status, 'network', 'the server did not answer with JSON');
      }
    }
    if (!response.ok) {
      const error = ((parsed as { error?: Record<string, unknown> } | null)?.error ?? {}) as Record<string, unknown>;
      const code = typeof error.code === 'string' ? error.code : 'request_failed';
      const message = typeof error.message === 'string' ? error.message : `HTTP ${response.status}`;
      throw new ApiError(response.status, code, message, error);
    }
    return parsed as T;
  } finally {
    clearTimeout(timer);
  }
}
