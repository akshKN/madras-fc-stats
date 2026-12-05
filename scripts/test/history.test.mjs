import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../../site/history.js';

const p = (name, o = {}) => ({ name, sec: 5400, g: 0, a: 0, mom: 0, pm: 10, tm: 1, rc: 0, rt: 7, ...o });
const matches = [
  { id: '1', ts: 1795000000, type: 'league', opp: { name: 'Alpha FC' }, gf: 3, ga: 1, result: 'W', players: [p('ann', { g: 2, rt: 8 }), p('bob', { a: 1 })] },
  { id: '2', ts: 1797600000, type: 'playoff', opp: { name: 'Beta' }, gf: 0, ga: 2, result: 'L', players: [p('ann', { rt: 6 }), p('bob', { sec: 0 })] },
];

test('club split subtracts tracked games from EA season totals', () => {
  const s = H.clubSplit({ gamesPlayed: '10', wins: '6', ties: '1', losses: '3', goals: '20', goalsAgainst: '12' }, matches);
  assert.deepEqual(s.tracked, { n: 2, w: 1, d: 0, l: 1, gf: 3, ga: 3 });
  assert.deepEqual(s.before, { n: 8, w: 5, d: 1, l: 2, gf: 17, ga: 9 });
  assert.equal(H.clubSplit(null, matches).before, null);
});

test('player split: exact counts, rating backed out of the career average, leavers kept', () => {
  const members = [{ name: 'ann', gamesPlayed: 12, goals: 7, assists: 1, manOfTheMatch: 2, passesMade: 200, tacklesMade: 5, redCards: 0, ratingAve: 7.5 }];
  const rows = H.playerSplit(members, matches);
  const ann = rows.find((r) => r.name === 'ann');
  assert.equal(ann.tracked.gp, 2);
  assert.equal(ann.before.gp, 10);
  assert.equal(ann.before.g, 5);
  assert.equal(ann.before.rating.toFixed(2), ((7.5 * 12 - 14) / 10).toFixed(2));
  const bob = rows.find((r) => r.name === 'bob');
  assert.equal(bob.left, true);
  assert.equal(bob.tracked.gp, 1); // didn't get on the pitch in match 2
});

test('never shows negative "before" numbers when EA lags behind', () => {
  const rows = H.playerSplit([{ name: 'ann', gamesPlayed: 1, goals: 0, ratingAve: 7 }], matches);
  assert.equal(rows[0].before.gp, 0);
  assert.equal(rows[0].before.g, 0);
  assert.equal(rows[0].before.rating, null);
});

test('filters and months', () => {
  assert.equal(H.filterMatches(matches, { type: 'playoff' }).length, 1);
  assert.equal(H.filterMatches(matches, { result: 'W' })[0].id, '1');
  assert.equal(H.filterMatches(matches, { player: 'bob' }).length, 1);
  assert.equal(H.filterMatches(matches, { opp: 'alp' }).length, 1);
  const m = H.byMonth(matches, 'America/Chicago');
  assert.equal(m.length, 2);
  assert.ok(m[0].key > m[1].key);
});

test('parseSeasons never throws on junk', () => {
  assert.deepEqual(H.parseSeasons(null), []);
  assert.deepEqual(H.parseSeasons({ seasons: [{ game: 'FC 26' }, { game: 'FC 25', players: [] }] }).length, 1);
});
