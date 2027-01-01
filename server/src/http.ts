import type { IncomingMessage, ServerResponse } from 'node:http';

/** An error with an HTTP status and a code the app can branch on, sent to the phone as JSON. */
export class HttpError extends Error {
  status: number;
  code: string;
  /** Extra fields the app needs to act on the error, e.g. the hash the cloud holds instead. */
  details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string) => new HttpError(400, 'bad_request', message);
export const unauthorized = (message = 'not signed in') => new HttpError(401, 'not_signed_in', message);
export const forbidden = (message = 'not allowed') => new HttpError(403, 'forbidden', message);
export const notFound = (message = 'not found') => new HttpError(404, 'not_found', message);
export const conflict = (message: string) => new HttpError(409, 'conflict', message);
export const tooMany = (message: string) => new HttpError(429, 'too_many_requests', message);

/** A whole database with years of sets is a few megabytes; anything past this is a mistake or an attack. */
export const MAX_BODY_BYTES = 64 * 1024 * 1024;

export async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'payload_too_large', 'the upload is too large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = await readBody(req);
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw badRequest('the request body is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw badRequest('the request body must be an object');
  return parsed as Record<string, unknown>;
}

export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (payload === undefined) {
    res.writeHead(status === 200 ? 204 : status).end();
    return;
  }
  const body = JSON.stringify(payload ?? null);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

/**
 * Any origin may call the API: the app sends a bearer token, never a cookie, so there is nothing to forge.
 * `Cross-Origin-Resource-Policy` is what lets a cross-origin-isolated page (the web build on GitHub Pages sends
 * COEP: require-corp) read the answer at all.
 */
export function sendCors(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
}

/** Field readers that turn a wrong shape into a 400 the app can show, instead of a crash. */
export function text(body: Record<string, unknown>, key: string, max = 2000): string {
  const value = body[key];
  if (typeof value !== 'string') throw badRequest(`${key} must be a string`);
  if (value.length > max) throw badRequest(`${key} is too long`);
  return value;
}

export function optionalText(body: Record<string, unknown>, key: string, max = 2000): string | null {
  const value = body[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw badRequest(`${key} must be a string`);
  if (value.length > max) throw badRequest(`${key} is too long`);
  return value;
}
