import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as RV from '../../site/review.js';

const matches = [], events = {};
for (let i = 0; i < 24; i++) {
  const id = String(i), r = i % 3 === 0 ? 'L' : 'W';
  const ps = [{ name: 'ann', pos: 'midfielder', sec: 5400, g: i % 2, a: 1, sh: 2, pm: 30, pa: 36, tm: 2, ta: 3, rt: 7.5 },
    { name: 'cat', pos: 'midfielder', sec: 5400, g: 0, a: 0, sh: 1, pm: 20, pa: 26, tm: 1, ta: 2, rt: 6.8 },
    { name: 'bob', pos: 'forward', sec: 5400, g: 1, a: 0, sh: 3, pm: 12, pa: 18, tm: 0, ta: 1, rt: 7.9 }];
  matches.push({ id, ts: 1795000000 + i * 86400, type: 'league', result: r, gf: r === 'W' ? 2 : 0, ga: 1, opp: { name: 'x', skill: 1500 + (i % 3) * 100 }, ourSkill: 1600, players: ps });
  events[id] = Object.fromEntries(ps.map((p) => [p.name, '97:10,30:8,31:2,32:3,33:1,34:4,35:1,152:1,112:2,6:1,174:20']));
}
const fmtDate = (t) => new Date(t * 1000).toISOString().slice(0, 10);

test('short and full reviews build complete pages', () => {
  const short = RV.build({ matches, events, name: 'ann', mode: 'short', fmtDate });
  const full = RV.build({ matches, events, name: 'ann', mode: 'full', fmtDate });
  for (const h of [short, full]) { assert.match(h, /^<!DOCTYPE html>/); assert.match(h, /<\/html>$/); const bad = h.match(/[\s\S]{60}(undefined|NaN)[\s\S]{30}/); assert.equal(bad, null, bad && bad[0]); }
  assert.match(short, /Key takeaways/); assert.doesNotMatch(short, /With and without/);
  assert.match(full, /With and without teammates/); assert.match(full, /Form trends/);
  assert.ok(full.length > short.length * 2);
});

test('unknown player and embedded mode', () => {
  assert.match(RV.build({ matches, events, name: 'nobody', fmtDate }), /No games/);
  assert.doesNotMatch(RV.build({ matches, events, name: 'ann', fmtDate, embedded: true }), /class="tools"/);
});
