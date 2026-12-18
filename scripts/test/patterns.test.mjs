import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../site/patterns.js';

// 30 matches: ann always plays; bob plays in the first 15. Opponents alternate stronger / weaker.
const matches = [], events = {};
for (let i = 0; i < 30; i++) {
  const id = String(i);
  const stronger = i % 2 === 0;
  const withBob = i < 15;
  const result = withBob ? 'W' : stronger ? 'L' : 'D';
  const ps = [{ name: 'ann', pos: 'midfielder', sec: 5400, g: withBob ? 1 : 0, a: 0, sh: 2, pm: 30, pa: 36, tm: 2, ta: 3, rt: 7.5 },
    { name: 'cat', pos: 'midfielder', sec: 5400, g: 0, a: 0, sh: 1, pm: 10, pa: 20, tm: 1, ta: 2, rt: 6.5 }];
  if (withBob) ps.push({ name: 'bob', pos: 'forward', sec: 5400, g: 1, a: 1, sh: 3, pm: 15, pa: 20, tm: 0, ta: 1, rt: 8 });
  matches.push({ id, ts: 1795000000 + i * 3600, type: 'league', result, gf: result === 'W' ? 2 : result === 'D' ? 1 : 0, ga: result === 'L' ? 2 : 1,
    opp: { name: 'x', skill: stronger ? 1700 : 1500 }, ourSkill: 1600, players: ps });
  events[id] = Object.fromEntries(ps.map((p) => [p.name, '97:10,30:8,31:2,32:3,33:1,34:4,35:1,152:1,112:2,6:1']));
}

test('opponent bands use our rating from before the match', () => {
  const b = P.bandOf(matches);
  assert.equal(b.get('0').band, 'unrated'); // no earlier rating yet
  assert.equal(b.get('2').band, 'stronger');
  assert.equal(b.get('3').band, 'weaker');
  const t = P.teamBands(matches, events);
  assert.equal(t.bands.stronger.n + t.bands.weaker.n + t.unrated, 30);
});

test('distribution: share of position and low-volume flag', () => {
  const d = P.distribution(matches, events, 'midfielder');
  const ann = d.find((x) => x.name === 'ann'), cat = d.find((x) => x.name === 'cat');
  assert.equal(ann.shareOfPosition.toFixed(2), '0.75'); // 30 of 40 completed
  assert.equal(cat.lowVolume, false); // 20 attempts vs ann's 36: above half the median
  assert.equal(ann.carriesPerPass.toFixed(3), (10 / 36).toFixed(3));
});

test('result patterns: associations with points, reported with sample size', () => {
  const rp = P.resultPatterns(matches, events);
  assert.equal(rp.n, 30);
  assert.equal(rp.byResult.W.n, 15);
  const h = rp.assoc.find((a) => a.key === 'humans');
  assert.ok(h.r > 0.5); // more humans (bob) went with wins in this fixture
  assert.ok(rp.assoc.every((a) => 'withinBands' in a && a.n > 0));
});

test('with/without: flags unequal comparisons; trends need 20 games for a sustained call', () => {
  const ww = P.withWithout(matches, events, 'ann', 'midfielder');
  const bob = ww.find((x) => x.mate === 'bob');
  assert.equal(bob.with.n, 15); assert.equal(bob.without.n, 15);
  assert.ok(bob.with.ppg > bob.without.ppg);
  assert.ok(bob.notes.some((n) => /squad size/.test(n)));
  const t = P.trends(matches, events, 'ann', 'midfielder');
  const ga = t.metrics.find((m) => m.key === 'gaPer90');
  assert.equal(ga.sustained?.direction, 'down'); // 1 per game, then 0 for the last 15
  assert.equal(P.trends(matches.slice(0, 12), events, 'ann', 'midfielder').metrics[0].sustained, null);
});
