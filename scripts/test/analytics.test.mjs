import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../../site/analytics.js';

const P = (name, sec = 5400, extra = {}) => ({ name, pos: 'midfielder', g: 0, a: 0, sh: 0, pm: 8, pa: 10, tm: 1, ta: 2, rt: 7, mom: 0, rc: 0, gc: 0, sec, ...extra });
const M = (id, ts, result, gf, ga, players) => ({ id, ts, result, gf, ga, opp: { name: 'X' }, players });
const matches = [
  M('1', 100, 'W', 3, 1, [P('a', 5400, { g: 2, rt: 9 }), P('b'), P('c')]),
  M('2', 200, 'L', 0, 2, [P('a', 5400, { rt: 5 }), P('b', 5400, { g: 0, rt: 7 })]),
  M('3', 300, 'W', 2, 0, [P('a'), P('b', 5400, { rt: 8 }), P('c'), P('d', 0)]),
];

test('byHeadcount ignores players with no game time and groups results', () => {
  const r = A.byHeadcount(matches);
  assert.deepEqual(r.map((x) => [x.humans, x.n, x.w, x.l]), [[3, 2, 2, 0], [2, 1, 0, 1]]);
  assert.equal(r[0].winPct, 1);
  assert.equal(r[0].gdPerGame, 2);
});

test('trios needs a minimum sample and counts only full trios', () => {
  assert.equal(A.trios(matches, 3).length, 0);
  const t = A.trios(matches, 2);
  assert.deepEqual(t[0].names, ['a', 'b', 'c']);
  assert.equal(t[0].n, 2);
});

test('compare limits to the last N matches and picks the edge direction', () => {
  const all = A.compare(matches, {}, 'a', 'b', 'all');
  assert.equal(all.rows.find((r) => r.key === 'g').edge, 'a');
  assert.equal(all.rows.find((r) => r.key === 'concededPer90').edge, null); // equal values
  const last1 = A.compare(matches, {}, 'a', 'b', 1);
  assert.equal(last1.games, 1);
  assert.equal(last1.appsA, 1);
  assert.equal(last1.rows.find((r) => r.key === 'rating').edge, 'b'); // 7 vs 8 in the latest match
});

test('compare gives null (not zero) for players with no data in the window', () => {
  const r = A.compare(matches, {}, 'a', 'zed', 'all');
  assert.equal(r.rows.find((x) => x.key === 'rating').b, null);
  assert.equal(r.rows.find((x) => x.key === 'rating').edge, null);
});

test('byOpponentStrength splits on rating and counts unrated games', () => {
  const m = (result, gf, ga, skill, ourSkill) => ({ result, gf, ga, opp: { name: 'X', skill }, ourSkill, players: [] });
  const r = A.byOpponentStrength([m('W', 2, 0, 1700, 1600), m('L', 0, 1, 1650, 1600), m('W', 3, 1, 1500, 1600), m('D', 1, 1, undefined, 1600), m('W', 1, 0, 1600, undefined)]);
  assert.deepEqual([r.stronger.n, r.stronger.w, r.weaker.n, r.unknown, r.rated], [2, 1, 1, 2, 3]);
  assert.equal(r.stronger.winPct, 0.5);
  assert.equal(A.byOpponentStrength([]).stronger.winPct, null);
});

test('roles: stats count only the matches played in that role', () => {
  const Q = (name, pos, extra = {}) => ({ ...P(name), pos, ...extra });
  const ms = [
    M('1', 100, 'W', 3, 0, [Q('a', 'forward', { g: 2, rt: 9 }), Q('b', 'midfielder', { rt: 6 })]),
    M('2', 200, 'L', 0, 1, [Q('a', 'midfielder', { rt: 5 }), Q('b', 'midfielder', { rt: 8 })]),
    M('3', 300, 'W', 1, 0, [Q('a', 'forward', { g: 1, rt: 8 }), Q('c', 'forward', { sec: 0 })]),
  ];
  assert.deepEqual(A.rolesPlayed(ms), ['midfielder', 'forward']); // most-used first: 3 midfield games vs 2 forward
  const fw = A.roleTable(ms, {}, 'forward');
  assert.deepEqual(fw.map((r) => [r.name, r.apps, r.g]), [['a', 2, 3]]); // c had no game time
  assert.equal(fw[0].rating, 8.5);
  assert.equal(fw[0].small, true);
  const mine = A.playerRoles(ms, {}, 'a');
  assert.deepEqual(mine.map((r) => [r.role, r.apps, r.rating]), [['forward', 2, 8.5], ['midfielder', 1, 5]]);
  assert.deepEqual(A.playerRoles(ms, {}, 'nobody'), []);
  assert.deepEqual(A.roleTable(ms, {}, 'defender'), []);
});

test('archetypes: names follow the in-game order and results split per build', async () => {
  const A = await import('../../site/analytics.js');
  assert.equal(A.archName(9), 'Creator');
  assert.equal(A.archName(11), 'Magician');
  assert.equal(A.archName(99), 'Archetype 99');
  const p = (arch, o = {}) => ({ name: 'me', arch, sec: 5400, g: 0, a: 0, sh: 0, pm: 10, pa: 10, tm: 0, ta: 0, rt: 7, mom: 0, ...o });
  const ms = [
    { result: 'W', players: [p(9, { g: 1 })] }, { result: 'L', players: [p(9)] }, { result: 'W', players: [p(11, { a: 2 })] },
    { result: 'W', players: [p(11, { sec: 0 })] },
  ];
  const rows = A.playerArchetypes(ms, 'me');
  assert.deepEqual(rows.map((r) => [r.name, r.apps, r.w]), [['Creator', 2, 1], ['Magician', 1, 1]]);
  assert.equal(rows[1].gaPerGame, 2);
});
