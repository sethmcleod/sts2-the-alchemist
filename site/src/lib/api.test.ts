import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const blob = vi.hoisted(() => ({ list: vi.fn(), put: vi.fn() }));
vi.mock('@vercel/blob', () => blob);

import { GET } from '../../api/pack';
import { POST } from '../../api/runs';

const RUN = {
  alchemist: { schema: 3 },
  ascension: 3,
  data: { deck: [] },
  epochs: 4,
  floor: 51,
  game_version: 'v0.99',
  mod_version: '0.14.22-beta',
  player_hash: '0123456789abcdef',
  playtime: 2400,
  victory: true,
};

let inbox: string[];
let keys: Map<string, string>;
let fetchedUrls: string[];
function fakeFetch(url: string, init?: RequestInit) {
  fetchedUrls.push(url);
  if (url === 'https://redis.test') {
    const [name, ...args] = JSON.parse(String(init!.body)) as [string, ...(number | string)[]];
    const result = {
      DEL: () => void keys.delete(String(args[0])),
      EXPIRE: () => 1,
      HINCRBY: () => {
        const key = `${args[0]} ${args[1]}`;
        const count = Number(keys.get(key) ?? 0) + Number(args[2]);
        keys.set(key, String(count));
        return count;
      },
      LRANGE: () => [...inbox],
      LTRIM: () => void (inbox = inbox.slice(Number(args[1]))),
      RPOP: () => inbox.pop(),
      RPUSH: () => inbox.push(String(args[1])),
      SET: () => {
        if (args.includes('NX') && keys.has(String(args[0]))) return null;
        keys.set(String(args[0]), String(args[1]));
        return 'OK';
      },
    }[name]!();
    return Response.json({ result });
  }
  if (url === 'https://hook.test') return new Response(null, { status: 201 });
  throw new Error(`unexpected fetch ${url}`);
}

beforeEach(() => {
  inbox = [];
  keys = new Map();
  fetchedUrls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => fakeFetch(url, init)),
  );
  vi.stubEnv('KV_REST_API_URL', 'https://redis.test');
  vi.stubEnv('KV_REST_API_TOKEN', 'token');
  vi.stubEnv('CRON_SECRET', 'secret');
  vi.stubEnv('DEPLOY_HOOK_URL', 'https://hook.test');
  blob.put.mockReset();
  blob.list.mockReset().mockResolvedValue({ blobs: [], cursor: undefined });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const upload = (body: unknown) =>
  POST(new Request('https://alchemist.fyi/api/runs', { body: JSON.stringify(body), method: 'POST' }));
const pack = (secret = 'secret') =>
  GET(new Request('https://alchemist.fyi/api/pack', { headers: { authorization: `Bearer ${secret}` } }));

describe('the upload endpoint', () => {
  it('queues a run with an id and a time, and only the known fields', async () => {
    const response = await upload({ ...RUN, extra: 'dropped' });
    expect(response.status).toBe(201);
    const row = JSON.parse(inbox[0]);
    expect(row).toEqual({ created_at: expect.any(String), id: expect.any(String), ...RUN });
  });

  it('fills in the fields older clients leave out', async () => {
    const { alchemist, epochs, ...older } = RUN;
    expect((await upload(older)).status).toBe(201);
    expect(JSON.parse(inbox[0])).toMatchObject({ alchemist: {}, epochs: 0 });
  });

  it('takes Standard, Dread and Blitz runs', async () => {
    for (const mode of ['STANDARD', 'DREAD', 'BLITZ'])
      expect((await upload({ ...RUN, alchemist: { mode: mode.toLowerCase() }, data: { gameMode: mode } })).status).toBe(
        201,
      );
    expect(inbox).toHaveLength(3);
  });

  it('names what is wrong with a run it refuses', async () => {
    const answer = async (body: unknown) => {
      const response = await upload(body);
      return [response.status, await response.text()];
    };
    expect(await answer({ ...RUN, victory: 'yes' })).toEqual([400, 'Missing or wrong: victory.']);
    expect(await answer({ ...RUN, floor: -1 })).toEqual([400, 'Missing or wrong: floor.']);
    expect(await answer([RUN])).toEqual([400, 'The body is not one run.']);
    expect(await answer({ ...RUN, data: { gameMode: 'DAILY' } })).toEqual([400, 'Missing or wrong: game mode.']);
    expect(await answer({ ...RUN, alchemist: { mode: 'custom' } })).toEqual([400, 'Missing or wrong: game mode.']);
    const notJson = await POST(new Request('https://alchemist.fyi/api/runs', { body: '{', method: 'POST' }));
    expect(notJson.status).toBe(400);
    expect((await upload({ ...RUN, data: { pad: 'x'.repeat(500_000) } })).status).toBe(413);
    expect(inbox).toEqual([]);
  });

  it('counts the runs it refuses by reason and day', async () => {
    await upload({ ...RUN, floor: -1 });
    await upload({ ...RUN, floor: -2 });
    await upload({ ...RUN, alchemist: { mode: 'custom' } });
    const day = `runs:rejected:${new Date().toISOString().slice(0, 10)}`;
    expect(keys.get(`${day} floor`)).toBe('2');
    expect(keys.get(`${day} game mode`)).toBe('1');
  });

  it('still answers when the refusal cannot be counted', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => Response.json({ error: 'down' }, { status: 500 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await upload({ ...RUN, floor: -1 })).status).toBe(400);
  });

  it('turns runs away while the queue is flooded', async () => {
    inbox = Array.from({ length: 20_000 }, () => '{}');
    expect((await upload(RUN)).status).toBe(503);
    expect(inbox.length).toBe(20_000);
  });
});

describe('the daily pack', () => {
  const packed = () => {
    const [pathname, body, options] = blob.put.mock.calls[0];
    return {
      lines: gunzipSync(body)
        .toString()
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
      options,
      pathname,
    };
  };

  it('answers only the cron', async () => {
    expect((await pack('wrong')).status).toBe(401);
    expect(blob.put).not.toHaveBeenCalled();
  });

  it('moves the queue into one private file, then starts a build', async () => {
    inbox = [JSON.stringify({ id: 'a' }), JSON.stringify({ id: 'b' })];
    blob.list.mockResolvedValue({ blobs: [{ pathname: 'runs/x.jsonl.gz', size: 9, url: 'https://blob/x' }] });
    const response = await pack();
    expect(await response.json()).toMatchObject({ built: true, packed: 2 });
    const { lines, options, pathname } = packed();
    expect(pathname).toMatch(/^runs\/.+\.jsonl\.gz$/);
    expect(options).toMatchObject({ access: 'private' });
    expect(lines.map((line) => line.id)).toEqual(['a', 'b']);
    expect(inbox).toEqual([]);
    expect(JSON.parse(keys.get('runs:files')!)).toEqual([
      { pathname: 'runs/x.jsonl.gz', size: 9, url: 'https://blob/x' },
    ]);
    expect(fetchedUrls.at(-1)).toBe('https://hook.test');
    expect(keys.has('runs:packing')).toBe(false);
  });

  it('stands aside while another pack runs', async () => {
    inbox = [JSON.stringify({ id: 'a' })];
    keys.set('runs:packing', '1');
    expect(await (await pack()).json()).toEqual({ busy: true, packed: 0 });
    expect(blob.put).not.toHaveBeenCalled();
    expect(inbox.length).toBe(1);
    expect(keys.has('runs:packing')).toBe(true);
  });

  it('keeps runs that arrive while it packs', async () => {
    inbox = [JSON.stringify({ id: 'a' })];
    blob.put.mockImplementation(async () => void inbox.push(JSON.stringify({ id: 'late' })));
    await pack();
    expect(inbox.map((line) => JSON.parse(line).id)).toEqual(['late']);
  });

  it('leaves the queue alone when the file cannot be written', async () => {
    inbox = [JSON.stringify({ id: 'a' })];
    blob.put.mockRejectedValue(new Error('Blob is down'));
    await expect(pack()).rejects.toThrow('Blob is down');
    expect(inbox.length).toBe(1);
    expect(fetchedUrls).not.toContain('https://hook.test');
    expect(keys.has('runs:packing')).toBe(false);
  });

  it('does nothing when nothing is new', async () => {
    expect(await (await pack()).json()).toEqual({ packed: 0 });
    expect(blob.put).not.toHaveBeenCalled();
    expect(fetchedUrls).not.toContain('https://hook.test');
  });
});
