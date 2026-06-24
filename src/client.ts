import { SeamlessError, SeamlessRateLimitError } from './errors';
import { doFetch, parseCredits, parseRateLimit, sleep } from './internal/http';
import {
  asRecordArray,
  mapCompany,
  mapContact,
  mapResearch,
  pickString,
  pickStringArray,
  type Json,
} from './internal/parse';
import type {
  ResearchAndWaitOptions,
  SeamlessCall,
  SeamlessClientOptions,
  SeamlessCompanyFilters,
  SeamlessCompanyResult,
  SeamlessContactFilters,
  SeamlessContactResult,
  SeamlessLogger,
  SeamlessResearchResult,
  SeamlessSearchPage,
} from './types';

const DEFAULT_BASE_URL = 'https://api.seamless.ai/api/client/v1';
const noopLogger: SeamlessLogger = { warn: () => {} };

/**
 * Stateless client for the Seamless.ai public API.
 *
 * Every method takes the API key **explicitly** rather than holding one, so a
 * caller-side key pool can rotate keys and meter credits per call. This layer
 * owns HTTP concerns only: Token auth, timeout, transient-retry with backoff,
 * defensive response mapping, and credit/rate-limit header parsing.
 *
 * @example
 * const client = new SeamlessClient();
 * const page = await client.searchContacts(key, { jobTitle: ['Head of Marketing'], contactCountry: ['India'] });
 * const revealed = await client.researchAndWait(key, page.data.results.map(r => r.searchResultId));
 */
export class SeamlessClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly logger: SeamlessLogger;
  private readonly fetchImpl: typeof fetch;

  constructor(options: SeamlessClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxRetries = Math.max(1, options.maxRetries ?? 3);
    this.retryDelayMs = options.retryDelayMs ?? 1_000;
    this.logger = options.logger ?? noopLogger;
    const f = options.fetch ?? globalThis.fetch;
    if (typeof f !== 'function') {
      throw new Error(
        'No fetch implementation found. Use Node >=18, or pass `fetch` in SeamlessClientOptions.',
      );
    }
    this.fetchImpl = f;
  }

  // ── Search contacts (free) ─────────────────────────────────────────────────
  async searchContacts(
    apiKey: string,
    filters: SeamlessContactFilters,
  ): Promise<SeamlessCall<SeamlessSearchPage<SeamlessContactResult>>> {
    const call = await this.request(apiKey, 'POST', '/search/contacts', filters);
    const records = asRecordArray(call.data.contacts ?? call.data.results ?? call.data.data);
    return {
      ...call,
      data: {
        results: records.map(mapContact),
        nextToken: pickString(call.data, ['nextToken', 'next_token']),
      },
    };
  }

  // ── Search companies (free) ────────────────────────────────────────────────
  async searchCompanies(
    apiKey: string,
    filters: SeamlessCompanyFilters,
  ): Promise<SeamlessCall<SeamlessSearchPage<SeamlessCompanyResult>>> {
    const call = await this.request(apiKey, 'POST', '/search/companies', filters);
    const records = asRecordArray(call.data.companies ?? call.data.results ?? call.data.data);
    return {
      ...call,
      data: {
        results: records.map(mapCompany),
        nextToken: pickString(call.data, ['nextToken', 'next_token']),
      },
    };
  }

  // ── Research contacts (paid, 1 credit each) → returns request ids ───────────
  async researchContacts(
    apiKey: string,
    searchResultIds: string[],
  ): Promise<SeamlessCall<{ requestIds: string[] }>> {
    const call = await this.request(apiKey, 'POST', '/contacts/research', { searchResultIds });
    return { ...call, data: { requestIds: pickStringArray(call.data, ['requestIds', 'request_ids']) } };
  }

  // ── Poll research results ──────────────────────────────────────────────────
  async pollResearch(
    apiKey: string,
    requestIds: string[],
  ): Promise<SeamlessCall<{ results: SeamlessResearchResult[] }>> {
    const qs = encodeURIComponent(requestIds.join(','));
    const call = await this.request(apiKey, 'GET', `/contacts/research/poll?requestIds=${qs}`);
    const records = asRecordArray(call.data.results ?? call.data.contacts ?? call.data.data);
    return { ...call, data: { results: records.map(mapResearch) } };
  }

  /**
   * Convenience: kick off research for the given search-result ids, then poll
   * until every reveal is `completed`/`failed` or `maxWaitMs` elapses, whichever
   * comes first. Returns whatever has resolved so far — partial results are
   * normal for the vendor's async reveal, and you keep what you paid for.
   */
  async researchAndWait(
    apiKey: string,
    searchResultIds: string[],
    options: ResearchAndWaitOptions = {},
  ): Promise<SeamlessResearchResult[]> {
    if (searchResultIds.length === 0) return [];
    const maxWaitMs = options.maxWaitMs ?? 60_000;
    const pollIntervalMs = options.pollIntervalMs ?? 2_000;

    const { data } = await this.researchContacts(apiKey, searchResultIds);
    if (data.requestIds.length === 0) return [];

    const deadline = Date.now() + maxWaitMs;
    let attempt = 0;
    let latest: SeamlessResearchResult[] = [];
    while (Date.now() < deadline) {
      attempt += 1;
      const poll = await this.pollResearch(apiKey, data.requestIds);
      latest = poll.data.results;
      const settled = latest.length > 0 && latest.every((r) => r.status !== 'pending');
      if (settled) return latest;
      await sleep(Math.min(pollIntervalMs * attempt, deadline - Date.now()));
    }
    return latest;
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private isTransient(error: unknown): boolean {
    if (error instanceof SeamlessRateLimitError) return true;
    if (error instanceof SeamlessError) {
      // Network/timeout (status null) and 5xx are transient; 4xx (incl. auth) are not.
      return error.status === null || error.status >= 500;
    }
    return false;
  }

  private async request(
    apiKey: string,
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<SeamlessCall<Json>> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await doFetch({
          fetchImpl: this.fetchImpl,
          baseUrl: this.baseUrl,
          apiKey,
          method,
          path,
          body,
          timeoutMs: this.timeoutMs,
        });
        const data = (typeof res.json === 'object' && res.json !== null ? res.json : {}) as Json;
        return {
          data,
          creditsRemaining: parseCredits(res.headers),
          rateLimit: parseRateLimit(res.headers),
        };
      } catch (error) {
        lastError = error;
        const status = error instanceof SeamlessError ? error.status : null;
        this.logger.warn(
          `Seamless ${method} ${path} attempt ${attempt}/${this.maxRetries} failed` +
            (status ? ` (HTTP ${status})` : '') +
            `: ${error instanceof Error ? error.message : String(error)}`,
        );
        if (attempt < this.maxRetries && this.isTransient(error)) {
          const backoff =
            error instanceof SeamlessRateLimitError && error.retryAfterMs != null
              ? error.retryAfterMs
              : this.retryDelayMs * attempt;
          await sleep(backoff);
          continue;
        }
        break;
      }
    }
    throw lastError ?? new SeamlessError('Seamless request failed');
  }
}
