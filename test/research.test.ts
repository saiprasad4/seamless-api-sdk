import { describe, expect, it, vi } from 'vitest';
import { SeamlessClient } from '../src/client';

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('researchAndWait — async reveal polling', () => {
  it('returns [] without any HTTP call when given no ids', async () => {
    const fetchMock = vi.fn();
    const client = new SeamlessClient({ fetch: fetchMock as unknown as typeof fetch });
    expect(await client.researchAndWait('KEY', [])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('kicks off research, polls until every reveal settles, returns completed rows', async () => {
    const fetchMock = vi
      .fn()
      // 1) POST /contacts/research -> request ids
      .mockResolvedValueOnce(json({ requestIds: ['req1', 'req2'] }))
      // 2) first poll: still pending
      .mockResolvedValueOnce(json({ results: [{ id: 's1', status: 'pending' }, { id: 's2', status: 'pending' }] }))
      // 3) second poll: both done
      .mockResolvedValueOnce(
        json({ results: [{ id: 's1', email: 'a@x.com' }, { id: 's2', status: 'not_found' }] }),
      );

    const client = new SeamlessClient({ fetch: fetchMock as unknown as typeof fetch });
    const out = await client.researchAndWait('KEY', ['s1', 's2'], { pollIntervalMs: 1, maxWaitMs: 5000 });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(out.find((r) => r.searchResultId === 's1')?.status).toBe('completed');
    expect(out.find((r) => r.searchResultId === 's1')?.email).toBe('a@x.com');
    expect(out.find((r) => r.searchResultId === 's2')?.status).toBe('failed');

    // the poll request encodes the request ids it got back from research
    const pollUrl = fetchMock.mock.calls[1]![0] as string;
    expect(pollUrl).toContain('/contacts/research/poll?requestIds=req1%2Creq2');
  });

  it('returns the latest partial results when the deadline passes before settling', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ requestIds: ['req1'] }))
      // a fresh Response per poll — a Response body can only be read once
      .mockImplementation(async () => json({ results: [{ id: 's1', status: 'pending' }] }));

    const client = new SeamlessClient({ fetch: fetchMock as unknown as typeof fetch });
    const out = await client.researchAndWait('KEY', ['s1'], { pollIntervalMs: 1, maxWaitMs: 30 });

    expect(out).toHaveLength(1);
    expect(out[0]!.status).toBe('pending');
  });
});
