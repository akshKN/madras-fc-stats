import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../../site/intel.js';
import * as SC from '../../site/scouting.js';

const names = ['ann', 'bob', 'cat', 'dan'];
const matches = [], events = {};
for (let i = 0; i < 20; i++) {
  const id = String(i);
  matches.push({ id, ts: 1795000000 + i * 3600, type: 'league', result: 'W', gf: 2, ga: 1, opp: { name: 'x' },
    players: names.map((n) => ({ name: n, pos: 'midfielder', sec: 5400, g: 0, a: 0, sh: 1, pm: 20, pa: 25, tm: 1, ta: 2, rt: 7, mom: 0 })) });
  // ann carries and beats far more; codes 30-35 = fwd/back/side completed/failed
  events[id] = Object.fromEntries(names.map((n) => [n, n === 'ann' ? '97:20,112:5,174:30,30:10,31:2,32:4,33:1,34:6,35:1' : '97:10,112:1,174:20,30:8,31:2,32:5,33:1,34:5,35:1']));
}

test('benchmarks use pooled attempts for pass direction and per-90 rates', () => {
  const rows = I.benchmarks(matches, events, 'midfielder');
  const ann = rows.find((r) => r.name === 'ann');
  assert.equal(ann.carriesPer90.toFixed(2), '20.00');
  assert.equal(ann.sbPct.toFixed(3), (10 / 12).toFixed(3)); // (4+6) completed of (4+1+6+1)
  assert.equal(ann.sbShare.toFixed(3), (12 / 24).toFixed(3));
});

test('profile: same rules for everyone, ranked facts carry numbers, no possession-lost', () => {
  const rep = SC.build(matches, events);
  const p = I.profile(matches, events, rep, 'ann');
  assert.equal(p.primary, 'midfielder');
  assert.ok(p.strengths.some((s) => /Highest midfield carries per 90/.test(s.text) && /20\.00/.test(s.text)));
  assert.match(p.headline, /20 midfield games/);
  const txt = JSON.stringify(p);
  assert.ok(!/possession lost|possLost/i.test(txt));
  const bob = I.profile(matches, events, rep, 'bob');
  assert.ok(!bob.strengths.some((s) => /Highest/.test(s.text))); // tied group: nobody singled out
  assert.equal(I.squadSummary(matches, events, rep).length, 4);
});
