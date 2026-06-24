/**
 * Typed error hierarchy. Every failure the client throws is a `SeamlessError`,
 * so `catch (e) { if (e instanceof SeamlessError) ... }` always works. Subtypes
 * let callers branch on auth vs. rate-limit vs. generic API failures — which is
 * exactly what a key-rotation pool needs to decide whether to swap a dead key
 * (auth), back off (rate limit), or surface the error (everything else).
 */
export class SeamlessError extends Error {
  /** HTTP status, or null for network/timeout failures. */
  readonly status: number | null;
  /** Raw response body, when one was received. */
  readonly body?: string;

  constructor(message: string, status: number | null = null, body?: string) {
    super(message);
    this.name = 'SeamlessError';
    this.status = status;
    this.body = body;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** 401 / 403 — the API key is missing, invalid, or out of permission. */
export class SeamlessAuthError extends SeamlessError {
  constructor(message: string, status: number, body?: string) {
    super(message, status, body);
    this.name = 'SeamlessAuthError';
  }
}

/** 429 — rate limited. `retryAfterMs` is parsed from `Retry-After` when present. */
export class SeamlessRateLimitError extends SeamlessError {
  readonly retryAfterMs: number | null;
  constructor(message: string, body?: string, retryAfterMs: number | null = null) {
    super(message, 429, body);
    this.name = 'SeamlessRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

/** Any other non-2xx response (4xx/5xx) that is not auth or rate-limit. */
export class SeamlessApiError extends SeamlessError {
  constructor(message: string, status: number, body?: string) {
    super(message, status, body);
    this.name = 'SeamlessApiError';
  }
}

/** Network failure, DNS error, or request timeout — no HTTP response received. */
export class SeamlessNetworkError extends SeamlessError {
  constructor(message: string) {
    super(message, null);
    this.name = 'SeamlessNetworkError';
  }
}
