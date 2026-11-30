import { INBOX, redis } from './_redis.js';

const INBOX_LIMIT = 20_000;
const MAX_BODY = 400_000;
const REJECTED = 'runs:rejected:';
const REJECTED_DAYS = 90;

type Check = (value: unknown) => boolean;
const textUpTo =
  (max: number): Check =>
  (value) =>
    typeof value === 'string' && value.length > 0 && value.length <= max;
const wholeUpTo =
  (max: number): Check =>
  (value) =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;
const objectUpTo =
  (max: number): Check =>
  (value) =>
    typeof value === 'object' && value !== null && !Array.isArray(value) && JSON.stringify(value).length <= max;

const FIELDS: Record<string, Check> = {
  alchemist: objectUpTo(65_536),
  ascension: wholeUpTo(100),
  data: objectUpTo(262_144),
  epochs: wholeUpTo(1000),
  floor: wholeUpTo(1000),
  game_version: textUpTo(40),
  mod_version: textUpTo(40),
  player_hash: textUpTo(64),
  playtime: wholeUpTo(2 ** 31 - 1),
  victory: (value) => typeof value === 'boolean',
};
const DEFAULTS: Record<string, unknown> = { alchemist: {}, epochs: 0 };
const MODES = ['standard', 'dread', 'blitz'];

const modeOf = (row: Record<string, unknown>) => {
  const modes = [(row.alchemist as { mode?: unknown }).mode, (row.data as { gameMode?: unknown }).gameMode];
  return modes.find((mode) => mode !== undefined) ?? 'standard';
};

async function refuse(reason: string, message: string, status = 400) {
  const key = REJECTED + new Date().toISOString().slice(0, 10);
  try {
    if ((await redis(['HINCRBY', key, reason, 1])) === 1) await redis(['EXPIRE', key, REJECTED_DAYS * 86_400]);
  } catch (error) {
    console.error(`Could not count a refused run: ${error}`);
  }
  return new Response(message, { status });
}

export async function POST(request: Request) {
  const body = await request.text();
  if (body.length > MAX_BODY) return refuse('too large', 'The run is too large.', 413);
  let run: Record<string, unknown>;
  try {
    run = JSON.parse(body);
  } catch {
    return refuse('not json', 'The body is not JSON.');
  }
  if (typeof run !== 'object' || run === null || Array.isArray(run))
    return refuse('not one run', 'The body is not one run.');

  const row: Record<string, unknown> = { created_at: new Date().toISOString(), id: crypto.randomUUID() };
  for (const [name, check] of Object.entries(FIELDS)) {
    const value = run[name] ?? DEFAULTS[name];
    if (!check(value)) return refuse(name, `Missing or wrong: ${name}.`);
    row[name] = value;
  }
  const mode = modeOf(row);
  if (typeof mode !== 'string' || !MODES.includes(mode.toLowerCase()))
    return refuse('game mode', 'Missing or wrong: game mode.');

  const queueLength = (await redis(['RPUSH', INBOX, JSON.stringify(row)])) as number;
  if (queueLength > INBOX_LIMIT) {
    await redis(['RPOP', INBOX]);
    return refuse('queue full', 'Too many runs are waiting. Try again tomorrow.', 503);
  }
  return new Response(null, { status: 201 });
}
