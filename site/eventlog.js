// Live events, tournaments and cups: EA doesn't include these games in its match feed, so editors log the
// result by hand. Stored as event-matches.json in the repo (main branch), next to experiments.json.
// Kept separate from league stats everywhere on the site.

const HELP = 'Event, tournament and cup results logged from the stats site. EA does not include these games in its data. Edit on the site (History tab) rather than here.';
const MAX = { comp: 80, round: 40, opp: 60, note: 240 };

/** Parses the file. Never throws: returns { list, error }. */
export function parseFile(json) {
  if (json == null) return { list: [], error: null };
  if (typeof json !== 'object' || !Array.isArray(json.matches)) return { list: [], error: 'The event results file isn’t in the expected format.' };
  const list = [];
  for (const raw of json.matches) {
    try { list.push(clean(raw)); } catch { /* skip a broken entry rather than hide them all */ }
  }
  return { list: sortList(list), error: null };
}

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 99 ? n : null; };

/** Validates one entry. Throws an Error with a plain-English message. */
export function clean(e) {
  if (!e || typeof e !== 'object') throw new Error('Missing details.');
  const date = str(e.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Pick the date the game was played.');
  const comp = str(e.comp, MAX.comp);
  if (!comp) throw new Error('Add the event or tournament name.');
  const opp = str(e.opp, MAX.opp);
  if (!opp) throw new Error('Add the opponent’s name.');
  const gf = int(e.gf), ga = int(e.ga);
  if (gf == null || ga == null) throw new Error('Enter both scores (whole numbers).');
  const pens = gf === ga && (e.pens === 'won' || e.pens === 'lost') ? e.pens : null;
  const players = [...new Set((Array.isArray(e.players) ? e.players : []).map((p) => str(p, 40)).filter(Boolean))].slice(0, 11);
  return { id: str(e.id, 40) || newId(), date, comp, round: str(e.round, MAX.round), opp, gf, ga, pens, players, note: str(e.note, MAX.note) };
}

export const result = (e) => (e.gf > e.ga || e.pens === 'won' ? 'W' : e.gf < e.ga || e.pens === 'lost' ? 'L' : 'D');
export const newId = () => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const sortList = (list) => [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
export const upsert = (list, entry) => sortList(list.some((x) => x.id === entry.id) ? list.map((x) => (x.id === entry.id ? entry : x)) : [...list, entry]);
export const remove = (list, id) => list.filter((x) => x.id !== id);
export const serialize = (list) => JSON.stringify({ _help: HELP, matches: sortList(list) }, null, 2) + '\n';

/** Grouped by event, newest event first, with a record for each. */
export function byComp(list) {
  const by = new Map();
  for (const e of sortList(list)) {
    if (!by.has(e.comp)) by.set(e.comp, { comp: e.comp, games: [], w: 0, d: 0, l: 0, gf: 0, ga: 0 });
    const g = by.get(e.comp);
    g.games.push(e); g[result(e).toLowerCase()]++; g.gf += e.gf; g.ga += e.ga;
  }
  return [...by.values()];
}

/** Entries whose date falls in [fromDate, toDate] (YYYY-MM-DD, inclusive). */
export const between = (list, fromDate, toDate) => list.filter((e) => e.date >= fromDate && e.date <= toDate);
