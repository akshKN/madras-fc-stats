// Collective patterns: distribution volume vs efficiency, opponent bands, win/draw/loss patterns,
// with/without teammates and form trends. Pure functions over the archived matches; no DOM.
// Never uses possession-lost codes, pass recipients, sequences or match state — EA doesn't provide them reliably.
import * as S from './stats.js';
import * as E from './events.js';

const N90 = E.FULL_MATCH_SECONDS;
export const MIN_GAMES = 5;
export const BAND_GAP = 50; // EA skill points: within ±50 of our rating = comparable
const played = (p) => p.sec > 0;
const ratio = (a, b) => (b > 0 ? a / b : null);
const mean = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
const sd = (xs) => { if (xs.length < 2) return null; const m = mean(xs); return Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1)); };
const pts = (r) => (r === 'W' ? 3 : r === 'D' ? 1 : 0);

/** Player table (EA fields + decoded) for any subset of player-matches. */
export function table(matches, events, keep = () => true) {
  const only = matches.map((m) => ({ ...m, players: m.players.filter((p) => played(p) && keep(p, m)) })).filter((m) => m.players.length);
  const adv = new Map(E.advancedTable(only, events).map((r) => [r.name, r]));
  return S.playerTable(only).map((b) => ({ ...(adv.get(b.name) || {}), ...b }));
}

/* ---------------- opponent bands ---------------- */

/** Our rating before each match = the rating recorded after the previous one (a match's own lookup includes its result). */
export function bandOf(matches) {
  const sorted = [...matches].sort((a, b) => a.ts - b.ts);
  const out = new Map();
  let ours = null;
  for (const m of sorted) {
    const opp = m.opp?.skill;
    const gap = opp && ours ? opp - ours : null;
    out.set(m.id, gap == null ? { band: 'unrated', gap: null } : { band: gap > BAND_GAP ? 'stronger' : gap < -BAND_GAP ? 'weaker' : 'comparable', gap });
    if (m.ourSkill) ours = m.ourSkill;
  }
  return out;
}
export const BANDS = ['stronger', 'comparable', 'weaker'];

/* ---------------- per-match team metrics ---------------- */

/** One row per match of team totals (human players only). */
export function matchRows(matches, events) {
  const bands = bandOf(matches);
  return matches.map((m) => {
    const ps = m.players.filter(played);
    const t = { pm: 0, pa: 0, sh: 0, tm: 0, ta: 0, g: 0, carries: 0, fwd: 0, sb: 0, dirAtt: 0, through: 0, beat: 0, int: 0, hasEv: 0 };
    for (const p of ps) {
      t.pm += p.pm; t.pa += p.pa; t.sh += p.sh; if (!p.rebuilt) { t.tm += p.tm; t.ta += p.ta; } t.g += p.g;
      const raw = events?.[m.id]?.[p.name];
      if (!raw) continue;
      const e = E.parseCodes(raw);
      t.hasEv++;
      t.carries += e[97] || 0; t.through += e[152] || 0; t.beat += (e[112] || 0) + (e[38] || 0); t.int += e[6] || 0;
      const fwd = (e[30] || 0) + (e[31] || 0), sb = (e[32] || 0) + (e[33] || 0) + (e[34] || 0) + (e[35] || 0);
      t.fwd += fwd; t.sb += sb; t.dirAtt += fwd + sb;
    }
    const ev = t.hasEv === ps.length && ps.length > 0;
    const b = bands.get(m.id);
    return {
      id: m.id, ts: m.ts, result: m.result, points: pts(m.result), gd: m.gf - m.ga, gf: m.gf, ga: m.ga, humans: ps.length, band: b.band, gap: b.gap,
      passPct: ratio(t.pm, t.pa), passAtt: t.pa, shots: t.sh, conversion: ratio(m.gf, t.sh), tackles: t.tm, tacklePct: ratio(t.tm, t.ta),
      carries: ev ? t.carries : null, carriesPerPass: ev ? ratio(t.carries, t.pa) : null, sbShare: ev ? ratio(t.sb, t.dirAtt) : null,
      fwdShare: ev ? ratio(t.fwd, t.dirAtt) : null, throughBalls: ev ? t.through : null, beaten: ev ? t.beat : null, interceptions: ev ? t.int : null,
    };
  });
}

/** Team metrics people can compare between groups. decoded = built on EA's event codes (not yet checked). */
export const TEAM_METRICS = [
  { key: 'passPct', label: 'Team pass accuracy', fmt: 'pct' },
  { key: 'passAtt', label: 'Pass attempts per match', fmt: 'f1' },
  { key: 'shots', label: 'Shots per match', fmt: 'f1' },
  { key: 'conversion', label: 'Shot conversion', fmt: 'pct', outcomeLinked: true },
  { key: 'tackles', label: 'Tackles won per match', fmt: 'f1' },
  { key: 'carries', label: 'Carries per match', fmt: 'f1', decoded: true },
  { key: 'carriesPerPass', label: 'Carries per pass attempt', fmt: 'f2', decoded: true },
  { key: 'sbShare', label: 'Sideways/backward share (recycling)', fmt: 'pct', decoded: true },
  { key: 'fwdShare', label: 'Forward share of passes', fmt: 'pct', decoded: true },
  { key: 'throughBalls', label: 'Through balls per match', fmt: 'f1', decoded: true },
  { key: 'beaten', label: 'Players beaten per match', fmt: 'f1', decoded: true },
  { key: 'interceptions', label: 'Interceptions per match', fmt: 'f1', decoded: true },
  { key: 'humans', label: 'Human players', fmt: 'f1' },
];

function groupSummary(rows) {
  const r = { n: rows.length, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 };
  for (const x of rows) { r[x.result.toLowerCase()]++; r.gf += x.gf; r.ga += x.ga; r.pts += x.points; }
  const avg = {};
  for (const m of TEAM_METRICS) {
    if (m.key === 'passPct') { const pm = rows.reduce((s, x) => s + (x.passPct != null ? x.passPct * x.passAtt : 0), 0), pa = rows.reduce((s, x) => s + (x.passPct != null ? x.passAtt : 0), 0); avg.passPct = ratio(pm, pa); continue; }
    if (m.key === 'conversion') { avg.conversion = ratio(r.gf, rows.reduce((s, x) => s + x.shots, 0)); continue; }
    const xs = rows.map((x) => x[m.key]).filter((v) => v != null && Number.isFinite(v));
    avg[m.key] = xs.length ? mean(xs) : null;
  }
  return { ...r, winPct: ratio(r.w, r.n), ppg: ratio(r.pts, r.n), gdPerGame: ratio(r.gf - r.ga, r.n), gfPerGame: ratio(r.gf, r.n), gaPerGame: ratio(r.ga, r.n), avg };
}

/** Team performance against stronger / comparable / weaker opponents. */
export function teamBands(matches, events) {
  const rows = matchRows(matches, events);
  return { bands: Object.fromEntries(BANDS.map((b) => [b, groupSummary(rows.filter((x) => x.band === b))])), unrated: rows.filter((x) => x.band === 'unrated').length, all: groupSummary(rows) };
}

/* ---------------- what goes with winning ---------------- */

// Spearman rank correlation (robust to outliers and skew).
function ranks(xs) { const idx = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); const r = new Array(xs.length); for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; const avg = (i + j) / 2 + 1; for (let k = i; k <= j; k++) r[idx[k][1]] = avg; i = j + 1; } return r; }
function pearson(a, b) { const ma = mean(a), mb = mean(b); let n = 0, da = 0, db = 0; for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; } return da && db ? n / Math.sqrt(da * db) : null; }
export function spearman(x, y) { return x.length >= 3 ? pearson(ranks(x), ranks(y)) : null; }
const strength = (r, n) => { if (r == null) return 'none'; const a = Math.abs(r); const t = a * Math.sqrt((n - 2) / Math.max(1e-9, 1 - r * r)); if (t < 2) return 'unclear'; return a < 0.2 ? 'weak' : a < 0.4 ? 'moderate' : 'strong'; };

/**
 * W/D/L comparison plus each metric's association with points, overall and after accounting for opponent strength
 * (correlation computed inside each opponent band, then averaged by band size).
 */
export function resultPatterns(matches, events) {
  const rows = matchRows(matches, events);
  const byResult = Object.fromEntries(['W', 'D', 'L'].map((r) => [r, groupSummary(rows.filter((x) => x.result === r))]));
  const assoc = TEAM_METRICS.filter((m) => m.key !== 'humans' || true).map((m) => {
    const ok = rows.filter((x) => x[m.key] != null && Number.isFinite(x[m.key]));
    const r = spearman(ok.map((x) => x[m.key]), ok.map((x) => x.points));
    let wsum = 0, rsum = 0;
    for (const b of BANDS) { const g = ok.filter((x) => x.band === b); if (g.length < 10) continue; const rb = spearman(g.map((x) => x[m.key]), g.map((x) => x.points)); if (rb == null) continue; rsum += rb * g.length; wsum += g.length; }
    const within = wsum ? rsum / wsum : null;
    return { ...m, n: ok.length, r, strength: strength(r, ok.length), withinBands: within, withinN: wsum, withinStrength: within == null ? 'none' : strength(within, wsum) };
  }).sort((a, b) => Math.abs(b.r ?? 0) - Math.abs(a.r ?? 0));
  // Attacking efficiency by opponent band
  const conv = Object.fromEntries(BANDS.map((b) => { const g = rows.filter((x) => x.band === b); const sh = g.reduce((s, x) => s + x.shots, 0); return [b, { n: g.length, conversion: ratio(g.reduce((s, x) => s + x.gf, 0), sh), shots: ratio(sh, g.length) }]; }));
  return { n: rows.length, byResult, assoc, conversionByBand: conv };
}

/* ---------------- player: distribution volume vs efficiency ---------------- */

/**
 * Distribution table for one position. share = the player's completed passes ÷ completed passes by everyone in that
 * position in the same matches (pooled), so accuracy is read alongside how much of the passing they actually do.
 */
export function distribution(matches, events, role) {
  const rows = table(matches, events, (p) => p.pos === role);
  const share = new Map();
  for (const m of matches) {
    const ps = m.players.filter((p) => played(p) && p.pos === role);
    const tot = ps.reduce((s, p) => s + p.pm, 0);
    for (const p of ps) { const r = share.get(p.name) || { mine: 0, all: 0 }; r.mine += p.pm; r.all += tot; share.set(p.name, r); }
  }
  const out = rows.map((r) => {
    const sec = r.mins * 60;
    const sh = share.get(r.name);
    return {
      name: r.name, apps: r.apps, mins: r.mins, eligible: r.apps >= MIN_GAMES,
      attPer90: ratio(r.pa * N90, sec), compPer90: ratio(r.pm * N90, sec), failPer90: ratio((r.pa - r.pm) * N90, sec), passPct: r.passPct,
      shareOfPosition: sh && sh.all ? sh.mine / sh.all : null,
      carriesPerPass: r.carries != null ? ratio(r.carries, r.pa) : null,
      throughPerPass: r.throughBalls != null ? ratio(r.throughBalls, r.pa) : null,
      beatenPerCarry: r.carries ? ratio(r.beatTotal, r.carries) : null,
      fwdPer90: r.fwdCompleted != null ? ratio((r.fwdCompleted + r.fwdFailed) * N90, r.sec) : null, fwdPct: r.fwdPct ?? null,
      sbPer90: r.backCompleted != null ? ratio((r.backCompleted + r.backFailed + r.sideCompleted + r.sideFailed) * N90, r.sec) : null, sbPct: r.sbPct ?? null,
      secondAstPer90: r.secondAstPer90 ?? null,
    };
  });
  // Low volume = under half the position's median attempts per 90: accuracy is shown, but flagged
  const med = [...out.filter((x) => x.eligible && x.attPer90 != null).map((x) => x.attPer90)].sort((a, b) => a - b);
  const median = med.length ? med[Math.floor(med.length / 2)] : null;
  for (const x of out) x.lowVolume = median != null && x.attPer90 != null && x.attPer90 < median * 0.5;
  return out.sort((a, b) => b.apps - a.apps);
}

/* ---------------- player: per-match series ---------------- */

/** The player's own numbers in each match (optionally only in one position). */
export function playerMatches(matches, events, name, role = null) {
  const bands = bandOf(matches);
  const out = [];
  for (const m of [...matches].sort((a, b) => a.ts - b.ts)) {
    const p = m.players.find((x) => x.name === name && played(x) && (!role || x.pos === role));
    if (!p) continue;
    const raw = events?.[m.id]?.[name];
    const e = raw ? E.parseCodes(raw) : null;
    const f90 = (v) => (v == null ? null : (v * N90) / p.sec);
    const fwd = e ? (e[30] || 0) + (e[31] || 0) : null, sb = e ? (e[32] || 0) + (e[33] || 0) + (e[34] || 0) + (e[35] || 0) : null;
    out.push({
      id: m.id, ts: m.ts, result: m.result, points: pts(m.result), gf: m.gf, ga: m.ga, band: bands.get(m.id).band, humans: m.players.filter(played).length, pos: p.pos, sec: p.sec,
      rating: p.rt, g: p.g, a: p.a, sh: p.sh, pm: p.pm, pa: p.pa, tm: p.rebuilt ? null : p.tm, ta: p.rebuilt ? null : p.ta,
      carries: e ? e[97] || 0 : null, fwd, sb, int: e ? e[6] || 0 : null,
      passesPer90: f90(p.pm), gaPer90: f90(p.g + p.a), carriesPer90: e ? f90(e[97] || 0) : null,
    });
  }
  return out;
}

/** Pooled summary of a list of player-match rows. */
function pool(rows) {
  const sec = rows.reduce((s, r) => s + r.sec, 0);
  const sum = (k) => rows.reduce((s, r) => s + (r[k] ?? 0), 0);
  const ev = rows.filter((r) => r.carries != null), evSec = ev.reduce((s, r) => s + r.sec, 0);
  const tk = rows.filter((r) => r.tm != null), tkSec = tk.reduce((s, r) => s + r.sec, 0);
  const dir = ev.reduce((s, r) => s + r.fwd + r.sb, 0);
  return {
    n: rows.length, mins: Math.round(sec / 60), ppg: ratio(sum('points'), rows.length), winPct: ratio(rows.filter((r) => r.result === 'W').length, rows.length),
    gfPerGame: ratio(sum('gf'), rows.length), gaPerGame: ratio(sum('ga'), rows.length), gdPerGame: ratio(sum('gf') - sum('ga'), rows.length),
    passesPer90: ratio(sum('pm') * N90, sec), passPct: ratio(sum('pm'), sum('pa')), gaPer90: ratio((sum('g') + sum('a')) * N90, sec), conversion: ratio(sum('g'), sum('sh')),
    carriesPer90: ev.length ? ratio(ev.reduce((s, r) => s + r.carries, 0) * N90, evSec) : null,
    fwdShare: dir ? ev.reduce((s, r) => s + r.fwd, 0) / dir : null, sbShare: dir ? ev.reduce((s, r) => s + r.sb, 0) / dir : null,
    defPer90: tk.length ? ratio((tk.reduce((s, r) => s + r.tm, 0) + tk.reduce((s, r) => s + (r.int ?? 0), 0)) * N90, tkSec) : null,
    rating: mean(rows.map((r) => r.rating)), humans: mean(rows.map((r) => r.humans)),
    harderShare: ratio(rows.filter((r) => r.band === 'stronger').length, rows.filter((r) => r.band !== 'unrated').length),
  };
}

/** Player metrics compared between groups. decoded marks stats built on event codes. */
export const PLAYER_METRICS = [
  { key: 'passesPer90', label: 'Passes completed per 90', fmt: 'f1' },
  { key: 'passPct', label: 'Pass accuracy', fmt: 'pct' },
  { key: 'carriesPer90', label: 'Carries per 90', fmt: 'f1', decoded: true },
  { key: 'fwdShare', label: 'Forward share of passes', fmt: 'pct', decoded: true },
  { key: 'sbShare', label: 'Sideways/backward share', fmt: 'pct', decoded: true },
  { key: 'gaPer90', label: 'Goals + assists per 90', fmt: 'f2' },
  { key: 'conversion', label: 'Shot conversion', fmt: 'pct' },
  { key: 'defPer90', label: 'Tackles + interceptions per 90', fmt: 'f2', decoded: true },
  { key: 'rating', label: 'Match rating', fmt: 'f2' },
];

/** The player's numbers against stronger / comparable / weaker opponents (main position only). */
export function playerBands(matches, events, name, role) {
  const rows = playerMatches(matches, events, name, role);
  const all = pool(rows);
  const bands = Object.fromEntries(BANDS.map((b) => [b, pool(rows.filter((r) => r.band === b))]));
  // Which tendencies hold up against stronger teams: stronger vs the player's own overall level
  const s = bands.stronger;
  const holds = s.n >= MIN_GAMES ? PLAYER_METRICS.filter((m) => !['fwdShare', 'sbShare'].includes(m.key)).map((m) => {
    const a = all[m.key], b = s[m.key];
    if (a == null || b == null || !a) return null;
    const rel = (b - a) / Math.abs(a);
    return { ...m, overall: a, stronger: b, rel };
  }).filter(Boolean) : [];
  return { role, all, bands, holdsUp: holds.filter((x) => x.rel >= -0.05).sort((a, b) => b.rel - a.rel), dropsOff: holds.filter((x) => x.rel <= -0.15).sort((a, b) => a.rel - b.rel) };
}

/**
 * How the player's own numbers (and team results) change with vs without each teammate, in the player's main position.
 * Imbalances in squad size and opponent strength between the two groups are reported, not hidden.
 */
export function withWithout(matches, events, name, role) {
  const rows = playerMatches(matches, events, name, role);
  const mates = new Map();
  const byId = new Map(matches.map((m) => [m.id, m]));
  for (const r of rows) for (const p of byId.get(r.id).players) if (played(p) && p.name !== name) mates.set(p.name, (mates.get(p.name) || 0) + 1);
  return [...mates.keys()].map((mate) => {
    const withR = rows.filter((r) => byId.get(r.id).players.some((p) => p.name === mate && played(p)));
    const without = rows.filter((r) => !withR.includes(r));
    const w = pool(withR), wo = pool(without);
    const reliable = w.n >= MIN_GAMES && wo.n >= MIN_GAMES;
    const notes = [];
    if (reliable && w.humans != null && wo.humans != null && Math.abs(w.humans - wo.humans) >= 0.7) notes.push(`squad size differs (${w.humans.toFixed(1)} vs ${wo.humans.toFixed(1)} humans)`);
    if (reliable && w.harderShare != null && wo.harderShare != null && Math.abs(w.harderShare - wo.harderShare) >= 0.15) notes.push(`opponents differ (${Math.round(w.harderShare * 100)}% vs ${Math.round(wo.harderShare * 100)}% stronger teams)`);
    return { mate, with: w, without: wo, reliable, notes };
  }).sort((a, b) => Number(b.reliable) - Number(a.reliable) || b.with.n - a.with.n);
}

/* ---------------- form trends ---------------- */

/** Rolling windows, variability, and a sustained-change check (last 10 vs everything before, ~2 standard errors). */
export function trends(matches, events, name, role) {
  const rows = playerMatches(matches, events, name, role);
  const series = (k) => rows.map((r) => r[k]).filter((v) => v != null && Number.isFinite(v));
  const rolling = (xs, w) => xs.map((_, i) => (i + 1 >= w ? mean(xs.slice(i + 1 - w, i + 1)) : null));
  const metrics = [
    { key: 'rating', label: 'Match rating', fmt: 'f2' },
    { key: 'gaPer90', label: 'Goals + assists per 90', fmt: 'f2' },
    { key: 'passesPer90', label: 'Passes completed per 90', fmt: 'f1' },
    { key: 'carriesPer90', label: 'Carries per 90', fmt: 'f1', decoded: true },
  ];
  const out = metrics.map((m) => {
    const xs = series(m.key);
    const base = mean(xs), spread = sd(xs);
    const win = Object.fromEntries([5, 10, 20].map((w) => [w, xs.length >= w ? mean(xs.slice(-w)) : null]));
    let sustained = null;
    if (xs.length >= 20) {
      const recent = xs.slice(-10), before = xs.slice(0, -10);
      const se = Math.sqrt((sd(recent) ** 2) / recent.length + (sd(before) ** 2) / before.length);
      const diff = mean(recent) - mean(before);
      if (se && Math.abs(diff) / se >= 2) sustained = { direction: diff > 0 ? 'up' : 'down', recent: mean(recent), before: mean(before) };
    }
    return { ...m, n: xs.length, baseline: base, spread, cv: base ? spread / Math.abs(base) : null, windows: win, sustained, roll5: rolling(xs, 5), roll10: rolling(xs, 10), values: xs };
  });
  return { role, games: rows.length, metrics: out };
}
