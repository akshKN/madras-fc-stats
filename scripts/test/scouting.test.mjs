import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as SC from '../../site/scouting.js';

// 6 midfielders, 20 games each. "ace" creates far more than the rest; "new" has 2 games.
const names = ['ace', 'bee', 'cee', 'dee', 'eee', 'fff'];
const matches = [];
for (let i = 0; i < 20; i++) {
  matches.push({ id: String(i), ts: 1795000000 + i * 3600, type: 'league', result: 'W', gf: 2, ga: 1, opp: { name: 'X' },
    players: [...names, ...(i < 2 ? ['new'] : [])].map((n, j) => ({ name: n, pos: 'midfielder', sec: 5400, g: j === 1 ? 1 : 0, a: n === 'ace' ? 2 : i % 3 === j % 3 ? 1 : 0,
      sh: 2, pm: 20 + j, pa: 25 + j, tm: 1 + (j % 2), ta: 4, rt: 7 + j / 10, mom: 0 })) });
}
const events = Object.fromEntries(matches.map((m) => [m.id, Object.fromEntries(m.players.map((p) => [p.name, `152:${p.name === 'ace' ? 8 : 2},30:10,174:3`]))]));

test('builds profiles for every player and finds the measurable roles', () => {
  const r = SC.build(matches, events);
  assert.deepEqual(r.roles, ['midfielder']);
  assert.equal(r.players.size, 7);
});

test('a standout creator is labelled, with evidence', () => {
  const ace = SC.build(matches, events).players.get('ace');
  assert.ok(ace.dims.creativity > 65);
  const pm = ace.styles.find((s) => s.id === 'playmaker');
  assert.ok(pm, 'Creative playmaker label');
  assert.ok(pm.evidence.length >= 2);
  assert.ok(ace.strengths.some((s) => s.key === 'assistsPer90'));
});

test('too few games: no labels, no verdicts, scores pulled toward 50', () => {
  const p = SC.build(matches, events).players.get('new');
  assert.equal(p.evidence.level, 'low');
  assert.deepEqual(p.styles, []);
  assert.deepEqual(p.strengths, []);
  assert.deepEqual(p.weaknesses, []);
});

test('never uses the codes that failed the screenshot check', () => {
  for (const k of ['possWonPer90', 'possLostPer90', 'shotAcc', 'shotsOnTarget']) assert.equal(SC.METRICS[k], undefined);
});

test('development needs 15 games and only flags real changes', () => {
  const p = SC.build(matches, events).players.get('bee');
  assert.equal(p.development.ready, true);
  assert.deepEqual(p.development.items, []); // bee is identical every game
  assert.equal(SC.build(matches, events).players.get('new').development.ready, false);
});

test('pairs: together vs apart, and lift only with enough games', () => {
  const ms = [];
  for (let i = 0; i < 12; i++) {
    const both = i < 6; // a+b win together; a alone draws; b alone loses
    const players = both ? ['a', 'b'] : i < 9 ? ['a'] : ['b'];
    const result = both ? 'W' : players[0] === 'a' ? 'D' : 'L';
    ms.push({ id: String(i), ts: i, result, gf: result === 'W' ? 2 : result === 'D' ? 1 : 0, ga: result === 'L' ? 2 : 1, opp: { name: 'x' },
      players: players.map((n) => ({ name: n, pos: 'midfielder', sec: 5400, pm: 10, pa: 12, sh: 1, tm: 1 })) });
  }
  const pr = SC.pairs(ms).pairs[0];
  assert.equal(pr.together.n, 6);
  assert.equal(pr.aOnly.n, 3);
  assert.equal(pr.bOnly.n, 3);
  assert.equal(pr.lift, 3 - 1); // 3 pts/game together vs a's 1 pt/game alone
});

test('lineup: past results and gaps, no prediction', () => {
  const rep = SC.build(matches, events);
  const L = SC.lineup(matches, rep, { ace: 'midfielder', bee: 'forward' });
  assert.equal(L.exact.n, 20);
  assert.equal(L.sameRoles.n, 0); // bee never played forward
  assert.ok(L.flags.some((f) => f.text.includes('bee has never played forward')));
  assert.equal(L.predicted, undefined);
  assert.equal(SC.lineup(matches, rep, { ace: 'midfielder' }), null);
});

test('forecast check: walk-forward, keeps the average unless a model clearly wins', () => {
  const ms = [];
  for (let i = 0; i < 40; i++) ms.push({ id: String(i), ts: i, result: i % 2 ? 'W' : 'L', gf: 1, ga: 1, opp: { name: 'x' },
    players: ['p', 'q', 'r'].map((n) => ({ name: n, pos: 'midfielder', sec: 5400, g: 1, a: 0, pm: 20, tm: 1, rt: 7 })) });
  const t = SC.forecastTest(ms);
  assert.equal(t.ready, true);
  for (const v of Object.values(t.targets)) assert.equal(v.winner, 'baseline'); // constant data: nothing can beat the average
  assert.equal(SC.forecastTest(ms.slice(0, 10)).ready, false);
  const next = SC.nextMatch(ms, t, 'p');
  assert.ok(next.every((r) => r.est === null));
});
