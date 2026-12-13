import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as EX from '../export.mjs';

const p = (name, o = {}) => ({ name, pos: 'midfielder', arch: 9, sec: 5400, g: 0, a: 0, sh: 1, pm: 20, pa: 25, tm: 1, ta: 2, rt: 7, mom: 0, rc: 0, ...o });
function fixture() {
  const matches = [];
  for (let i = 0; i < 12; i++) {
    matches.push({ id: String(100 + i), ts: 1795000000 + i * 3600, type: 'league', result: i % 3 ? 'W' : 'L', gf: i % 3 ? 2 : 0, ga: 1, dnf: null,
      opp: { id: '9', name: `Opp ${i}`, skill: 1500 }, ourSkill: 1550,
      players: [p('ann', { g: i % 2 }), p('bob', { a: 1 }), ...(i === 3 ? [p('dc', { sh: 0, pm: 0, pa: 0, tm: 0, ta: 0 })] : [])] });
  }
  const events = { 103: { dc: '214:1,11:0,217:1,218:1,215:9,216:2,229:2' } };
  return { matches, events, members: [{ name: 'ann', gamesPlayed: 30, goals: 9, assists: 2, ratingAve: 7.2, manOfTheMatch: 1 }], club: { name: 'Madras FC', overall: { gamesPlayed: '40', wins: '20', ties: '5', losses: '15', goals: '80', goalsAgainst: '60', skill: '1550' }, season: { division: 4 } }, status: { lastSuccess: 1796000000000 }, eventLog: [], experiments: [] };
}

test('export: the four files are valid JSON with the shared metadata', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mfc-ex-'));
  const out = EX.build(fixture(), { now: 1796000000000 });
  await EX.write(dir, out);
  const files = (await readdir(path.join(dir, 'analytics'))).sort();
  assert.deepEqual(files, ['madras-fc-analytics.json', 'matches.json', 'players.json', 'summary.json']);
  for (const f of files) {
    const j = JSON.parse(await readFile(path.join(dir, 'analytics', f), 'utf8'));
    assert.equal(j.calculation_version, EX.CALCULATION_VERSION, f);
    assert.ok(j.last_updated && j.generated_at && j.data_source, f);
  }
});

test('export: tracked and before-tracking totals kept separate; disconnected tackles are null, not 0', () => {
  const { full } = EX.build(fixture());
  assert.equal(full.tracked.played, 12);
  assert.equal(full.before_tracking.played, 28);
  assert.equal(full.season_ea_totals.played, 40);
  const dc = full.matches.find((m) => m.id === '103').players.find((x) => x.name === 'dc');
  assert.equal(dc.tackles_won, null);
  assert.equal(dc.goals, 1);
  assert.equal(dc.shots, 2);
  assert.equal(dc.rebuilt_from_event_codes, true);
  assert.equal(full.matches.find((m) => m.id === '103').players[0].tackles_won, 1); // normal rows untouched
});

test('export: scouting carries comparison group, sample size, sources; excluded stats absent; no secrets', () => {
  const { full } = EX.build(fixture());
  const ann = full.players.find((x) => x.id === 'ann');
  assert.equal(ann.scouting.comparison_group.position, 'midfielder');
  assert.equal(ann.scouting.sample_size.games_in_position, 12);
  assert.ok(['ea_or_verified', 'decoded'].includes(ann.scouting.metrics.passPct.source));
  assert.ok(ann.scouting.dimensions.finishing != null);
  const txt = JSON.stringify(full);
  for (const bad of ['possWon', 'possLost', 'shotsOnTarget', 'shotAcc', 'github_pat', 'ghp_', 'token']) assert.ok(!txt.includes(bad), bad);
  assert.ok(full.metadata.limitations.length >= 5);
});

test('export: benchmarks and intelligence profiles come from the same code as the site', async () => {
  const { full } = EX.build(fixture());
  assert.ok(full.benchmarks.midfielder.players.length >= 2);
  const ann = full.benchmarks.midfielder.players.find((r) => r.player === 'ann');
  assert.ok('carriesPer90' in ann && 'sbPct' in ann && ann.passes_sideways);
  assert.ok(full.intelligence.some((x) => x.player === 'ann' && Array.isArray(x.strengths) && x.hypothesis_note));
  assert.ok(!/possLost|possession lost/i.test(JSON.stringify(full.intelligence)));
});
