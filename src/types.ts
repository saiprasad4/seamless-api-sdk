/**
 * Seamless.ai public API contracts.
 *
 * The HTTP client parses responses *defensively* — fields that the vendor adds
 * or renames will not crash callers — so these types describe what the SDK
 * reads, not an exhaustive vendor schema. Every result also carries the full
 * untouched `raw` record so you can reach fields the SDK does not surface yet.
 */

// ── Client options ───────────────────────────────────────────────────────────

export interface SeamlessLogger {
  warn(message: string): void;
}

export interface SeamlessClientOptions {
  /** Override the API base URL. Defaults to https://api.seamless.ai/api/client/v1 */
  baseUrl?: string;
  /** Per-request timeout in ms. Default 30000. */
  timeoutMs?: number;
  /** Max attempts per request (including the first). Default 3. */
  maxRetries?: number;
  /** Base backoff in ms; the Nth retry waits retryDelayMs * N. Default 1000. */
  retryDelayMs?: number;
  /** Optional logger for transient-failure warnings. Default: no-op. */
  logger?: SeamlessLogger;
  /** Inject a custom fetch (e.g. for testing or a proxy). Default: global fetch. */
  fetch?: typeof fetch;
}

// ── Contact search (free) ────────────────────────────────────────────────────

export interface SeamlessContactFilters {
  companyName?: string;
  companyDomain?: string;
  jobTitle?: string[];
  department?: string[];
  seniority?: string[];
  industry?: string[];
  companyRevenue?: string[];
  companySize?: string[];
  contactCountry?: string[];
  contactState?: string[];
  companyKeyword?: string[];
  limit?: number;
  nextToken?: string;
}

export interface SeamlessContactResult {
  searchResultId: string;
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  company: string | null;
  domain: string | null;
  title: string | null;
  seniority: string | null;
  department: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  companyRevenue: string | null;
  employeeSizeRange: string | null;
  industries: string[];
  linkedinUrl: string | null;
  /** Full untouched record from Seamless. */
  raw: Record<string, unknown>;
}

// ── Company search (free) ────────────────────────────────────────────────────

export interface SeamlessCompanyFilters {
  companyName?: string;
  companyDomain?: string;
  industry?: string[];
  companyRevenue?: string[];
  companySize?: string[];
  contactCountry?: string[];
  contactState?: string[];
  limit?: number;
  nextToken?: string;
}

export interface SeamlessCompanyResult {
  companyId: string | null;
  name: string | null;
  domain: string | null;
  revenueRange: string | null;
  employeeCount: string | null;
  industries: string[];
  numContacts: number | null;
  country: string | null;
  state: string | null;
  raw: Record<string, unknown>;
}

// ── Contact research (paid, 1 credit/contact) ────────────────────────────────

export interface SeamlessResearchResult {
  searchResultId: string;
  requestId: string | null;
  email: string | null;
  personalEmail: string | null;
  phone: string | null;
  emailStatus: string | null;
  /** Normalized from the vendor's poll response. */
  status: 'pending' | 'completed' | 'failed';
  raw: Record<string, unknown>;
}

// ── Call envelope (exposes credit + rate-limit headers per call) ─────────────

export interface SeamlessRateLimit {
  limit: number | null;
  remaining: number | null;
  reset: number | null;
}

/**
 * Every method returns this envelope so a caller-side key pool can read credit
 * balance and rate-limit headers to decide when to rotate keys or back off.
 */
export interface SeamlessCall<T> {
  data: T;
  /** Parsed from `X-PublicAPI-Credits`; null when the header is absent. */
  creditsRemaining: number | null;
  rateLimit: SeamlessRateLimit;
}

export interface SeamlessSearchPage<T> {
  results: T[];
  nextToken: string | null;
}

export interface ResearchAndWaitOptions {
  /** Total time to wait for all reveals before returning what we have. Default 60000. */
  maxWaitMs?: number;
  /** Delay between polls; grows linearly with attempt count. Default 2000. */
  pollIntervalMs?: number;
}
