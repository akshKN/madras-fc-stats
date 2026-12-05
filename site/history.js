// History tab: the whole FC 27 season (tracked matches + EA's career totals for the games before tracking)
// and imported totals from earlier games (FC 26, FC 25). Pure functions, no DOM.

const played = (p) => p.sec > 0;
const num = (v) => (v == null || v === '' ? null : Number(v));

/** Club record split into "before tracking" (EA career totals minus tracked matches) and "tracked". */
export function clubSplit(overall, matches) {
  const t = { n: matches.length, w: 0, d: 0, l: 0, gf: 0, ga: 0 };
  for (const m of matches) { t[m.result.toLowerCase()]++; t.gf += m.gf; t.ga += m.ga; }
  if (!overall) return { tracked: t, before: null, total: null };
  const total = { n: num(overall.gamesPlayed), w: num(overall.wins), d: num(overall.ties), l: num(overall.losses), gf: num(overall.goals), ga: num(overall.goalsAgainst) };
  if (total.n == null) return { tracked: t, before: null, total: null };
  const before = Object.fromEntries(Object.keys(t).map((k) => [k, Math.max(0, (total[k] ?? 0) - t[k])]));
  return { tracked: t, before, total };
}

const SUM_KEYS = [['gp', 'gamesPlayed'], ['g', 'goals'], ['a', 'assists'], ['mom', 'manOfTheMatch'], ['pm', 'passesMade'], ['tm', 'tacklesMade'], ['rc', 'redCards']];

/**
 * Per-player split. EA's career numbers cover every FC 27 game; subtracting what we tracked leaves the
 * games before tracking. Counts subtract exactly; the rating is backed out of EA's rounded average, so it's approximate.
 */
export function playerSplit(members, matches) {
  const tracked = new Map();
  for (const m of matches) for (const p of m.players.filter(played)) {
    const r = tracked.get(p.name) ?? { gp: 0, g: 0, a: 0, mom: 0, pm: 0, tm: 0, rc: 0, rtSum: 0 };
    r.gp++; r.g += p.g; r.a += p.a; r.mom += p.mom ? 1 : 0; r.pm += p.pm; r.tm += p.tm; r.rc += p.rc || 0; r.rtSum += p.rt;
    tracked.set(p.name, r);
  }
  const rows = [];
  for (const mem of members || []) {
    const t = tracked.get(mem.name) ?? { gp: 0, g: 0, a: 0, mom: 0, pm: 0, tm: 0, rc: 0, rtSum: 0 };
    const total = Object.fromEntries(SUM_KEYS.map(([k, ea]) => [k, num(mem[ea]) ?? 0]));
    total.rating = num(mem.ratingAve);
    const before = Object.fromEntries(SUM_KEYS.map(([k]) => [k, Math.max(0, total[k] - t[k])]));
    before.rating = before.gp > 0 && total.rating != null ? clampRating((total.rating * total.gp - t.rtSum) / before.gp) : null;
    const trk = { gp: t.gp, g: t.g, a: t.a, mom: t.mom, pm: t.pm, tm: t.tm, rc: t.rc, rating: t.gp ? t.rtSum / t.gp : null };
    rows.push({ name: mem.name, total, before, tracked: trk });
  }
  // Players who appear in tracked matches but have left the club: tracked numbers only.
  for (const [name, t] of tracked) if (!rows.some((r) => r.name === name)) {
    const trk = { gp: t.gp, g: t.g, a: t.a, mom: t.mom, pm: t.pm, tm: t.tm, rc: t.rc, rating: t.rtSum / t.gp };
    rows.push({ name, total: null, before: null, tracked: trk, left: true });
  }
  return rows.sort((x, y) => (y.total?.gp ?? y.tracked.gp) - (x.total?.gp ?? x.tracked.gp));
}
const clampRating = (r) => (Number.isFinite(r) ? Math.min(10, Math.max(0, r)) : null);

/** Month-by-month record, newest first. */
export function byMonth(matches, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit' });
  const label = new Intl.DateTimeFormat('en-US', { timeZone, month: 'long', year: 'numeric' });
  const map = new Map();
  for (const m of matches) {
    const key = fmt.format(m.ts * 1000);
    const r = map.get(key) ?? { key, label: label.format(m.ts * 1000), n: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 };
    r.n++; r[m.result.toLowerCase()]++; r.gf += m.gf; r.ga += m.ga;
    map.set(key, r);
  }
  return [...map.values()].sort((a, b) => (a.key < b.key ? 1 : -1)).map((r) => ({ ...r, winPct: r.n ? r.w / r.n : null }));
}

/** Filter the match list. f = { type: 'all'|'league'|'playoff', result: 'all'|'W'|'D'|'L', player, opp } */
export function filterMatches(matches, f = {}) {
  const q = (f.opp || '').trim().toLowerCase();
  return matches.filter((m) =>
    (!f.type || f.type === 'all' || m.type === f.type) &&
    (!f.result || f.result === 'all' || m.result === f.result) &&
    (!f.player || m.players.some((p) => p.name === f.player && played(p))) &&
    (!q || m.opp.name.toLowerCase().includes(q)));
}

/** Imported earlier seasons (history.json in the repo). Never throws. */
export function parseSeasons(file) {
  const list = Array.isArray(file?.seasons) ? file.seasons : [];
  return list.filter((s) => s && s.game && Array.isArray(s.players));
}
