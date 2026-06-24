import { describe, expect, it, vi } from 'vitest';
import { SeamlessClient } from '../src/client';
import { SeamlessApiError, SeamlessAuthError, SeamlessRateLimitError } from '../src/errors';

/** Build a fetch stub that returns a JSON body + headers, recording calls. */
function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
}

describe('SeamlessClient HTTP behavior', () => {
  it('sends the bare Token header (not Authorization: Bearer) and parses results', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        { contacts: [{ searchResultId: 'sr1', firstName: 'Asha' }], nextToken: 'n2' },
        { headers: { 'x-publicapi-credits': '980', 'x-ratelimit-remaining': '57' } },
      ),
    );
    const client = new SeamlessClient({ fetch: fetchMock as unknown as typeof fetch });

    const res = await client.searchContacts('KEY123', { jobTitle: ['CMO'] });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.seamless.ai/api/client/v1/search/contacts');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Token).toBe('KEY123');
    expect(headers.Authorization).toBeUndefined();

    expect(res.data.results[0]!.firstName).toBe('Asha');
    expect(res.data.nextToken).toBe('n2');
    expect(res.creditsRemaining).toBe(980);
    expect(res.rateLimit.remaining).toBe(57);
  });

  it('does NOT retry a 401 and throws SeamlessAuthError', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: 'bad key' }, { status: 401 }));
    const client = new SeamlessClient({ fetch: fetchMock as unknown as typeof fetch, maxRetries: 3 });

    await expect(client.searchContacts('DEAD', {})).rejects.toBeInstanceOf(SeamlessAuthError);
    expect(fetchMock).toHaveBeenCalledOnce(); // auth errors are terminal
  });

  it('retries a 500 then succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ msg: 'oops' }, { status: 500 }))
      .mockResolvedValueOnce(jsonResponse({ companies: [{ companyId: 'c1' }] }));
    const client = new SeamlessClient({
      fetch: fetchMock as unknown as typeof fetch,
      retryDelayMs: 1,
    });

    const res = await client.searchCompanies('KEY', { companyName: 'Acme' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.data.results[0]!.companyId).toBe('c1');
  });

  it('surfaces SeamlessRateLimitError with parsed Retry-After', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: 'slow down' }, { status: 429, headers: { 'retry-after': '2' } }),
    );
    const client = new SeamlessClient({ fetch: fetchMock as unknown as typeof fetch, maxRetries: 1 });

    const err = await client.searchContacts('KEY', {}).catch((e) => e);
    expect(err).toBeInstanceOf(SeamlessRateLimitError);
    expect((err as SeamlessRateLimitError).retryAfterMs).toBe(2000);
  });

  it('throws SeamlessApiError on a non-JSON 200 body', async () => {
    const fetchMock = vi.fn(
      async () => new Response('<html>nope</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    const client = new SeamlessClient({ fetch: fetchMock as unknown as typeof fetch });
    await expect(client.searchContacts('KEY', {})).rejects.toBeInstanceOf(SeamlessApiError);
  });
});
