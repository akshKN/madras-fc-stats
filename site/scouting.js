// Scouting: automated player profiles built only from EA's match data (named stats + decoded event codes).
// Pure functions, no DOM. Everything is recomputed from the archived matches on each load.
import * as E from './events.js';

const N90 = E.FULL_MATCH_SECONDS;
export const MIN_APPS = 5; // below this, no labels or verdicts
export const PRIOR_APPS = 5; // shrinkage: a player's numbers are pulled toward the role average as if they'd played 5 average games
const ROLES = ['forward', 'midfielder', 'defender', 'goalkeeper'];

// Stats checked against the in-game Player Performance screen (or EA's own named fields).
const CONFIRMED = new Set(['goalsPer90', 'assistsPer90', 'shotsPer90', 'conversion', 'passPct', 'passesPer90', 'tacklesPer90', 'tacklePct', 'dribblesPer90', 'ratingAvg', 'ratingSd']);

/** Every metric the scouting engine uses. dir -1 = lower is better. Unverified codes are deliberately absent. */
export const METRICS = {
  goalsPer90: { label: 'Goals per 90', fmt: 'f2' },
  assistsPer90: { label: 'Assists per 90', fmt: 'f2' },
  shotsPer90: { label: 'Shots per 90', fmt: 'f1' },
  conversion: { label: 'Shot conversion', fmt: 'pct' },
  inBoxShare: { label: 'Shots from inside the box', fmt: 'pct' },
  throughPer90: { label: 'Through balls per 90', fmt: 'f1' },
  secondAstPer90: { label: 'Second assists per 90', fmt: 'f2' },
  passPct: { label: 'Pass accuracy', fmt: 'pct' },
  passesPer90: { label: 'Passes completed per 90', fmt: 'f1' },
  fwdPct: { label: 'Forward pass accuracy', fmt: 'pct' },
  longPct: { label: 'Long pass accuracy', fmt: 'pct' },
  fwdPer90: { label: 'Forward passes per 90', fmt: 'f1' },
  switchesPer90: { label: 'Switches of play per 90', fmt: 'f2' },
  crossesPer90: { label: 'Crosses completed per 90', fmt: 'f2' },
  dribblesPer90: { label: 'Dribbles per 90', fmt: 'f1' },
  beatPer90: { label: 'Players beaten per 90', fmt: 'f1' },
  foulsWonPer90: { label: 'Fouls won per 90', fmt: 'f2' },
  tacklesPer90: { label: 'Tackles won per 90', fmt: 'f2' },
  tacklePct: { label: 'Tackle success', fmt: 'pct' },
  interceptionsPer90: { label: 'Interceptions per 90', fmt: 'f2' },
  ratingAvg: { label: 'Average match rating', fmt: 'f2' },
  ratingSd: { label: 'Match-to-match rating swing', fmt: 'f2', dir: -1 },
};
export const isConfirmed = (k) => CONFIRMED.has(k);

/** Skill dimensions: weighted metric groups. Weights are plain numbers so they're easy to tune. */
export const DIMENSIONS = {
  finishing: { label: 'Finishing', w: { goalsPer90: 3, conversion: 3, shotsPer90: 1, inBoxShare: 1 } },
  creativity: { label: 'Creativity', w: { assistsPer90: 3, throughPer90: 2, secondAstPer90: 1 } },
  distribution: { label: 'Passing', w: { passPct: 3, passesPer90: 2, fwdPct: 2, longPct: 1 } },
  progression: { label: 'Progression', w: { fwdPer90: 3, throughPer90: 2, switchesPer90: 1 } },
  carrying: { label: 'Ball carrying', w: { dribblesPer90: 3, beatPer90: 2, foulsWonPer90: 1 } },
  defending: { label: 'Defending', w: { tacklesPer90: 2, interceptionsPer90: 2, tacklePct: 1 } },
  consistency: { label: 'Consistency', w: { ratingAvg: 2, ratingSd: 1 } },
};

/** Role-fit templates (projected suitability). Weights over dimensions; configurable. */
export const ROLE_FIT = {
  forward: { label: 'Forward', w: { finishing: 4, carrying: 2, creativity: 2, distribution: 1, consistency: 1 } },
  midfielder: { label: 'Midfield', w: { distribution: 3, progression: 3, creativity: 2, defending: 2, carrying: 1, consistency: 1 } },
  defender: { label: 'Defence', w: { defending: 5, distribution: 2, consistency: 2, progression: 1 } },
};

/** Approaches we can actually measure. Each lists the dimensions/metrics that define it. */
export const TACTICS = {
  direct: { label: 'Direct attacking', w: { shotsPer90: 2, dribblesPer90: 2, fwdPer90: 1 }, desc: 'shots, dribbles and forward passes' },
  progressive: { label: 'Progressive passing', w: { fwdPer90: 2, throughPer90: 2, switchesPer90: 1 }, desc: 'forward passes, through balls and switches' },
  creation: { label: 'Chance creation', w: { assistsPer90: 3, throughPer90: 2, secondAstPer90: 1 }, desc: 'assists, through balls and second assists' },
  retention: { label: 'Ball retention', w: { passPct: 3, passesPer90: 2 }, desc: 'pass volume and accuracy (not possession share — EA doesn’t record that per player)' },
  wide: { label: 'Wide distribution', w: { crossesPer90: 2, switchesPer90: 1 }, desc: 'crosses and switches of play' },
  winning: { label: 'Ball-winning', w: { tacklesPer90: 2, interceptionsPer90: 2, tacklePct: 1 }, desc: 'tackles won, interceptions and tackle success' },
};
export const UNMEASURABLE = ['counter-attacking (no timing of attacks)', 'patient circulation (no possession share)', 'off-ball runs, scanning, one-twos and third-man runs (not in EA’s data)', 'exact positions like ST, CAM or CDM (EA only gives forward / midfielder / defender / keeper)', 'formation (not in EA’s data)'];

/* ---------------- metric extraction ---------------- */

const ratio = (a, b) => (b > 0 ? a / b : null);

/** Per-player metric set for the given player-matches. */
function metricsFor(matches, events, keep) {
  const scoped = matches.map((m) => ({ ...m, players: m.players.filter((p) => p.sec > 0 && keep(p)) })).filter((m) => m.players.length);
  const adv = new Map(E.advancedTable(scoped, events).map((r) => [r.name, r]));
  const out = new Map();
  for (const m of scoped) for (const p of m.players) {
    let r = out.get(p.name);
    if (!r) { r = { name: p.name, apps: 0, sec: 0, g: 0, a: 0, sh: 0, pm: 0, pa: 0, tm: 0, ta: 0, ratings: [] }; out.set(p.name, r); }
    r.apps++; r.sec += p.sec; r.g += p.g; r.a += p.a; r.sh += p.sh; r.pm += p.pm; r.pa += p.pa; r.tm += p.tm; r.ta += p.ta;
    r.ratings.push({ ts: m.ts, rt: p.rt });
  }
  const rows = [];
  for (const r of out.values()) {
    const d = adv.get(r.name); // decoded stats only cover player-matches that carried event codes
    const p90 = (v, sec = r.sec) => (sec > 0 && v != null ? (v * N90) / sec : null);
    const dsec = d?.sec || 0;
    const rts = r.ratings.map((x) => x.rt);
    const mean = rts.reduce((s, v) => s + v, 0) / rts.length;
    const sd = rts.length > 1 ? Math.sqrt(rts.reduce((s, v) => s + (v - mean) ** 2, 0) / (rts.length - 1)) : null;
    rows.push({
      name: r.name, apps: r.apps, mins: Math.round(r.sec / 60), evApps: d?.apps || 0,
      ratings: r.ratings.sort((x, y) => x.ts - y.ts),
      totals: { g: r.g, a: r.a, sh: r.sh },
      m: {
        goalsPer90: p90(r.g), assistsPer90: p90(r.a), shotsPer90: p90(r.sh), conversion: ratio(r.g, r.sh),
        passPct: ratio(r.pm, r.pa), passesPer90: p90(r.pm), tacklesPer90: p90(r.tm), tacklePct: ratio(r.tm, r.ta),
        ratingAvg: mean, ratingSd: sd,
        inBoxShare: d ? d.inBoxShare : null,
        throughPer90: d ? p90(d.throughBalls, dsec) : null,
        secondAstPer90: d ? p90(d.secondAssists, dsec) : null,
        fwdPct: d ? d.fwdPct : null,
        longPct: d ? d.longPct : null,
        fwdPer90: d ? p90(d.fwdCompleted, dsec) : null,
        switchesPer90: d ? p90(d.switches, dsec) : null,
        crossesPer90: d ? p90(d.crossesCompleted, dsec) : null,
        dribblesPer90: d ? p90(d.dribblesCompleted, dsec) : null,
        beatPer90: d ? p90(d.beatTotal, dsec) : null,
        foulsWonPer90: d ? p90(d.foulsWon, dsec) : null,
        interceptionsPer90: d ? p90(d.interceptions, dsec) : null,
      },
    });
  }
  return rows;
}

/* ---------------- scoring ---------------- */

/** Minutes-weighted mean and spread of each metric across a pool of players. */
function baseline(pool) {
  const b = {};
  for (const k of Object.keys(METRICS)) {
    const xs = pool.filter((r) => r.m[k] != null && r.apps >= 2).map((r) => ({ v: r.m[k], w: r.mins }));
    const W = xs.reduce((s, x) => s + x.w, 0);
    if (xs.length < 2 || !W) { b[k] = null; continue; }
    const mean = xs.reduce((s, x) => s + x.v * x.w, 0) / W;
    const sd = Math.sqrt(xs.reduce((s, x) => s + x.w * (x.v - mean) ** 2, 0) / W);
    b[k] = { mean, sd: sd || Math.abs(mean) * 0.25 || 1, n: xs.length };
  }
  return b;
}

/** 0–100 where 50 = the comparison group's average. Pulled toward 50 for small samples. */
function scoreMetrics(row, base) {
  const s = {};
  const shrink = row.apps / (row.apps + PRIOR_APPS);
  for (const [k, meta] of Object.entries(METRICS)) {
    const b = base[k];
    const v = row.m[k];
    if (!b || v == null) { s[k] = null; continue; }
    const z = ((v - b.mean) / b.sd) * (meta.dir === -1 ? -1 : 1) * shrink;
    s[k] = Math.round(Math.max(0, Math.min(100, 50 + z * 18)));
  }
  return s;
}

function weighted(scores, w) {
  let sum = 0, W = 0;
  for (const [k, wt] of Object.entries(w)) if (scores[k] != null) { sum += scores[k] * wt; W += wt; }
  return W ? Math.round(sum / W) : null;
}

export function evidence(apps) {
  if (apps >= 15) return { level: 'strong', label: 'Strong', text: `${apps} games` };
  if (apps >= MIN_APPS) return { level: 'moderate', label: 'Moderate', text: `${apps} games` };
  return { level: 'low', label: 'Too few games', text: `${apps} game${apps === 1 ? '' : 's'}` };
}

/* ---------------- playstyles ---------------- */

// Each rule: when it applies, and which metrics are the evidence.
const STYLES = [
  { id: 'clinical', label: 'Clinical finisher', test: (s, r) => s.conversion >= 65 && r.totals.g >= 5, ev: ['conversion', 'goalsPer90'] },
  { id: 'volume', label: 'High-volume shooter', test: (s) => s.shotsPer90 >= 68, ev: ['shotsPer90', 'conversion'] },
  { id: 'linkup', label: 'Link-up forward', role: 'forward', test: (s, r, d) => d.creativity >= 60 && d.distribution >= 55, ev: ['assistsPer90', 'passPct', 'passesPer90'] },
  { id: 'playmaker', label: 'Creative playmaker', test: (s, r, d) => d.creativity >= 65 && r.totals.a >= 4, ev: ['assistsPer90', 'throughPer90', 'secondAstPer90'] },
  { id: 'progressive', label: 'Progressive distributor', test: (s, r, d) => d.progression >= 65 && d.distribution >= 50, ev: ['fwdPer90', 'throughPer90', 'switchesPer90'] },
  { id: 'possession', label: 'Possession-oriented midfielder', role: 'midfielder', test: (s) => s.passPct >= 62 && s.passesPer90 >= 60, ev: ['passPct', 'passesPer90'] },
  { id: 'direct', label: 'Direct attacker', test: (s) => s.shotsPer90 >= 60 && s.dribblesPer90 >= 60, ev: ['shotsPer90', 'dribblesPer90'] },
  { id: 'carrier', label: 'Ball carrier', test: (s, r, d) => d.carrying >= 66, ev: ['dribblesPer90', 'beatPer90'] },
  { id: 'winner', label: 'Defensive ball-winner', test: (s, r, d) => d.defending >= 66, ev: ['tacklesPer90', 'interceptionsPer90', 'tacklePct'] },
  { id: 'interceptor', label: 'Interception specialist', test: (s) => s.interceptionsPer90 >= 70, ev: ['interceptionsPer90'] },
  { id: 'balanced', label: 'Balanced midfielder', role: 'midfielder', test: (s, r, d) => { const v = ['distribution', 'progression', 'creativity', 'defending', 'carrying'].map((k) => d[k]).filter((x) => x != null); return v.length >= 4 && v.every((x) => x >= 42 && x <= 64); }, ev: ['passPct', 'fwdPer90', 'tacklesPer90'] },
];

/* ---------------- main entry ---------------- */

/**
 * Builds the whole scouting report. Returns { roles, players: Map(name → profile) }.
 * Each player is compared with squad-mates who played the same broad role (forward / midfielder / …).
 */
export function build(matches, events) {
  const roleRows = {}, roleBase = {};
  for (const role of ROLES) {
    roleRows[role] = metricsFor(matches, events, (p) => p.pos === role);
    roleBase[role] = baseline(roleRows[role]);
  }
  const all = metricsFor(matches, events, () => true);
  const squadBase = baseline(all);
  const roles = ROLES.filter((r) => roleRows[r].some((x) => x.apps >= MIN_APPS) && Object.values(roleBase[r]).some(Boolean));
  const players = new Map();

  for (const row of all) {
    const inRole = Object.fromEntries(ROLES.map((r) => [r, roleRows[r].find((x) => x.name === row.name)]).filter(([, v]) => v));
    const primary = Object.entries(inRole).sort((a, b) => b[1].apps - a[1].apps)[0]?.[0] || null;
    const pr = primary ? inRole[primary] : row;
    const base = primary ? roleBase[primary] : squadBase;
    const s = scoreMetrics(pr, base);
    const dims = Object.fromEntries(Object.entries(DIMENSIONS).map(([k, d]) => [k, weighted(s, d.w)]));
    const ev = evidence(pr.apps);
    const peers = (roleRows[primary] || all).filter((x) => x.apps >= 2).length;

    // Playstyles (only with enough games, and only for the role they're defined for)
    const styles = ev.level === 'low' ? [] : STYLES.filter((st) => (!st.role || st.role === primary) && st.test(s, pr, dims)).map((st) => ({
      id: st.id, label: st.label,
      evidence: st.ev.filter((k) => pr.m[k] != null && base[k]).map((k) => fact(k, pr.m[k], base[k].mean, s[k])),
      strength: ev.level === 'strong' && st.ev.every((k) => s[k] == null || s[k] >= 60) ? 'Strong' : 'Moderate',
      decoded: st.ev.some((k) => !CONFIRMED.has(k)),
    }));

    // Strengths / weaknesses: individual metrics well clear of the role average
    const ranked = Object.keys(METRICS).filter((k) => s[k] != null && pr.m[k] != null).map((k) => ({ k, score: s[k] }));
    const strengths = ev.level === 'low' ? [] : ranked.filter((x) => x.score >= 64).sort((a, b) => b.score - a.score).slice(0, 3).map((x) => ({ ...fact(x.k, pr.m[x.k], base[x.k].mean, x.score), sentence: sentence(x.k, pr.m[x.k], base[x.k].mean, primary, true) }));
    const weaknesses = ev.level === 'low' ? [] : ranked.filter((x) => x.score <= 36).sort((a, b) => a.score - b.score).slice(0, 3).map((x) => ({ ...fact(x.k, pr.m[x.k], base[x.k].mean, x.score), sentence: sentence(x.k, pr.m[x.k], base[x.k].mean, primary, false) }));

    // Position fit. Projected: the player's whole profile scored against the whole squad, then weighted by each
    // role's template, so every role is on the same scale. Observed: how they actually rated when they played there.
    const sSquad = scoreMetrics(row, squadBase);
    const dSquad = Object.fromEntries(Object.entries(DIMENSIONS).map(([k, d]) => [k, weighted(sSquad, d.w)]));
    const fit = Object.entries(ROLE_FIT).filter(([r]) => roles.includes(r)).map(([r, t]) => {
      const obs = inRole[r];
      const top = Object.keys(t.w).filter((k) => dSquad[k] != null).sort((a, b) => t.w[b] * (dSquad[b] - 50) - t.w[a] * (dSquad[a] - 50));
      return {
        role: r, label: t.label, projected: weighted(dSquad, t.w),
        observed: obs ? { apps: obs.apps, rating: obs.m.ratingAvg, roleRating: roleBase[r].ratingAvg?.mean ?? null } : null,
        supports: top.filter((k) => dSquad[k] >= 55).slice(0, 2).map((k) => DIMENSIONS[k].label),
        limits: [...top].reverse().filter((k) => dSquad[k] <= 45).slice(0, 2).map((k) => DIMENSIONS[k].label),
      };
    }).sort((a, b) => (b.projected ?? -1) - (a.projected ?? -1));

    const tactics = Object.entries(TACTICS).map(([k, t]) => ({ id: k, label: t.label, desc: t.desc, score: weighted(s, t.w) })).filter((t) => t.score != null).sort((a, b) => b.score - a.score);

    players.set(row.name, {
      name: row.name, primary, apps: row.apps, roleApps: pr.apps, mins: row.mins, evApps: pr.evApps, peers,
      evidence: ev, metrics: pr.m, base, scores: s, dims, styles, strengths, weaknesses, fit, tactics,
      trend: trend(row.ratings), development: development(matches, events, row.name, primary),
      inRole: Object.fromEntries(Object.entries(inRole).map(([r, x]) => [r, x.apps])),
    });
  }
  return { roles, players, roleBase };
}

function fact(k, v, mean, score) {
  return { key: k, label: METRICS[k].label, fmt: METRICS[k].fmt, value: v, avg: mean, score, confirmed: CONFIRMED.has(k) };
}

const ROLE_WORD = { forward: 'forwards', midfielder: 'midfielders', defender: 'defenders', goalkeeper: 'keepers' };
function sentence(k, v, mean, role, good) {
  const peers = role ? `the squad’s ${ROLE_WORD[role]}` : 'the squad';
  if (k === 'ratingSd') return good ? `Match ratings are steadier than is typical for ${peers}.` : `Match ratings swing more from game to game than is typical for ${peers}.`;
  return `${METRICS[k].label} is ${good ? 'above' : 'below'} the average for ${peers}.`;
}

/** Rolling 5-game rating, plus last-10 vs earlier. */
function trend(ratings) {
  const rts = ratings.map((x) => x.rt);
  const roll = rts.map((_, i) => (i >= 4 ? rts.slice(i - 4, i + 1).reduce((s, v) => s + v, 0) / 5 : null)).filter((x) => x != null);
  if (rts.length < 15) return { roll, recent: null, earlier: null, delta: null };
  const recent = rts.slice(-10), earlier = rts.slice(0, -10);
  const avg = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
  return { roll, recent: avg(recent), earlier: avg(earlier), delta: avg(recent) - avg(earlier), nRecent: recent.length, nEarlier: earlier.length };
}

// Development uses only stats with enough volume per game to be stable over a 10-game window.
const DEV_METRICS = ['ratingAvg', 'goalsPer90', 'assistsPer90', 'shotsPer90', 'passPct', 'passesPer90', 'fwdPer90', 'throughPer90', 'dribblesPer90', 'tacklesPer90', 'interceptionsPer90', 'crossesPer90'];

// Smallest change worth mentioning, per stat (per-90 units, or fraction for accuracy).
const MIN_DIFF = { ratingAvg: 0.3, goalsPer90: 0.2, assistsPer90: 0.2, shotsPer90: 0.6, passPct: 0.05, passesPer90: 3, fwdPer90: 2, throughPer90: 1, dribblesPer90: 2, tacklesPer90: 0.5, interceptionsPer90: 0.5, crossesPer90: 0.3 };

/** Measurable changes: each metric over the last 10 games vs before, flagged only when the change is large. */
export function development(matches, events, name, role) {
  const mine = matches.filter((m) => m.players.some((p) => p.name === name && p.sec > 0)).sort((a, b) => a.ts - b.ts);
  if (mine.length < 15) return { ready: false, need: 15 - mine.length, items: [] };
  const cut = mine[mine.length - 10].ts;
  const keep = (p) => p.name === name; // all positions: development is about the player, not one role
  const before = metricsFor(mine.filter((m) => m.ts < cut), events, keep)[0];
  const after = metricsFor(mine.filter((m) => m.ts >= cut), events, keep)[0];
  if (!before || !after) return { ready: false, need: 0, items: [] };
  const items = [];
  for (const k of DEV_METRICS) {
    const meta = METRICS[k];
    const a = before.m[k], b = after.m[k];
    if (a == null || b == null) continue;
    const rel = (b - a) / Math.max(Math.abs(a), MIN_DIFF[k]);
    if (Math.abs(b - a) < MIN_DIFF[k] || Math.abs(rel) < 0.25) continue; // ignore small moves
    items.push({ key: k, label: meta.label, fmt: meta.fmt, before: a, after: b, up: (b > a) === (meta.dir !== -1), confirmed: CONFIRMED.has(k), rel });
  }
  items.sort((x, y) => Math.abs(y.rel) - Math.abs(x.rel));
  return { ready: true, nBefore: before.apps, nAfter: after.apps, items: items.slice(0, 6) };
}

/** Squad table rows. */
export function squadRows(report) {
  return [...report.players.values()].filter((p) => p.apps >= 2).map((p) => ({
    name: p.name, role: p.primary, apps: p.roleApps, evidence: p.evidence,
    style: p.styles[0]?.label || null,
    fit: p.evidence.level === 'low' ? null : p.fit[0]?.label || null,
    strength: p.strengths[0]?.label || null, weakness: p.weaknesses[0]?.label || null,
  })).sort((a, b) => b.apps - a.apps);
}

/* ---------------- chemistry (stage 2) ---------------- */

export const MIN_TOGETHER = 5;
const on = (m, n) => m.players.some((p) => p.name === n && p.sec > 0);
const posOf = (m, n) => m.players.find((p) => p.name === n && p.sec > 0)?.pos;

/** Record + team output over a set of matches. */
export function record(ms) {
  const r = { n: ms.length, w: 0, d: 0, l: 0, gf: 0, ga: 0, pm: 0, pa: 0, sh: 0, tm: 0, oppSkill: 0, rated: 0 };
  for (const m of ms) {
    r[m.result.toLowerCase()]++; r.gf += m.gf; r.ga += m.ga;
    for (const p of m.players) if (p.sec > 0) { r.pm += p.pm; r.pa += p.pa; r.sh += p.sh; r.tm += p.tm; }
    if (m.opp?.skill) { r.oppSkill += m.opp.skill; r.rated++; }
  }
  return {
    ...r,
    winPct: r.n ? r.w / r.n : null, ppg: r.n ? (3 * r.w + r.d) / r.n : null, gdPerGame: r.n ? (r.gf - r.ga) / r.n : null,
    passPct: r.pa ? r.pm / r.pa : null, shotsPerGame: r.n ? r.sh / r.n : null, tacklesPerGame: r.n ? r.tm / r.n : null,
    oppSkill: r.rated ? r.oppSkill / r.rated : null,
  };
}

/** Every pair of players: together vs each of them without the other. */
export function pairs(matches) {
  const names = [...new Set(matches.flatMap((m) => m.players.filter((p) => p.sec > 0).map((p) => p.name)))].sort();
  const squad = record(matches);
  const out = [];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = names[i], b = names[j];
    const together = matches.filter((m) => on(m, a) && on(m, b));
    if (!together.length) continue;
    const t = record(together);
    const aOnly = record(matches.filter((m) => on(m, a) && !on(m, b)));
    const bOnly = record(matches.filter((m) => on(m, b) && !on(m, a)));
    // Lift: together vs the better of the two on their own (in points per game). Positive = they do better together.
    const apart = [aOnly, bOnly].filter((x) => x.n >= 3).map((x) => x.ppg);
    out.push({ a, b, together: t, aOnly, bOnly, lift: apart.length && t.n >= MIN_TOGETHER ? t.ppg - Math.max(...apart) : null, reliable: t.n >= MIN_TOGETHER, oppHarder: t.oppSkill != null && squad.oppSkill != null ? t.oppSkill - squad.oppSkill : null });
  }
  return { squad, pairs: out.sort((x, y) => y.together.n - x.together.n) };
}

/** The exact set of players in one role, per match (e.g. the front line). */
export function units(matches, role, min = 3) {
  const by = new Map();
  for (const m of matches) {
    const ns = m.players.filter((p) => p.sec > 0 && p.pos === role).map((p) => p.name).sort();
    if (ns.length < 2) continue;
    const k = ns.join('|');
    if (!by.has(k)) by.set(k, { names: ns, ms: [] });
    by.get(k).ms.push(m);
  }
  return [...by.values()].filter((u) => u.ms.length >= min).map((u) => ({ names: u.names, ...record(u.ms) }))
    .sort((x, y) => y.ppg - x.ppg || y.n - x.n);
}

/**
 * Lineup builder. sel = { name: 'forward' | 'midfielder' }.
 * Looks back at matches where this group (or most of it) played, checks each player's role history,
 * and compares the group's combined profile. No predicted result: no model has been validated yet.
 */
export function lineup(matches, report, sel) {
  const names = Object.keys(sel);
  if (names.length < 2) return null;
  const exact = matches.filter((m) => names.every((n) => on(m, n)));
  const most = names.length >= 4 ? matches.filter((m) => names.filter((n) => on(m, n)).length >= names.length - 1) : [];
  const sameRoles = exact.filter((m) => names.every((n) => posOf(m, n) === sel[n]));
  const players = names.map((n) => {
    const p = report.players.get(n);
    const role = sel[n];
    const roleApps = p?.inRole?.[role] || 0;
    const fit = p?.fit.find((f) => f.role === role);
    return { name: n, role, roleApps, rating: fit?.observed?.rating ?? null, roleRating: fit?.observed?.roleRating ?? report.roleBase[role]?.ratingAvg?.mean ?? null, projected: fit?.projected ?? null, dims: p?.dims || {}, styles: (p?.styles || []).map((s) => s.label), evidence: p?.evidence };
  });
  // Combined profile: the best score in the group for each dimension, plus who provides it.
  const dimsTop = Object.fromEntries(Object.keys(DIMENSIONS).map((k) => {
    const best = players.filter((p) => p.dims[k] != null && p.evidence?.level !== 'low').sort((x, y) => y.dims[k] - x.dims[k])[0];
    return [k, best ? { score: best.dims[k], name: best.name } : null];
  }));
  const flags = [];
  const mids = players.filter((p) => p.role === 'midfielder'), fwds = players.filter((p) => p.role === 'forward');
  const has = (ps, k, t) => ps.some((p) => (p.dims[k] ?? 0) >= t && p.evidence?.level !== 'low');
  if (mids.length && !has(mids, 'defending', 55)) flags.push({ kind: 'gap', text: 'No midfielder with an above-average defending score.' });
  if (mids.length && !has(mids, 'distribution', 55)) flags.push({ kind: 'gap', text: 'No midfielder with an above-average passing score.' });
  if (fwds.length && !has(fwds, 'finishing', 55)) flags.push({ kind: 'gap', text: 'No forward with an above-average finishing score.' });
  if (!has(players, 'creativity', 58)) flags.push({ kind: 'gap', text: 'No clear chance creator in this group.' });
  const shooters = players.filter((p) => p.styles.includes('High-volume shooter')).map((p) => p.name);
  if (shooters.length >= 2) flags.push({ kind: 'note', text: `${shooters.length} high-volume shooters (${shooters.join(', ')}).` });
  const creators = players.filter((p) => p.styles.includes('Creative playmaker')).map((p) => p.name);
  if (creators.length) flags.push({ kind: 'plus', text: `Chance creation covered by ${creators.join(', ')}.` });
  for (const p of players) if (!p.roleApps) flags.push({ kind: 'gap', text: `${p.name} has never played ${p.role === 'forward' ? 'forward' : 'midfield'} in a tracked game.` });
  const pairList = pairs(matches).pairs.filter((x) => names.includes(x.a) && names.includes(x.b));
  return { players, exact: record(exact), sameRoles: record(sameRoles), most: record(most), mostSize: names.length - 1, dimsTop, flags, pairs: pairList };
}

/* ---------------- forecasting test (stage 3) ---------------- */
// Walk-forward test: every prediction for a match uses only matches played before it.
// The last TEST_SHARE of matches are the test set. A model is only shown if it beats the simple baseline.

export const TEST_SHARE = 0.3;
export const MIN_GAIN = 0.03; // must cut the baseline's error by at least 3%
export const TARGETS = {
  g: { label: 'Goals', fmt: 'f2' },
  a: { label: 'Assists', fmt: 'f2' },
  pm: { label: 'Passes completed', fmt: 'f1' },
  tm: { label: 'Tackles won', fmt: 'f1' },
  rt: { label: 'Match rating', fmt: 'f2' },
};
const SHRINK_K = 5;
const MODELS = {
  baseline: { label: 'Player’s average so far' },
  recent: { label: 'Last 5 games' },
  shrunk: { label: 'Average, pulled toward the squad' },
  opp: { label: 'Pulled average + opponent strength' },
};

const avg = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
const quant = (xs, q) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * q; const lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
// Rating gap with no peeking: our rating as of the previous match (ratings are looked up after a match, so this
// match's own lookup would already include its result). The opponent's rating is also looked up after the match;
// one result moves it only slightly, but it's still a small leak — see LEAK_NOTE.
const prevOurs = new WeakMap();
function stampPrev(sorted) { let last = null; for (const m of sorted) { prevOurs.set(m, last); if (m.ourSkill) last = m.ourSkill; } }
const skillDiff = (m) => { const ours = prevOurs.get(m); return m.opp?.skill && ours ? m.opp.skill - ours : 0; };
export const LEAK_NOTE = 'Opponent ratings are looked up shortly after each match, so they already include that one result. It moves a rating only slightly, but it can flatter the opponent-strength models a little.';

function playerRows(matches) {
  const rows = [];
  const sorted = [...matches].sort((a, b) => a.ts - b.ts); stampPrev(sorted);
  for (const m of sorted) for (const p of m.players) if (p.sec > 0) rows.push({ ts: m.ts, name: p.name, d: skillDiff(m), y: { g: p.g, a: p.a, pm: p.pm, tm: p.tm, rt: p.rt } });
  return rows;
}

function predictAll(prior, name, d, t) {
  const mine = prior.filter((r) => r.name === name).map((r) => r.y[t]);
  if (mine.length < 3) return null;
  const squad = avg(prior.map((r) => r.y[t]));
  const base = avg(mine);
  const shrunk = (mine.length * base + SHRINK_K * squad) / (mine.length + SHRINK_K);
  // Opponent effect: ridge slope of (value − that player's pulled average) on rating gap, fitted on all earlier rows.
  let num = 0, den = 1e5;
  const byName = new Map();
  for (const r of prior) { const a = byName.get(r.name) || []; a.push(r.y[t]); byName.set(r.name, a); }
  const pulled = new Map([...byName].map(([n, xs]) => [n, (xs.length * avg(xs) + SHRINK_K * squad) / (xs.length + SHRINK_K)]));
  for (const r of prior) { if (!r.d) continue; num += r.d * (r.y[t] - pulled.get(r.name)); den += r.d * r.d; }
  const slope = num / den;
  return { baseline: base, recent: avg(mine.slice(-5)), shrunk, opp: shrunk + slope * d };
}

/** Runs the test for every target. Returns error per model and which model (if any) earns its place. */
export function forecastTest(matches) {
  const rows = playerRows(matches);
  const sorted = [...new Set(rows.map((r) => r.ts))].sort((a, b) => a - b);
  if (sorted.length < 30) return { ready: false, need: 30 - sorted.length };
  const cut = sorted[Math.floor(sorted.length * (1 - TEST_SHARE))];
  const test = rows.filter((r) => r.ts >= cut);
  const out = {};
  for (const t of Object.keys(TARGETS)) {
    const err = Object.fromEntries(Object.keys(MODELS).map((k) => [k, []]));
    const resid = Object.fromEntries(Object.keys(MODELS).map((k) => [k, []]));
    for (const r of test) {
      const prior = rows.filter((x) => x.ts < r.ts);
      const pr = predictAll(prior, r.name, r.d, t);
      if (!pr) continue;
      for (const k of Object.keys(MODELS)) { err[k].push(Math.abs(r.y[t] - pr[k])); resid[k].push(r.y[t] - pr[k]); }
    }
    const mae = Object.fromEntries(Object.entries(err).map(([k, xs]) => [k, avg(xs)]));
    const best = Object.keys(MODELS).filter((k) => k !== 'baseline').sort((a, b) => mae[a] - mae[b])[0];
    const gain = mae.baseline ? (mae.baseline - mae[best]) / mae.baseline : 0;
    const winner = gain >= MIN_GAIN ? best : 'baseline';
    out[t] = { n: err.baseline.length, mae, best, gain, winner, passed: winner !== 'baseline', band: [quant(resid[winner], 0.1), quant(resid[winner], 0.9)] };
  }
  return { ready: true, testMatches: sorted.filter((x) => x >= cut).length, trainMatches: sorted.filter((x) => x < cut).length, targets: out, models: MODELS };
}

/** Next-match view for one player: typical range from history, plus the winning model's estimate where one passed. */
export function nextMatch(matches, test, name) {
  const rows = playerRows(matches);
  const mine = rows.filter((r) => r.name === name);
  if (mine.length < 5) return null;
  return Object.entries(TARGETS).map(([t, meta]) => {
    const xs = mine.map((r) => r.y[t]);
    const range = [quant(xs, 0.1), quant(xs, 0.9)];
    const tt = test.ready ? test.targets[t] : null;
    let est = null;
    if (tt?.passed) {
      const pr = predictAll(rows, name, 0, t); // next opponent unknown → average opposition
      const floor = t === 'rt' ? 0 : 0; // counts and ratings can't go below zero
      if (pr) est = { value: pr[tt.winner], lo: Math.max(floor, pr[tt.winner] + tt.band[0]), hi: pr[tt.winner] + tt.band[1], model: MODELS[tt.winner].label };
    }
    return { key: t, label: meta.label, fmt: meta.fmt, range, median: quant(xs, 0.5), est, games: xs.length };
  });
}

/** Win-chance test: does lineup history + rating gap beat "the squad's win rate so far" (Brier score)? */
export function winTest(matches) {
  const ms = [...matches].sort((a, b) => a.ts - b.ts); stampPrev(ms);
  if (ms.length < 30) return { ready: false };
  const cutI = Math.floor(ms.length * (1 - TEST_SHARE));
  const bri = { baseline: [], model: [] };
  for (let i = cutI; i < ms.length; i++) {
    const prior = ms.slice(0, i), m = ms[i];
    const base = prior.filter((x) => x.result === 'W').length / prior.length;
    const fit = fitWin(prior);
    const p = winProb(fit, prior, m);
    const y = m.result === 'W' ? 1 : 0;
    bri.baseline.push((base - y) ** 2); bri.model.push((p - y) ** 2);
  }
  const b = avg(bri.baseline), mdl = avg(bri.model);
  return { ready: true, n: bri.baseline.length, brier: { baseline: b, model: mdl }, gain: (b - mdl) / b, passed: (b - mdl) / b >= MIN_GAIN };
}

function lineupPrior(prior, names) {
  const vals = names.map((n) => { const ms = prior.filter((m) => on(m, n)); const w = ms.filter((m) => m.result === 'W').length; return (w + 2.5) / (ms.length + 5); });
  return vals.length ? avg(vals) : 0.5;
}
function feats(prior, m, names) {
  const squad = prior.length ? prior.filter((x) => x.result === 'W').length / prior.length : 0.5;
  return [1, skillDiff(m) / 100, (lineupPrior(prior, names) - squad) * 10];
}
// Features for match i given matches 0..i-1. Cached per match object, since the earlier matches never change.
const featMemo = new WeakMap();
function featCache(prior, i) {
  const m = prior[i];
  if (!featMemo.has(m)) featMemo.set(m, feats(prior.slice(0, i), m, m.players.filter((p) => p.sec > 0).map((p) => p.name)));
  return featMemo.get(m);
}
function fitWin(prior) {
  const X = prior.map((m, i) => featCache(prior, i));
  const Y = prior.map((m) => (m.result === 'W' ? 1 : 0));
  const w = [0, 0, 0];
  for (let it = 0; it < 300; it++) {
    const g = [0, 0, 0];
    for (let i = 0; i < X.length; i++) { const p = 1 / (1 + Math.exp(-X[i].reduce((s, x, j) => s + x * w[j], 0))); for (let j = 0; j < 3; j++) g[j] += (p - Y[i]) * X[i][j]; }
    for (let j = 0; j < 3; j++) w[j] -= 0.05 * (g[j] / X.length + (j ? 0.1 * w[j] : 0)); // L2 on the slopes
  }
  return w;
}
function winProb(w, prior, m, names = m.players.filter((p) => p.sec > 0).map((p) => p.name)) {
  const x = feats(prior, m, names);
  return 1 / (1 + Math.exp(-x.reduce((s, v, j) => s + v * w[j], 0)));
}
/** Win chance for a picked lineup vs an average opponent — only used when winTest passed. */
let winFit = null;
export function lineupWinChance(matches, names, gap = 0) {
  if (!winFit || winFit.matches !== matches) { const ms = [...matches].sort((a, b) => a.ts - b.ts); stampPrev(ms); winFit = { matches, ms, w: fitWin(ms) }; }
  const { ms, w } = winFit;
  const fake = { opp: { skill: 1000 + gap }, players: [] };
  prevOurs.set(fake, 1000);
  return winProb(w, ms, fake, names);
}
