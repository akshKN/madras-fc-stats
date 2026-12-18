// Builds the public analytics export: one consolidated JSON snapshot plus smaller summary / players / matches files.
// Uses the website's own calculation code (site/*.js), so every number matches what the site shows.
// Run: DATA_DIR=path node scripts/export.mjs   (writes into DATA_DIR/analytics/)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../site/stats.js';
import * as E from '../site/events.js';
import * as A from '../site/analytics.js';
import * as H from '../site/history.js';
import * as SC from '../site/scouting.js';
import * as EV from '../site/eventlog.js';
import * as X from '../site/experiments.js';
import * as I from '../site/intel.js';
import * as P from '../site/patterns.js';

export const CALCULATION_VERSION = '2026-12-18.1';
export const PUBLIC_BASE = 'https://clubsmadrasfc.netlify.app';
const TZ = 'America/Chicago';

const r2 = (v, d = 3) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const iso = (tsSeconds) => new Date(tsSeconds * 1000).toISOString();
const rec = (r) => ({ played: r.n, won: r.w, drawn: r.d, lost: r.l, goals_for: r.gf, goals_against: r.ga, win_pct: r.n ? r2(r.w / r.n) : null });

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}

/** Everything the export needs, from the data folder and the repo folder (main branch files). */
export async function load(dataDir, repoDir) {
  return {
    matches: await readJson(path.join(dataDir, 'matches.json'), []),
    events: await readJson(path.join(dataDir, 'events.json'), {}),
    members: await readJson(path.join(dataDir, 'members.json'), []),
    club: await readJson(path.join(dataDir, 'club.json'), null),
    status: await readJson(path.join(dataDir, 'status.json'), null),
    eventLog: EV.parseFile(await readJson(path.join(repoDir, 'event-matches.json'), null)).list,
    experiments: X.parseFile(await readJson(path.join(repoDir, 'experiments.json'), null)).list,
  };
}

function metadata() {
  const tiers = { ea: 'EA’s own named field in its match data.', verified: E.SOURCE_INFO.verified.text, decoded: E.SOURCE_INFO.decoded.text, derived: 'Calculated from the fields above (ratios, per-90 rates, scores).' };
  return {
    source_tiers: tiers,
    metric_definitions: Object.fromEntries(Object.entries(E.EXPLAIN).map(([k, [label, text]]) => [k, { label, definition: text, source: E.SOURCE[k] || 'derived' }])),
    scouting_metrics: Object.fromEntries(Object.entries(SC.METRICS).map(([k, m]) => [k, { label: m.label, higher_is_better: m.dir !== -1, source: SC.isConfirmed(k) ? 'ea_or_verified' : 'decoded' }])),
    dimensions: Object.fromEntries(Object.entries(SC.DIMENSIONS).map(([k, d]) => [k, { label: d.label, metric_weights: d.w }])),
    tactical_fit: Object.fromEntries(Object.entries(SC.TACTICS).map(([k, t]) => [k, { label: t.label, metric_weights: t.w, measures: t.desc }])),
    position_fit_templates: Object.fromEntries(Object.entries(SC.ROLE_FIT).map(([k, t]) => [k, { label: t.label, dimension_weights: t.w }])),
    archetypes: Object.fromEntries(Object.entries(A.ARCHETYPES).map(([k, v]) => [k, v])),
    benchmark_columns: Object.fromEntries(I.COLUMNS.map((c) => [c.key, { label: c.label, source: c.checked ? 'verified' : 'decoded', higher_is_better: c.good === 0 ? null : c.good === 1 }])),
    patterns: `Associations, not causes. Opponent bands: stronger/weaker = opponent rated more than ${P.BAND_GAP} points above/below our rating before the match (opponent rating is read just after the match). Links with points are Spearman rank correlations; "unclear" means |t| < 2. Score order (match state) isn't available, so a team that's ahead or behind may play differently because of the score. Sustained trend changes need 20+ games and a gap of about two standard errors.`,
    intelligence: `Generated with the same rules for every player. Strengths and areas for review are measured (a unique highest/lowest value among players with ${I.MIN_GAMES}+ games in the position, or a scouting score well above/below the position average). The tactical hypothesis and role to test are suggestions to try, not findings: EA records no movement, pressure, exact positions or formation. Ties are never called highest or lowest.`,
    normalization: {
      per_90: 'Counts are scaled to a full 90-minute match using the seconds each player was actually on the pitch.',
      scores: 'Scores run 0–100. 50 = the minutes-weighted average of the comparison group. score = 50 + 18 × z × shrink, clamped to 0–100, where z = (player value − group mean) ÷ group spread.',
      comparison_group: 'Squad-mates who played the same broad EA position (forward / midfielder / defender / goalkeeper), using only the games played there. Position fit and the squad-wide view compare against the whole squad.',
      small_samples: `shrink = games ÷ (games + ${SC.PRIOR_APPS}): every player is treated as if they also played ${SC.PRIOR_APPS} average games, so few games pull scores toward 50. Under ${SC.MIN_APPS} games in a role: no style labels, strengths or weaknesses.`,
      evidence_levels: 'strong = 15+ games in the role; moderate = 5–14; too few = under 5.',
      forecasts: `Walk-forward test on the last ${Math.round(SC.TEST_SHARE * 100)}% of matches, each predicted only from earlier games. A model is used only if it cuts the plain average's error by ${Math.round(SC.MIN_GAIN * 100)}%+.`,
    },
    pass_direction: 'Decoded codes 30–35: forward completed/failed (30/31), backward (32/33), sideways (34/35). Shares use attempts (completed + failed). Sideways/backward accuracy shows reset reliability, not overall ball security.',
    excluded_stats: {
      possession_won_and_lost: 'EA event codes 105–110 did not match the in-game Player Performance screen for any of 5 players checked, so they are not used.',
      shots_on_target: 'EA event code 217 did not match the in-game screen, so it is not used.',
    },
    limitations: [
      'EA only keeps each club’s last 10 matches per type, so match-by-match history starts when tracking began; earlier games exist only inside EA’s career totals.',
      'EA records only the broad line (forward / midfielder / defender / goalkeeper), never exact positions such as ST, CAM or CDM, and never the formation.',
      'Only human players appear in EA’s match data; AI teammates have no stats.',
      'Live events, tournaments and cups do not appear in EA’s match data. Results logged by hand are in event_results and kept out of every league statistic.',
      'Disconnected players: EA blanks their row. Goals, assists and shots are rebuilt exactly from event codes; passes are estimates (may be 1–2 low); tackles are null.',
      'Decoded statistics come from EA’s hidden event codes using community research mappings and are not yet checked against the game, except dribbles and passes completed.',
      'Opponent and club skill ratings are looked up after each match, so a rating already includes that match’s result.',
      'Chemistry and forecasts show associations in a small sample, not cause and effect.',
    ],
    unmeasurable: SC.UNMEASURABLE,
  };
}

function matchOut(m) {
  return {
    id: String(m.id), kickoff: iso(m.ts), date_local: X.localDate(m.ts, TZ), type: m.type,
    opponent: { id: m.opp.id != null ? String(m.opp.id) : null, name: m.opp.name, skill_rating: m.opp.skill ?? null },
    our_skill_rating: m.ourSkill ?? null,
    score: { for: m.gf, against: m.ga }, result: m.result, forfeit: m.dnf === 'them' ? 'opponent_quit' : m.dnf === 'us' ? 'we_quit' : null,
    human_players: m.players.filter((p) => p.sec > 0).length,
    players: m.players.map((p) => ({
      name: p.name, played: p.sec > 0, position: p.pos || null, archetype: p.arch != null ? A.archName(p.arch) : null,
      minutes: r2(p.sec / 60, 1), rating: p.sec > 0 ? p.rt : null, goals: p.g, assists: p.a, shots: p.sh,
      passes_completed: p.pm, passes_attempted: p.pa,
      tackles_won: p.rebuilt ? null : p.tm, tackles_attempted: p.rebuilt ? null : p.ta,
      man_of_match: !!p.mom, red_cards: p.rc ?? 0,
      ...(p.rebuilt ? { rebuilt_from_event_codes: true, estimated_fields: ['passes_completed', 'passes_attempted'] } : {}),
    })),
  };
}

function scoutingOut(p) {
  const metric = (k) => ({
    value: r2(p.metrics[k]), group_avg: r2(p.base[k]?.mean), score: p.scores[k] ?? null,
    source: SC.isConfirmed(k) ? 'ea_or_verified' : 'decoded',
  });
  return {
    comparison_group: { position: p.primary, players_in_group: p.peers },
    sample_size: { games_in_position: p.roleApps, games_total: p.apps, minutes: p.mins, games_with_event_codes: p.evApps },
    evidence: p.evidence.level,
    dimensions: p.dims,
    metrics: Object.fromEntries(Object.keys(SC.METRICS).map((k) => [k, metric(k)])),
    styles: p.styles.map((s) => ({ label: s.label, strength: s.strength.toLowerCase(), partly_decoded: s.decoded, evidence: s.evidence.map((f) => ({ metric: f.key, value: r2(f.value), group_avg: r2(f.avg), score: f.score })) })),
    strengths: p.strengths.map((x) => ({ metric: x.key, statement: x.sentence, value: r2(x.value), group_avg: r2(x.avg), score: x.score })),
    weaknesses: p.weaknesses.map((x) => ({ metric: x.key, statement: x.sentence, value: r2(x.value), group_avg: r2(x.avg), score: x.score })),
    position_fit: p.fit.map((f) => ({ position: f.role, projected_score: f.projected, observed: f.observed ? { games: f.observed.apps, rating: r2(f.observed.rating), position_avg_rating: r2(f.observed.roleRating) } : null, supported_by: f.supports, held_back_by: f.limits })),
    tactical_fit: Object.fromEntries(p.tactics.map((t) => [t.id, t.score])),
    development: p.development.ready
      ? { recent_games: p.development.nAfter, earlier_games: p.development.nBefore, changes: p.development.items.map((x) => ({ metric: x.key, earlier: r2(x.before), recent: r2(x.after), improved: x.up })) }
      : { ready: false, games_needed: p.development.need },
    rating_trend: p.trend.delta != null ? { earlier_avg: r2(p.trend.earlier), last_10_avg: r2(p.trend.recent), change: r2(p.trend.delta) } : null,
    rolling_5_game_rating: p.trend.roll.map((x) => r2(x, 2)),
  };
}

/** Builds { full, summary, players, matches } from loaded data. */
export function build(d, { now = Date.now() } = {}) {
  E.fillDisconnects(d.matches, d.events);
  const matches = [...d.matches].sort((a, b) => b.ts - a.ts);
  const rep = SC.build(matches, d.events);
  const table = new Map(S.playerTable(matches).map((r) => [r.name, r]));
  const split = new Map(H.playerSplit(d.members, matches).map((r) => [r.name, r]));
  const members = new Map((d.members || []).map((m) => [m.name, m]));
  const cs = H.clubSplit(d.club?.overall, matches);
  const recs = S.records(matches);
  const fc = SC.forecastTest(matches);
  const win = SC.winTest(matches);
  const { pairs, squad } = SC.pairs(matches);
  const meta = {
    schema: 'madras-fc-analytics', calculation_version: CALCULATION_VERSION,
    generated_at: new Date(now).toISOString(),
    last_updated: d.status?.lastSuccess ? new Date(d.status.lastSuccess).toISOString() : null,
    last_new_match: d.status?.lastNewMatch ? new Date(d.status.lastNewMatch).toISOString() : null,
    data_source: 'EA SPORTS FC 27 Pro Clubs match data (EA’s unofficial public Clubs endpoints), collected every 2–4 hours by the Madras FC tracker. Not affiliated with or endorsed by EA.',
    website: PUBLIC_BASE, docs: `${PUBLIC_BASE}/api/docs`,
    coverage: {
      tracked_matches: matches.length,
      first_tracked: matches.length ? iso(matches[matches.length - 1].ts) : null,
      last_tracked: matches.length ? iso(matches[0].ts) : null,
      match_types: [...new Set(matches.map((m) => m.type))],
      note: 'Tracked matches have full match-by-match detail. Games before tracking began survive only inside EA’s season and career totals (summary.season_ea_totals and players[].before_tracking).',
    },
  };
  const club = d.club || {};
  const summary = {
    ...meta,
    club: { name: club.name || 'Madras FC', platform: 'PS5 (current gen)', division: club.season?.division != null ? S.divisionLabel(club.season.division) : null, skill_rating: club.overall?.skill != null ? Number(club.overall.skill) : null },
    season_ea_totals: cs.total ? { ...rec(cs.total), note: 'EA’s own season totals for every FC 27 league and playoff game, including those before tracking.' } : null,
    before_tracking: cs.before ? { ...rec(cs.before), note: 'EA season totals minus tracked matches. Totals only: no dates, opponents or scores exist for these games.' } : null,
    tracked: rec(cs.tracked),
    recent_form: matches.slice(0, 10).map((m) => m.result).join(''),
    recent_form_note: 'Last 10 tracked matches, newest first.',
    by_month: H.byMonth(matches, TZ).map((r) => ({ month: r.label, ...rec(r) })),
    records: {
      biggest_win: recs.bigWin ? { score: `${recs.bigWin.gf}-${recs.bigWin.ga}`, opponent: recs.bigWin.opp.name, match_id: String(recs.bigWin.id) } : null,
      heaviest_loss: recs.bigLoss ? { score: `${recs.bigLoss.gf}-${recs.bigLoss.ga}`, opponent: recs.bigLoss.opp.name, match_id: String(recs.bigLoss.id) } : null,
      longest_win_streak: recs.winStreak.best, current_win_streak: recs.winStreak.current,
      longest_unbeaten_run: recs.unbeaten.best, current_unbeaten_run: recs.unbeaten.current,
    },
    by_squad_size: A.byHeadcount(matches).map((r) => ({ human_players: r.humans, ...rec(r), goal_diff_per_game: r2(r.gdPerGame) })),
    by_opponent_strength: (() => { const o = A.byOpponentStrength(matches); return { stronger_than_us: o.stronger ? rec(o.stronger) : null, weaker_or_equal: o.weaker ? rec(o.weaker) : null, unrated_matches: o.unknown, note: 'Opponent vs our EA skill rating at the time (looked up just after the match).' }; })(),
    archetypes: A.squadArchetypes(matches).map((r) => ({ archetype: r.name, line: r.line, player_games: r.apps, win_pct: r2(r.winPct), avg_rating: r2(r.rating), goals_plus_assists_per_game: r2(r.gaPerGame), players: r.players })),
    event_results: EV.byComp(d.eventLog).map((g) => ({ event: g.comp, won: g.w, drawn: g.d, lost: g.l, goals_for: g.gf, goals_against: g.ga, games: g.games.map((e) => ({ date: e.date, round: e.round || null, opponent: e.opp, score: `${e.gf}-${e.ga}`, result: EV.result(e), penalties: e.pens, players: e.players, note: e.note || null })) })),
    event_results_note: 'Logged by hand: EA’s match data does not appear to include live events, tournaments or cups. Never included in league statistics.',
    experiments: d.experiments.map((x) => { const ev = X.evaluate(x, matches, TZ); return { name: x.name, formation: x.formation || null, start: x.start, end: x.end || null, outcome: x.outcome || null, verdict: x.verdict || null, during: { games: ev.during.n, won: ev.during.w, drawn: ev.during.d, lost: ev.during.l, win_pct: r2(ev.during.winPct) }, before_baseline_games: ev.baseline.n }; }),
  };

  const names = [...new Set([...matches.flatMap((m) => m.players.filter((p) => p.sec > 0).map((p) => p.name)), ...members.keys()])].sort((a, b) => a.localeCompare(b));
  const players = names.map((name) => {
    const t = table.get(name), m = members.get(name), sp = split.get(name), sc = rep.players.get(name);
    return {
      id: name, name, current_member: members.has(name),
      tracked: t ? {
        games: t.apps, minutes: t.mins, goals: t.g, assists: t.a, shots: t.sh, passes_completed: t.pm, passes_attempted: t.pa,
        pass_pct: r2(t.passPct), tackles_won: t.tm, tackles_attempted: t.ta, tackle_pct: r2(t.tacklePct), avg_rating: r2(t.rating),
        man_of_match: t.mom, red_cards: t.rc, won: t.w, drawn: t.d, lost: t.l, win_pct: r2(t.winPct), games_by_position: t.pos,
      } : null,
      career_ea: m ? { games: m.gamesPlayed, goals: m.goals, assists: m.assists, avg_rating: m.ratingAve, pass_pct: m.passSuccessRate, tackle_pct: m.tackleSuccessRate, shot_success_pct: m.shotSuccessRate, man_of_match: m.manOfTheMatch, win_pct: m.winRate, note: 'EA’s own FC 27 career totals for this club, including games before tracking. Percentages are EA’s whole numbers.' } : null,
      before_tracking: sp?.before ? { games: sp.before.gp, goals: sp.before.g, assists: sp.before.a, man_of_match: sp.before.mom, avg_rating_approx: r2(sp.before.rating, 2), note: 'EA career totals minus tracked games. Counts are exact; the rating is worked back from EA’s rounded average.' } : null,
      by_position: A.playerRoles(matches, d.events, name).map((r) => ({ position: r.role, games: r.apps, won: r.w, drawn: r.d, lost: r.l, avg_rating: r2(r.rating) })),
      by_archetype: A.playerArchetypes(matches, name).map((r) => ({ archetype: r.name, games: r.apps, win_pct: r2(r.winPct), avg_rating: r2(r.rating), goals: r.g, assists: r.a, pass_pct: r2(r.passPct), tackle_pct: r2(r.tacklePct) })),
      scouting: sc ? scoutingOut(sc) : null,
    };
  });

  const chemistry = {
    min_games_together: SC.MIN_TOGETHER, squad_points_per_game: r2(squad.ppg),
    note: 'lift = points per game together minus the better of the two playing without the other (each needs 3+ games apart). Associations, not cause and effect.',
    pairs: pairs.filter((x) => x.reliable).map((x) => ({ players: [x.a, x.b], games: x.together.n, won: x.together.w, drawn: x.together.d, lost: x.together.l, points_per_game: r2(x.together.ppg), goal_diff_per_game: r2(x.together.gdPerGame), team_pass_pct: r2(x.together.passPct), lift: r2(x.lift), opponent_rating_vs_usual: r2(x.oppHarder, 0) })),
    units: Object.fromEntries(['forward', 'midfielder'].map((role) => [role, SC.units(matches, role).map((u) => ({ players: u.names, games: u.n, won: u.w, drawn: u.d, lost: u.l, points_per_game: r2(u.ppg) }))])),
    note_units: 'A unit is the exact set of players EA listed in that position for a match (3+ games). Formation is not recorded.',
  };
  const forecasts = fc.ready ? {
    test_matches: fc.testMatches, earlier_matches: fc.trainMatches,
    targets: Object.fromEntries(Object.entries(fc.targets).map(([k, v]) => [k, { label: SC.TARGETS[k].label, baseline_error: r2(v.mae.baseline), best_model: fc.models[v.best].label, best_model_error: r2(v.mae[v.best]), improvement: r2(v.gain), model_used: v.passed ? fc.models[v.winner].label : 'plain average (no model beat it)' }])),
    win_or_not: win.ready ? { baseline_brier: r2(win.brier.baseline), model_brier: r2(win.brier.model), improvement: r2(win.gain), model_used: win.passed } : null,
    leak_note: SC.LEAK_NOTE,
  } : { ready: false, matches_needed: fc.need };

  const benchRow = (r) => ({ player: r.name, games: r.apps, minutes: r.mins, in_group_average: r.eligible,
    ...Object.fromEntries(I.COLUMNS.map((c) => [c.key, r2(r[c.key])])),
    carries: r.carries, dribbles: r.dribblesCompleted, players_beaten: r.beatTotal, second_assists: r.secondAssists, interceptions: r.interceptions,
    passes_forward: { completed: r.fwdCompleted, failed: r.fwdFailed, accuracy: r2(r.fwdPct) },
    passes_sideways: { completed: r.sideCompleted, failed: r.sideFailed, accuracy: r2(r.sidePct) },
    passes_backward: { completed: r.backCompleted, failed: r.backFailed, accuracy: r2(r.backPct) } });
  const benchmarks = Object.fromEntries(I.BENCH_ROLES.map((role) => {
    const rows = I.benchmarks(matches, d.events, role);
    const elig = rows.filter((r) => r.eligible);
    const avg = Object.fromEntries(I.COLUMNS.map((c) => { const xs = elig.map((r) => r[c.key]).filter((v) => v != null); return [c.key, xs.length ? r2(xs.reduce((a, b) => a + b, 0) / xs.length) : null]; }));
    return [role, { min_games_for_average: I.MIN_GAMES, group_average: avg, players: rows.map(benchRow) }];
  }));
  const intelligence = [...rep.players.values()].filter((p) => p.apps >= 2).map((p) => {
    const pr = I.profile(matches, d.events, rep, p.name);
    if (!pr) return null;
    const items = (xs) => xs.map((x) => ({ statement: x.text, source: x.checked ? 'ea_or_verified' : 'includes_decoded' }));
    return {
      player: pr.name, main_position: pr.primary, evidence: pr.evidence.level, games_by_position: pr.confidence.gamesByRole,
      what_the_stats_show: [pr.headline, pr.direction].filter(Boolean),
      strengths: items(pr.strengths), areas_for_review: items(pr.review),
      tactical_hypothesis: pr.hypothesis, role_to_test: pr.roleToTest, hypothesis_note: 'A suggestion to test, not a finding.',
      development: { changes: pr.development.changes.map((c) => c.text), games_needed: pr.development.needMore || null, track: pr.development.track },
      confidence: pr.confidence.note,
    };
  }).filter(Boolean);
  const r3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
  const clean = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? r3(v) : v)));
  const rp = P.resultPatterns(matches, d.events);
  const tb = P.teamBands(matches, d.events);
  const patterns = clean({
    note: 'Associations, not causes. See metadata.notes.patterns.',
    by_opponent_strength: { gap_points: P.BAND_GAP, unrated: tb.unrated, bands: tb.bands },
    by_result: rp.byResult,
    links_with_points: rp.assoc.map((a) => ({ metric: a.key, label: a.label, r: a.r, strength: a.strength, r_within_opponent_bands: a.withinBands, matches: a.n, decoded: !!a.decoded })),
    distribution: Object.fromEntries(['midfielder', 'forward', 'defender'].map((role) => [role, P.distribution(matches, d.events, role)])),
    players: Object.fromEntries(intelligence.map((p) => {
      const role = rep.players.get(p.player)?.primary || null;
      if (!role) return [p.player, null];
      const t = P.trends(matches, d.events, p.player, role);
      return [p.player, {
        position: role,
        by_opponent_strength: P.playerBands(matches, d.events, p.player, role),
        with_without: P.withWithout(matches, d.events, p.player, role).filter((x) => x.reliable),
        trends: t.metrics.map(({ values, roll5, roll10, ...m }) => m),
      }];
    })),
  });
  const matchList = matches.map(matchOut);
  const full = { ...summary, players, benchmarks, intelligence, patterns, chemistry, forecast_check: forecasts, matches: matchList, metadata: metadata() };
  return {
    full,
    summary,
    players: { ...meta, players, benchmarks, intelligence, patterns, chemistry, metadata: metadata() },
    matches: { ...meta, matches: matchList },
  };
}

/** Writes the four files into dataDir/analytics/. */
export async function write(dataDir, out) {
  const dir = path.join(dataDir, 'analytics');
  await mkdir(dir, { recursive: true });
  const files = { 'madras-fc-analytics.json': out.full, 'summary.json': out.summary, 'players.json': out.players, 'matches.json': out.matches };
  // The big files are written compact; the small ones indented so they read well in a browser.
  for (const [name, obj] of Object.entries(files)) await writeFile(path.join(dir, name), JSON.stringify(obj, null, name === 'summary.json' ? 2 : 0) + '\n');
  return Object.keys(files);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dataDir = process.env.DATA_DIR || path.join(root, 'data-out');
  const d = await load(dataDir, root);
  const out = build(d);
  const files = await write(dataDir, out);
  console.log(`export: ${files.join(', ')} · ${out.full.matches.length} matches · ${out.full.players.length} players`);
}
