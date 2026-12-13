// Decodes EA's hidden per-player event counters (match_event_aggregate_0..3).
// Mappings: community research (github.com/Interactive-63/eafc-pro-clubs-api-research),
// derived from ~51,000 FC 27 player-match rows. They are observations, not EA documentation.
//
// Every stat carries a source tier:
//   ea          — EA's own named field
//   decoded     — event code from the research, consistent with our own data
//   unverified  — decoded, but did NOT match an in-game screen we checked (shown, flagged)

export const FULL_MATCH_SECONDS = 5400;

/** "215:21,30:8" (possibly split across several buckets) → { 215: 21, 30: 8 } */
export function parseCodes(str) {
  const out = {};
  for (const part of String(str || '').split(',')) {
    const [k, v] = part.split(':');
    if (!k || v == null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) out[k] = (out[k] || 0) + n;
  }
  return out;
}

// key → how to compute it from codes `e` (event counts) and `p` (EA named fields for the player-match)
const DEFS = {
  // passing
  passesCompleted:   { src: 'ea', f: (e, p) => p.pm },
  passesAttempted:   { src: 'ea', f: (e, p) => p.pa },
  fwdCompleted:      { src: 'decoded', f: (e) => e[30] || 0 },
  fwdFailed:         { src: 'decoded', f: (e) => e[31] || 0 },
  backCompleted:     { src: 'decoded', f: (e) => e[32] || 0 },
  backFailed:        { src: 'decoded', f: (e) => e[33] || 0 },
  sideCompleted:     { src: 'decoded', f: (e) => e[34] || 0 },
  sideFailed:        { src: 'decoded', f: (e) => e[35] || 0 },
  shortCompleted:    { src: 'decoded', f: (e) => e[24] || 0 },
  mediumCompleted:   { src: 'decoded', f: (e) => e[26] || 0 },
  longCompleted:     { src: 'decoded', f: (e) => e[28] || 0 },
  longFailed:        { src: 'decoded', f: (e) => e[29] || 0 },
  crossesCompleted:  { src: 'decoded', f: (e) => e[36] || 0 },
  crossesFailed:     { src: 'decoded', f: (e) => e[37] || 0 },
  throughBalls:      { src: 'decoded', f: (e) => e[152] || 0 },
  switches:          { src: 'decoded', f: (e) => e[144] || 0 },
  firstTime:         { src: 'decoded', f: (e) => e[143] || 0 },
  secondAssists:     { src: 'decoded', f: (e) => e[115] || 0 },
  // attacking
  goals:             { src: 'ea', f: (e, p) => p.g },
  assists:           { src: 'ea', f: (e, p) => p.a },
  shots:             { src: 'ea', f: (e, p) => p.sh },
  shotsInBox:        { src: 'decoded', f: (e) => (e[13] || 0) + (e[14] || 0) },
  throughBallAssists:{ src: 'decoded', f: (e) => e[118] || 0 },
  mom:               { src: 'ea', f: (e, p) => p.mom },
  // dribbling + possession
  dribblesCompleted: { src: 'verified', f: (e) => e[174] || 0 },
  carries:           { src: 'decoded', f: (e) => e[97] || 0 },
  beatNoSkill:       { src: 'decoded', f: (e) => Math.max(0, (e[112] || 0) - (e[38] || 0)) },
  beatSkill:         { src: 'decoded', f: (e) => e[38] || 0 },
  foulsWon:          { src: 'decoded', f: (e) => e[4] || 0 },
  // defending
  tacklesWon:        { src: 'ea', f: (e, p) => p.tm },
  tacklesAttempted:  { src: 'ea', f: (e, p) => p.ta },
  standingWon:       { src: 'decoded', f: (e) => e[229] || 0 },
  slidingWon:        { src: 'decoded', f: (e) => e[230] || 0 },
  interceptions:     { src: 'decoded', f: (e) => e[6] || 0 },
  dispossessed:      { src: 'decoded', f: (e) => e[158] || 0 },
  aerialsWon:        { src: 'decoded', f: (e) => (e[265] || 0) + (e[266] || 0) },
  foulsConceded:     { src: 'decoded', f: (e) => (e[2] || 0) + (e[3] || 0) },
  // positioning feedback
  inPosition:        { src: 'decoded', f: (e) => e[111] || 0 },
  outOfPosition:     { src: 'decoded', f: (e) => e[219] || 0 },
};

/**
 * Per-player totals of every advanced stat, over the given matches.
 * Only player-matches with game time and event data count. `events` is events.json.
 */
export function advancedTable(matches, events) {
  const by = new Map();
  for (const m of matches) {
    const ev = events?.[m.id] || {};
    for (const p of m.players) {
      if (!(p.sec > 0)) continue;
      const raw = ev[p.name];
      if (!raw) continue;
      const e = parseCodes(raw);
      let r = by.get(p.name);
      if (!r) {
        r = { name: p.name, apps: 0, sec: 0 };
        for (const k of Object.keys(DEFS)) r[k] = 0;
        by.set(p.name, r);
      }
      r.apps++;
      r.sec += p.sec;
      for (const [k, d] of Object.entries(DEFS)) r[k] += d.f(e, p) || 0;
    }
  }
  return [...by.values()].map(derive);
}

const ratio = (a, b) => (b > 0 ? a / b : null);

function derive(r) {
  const n90 = r.sec / FULL_MATCH_SECONDS;
  const p90 = (v) => (n90 > 0 ? v / n90 : null);
  const knownDir = r.fwdCompleted + r.backCompleted + r.sideCompleted;
  return {
    ...r,
    mins: Math.round(r.sec / 60),
    lowSample: r.apps < 5,
    // passing
    passPct: ratio(r.passesCompleted, r.passesAttempted),
    passesPer90: p90(r.passesCompleted),
    fwdShare: ratio(r.fwdCompleted, knownDir),
    backShare: ratio(r.backCompleted, knownDir),
    sideShare: ratio(r.sideCompleted, knownDir),
    fwdPct: ratio(r.fwdCompleted, r.fwdCompleted + r.fwdFailed),
    fwdPer90: p90(r.fwdCompleted),
    longPct: ratio(r.longCompleted, r.longCompleted + r.longFailed),
    throughPer90: p90(r.throughBalls),
    // direction by attempts (completed + failed): 30/31 forward, 32/33 backward, 34/35 sideways
    sbShare: ratio(r.backCompleted + r.backFailed + r.sideCompleted + r.sideFailed, r.fwdCompleted + r.fwdFailed + r.backCompleted + r.backFailed + r.sideCompleted + r.sideFailed),
    sbPct: ratio(r.backCompleted + r.sideCompleted, r.backCompleted + r.backFailed + r.sideCompleted + r.sideFailed),
    backPct: ratio(r.backCompleted, r.backCompleted + r.backFailed),
    sidePct: ratio(r.sideCompleted, r.sideCompleted + r.sideFailed),
    fwdAttShare: ratio(r.fwdCompleted + r.fwdFailed, r.fwdCompleted + r.fwdFailed + r.backCompleted + r.backFailed + r.sideCompleted + r.sideFailed),
    firstTimePer90: p90(r.firstTime),
    secondAstPer90: p90(r.secondAssists),
    // attacking
    conversion: ratio(r.goals, r.shots),
    inBoxShare: ratio(r.shotsInBox, r.shots),
    gaPer90: p90(r.goals + r.assists),
    goalsPer90: p90(r.goals),
    shotsPer90: p90(r.shots),
    // dribbling + possession
    dribblesPer90: p90(r.dribblesCompleted),
    beatTotal: r.beatNoSkill + r.beatSkill,
    beatPer90: p90(r.beatNoSkill + r.beatSkill),
    beatSkillPer90: p90(r.beatSkill),
    carriesPer90: p90(r.carries),
    foulsWonPer90: p90(r.foulsWon),
    // defending
    tacklePct: ratio(r.tacklesWon, r.tacklesAttempted),
    interceptionsPer90: p90(r.interceptions),
    defActionsPer90: p90(r.tacklesWon + r.interceptions),
    inPositionPct: ratio(r.inPosition, r.inPosition + r.outOfPosition),
  };
}

/** Source tier for a stat key (derived stats inherit the weakest input). */
export const SOURCE = {
  ...Object.fromEntries(Object.entries(DEFS).map(([k, d]) => [k, d.src])),
  passPct: 'ea', passesPer90: 'ea', conversion: 'ea', gaPer90: 'ea', goalsPer90: 'ea', shotsPer90: 'ea', tacklePct: 'ea',
  fwdShare: 'decoded', backShare: 'decoded', sideShare: 'decoded', fwdPct: 'decoded', fwdPer90: 'decoded', longPct: 'decoded',
  throughPer90: 'decoded', inBoxShare: 'decoded', dribblesPer90: 'verified', beatTotal: 'decoded',
  interceptionsPer90: 'decoded', defActionsPer90: 'decoded', inPositionPct: 'decoded',
  sbShare: 'decoded', sbPct: 'decoded', backPct: 'decoded', sidePct: 'decoded', fwdAttShare: 'decoded', firstTimePer90: 'decoded',
  secondAstPer90: 'decoded', beatPer90: 'decoded', beatSkillPer90: 'decoded', carriesPer90: 'decoded', foulsWonPer90: 'decoded',
};

export const SOURCE_INFO = {
  ea: { label: 'EA', text: 'EA’s own named stat, straight from the API.' },
  verified: { label: 'Checked', text: 'From EA’s hidden event codes, and checked against the in-game Player Performance screen: it matched every screen we compared.' },
  decoded: { label: 'Decoded', text: 'From EA’s hidden event codes, using community research mappings. Consistent with our own matches, but not labelled by EA.' },
  unverified: { label: 'Unverified', text: 'Decoded from hidden event codes, but it didn’t match the in-game Player Performance screen we checked. Treat as approximate until confirmed.' },
};

/** Plain-English explanations for tap-to-explain. */
export const EXPLAIN = {
  passPct: ['Pass accuracy', 'Completed passes ÷ attempted passes.'],
  passesPer90: ['Passes per 90', 'Completed passes scaled to a full 90-minute match, using actual minutes played.'],
  fwdShare: ['Forward share', 'Of completed passes with a known direction, the share played forward. Backward and sideways make up the rest.'],
  fwdPct: ['Forward pass accuracy', 'Completed forward passes ÷ attempted forward passes. Forward passes are harder, so this is usually lower than overall accuracy.'],
  fwdPer90: ['Forward passes per 90', 'Completed forward passes per full match. “Forward” means direction only — it is not the same as a line-breaking or progressive pass, which EA doesn’t record.'],
  longPct: ['Long pass accuracy', 'Completed long passes ÷ attempted long passes.'],
  throughBalls: ['Through balls', 'Successful through balls.'],
  throughPer90: ['Through balls per 90', 'Successful through balls per full match.'],
  switches: ['Switches of play', 'Passes that switch the play to the other side.'],
  firstTime: ['First-time passes', 'Passes played first time, without controlling the ball.'],
  secondAssists: ['Second assists', 'The pass before the assist.'],
  crossesCompleted: ['Crosses', 'Completed crosses, including set pieces.'],
  conversion: ['Conversion', 'Goals ÷ shots. How clinical a player is.'],
  inBoxShare: ['Shots from the box', 'Share of shots taken from inside the penalty area.'],
  gaPer90: ['G+A per 90', 'Goals plus assists per full match.'],
  shotsPer90: ['Shots per 90', 'Shots per full match.'],
  throughBallAssists: ['Through-ball assists', 'Assists that came from a through ball.'],
  dribblesCompleted: ['Dribbles completed', 'Completed dribbles. Matched the in-game screen exactly (KRRN96 vs Warframe: 11).'],
  dribblesPer90: ['Dribbles per 90', 'Completed dribbles per full match.'],
  beatTotal: ['Players beaten', 'Opponents beaten on the ball, with or without a skill move.'],
  beatSkill: ['Beaten with skill moves', 'Opponents beaten using a skill move.'],
  carriesPer90: ['Carries per 90', 'EA’s carry counter (event code 97) per full match. A separate counter from dribbles and players beaten: they are not linked events.'],
  beatPer90: ['Players beaten per 90', 'Opponents beaten on the ball, with or without a skill move, per full match.'],
  beatSkillPer90: ['Beaten with skill per 90', 'Opponents beaten using a skill move, per full match. EA doesn’t record skill moves attempted.'],
  sbShare: ['Sideways/backward share', 'Of passes with a known direction (completed + failed), the share played sideways or backward.'],
  sbPct: ['Sideways/backward accuracy', 'Completed sideways and backward passes ÷ attempted (codes 32–35). A reset or recycling option; accuracy here doesn’t show overall ball security.'],
  fwdAttShare: ['Forward share (attempts)', 'Of passes with a known direction (completed + failed), the share played forward.'],
  firstTimePer90: ['First-time passes per 90', 'Passes played first time, per full match.'],
  secondAstPer90: ['Second assists per 90', 'The pass before an assist, per full match. Not an official assist or expected-assist figure.'],
  foulsWonPer90: ['Fouls won per 90', 'Fouls drawn per full match.'],
  foulsWon: ['Fouls won', 'Times this player was fouled.'],
  tacklePct: ['Tackle success', 'Tackles won ÷ tackles attempted.'],
  standingWon: ['Standing tackles won', 'Tackles won while staying on your feet.'],
  slidingWon: ['Sliding tackles won', 'Tackles won with a slide.'],
  interceptions: ['Interceptions', 'Passes intercepted.'],
  interceptionsPer90: ['Interceptions per 90', 'Interceptions per full match.'],
  dispossessed: ['Dispossessions', 'Times this player took the ball off an opponent.'],
  defActionsPer90: ['Ball-winning per 90', 'Tackles won plus interceptions, per full match.'],
  aerialsWon: ['Aerial duels won', 'Headers won, attacking and defending.'],
  foulsConceded: ['Fouls conceded', 'Fouls committed.'],
  inPositionPct: ['Positioning', 'Share of EA’s positioning feedback that was positive (“in position”) vs “out of position”.'],
};

/**
 * Disconnected players: EA blanks their goals, assists, shots, passes and tackles but keeps the event codes.
 * Rebuild them from the codes. Goals (214), assists (11) and shots (217+218) matched EA on every normal row;
 * passes (215, 215+216) match or are 1–2 low, so they're flagged as estimates. Tackles stay blank: the codes give
 * tackles won but not attempts, and adding one without the other would skew tackle success.
 * Mutates the player rows in place and marks each filled row with p.est = [keys]. Returns how many rows were filled.
 */
export function fillDisconnects(matches, events) {
  let n = 0;
  for (const m of matches) {
    const byName = events?.[m.id];
    if (!byName) continue;
    for (const p of m.players) {
      if (!(p.sec > 0) || p.pa || p.pm || p.sh || p.ta || p.est) continue;
      const raw = byName[p.name];
      if (!raw) continue;
      const e = parseCodes(raw);
      const filled = { g: e[214] || 0, a: e[11] || 0, sh: (e[217] || 0) + (e[218] || 0), pm: e[215] || 0, pa: (e[215] || 0) + (e[216] || 0) };
      if (!Object.values(filled).some(Boolean)) continue;
      Object.assign(p, filled);
      p.est = ['pm', 'pa'];
      p.rebuilt = true;
      n++;
    }
  }
  return n;
}
