// Player Intelligence: positional benchmarks and a written profile per player, generated from the data with the
// same rules for everyone. Every statement carries its number; hypotheses are labelled as such.
// Pure functions, no DOM. Possession lost (codes 105–110) is deliberately absent: it failed the in-game check.
import * as A from './analytics.js';
import * as SC from './scouting.js';

export const MIN_GAMES = 5; // fewer games in a role → shown faded, never ranked
const ROLE_WORD = { forward: 'forward', midfielder: 'midfield' };
const ROLE_PLURAL = { forward: 'forwards', midfielder: 'midfielders' };
export const BENCH_ROLES = ['midfielder', 'forward'];

/** Benchmark columns (all per 90 unless a percentage). good: +1 higher is better, -1 lower, 0 = style (neither). */
export const COLUMNS = [
  { key: 'dribblesPer90', short: 'Drib.', label: 'Dribbles per 90', fmt: 'f2', good: 1, checked: true },
  { key: 'carriesPer90', short: 'Carry', label: 'Carries per 90', fmt: 'f2', good: 1 },
  { key: 'beatPer90', short: 'Beat', label: 'Players beaten per 90', fmt: 'f2', good: 1 },
  { key: 'secondAstPer90', short: '2A', label: 'Second assists per 90', fmt: 'f2', good: 1 },
  { key: 'fwdAttShare', short: 'Fwd %', label: 'Forward share of passes', fmt: 'pct', good: 0 },
  { key: 'fwdPct', short: 'Fwd acc.', label: 'Forward pass accuracy', fmt: 'pct', good: 1 },
  { key: 'sbShare', short: 'S/B %', label: 'Sideways/backward share of passes', fmt: 'pct', good: 0 },
  { key: 'sbPct', short: 'S/B acc.', label: 'Sideways/backward accuracy', fmt: 'pct', good: 1 },
  { key: 'interceptionsPer90', short: 'Int.', label: 'Interceptions per 90', fmt: 'f2', good: 1 },
];
// Extra measures used in the written profile (not table columns).
const EXTRA = [
  { key: 'gaPer90', label: 'goals plus assists per 90', fmt: 'f2', good: 1, checked: true },
  { key: 'passPct', label: 'overall pass accuracy', fmt: 'pct', good: 1, checked: true },
  { key: 'firstTimePer90', label: 'first-time passes per 90', fmt: 'f2', good: 0 },
  { key: 'beatSkillPer90', label: 'players beaten with skill moves per 90', fmt: 'f2', good: 0 },
  { key: 'foulsWonPer90', label: 'fouls won per 90', fmt: 'f2', good: 1 },
];
const ALL = [...COLUMNS, ...EXTRA];
const META = Object.fromEntries(ALL.map((c) => [c.key, c]));

export function fmt(v, f) {
  if (v == null || !Number.isFinite(v)) return '–';
  return f === 'pct' ? `${(v * 100).toFixed(1)}%` : v.toFixed(2);
}

/** Rows for one position: every player with game time there, from the site's existing role table. */
export function benchmarks(matches, events, role) {
  return A.roleTable(matches, events, role).map((r) => ({ ...r, eligible: r.apps >= MIN_GAMES })).sort((a, b) => b.apps - a.apps);
}

/** Rank of `name` on `key` among eligible players (1 = highest). */
function rank(rows, key, name) {
  const pool = rows.filter((r) => r.eligible && r[key] != null && Number.isFinite(r[key])).sort((a, b) => b[key] - a[key]);
  const i = pool.findIndex((r) => r.name === name);
  if (i < 0) return null;
  const v = pool[i][key];
  // Ties share a position, so "highest"/"lowest" is only claimed when strictly ahead of everyone else.
  const above = pool.filter((r) => r[key] > v + 1e-9).length, below = pool.filter((r) => r[key] < v - 1e-9).length;
  return { pos: above + 1, of: pool.length, uniqueTop: above === 0 && below === pool.length - 1, uniqueBottom: below === 0 && above === pool.length - 1, avg: pool.reduce((s, r) => s + r[key], 0) / pool.length };
}

const phrase = (c) => `${c.label}${c.checked ? '' : ' (decoded)'}`;

/** Measured observations: where the player stands out within the position group, highest/lowest first. */
function observations(rows, me, role) {
  const out = [];
  for (const c of ALL.filter((x) => x.good !== 0)) { // pass direction etc. is a style: described, never ranked
    const rk = rank(rows, c.key, me.name);
    if (!rk || rk.of < 3) continue;
    const v = me[c.key];
    const top = rk.uniqueTop, bottom = rk.uniqueBottom;
    if (!top && !bottom) continue;
    const where = top ? 'highest' : 'lowest';
    out.push({ key: c.key, top, good: c.good, checked: !!c.checked, value: v, avg: rk.avg,
      text: `${where === 'highest' ? 'Highest' : 'Lowest'} ${ROLE_WORD[role]} ${phrase(c).toLowerCase()} among ${rk.of} ${ROLE_PLURAL[role]} with ${MIN_GAMES}+ games: ${fmt(v, c.fmt)} (group average ${fmt(rk.avg, c.fmt)}).` });
  }
  // Style-only measures (pass direction) are described rather than ranked as good or bad.
  const dir = me.fwdAttShare != null ? `Plays ${fmt(me.fwdAttShare, 'pct')} of passes forward and ${fmt(me.sbShare, 'pct')} sideways or backward (decoded).` : null;
  const g = (k, f = 'f2') => fmt(me[k], f);
  const headline = `In ${me.apps} ${ROLE_WORD[role]} games (${me.mins} minutes): ${g('dribblesPer90')} dribbles, ${g('carriesPer90')} carries, ${g('beatPer90')} players beaten, ${g('secondAstPer90')} second assists and ${g('interceptionsPer90')} interceptions per 90, with ${g('passPct', 'pct')} pass accuracy and ${g('gaPer90')} goals plus assists per 90.`;
  return { list: out.sort((a, b) => Number(b.checked) - Number(a.checked)).slice(0, 4), direction: dir, headline };
}

/** How the same player's numbers change between positions, relative to each position's own average. */
function roleContrast(bench, name) {
  const mid = bench.midfielder.find((r) => r.name === name && r.eligible);
  const fwd = bench.forward.find((r) => r.name === name && r.eligible);
  if (!mid || !fwd) return [];
  const out = [];
  for (const c of COLUMNS.filter((x) => x.good)) {
    const rm = rank(bench.midfielder, c.key, name), rf = rank(bench.forward, c.key, name);
    if (!rm || !rf || rm.of < 3 || rf.of < 3) continue;
    const pm = 1 - (rm.pos - 1) / (rm.of - 1), pf = 1 - (rf.pos - 1) / (rf.of - 1); // 1 = top of group, 0 = bottom
    if (Math.abs(pm - pf) >= 0.6) out.push({ key: c.key, better: pm > pf ? 'midfielder' : 'forward', text: `${phrase(c)}: ${pm > pf ? 'near the top' : 'near the bottom'} of the midfield group (${fmt(mid[c.key], c.fmt)}) but ${pf > pm ? 'near the top' : 'near the bottom'} of the forward group (${fmt(fwd[c.key], c.fmt)}).` });
  }
  return out.slice(0, 2);
}

// Style → a role to try. Hypotheses only: EA records no exact positions, movement or formation.
const STYLE_HYP = {
  playmaker: 'a link role between midfield and attack, where the final or second-to-last pass is likely',
  progressive: 'a deeper midfield role with licence to play forward',
  possession: 'a control role that recycles possession and resets play',
  carrier: 'a role with room to carry the ball, such as wide or between the lines',
  direct: 'an attacking role with frequent 1v1 and shooting chances',
  winner: 'a holding role focused on winning the ball back',
  interceptor: 'a holding role screening passing lanes',
  clinical: 'a central striker role that maximises shooting chances',
  volume: 'a central striker role that maximises shooting chances',
  linkup: 'a supporting striker who drops to link play',
  balanced: 'a box-to-box midfield role',
};

/** The full written profile for one player. `scout` = SC.build(...) on the same matches. */
export function profile(matches, events, scout, name) {
  const bench = Object.fromEntries(BENCH_ROLES.map((r) => [r, benchmarks(matches, events, r)]));
  const sp = scout.players.get(name);
  if (!sp) return null;
  const rows = Object.fromEntries(BENCH_ROLES.map((r) => [r, bench[r].find((x) => x.name === name) || null]));
  const primary = sp.primary && rows[sp.primary] ? sp.primary : BENCH_ROLES.filter((r) => rows[r]).sort((a, b) => rows[b].apps - rows[a].apps)[0] || null;
  const enough = primary && rows[primary]?.eligible;
  const obs = enough ? observations(bench[primary], rows[primary], primary) : { list: [], direction: null, headline: null };

  const strengths = [
    ...obs.list.filter((o) => o.top && o.good === 1).map((o) => ({ text: o.text, checked: o.checked })),
    ...sp.strengths.filter((s) => !obs.list.some((o) => o.key === s.key && o.top)).map((s) => ({ text: `${s.sentence} ${fmt(s.value, s.fmt === 'pct' ? 'pct' : 'f2')} vs ${fmt(s.avg, s.fmt === 'pct' ? 'pct' : 'f2')}.`, checked: s.confirmed })),
  ].slice(0, 3);
  const review = [
    ...obs.list.filter((o) => !o.top && o.good === 1).map((o) => ({ text: o.text, checked: o.checked })),
    ...sp.weaknesses.filter((s) => !obs.list.some((o) => o.key === s.key && !o.top)).map((s) => ({ text: `${s.sentence} ${fmt(s.value, s.fmt === 'pct' ? 'pct' : 'f2')} vs ${fmt(s.avg, s.fmt === 'pct' ? 'pct' : 'f2')}.`, checked: s.confirmed })),
    ...roleContrast(bench, name).map((c) => ({ text: c.text, checked: false })),
  ].slice(0, 3);

  // Hypothesis + role to test
  const fit = sp.fit.filter((f) => BENCH_ROLES.includes(f.role));
  const close = fit.length > 1 && fit[0].projected - fit[1].projected < 5;
  const style = sp.styles[0];
  const hyp = !enough ? null : style
    ? `The ${style.label.toLowerCase()} profile is consistent with ${STYLE_HYP[style.id] || 'a role that uses those strengths'}. ${close ? `Forward and midfield fit are too close to call (${fit[0].projected} vs ${fit[1].projected}).` : fit[0] ? `Projected fit is higher in ${ROLE_WORD[fit[0].role]} (${fit[0].projected} vs ${fit[1]?.projected ?? '–'}).` : ''} Movement, positioning and decision-making aren’t in EA’s data, so this needs checking with video or in matches.`
    : `No playing style stands out clearly yet: the numbers sit near the ${ROLE_WORD[primary]} average. ${fit[0] ? `Projected fit: ${fit.map((f) => `${ROLE_WORD[f.role]} ${f.projected}`).join(', ')}.` : ''}`;
  const roleToTest = !enough ? null : close ? 'Midfield or forward (too close to call)' : fit[0] ? `${fit[0].role === 'forward' ? 'Forward' : 'Midfield'}${style ? ` — ${style.label.toLowerCase()} role` : ''}` : null;

  // Development focus: measured changes, plus what to track together
  const dev = sp.development;
  const track = [...new Set([...review.length ? sp.weaknesses.map((w) => w.label) : [], ...sp.strengths.map((s) => s.label)])].slice(0, 3);
  const development = {
    changes: dev.ready ? dev.items.slice(0, 3).map((x) => ({ text: `${x.label}: ${fmt(x.before, x.fmt === 'pct' ? 'pct' : 'f2')} → ${fmt(x.after, x.fmt === 'pct' ? 'pct' : 'f2')} (last ${dev.nAfter} games vs the ${dev.nBefore} before).`, up: x.up })) : [],
    needMore: dev.ready ? 0 : dev.need,
    track: track.length >= 2 ? `Track ${track.slice(0, -1).join(', ').toLowerCase()} and ${track.at(-1).toLowerCase()} together, so improving one doesn’t quietly cost another.` : null,
  };

  return {
    name, primary, evidence: sp.evidence, apps: sp.apps, rows, bench,
    headline: obs.headline, direction: obs.direction,
    strengths, review, hypothesis: hyp, roleToTest, development,
    confidence: {
      gamesByRole: Object.fromEntries(BENCH_ROLES.map((r) => [r, rows[r]?.apps || 0])),
      level: sp.evidence.label,
      note: !enough ? `Fewer than ${MIN_GAMES} games in any position — no verdicts.` : rows[primary].apps < 15 ? 'Moderate sample: treat as provisional.' : 'Solid sample for this position.',
    },
  };
}

/** One row per player for the squad summary. */
export function squadSummary(matches, events, scout) {
  return [...scout.players.values()].filter((p) => p.apps >= 2).map((p) => {
    const pr = profile(matches, events, scout, p.name);
    return {
      name: p.name, primary: pr?.primary, evidence: p.evidence,
      games: pr ? `${pr.confidence.gamesByRole.midfielder} MID · ${pr.confidence.gamesByRole.forward} FWD` : `${p.apps}`,
      trait: pr?.strengths[0]?.text || null, review: pr?.review[0]?.text || null, role: pr?.roleToTest || null,
    };
  }).sort((a, b) => (a.evidence.level === 'low') - (b.evidence.level === 'low') || a.name.localeCompare(b.name));
}
