import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as EV from '../../site/eventlog.js';
import * as X from '../../site/experiments.js';

const base = { date: '2026-12-06', comp: 'Season 2 Stadium 11v11 Event', round: 'Round 2/3', opp: 'Rivals FC', gf: 2, ga: 2 };

test('validates entries with plain-English errors', () => {
  assert.throws(() => EV.clean({ ...base, date: '' }), /date/);
  assert.throws(() => EV.clean({ ...base, comp: ' ' }), /event or tournament/);
  assert.throws(() => EV.clean({ ...base, opp: '' }), /opponent/);
  assert.throws(() => EV.clean({ ...base, gf: 'x' }), /scores/);
  const e = EV.clean({ ...base, pens: 'won', players: ['a', 'a', 'b'] });
  assert.equal(e.pens, 'won');
  assert.deepEqual(e.players, ['a', 'b']);
  assert.equal(EV.clean({ ...base, gf: 3, pens: 'won' }).pens, null); // pens only for draws
});

test('results, grouping and round-trip through the file', () => {
  const list = [EV.clean({ ...base, id: 'a', pens: 'won' }), EV.clean({ ...base, id: 'b', date: '2026-12-05', gf: 0, ga: 1 }), EV.clean({ ...base, id: 'c', comp: 'Cup', gf: 3, ga: 1 })];
  assert.deepEqual(list.map(EV.result), ['W', 'L', 'W']);
  const g = EV.byComp(list).find((x) => x.comp === base.comp);
  assert.deepEqual([g.w, g.d, g.l, g.gf, g.ga], [1, 0, 1, 2, 3]);
  const back = EV.parseFile(JSON.parse(EV.serialize(list)));
  assert.equal(back.list.length, 3);
  assert.equal(back.list[0].date >= back.list[2].date, true);
  assert.deepEqual(EV.parseFile({ nope: 1 }).list, []);
  assert.ok(EV.parseFile({ nope: 1 }).error);
});

test('saves to GitHub through the shared list-file writer', async () => {
  let stored = null, sha = null;
  const fetchFn = async (url, init = {}) => {
    if ((init.method || 'GET') === 'GET') return stored ? { ok: true, status: 200, json: async () => ({ content: Buffer.from(stored).toString('base64'), sha }) } : { ok: false, status: 404 };
    const body = JSON.parse(init.body);
    stored = Buffer.from(body.content, 'base64').toString('utf8'); sha = 's' + Math.random();
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const opts = { token: 't', repo: 'a/b', path: 'event-matches.json', fetchFn };
  await X.saveListFile(opts, EV, (l) => EV.upsert(l, EV.clean({ ...base, id: 'x' })), 'add');
  const next = await X.saveListFile(opts, EV, (l) => EV.upsert(l, EV.clean({ ...base, id: 'y', opp: 'Other' })), 'add');
  assert.equal(next.length, 2);
  assert.ok(stored.includes('"Other"'));
});
