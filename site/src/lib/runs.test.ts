import { describe, expect, it } from 'vitest';
import { Lang } from './lang';
import { cardRows, DEFAULT_FILTERS, Runs } from './runs';
import type { CardInfo, Summary, TableFile } from './types';
import { overview } from './views/overview';

const TOTALS = ['runs', 'wins'];
const empty = (key: string[], counts: string[]): TableFile => ({ counts, key, rows: [] });
const card = (rarity: CardInfo['rarity']) => ({ name: rarity, rarity, tags: [] }) as unknown as CardInfo;

function summary(): Summary {
  return {
    acts: empty(['group', 'act'], ['fights', 'turns', 'damage']),
    ascensions: empty(['group', 'ascension'], TOTALS),
    badges: empty(['group', 'badge', 'tier'], ['runs']),
    card_info: { 'X-A': card('Common'), 'X-B': card('Common'), 'X-C': card('Common'), 'X-S': card('Basic') },
    counters: empty(['group', 'counter'], ['count', 'runs']),
    days: empty(['group', 'day'], TOTALS),
    death_floors: empty(['group', 'floor'], ['deaths']),
    groups: {
      counts: [],
      key: ['version', 'build', 'ascension', 'pool', 'coop'],
      rows: [
        ['v0.1.0', 'b1', 0, 'full', 0],
        ['v0.2.0', 'b1', 0, 'full', 0],
        ['v0.3.0', 'b1', 0, 'full', 0],
        ['v0.3.0', 'b1', 0, 'full', 1],
      ],
    },
    histograms: empty(['group', 'metric', 'bin'], TOTALS),
    icons: {},
    meta: {
      histograms: {},
      prefix: 'X-',
      schema_since: {},
      versions: ['v0.1.0', 'v0.2.0', 'v0.3.0'],
    },
    names: {},
    potion_info: {},
    power_info: {},
    relic_info: {},
    rest: empty(['group', 'act', 'choice'], ['picks']),
    themes: empty(['group', 'theme'], TOTALS),
    totals: {
      counts: TOTALS,
      key: ['group'],
      rows: [
        [0, 400, 100],
        [1, 300, 120],
        [2, 250, 110],
        [3, 900, 300],
      ],
    },
  } as unknown as Summary;
}

const CARD_COUNTS = [
  'held',
  'held_wins',
  'held_twice',
  'held_twice_wins',
  'offered',
  'picked',
  'early_picks',
  'early_pick_wins',
  'upgraded',
  'held_with_plays',
  'plays',
  'held_never_played',
  'ferment_plays',
  'ferment_turns',
  'held_lift',
];
const cardRow = (group: number, id: string, held: number, wins: number, lift = 0) => [
  group,
  id,
  held,
  wins,
  ...Array(CARD_COUNTS.length - 3).fill(0),
  lift,
];

describe('Runs', () => {
  const runs = new Runs(summary(), {
    cards: {
      counts: CARD_COUNTS,
      key: ['group', 'card'],
      rows: [
        cardRow(2, 'X-A', 50, 30, 5000),
        cardRow(2, 'X-B', 40, 20, -2000),
        cardRow(2, 'X-C', 5, 5, 3000),
        cardRow(2, 'X-S', 90, 40),
      ],
    },
  });

  it('starts "recent versions" where the newest ones reach 500 solo runs', () => {
    expect(runs.recentStart).toBe('v0.2.0');
    expect(runs.totals(runs.select({ ...DEFAULT_FILTERS, players: 'solo' })).runs).toBe(550);
  });

  it('filters runs by whether they used an expansion mod', () => {
    const grouped = summary();
    const groups = grouped.groups as TableFile;
    groups.key.push('expansion');
    groups.rows.forEach((row, i) => row.push(i === 1 ? 1 : 0));
    const split = new Runs(grouped);
    expect(
      split.totals(split.select({ ...DEFAULT_FILTERS, expansions: 'with', players: 'all', version: 'all' })).runs,
    ).toBe(300);
    expect(
      split.totals(split.select({ ...DEFAULT_FILTERS, expansions: 'without', players: 'all', version: 'all' })).runs,
    ).toBe(1550);
  });

  it('reads a card from the runs it can appear in', () => {
    const grouped = summary();
    const groups = grouped.groups as TableFile;
    groups.key.push('expansion');
    groups.rows.forEach((row, i) => row.push(i < 2 ? 1 : 0));
    const split = new Runs(grouped);
    const runsFor = (...tags: string[]) => {
      const filters = split.cardFilters({ tags });
      return [filters.version, split.totals(split.select(filters)).runs];
    };
    expect(split.cardFilters({ tags: [] })).toBe(DEFAULT_FILTERS);
    expect(runsFor('Hero')).toEqual(['>=v0.1.0', 700]);
    expect(runsFor('Multiplayer')).toEqual(['>=v0.3.0', 900]);
  });

  it('keeps game modes apart and starts on the default game patch', () => {
    const grouped = summary();
    const groups = grouped.groups as TableFile;
    groups.key.push('mode');
    groups.rows = [
      ['v0.3.0', 'v0.111.0', 0, 'full', 0, 'standard'],
      ['v0.3.0', 'v0.113.0', 0, 'full', 0, 'standard'],
      ['v0.3.0', 'v0.113.1', 10, 'full', 0, 'dread'],
      ['v0.3.0', 'v0.113.0', 0, 'full', 0, 'blitz'],
    ];
    grouped.meta.default_patch = 'v0.111';
    const split = new Runs(grouped);
    const runsIn = (filters: Partial<typeof DEFAULT_FILTERS>) =>
      split.totals(split.select({ ...DEFAULT_FILTERS, ...filters })).runs;
    expect(runsIn({})).toBe(700);
    expect(runsIn({ build: 'latest' })).toBe(400);
    expect(runsIn({ build: 'v0.113' })).toBe(300);
    expect(runsIn({ build: 'v0.113', mode: 'dread' })).toBe(250);
    expect(runsIn({ build: 'all', mode: 'blitz' })).toBe(900);
    expect(runsIn({ mode: 'dread' })).toBe(250);
    expect(split.patch('latest', 'dread')).toBe('v0.113');
    expect(split.recentStartFor({ build: 'v0.113', mode: 'standard' })).toBe('v0.1.0');
    expect(split.recentStartFor({ build: 'all', mode: 'standard' })).toBe('v0.3.0');
  });

  it('counts runs per day from every game version', () => {
    const grouped = summary();
    const groups = grouped.groups as TableFile;
    groups.key.push('mode');
    groups.rows = [
      ['v0.3.0', 'v0.111.0', 0, 'full', 0, 'standard'],
      ['v0.3.0', 'v0.113.0', 0, 'full', 0, 'standard'],
    ];
    (grouped.days as TableFile).rows = [
      [0, '2026-11-01', 5, 2],
      [1, '2026-11-01', 7, 3],
    ];
    grouped.meta.default_patch = 'v0.111';
    grouped.meta.last_day = '2026-11-01';
    grouped.meta.histograms = { run_minutes: { last: 0, width: 1 } };
    const model = overview(new Lang({ code: 'en', lang: 'en' }), new Runs(grouped), DEFAULT_FILTERS);
    expect(model.days.at(-1)?.value).toBe(12);
  });

  it('filters by players and by one version', () => {
    expect(runs.totals(runs.select({ ...DEFAULT_FILTERS, players: 'coop' })).runs).toBe(900);
    expect(runs.totals(runs.select({ ...DEFAULT_FILTERS, version: 'v0.1.0' })).runs).toBe(400);
    expect(runs.totals(runs.select({ ...DEFAULT_FILTERS, players: 'all', version: '>=v0.3.0' })).runs).toBe(1150);
  });

  it('ranks a card among the cards of its rarity with enough runs', () => {
    const rows = cardRows(runs, runs.select(DEFAULT_FILTERS), 10);
    expect(rows.get('X-A')).toMatchObject({ rank: 1, ranked: 2, winrate: 0.6 });
    expect(rows.get('X-B')).toMatchObject({ rank: 2, ranked: 2 });
    expect(rows.get('X-A')!.peer).toBeCloseTo(0.55);
    expect(rows.get('X-C')!.rank).toBeUndefined();
    expect(rows.get('X-S')!.peer).toBeNull();
  });

  it('compares the skill-adjusted lift with the middle card of the rarity', () => {
    const rows = cardRows(runs, runs.select(DEFAULT_FILTERS), 10);
    expect(rows.get('X-A')!.lift).toBeCloseTo(0.1);
    expect(rows.get('X-A')!.liftVsPeers).toBeCloseTo(0.075);
    expect(rows.get('X-B')!.liftVsPeers).toBeCloseTo(-0.075);
    expect(rows.get('X-C')!.liftVsPeers).toBeNull();
    expect(rows.get('X-S')!.liftVsPeers).toBeNull();
  });

  it('names a model it has no words for from its id', () => {
    expect(runs.name('X-KNOWLEDGE_OF_THE_DEEP')).toBe('Knowledge of the Deep');
  });
});
