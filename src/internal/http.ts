import {
  SeamlessApiError,
  SeamlessAuthError,
  SeamlessNetworkError,
  SeamlessRateLimitError,
} from '../errors';
import type { SeamlessRateLimit } from '../types';

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function headerNumber(headers: Headers, name: string): number | null {
  const v = headers.get(name);
  return v != null && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : null;
}

export function parseCredits(headers: Headers): number | null {
  return headerNumber(headers, 'x-publicapi-credits');
}

export function parseRateLimit(headers: Headers): SeamlessRateLimit {
  return {
    limit: headerNumber(headers, 'x-ratelimit-limit'),
    remaining: headerNumber(headers, 'x-ratelimit-remaining'),
    reset: headerNumber(headers, 'x-ratelimit-reset'),
  };
}

function parseRetryAfter(headers: Headers): number | null {
  const v = headers.get('retry-after');
  if (v == null || v === '') return null;
  // Retry-After may be seconds (most common) or an HTTP date.
  const secs = Number(v);
  if (!Number.isNaN(secs)) return secs * 1000;
  const date = Date.parse(v);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

export interface RawResponse {
  status: number;
  headers: Headers;
  json: unknown;
}

/** A single HTTP attempt. Throws the typed error hierarchy; never retries. */
export async function doFetch(args: {
  fetchImpl: typeof fetch;
  baseUrl: string;
  apiKey: string;
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  timeoutMs: number;
}): Promise<RawResponse> {
  const { fetchImpl, baseUrl, apiKey, method, path, body, timeoutMs } = args;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      // Seamless authenticates with a bare `Token:` header — NOT `Authorization: Bearer`.
      headers: {
        Token: apiKey,
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      body: method === 'POST' && body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const aborted = err instanceof Error && err.name === 'AbortError';
    throw new SeamlessNetworkError(
      aborted ? `Request timed out after ${timeoutMs}ms` : `Network error: ${reason}`,
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  if (!res.ok) {
    const snippet = text.slice(0, 500);
    const msg = `Seamless ${method} ${path} -> HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) {
      throw new SeamlessAuthError(msg, res.status, snippet);
    }
    if (res.status === 429) {
      throw new SeamlessRateLimitError(msg, snippet, parseRetryAfter(res.headers));
    }
    throw new SeamlessApiError(msg, res.status, snippet);
  }

  let json: unknown = {};
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new SeamlessApiError(
        `Seamless ${method} ${path} returned non-JSON body`,
        res.status,
        text.slice(0, 500),
      );
    }
  }
  return { status: res.status, headers: res.headers, json };
}
