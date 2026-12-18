// Player review export: a self-contained, printable HTML page (short or full)
// built from the same calculations the site shows. Save as PDF from the browser.
import * as S from './stats.js';
import * as SC from './scouting.js';
import * as I from './intel.js';
import * as P from './patterns.js';
import * as A from './analytics.js';

const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const f = (v, k) => (v == null || !Number.isFinite(v) ? '–' : k === 'pct' ? `${(v * 100).toFixed(1)}%` : k === 'f1' ? v.toFixed(1) : k === 'i' ? String(Math.round(v)) : v.toFixed(2));
const D = (c) => (c === false ? '<sup class="d" title="Decoded from EA event codes, not checked in-game">D</sup>' : '');
const bar = (v) => `<span class="bar"><i style="width:${v ?? 0}%"></i><b></b></span>`;
const ROLE = { forward: 'forward', midfielder: 'midfielder', defender: 'defender', goalkeeper: 'goalkeeper' };
const GROUP = { forward: 'forwards', midfielder: 'midfielders', defender: 'defenders', goalkeeper: 'keepers' };
const TITLE = { forward: 'Forward', midfielder: 'Midfield', defender: 'Defence', goalkeeper: 'Goalkeeper' };

const CSS = `:root{--ink:#16181d;--muted:#5d6370;--line:#e3e5ea;--soft:#f4f5f7;--acc:#b8891a;--acc2:#8b1e3f;--good:#1d7a4c;--bad:#b23a3a}
*{box-sizing:border-box}body{margin:0;background:#eceef1;color:var(--ink);font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.page{max-width:780px;margin:0 auto;background:#fff;padding:28px 26px 36px}
.tools{position:sticky;top:0;z-index:5;display:flex;gap:8px;justify-content:flex-end;padding:8px 10px;background:#eceef1}
.tools button{font:inherit;font-weight:600;border:0;border-radius:9px;padding:9px 14px;background:var(--acc2);color:#fff;cursor:pointer}
.tools button.alt{background:#fff;color:var(--ink);border:1px solid var(--line)}
header{border-bottom:3px solid var(--acc2);padding-bottom:14px;margin-bottom:6px}
.club{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--acc2);font-weight:700}
h1{font-size:28px;margin:4px 0 2px}h2{font-size:15px;text-transform:uppercase;letter-spacing:.06em;margin:26px 0 8px;padding-bottom:5px;border-bottom:1px solid var(--line)}
.meta,.k{color:var(--muted);font-size:13px}.k{font-size:12.5px}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:16px 0 4px}.tile{background:var(--soft);border-radius:10px;padding:10px}
.tile b{display:block;font-size:21px;font-variant-numeric:tabular-nums}.tile span{font-size:12px;color:var(--muted)}
.summary{background:#fbf7ec;border-left:4px solid var(--acc);padding:10px 14px;border-radius:6px;margin-top:14px}.summary p{margin:4px 0}
.warnbox{background:#fdecec;border-left:4px solid var(--bad);padding:8px 12px;border-radius:6px;margin-top:12px;font-size:13.5px}
ul{list-style:none;padding:0;margin:0}li{padding:6px 0;border-bottom:1px solid var(--line)}li:last-child{border-bottom:0}
.dims li{display:grid;grid-template-columns:8.5rem 1fr 2.2rem;align-items:center;gap:10px;border:0;padding:4px 0}
.bar{position:relative;display:inline-block;height:9px;border-radius:9px;background:var(--soft);width:100%;overflow:hidden;vertical-align:middle}
.bar i{position:absolute;inset:0 auto 0 0;background:var(--acc);border-radius:9px}.bar b{position:absolute;left:50%;top:0;bottom:0;width:2px;background:var(--ink);opacity:.35}
.n{text-align:right;font-variant-numeric:tabular-nums}.v{float:right;font-variant-numeric:tabular-nums;font-weight:600}
.fitrow{display:grid;grid-template-columns:5.5rem 1fr 2rem;gap:10px;align-items:center}.two{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.tag{font-size:11px;padding:1px 7px;border-radius:9px;border:1px solid;margin-left:4px;white-space:nowrap}.tag.strong{color:var(--good)}.tag.moderate{color:var(--acc)}.tag.low{color:var(--bad)}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:13.5px}th,td{padding:6px;border-bottom:1px solid var(--line);text-align:right}
th:first-child,td:first-child{text-align:left}th{font-size:12px;color:var(--muted);font-weight:600}
.d{color:var(--acc);font-size:10px;margin-left:1px}.warn{color:var(--bad);font-weight:700}
.callout{margin:8px 0;font-size:14px}.callout b{color:var(--good)}.callout.dn b{color:var(--bad)}
.trend{padding:8px 0;border-bottom:1px solid var(--line)}.trend .row{display:flex;justify-content:space-between;align-items:center}
svg{width:100%;height:auto;display:block;margin:4px 0}.base{stroke:var(--muted);stroke-dasharray:3 3;opacity:.6}.dot{fill:var(--muted);opacity:.4}.r5{fill:none;stroke:#9aa0ab;stroke-width:1.5}.r10{fill:none;stroke:var(--acc2);stroke-width:2}
.legend{font-size:12px;color:var(--muted)}.legend i{display:inline-block;width:14px;border-top:2px solid var(--acc2);vertical-align:middle;margin:0 4px 0 8px}.legend i.r5{border-color:#9aa0ab}.legend i.b{border-top:1px dashed var(--muted)}
.test{background:var(--soft);border-radius:10px;padding:12px 14px}.keys li{padding:7px 0}.keys b{color:var(--acc2)}
footer{margin-top:28px;font-size:12px;color:var(--muted);border-top:1px solid var(--line);padding-top:10px}
@media (max-width:620px){.page{padding:18px 14px}.tiles{grid-template-columns:repeat(2,1fr)}.two{grid-template-columns:1fr}.dims li{grid-template-columns:6.8rem 1fr 2rem}table{font-size:12.5px}th,td{padding:5px 3px}}
@media print{body{background:#fff}.page{padding:0;max-width:none}.tools{display:none}h2{break-after:avoid}section{break-inside:avoid}}`;

function spark(m) {
  const xs = m.values; if (xs.length < 5) return '';
  const W = 300, H = 70, p = 5, lo = Math.min(...xs), hi = Math.max(...xs), sp = hi - lo || 1;
  const X = (k) => p + (k / (xs.length - 1)) * (W - 2 * p), Y = (v) => H - p - ((v - lo) / sp) * (H - 2 * p);
  const line = (a) => a.map((v, k) => (v == null ? null : `${X(k).toFixed(1)},${Y(v).toFixed(1)}`)).filter(Boolean).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m.label)} by game"><line x1="${p}" x2="${W - p}" y1="${Y(m.baseline).toFixed(1)}" y2="${Y(m.baseline).toFixed(1)}" class="base"/>${xs.map((v, k) => `<circle cx="${X(k).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="1.5" class="dot"/>`).join('')}<polyline points="${line(m.roll5)}" class="r5"/><polyline points="${line(m.roll10)}" class="r10"/></svg>`;
}

/**
 * @param {object} o { matches, events, name, mode: 'short'|'full', club, rangeLabel, generated (Date), fmtDate(ts) }
 * @returns {string} complete HTML document
 */
export function build(o) {
  const { matches, events, name, mode = 'short', club = 'Madras FC', rangeLabel = 'All tracked games', fmtDate, embedded = false } = o;
  const full = mode === 'full';
  const rep = SC.build(matches, events);
  const s = rep.players.get(name);
  const pt = S.playerTable(matches).find((x) => x.name === name);
  if (!s || !pt) return `<!DOCTYPE html><html><body><p>No games for ${esc(name)} in this range.</p></body></html>`;
  const i = I.profile(matches, events, rep, name);
  const role = s.primary;
  const roleMs = role ? matches.filter((m) => m.players.some((p) => p.name === name && p.sec > 0 && p.pos === role)) : [];
  const mine = matches.filter((m) => m.players.some((p) => p.name === name && p.sec > 0));
  const first = Math.min(...mine.map((m) => m.ts)), last = Math.max(...mine.map((m) => m.ts));
  const group = GROUP[role] || 'squad';
  const low = s.evidence.level === 'low';

  const dims = Object.entries(SC.DIMENSIONS).map(([k, x]) => `<li><span>${x.label}</span>${bar(s.dims[k])}<b class="n">${s.dims[k] ?? '–'}</b></li>`).join('');
  const sw = (xs, empty) => (xs.length ? xs.map((x) => `<li>${esc(x.label)}${D(x.confirmed)} <span class="v">${f(x.value, x.fmt)} <span class="k">vs ${f(x.avg, x.fmt)}</span></span></li>`).join('') : `<li class="k">${empty}</li>`);
  const bands = role ? P.playerBands(matches, events, name, role) : null;
  const B = bands?.bands;
  const trends = role ? P.trends(matches, events, name, role) : { metrics: [] };
  const tm = Object.fromEntries(trends.metrics.map((m) => [m.key, m]));
  const arch = (A.playerArchetypes(matches, name) || [])[0];
  const rows = i.rows || {};
  const posRoles = ['midfielder', 'forward', 'defender'].filter((r) => rows[r]);
  const fitTxt = s.fit.length >= 2 ? `${s.fit[0].label.toLowerCase()} ${s.fit[0].projected} vs ${s.fit[1].label.toLowerCase()} ${s.fit[1].projected}${s.fit[0].projected - s.fit[1].projected < 5 ? ': too close to call' : ''}` : s.fit[0] ? `${s.fit[0].label.toLowerCase()} ${s.fit[0].projected}` : 'not enough games';
  const strongerTxt = B && B.stronger.n >= 3
    ? `${f(B.weaker.winPct, 'pct')} wins and ${f(B.weaker.gaPer90, 'f2')} G+A/90 vs weaker teams (${B.weaker.n}); ${f(B.stronger.winPct, 'pct')} wins and ${f(B.stronger.gaPer90, 'f2')} G+A/90 vs stronger (${B.stronger.n}).${bands.holdsUp.length ? ` Holds up: ${bands.holdsUp.slice(0, 2).map((x) => x.label.toLowerCase()).join(', ')}.` : ''}`
    : 'Too few games against stronger teams to judge.';
  const rising = trends.metrics.filter((m) => m.sustained?.direction === 'up').map((m) => m.label.toLowerCase());
  const falling = trends.metrics.filter((m) => m.sustained?.direction === 'down').map((m) => m.label.toLowerCase());
  const formTxt = trends.games < 20 ? `${trends.games} games in this position, too few for a sustained-trend call.`
    : `${rising.length ? `Sustained rise in ${rising.join(' and ')}` : 'No sustained rise'}${falling.length ? `; sustained drop in ${falling.join(' and ')}` : ''}. Rating last 10 ${ROLE[role]} games ${f(tm.rating?.windows[10], 'f2')} vs ${f(tm.rating?.baseline, 'f2')} baseline.`;
  const posTxt = posRoles.length > 1 ? ` ${posRoles.map((r) => `${TITLE[r]}: ${f(rows[r].gaPer90, 'f2')} G+A/90, ${f(rows[r].conversion, 'pct')} conversion`).join('; ')}.` : '';
  const focus = i.development?.track || '';

  const head = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)} — player review${full ? '' : ' (short)'} · ${esc(club)}</title><style>${CSS}</style></head><body>
${embedded ? '' : `<div class="tools"><button type="button" class="alt" onclick="history.length>1?history.back():window.close()">Close</button><button type="button" onclick="window.print()">Save as PDF / print</button></div>`}<div class="page">
<header><div class="club">${esc(club)} · Player review${full ? '' : ' · short'}</div><h1>${esc(name)}</h1>
<div class="meta">Generated ${fmtDate(Date.now() / 1000)} · ${esc(rangeLabel)} (${fmtDate(first)} – ${fmtDate(last)})${role ? ` · Main position: ${ROLE[role]} (${s.roleApps} of ${s.apps} games)` : ''} · Evidence: <b>${esc(s.evidence.label)}</b></div></header>
<div class="tiles">
<div class="tile"><b>${pt.apps}</b><span>games · ${pt.w}W ${pt.d}D ${pt.l}L</span></div>
<div class="tile"><b>${pt.g} + ${pt.a}</b><span>goals + assists · ${f(pt.gaPerGame, 'f2')}/game</span></div>
<div class="tile"><b>${f(pt.rating, 'f2')}</b><span>avg rating · ${Number.isFinite(pt.mom) ? pt.mom : 0} MOTM</span></div>
<div class="tile"><b>${f(pt.winPct, 'pct')}</b><span>win rate when playing</span></div></div>
${low ? `<div class="warnbox">Only ${s.roleApps} games in one position in this range: scores are pulled toward average and no verdicts are given. Widen the date range for a fuller review.</div>` : ''}`;

  const foot = `<footer><b>About this data.</b> From EA’s Pro Clubs match data, ${matches.length} matches in this range. Stats are per 90 minutes of game time and compared with ${esc(club)} ${group} only, not the wider game.
<sup class="d">D</sup> = decoded from EA’s hidden event codes (not checked against the in-game screen); everything else is EA’s own numbers.
EA doesn’t record positions within a line, pass recipients, possession losses, pressure or when goals happened, so none of those are measured. Associations, not causes.</footer></div></body></html>`;

  if (!full) {
    return `${head}
<section class="two"><div><h2>Player DNA <span class="k">· 50 = ${group} avg</span></h2><ul class="dims">${dims}</ul></div>
<div><h2>Strengths</h2><ul>${sw(s.strengths, low ? 'Needs more games.' : 'Nothing well above average.')}</ul><h2>Areas to review</h2><ul>${sw(s.weaknesses, low ? 'Needs more games.' : 'Nothing well below average.')}</ul></div></section>
<section><h2>Key takeaways</h2><ul class="keys">
${role ? `<li><b>Opponents:</b> ${strongerTxt}</li>` : ''}
${role ? `<li><b>Form:</b> ${formTxt}</li>` : ''}
<li><b>Position:</b> fit ${fitTxt}.${posTxt}</li>
${s.styles.length ? `<li><b>Style:</b> ${s.styles.map((x) => `${x.label.toLowerCase()} (${x.strength.toLowerCase()})`).join(', ')}.</li>` : ''}
${focus ? `<li><b>Focus:</b> ${esc(focus)}</li>` : ''}</ul></section>${foot}`;
  }

  // ---------- Full ----------
  const styles = s.styles.length ? s.styles.map((x) => `<li><b>${esc(x.label)}</b> <span class="tag ${x.strength.toLowerCase()}">${x.strength}</span><div class="k">${x.evidence.map((e) => `${esc(e.label)}${D(e.confirmed)} ${f(e.value, e.fmt)} vs ${f(e.avg, e.fmt)} avg`).join(' · ')}</div></li>`).join('') : '<li class="k">No style stands out clearly yet.</li>';
  const posRows = [
    ['Games', 'apps', 'i'], ['Minutes', 'mins', 'i'], ['Goals', 'goals', 'i'], ['Assists', 'assists', 'i'], ['G+A per 90', 'gaPer90', 'f2'], ['Shot conversion', 'conversion', 'pct'],
    ['Pass accuracy', 'passPct', 'pct'], ['Through balls per 90', 'throughPer90', 'f1', 1], ['Dribbles per 90', 'dribblesPer90', 'f1'], ['Players beaten per 90', 'beatPer90', 'f2', 1],
  ].map(([l, k, fm, dec]) => `<tr><td>${l}${dec ? D(false) : ''}</td>${posRoles.map((r) => `<td>${f(rows[r][k], fm)}</td>`).join('')}</tr>`).join('');
  const fit = s.fit.map((x) => `<li><div class="fitrow"><b>${x.label}</b>${bar(x.projected)}<b class="n">${x.projected ?? '–'}</b></div><div class="k">${x.observed ? `Played there ${x.observed.apps}× · rating ${f(x.observed.rating, 'f2')} vs ${f(x.observed.roleRating, 'f2')} for all ${x.label === 'Forward' ? 'forwards' : 'midfielders'}` : 'Never played there: projection only'}${x.supports.length ? ` · backed by ${x.supports.join(', ').toLowerCase()}` : ''}${x.limits.length ? ` · held back by ${x.limits.join(', ').toLowerCase()}` : ''}</div></li>`).join('');

  let bandSec = '';
  if (B) {
    const bl = ['stronger', 'comparable', 'weaker'];
    const br = (l, key, k, dec) => `<tr><td>${l}${dec ? D(false) : ''}</td>${bl.map((b) => `<td>${B[b].n ? f(key === 'n' ? B[b].n : B[b][key], k) : '–'}</td>`).join('')}</tr>`;
    const holds = bands.holdsUp.map((x) => `${x.label.toLowerCase()} (${f(x.stronger, x.fmt)} vs ${f(x.overall, x.fmt)} overall)`).join(', ');
    const drops = bands.dropsOff.map((x) => `${x.label.toLowerCase()} (${f(x.stronger, x.fmt)} vs ${f(x.overall, x.fmt)}, ${Math.round(x.rel * 100)}%)`).join('; ');
    bandSec = `<section><h2>By opponent strength <span class="k">· ${ROLE[role]} games</span></h2>
<table><thead><tr><th></th><th>Stronger</th><th>Comparable</th><th>Weaker</th></tr></thead><tbody>${br('Games', 'n', 'i')}${br('Win rate', 'winPct', 'pct')}${br('Match rating', 'rating', 'f2')}${br('G+A per 90', 'gaPer90', 'f2')}${br('Shot conversion', 'conversion', 'pct')}${br('Pass accuracy', 'passPct', 'pct')}${br('Carries per 90', 'carriesPer90', 'f1', 1)}${br('Tackles + interceptions per 90', 'defPer90', 'f2', 1)}</tbody></table>
${B.stronger.n >= P.MIN_GAMES ? `<p class="callout"><b>Holds up:</b> ${holds || 'nothing'}.</p><p class="callout dn"><b>Drops off:</b> ${drops || 'nothing'}.</p>` : `<p class="k">Only ${B.stronger.n} games against stronger teams: no holds-up / drops-off verdict.</p>`}
<p class="k">Stronger / weaker = opponent rated ${P.BAND_GAP}+ points above / below our rating going into the match.</p></section>`;
  }

  let wwSec = '';
  if (role) {
    const ww = P.withWithout(matches, events, name, role);
    const ok = ww.filter((x) => x.reliable), thin = ww.filter((x) => !x.reliable);
    const notes = ok.filter((x) => x.notes.length).map((x) => `${esc(x.mate)}: ${esc(x.notes.join('; '))}`).join(' · ');
    wwSec = `<section><h2>With and without teammates <span class="k">· ${esc(name)}’s ${ROLE[role]} numbers</span></h2>
${ok.length ? `<table><thead><tr><th>Teammate</th><th>Games<br>with / without</th><th>Points / game</th><th>G+A per 90</th><th>Pass acc.</th></tr></thead><tbody>${ok.map((x) => `<tr><td>${esc(x.mate)}${x.notes.length ? ' <span class="warn">*</span>' : ''}</td><td>${x.with.n} / ${x.without.n}</td><td>${f(x.with.ppg, 'f2')}<br><span class="k">${f(x.without.ppg, 'f2')}</span></td><td>${f(x.with.gaPer90, 'f2')}<br><span class="k">${f(x.without.gaPer90, 'f2')}</span></td><td>${f(x.with.passPct, 'pct')}<br><span class="k">${f(x.without.passPct, 'pct')}</span></td></tr>`).join('')}</tbody></table>` : '<p class="k">No teammate with enough games both with and without.</p>'}
<p class="k">Top number = with that teammate, grey = without.${notes ? ` * Not like-for-like: ${notes}.` : ''}${thin.length ? ` Too few games to compare: ${thin.map((x) => esc(x.mate)).join(', ')}.` : ''} Associations only.</p></section>`;
  }

  const trendSec = trends.metrics.some((m) => m.n >= 5) ? `<section><h2>Form trends <span class="k">· ${ROLE[role]} games, oldest → newest</span></h2>
<div class="legend"><i></i>10-game average<i class="r5"></i>5-game average<i class="b"></i>overall baseline · dots = single games</div>
${trends.metrics.filter((m) => m.n >= 5).map((m) => `<div class="trend"><div class="row"><b>${esc(m.label)}${D(m.decoded ? false : undefined)}</b>${m.sustained ? `<span class="tag ${m.sustained.direction === 'up' ? 'strong' : 'low'}">${m.sustained.direction === 'up' ? '▲ sustained rise' : '▼ sustained drop'}</span>` : '<span class="k">no sustained change</span>'}</div>${spark(m)}<div class="k">Baseline ${f(m.baseline, m.fmt)} (± ${f(m.spread, m.fmt)}) · last 5: ${f(m.windows[5], m.fmt)} · last 10: ${f(m.windows[10], m.fmt)} · last 20: ${f(m.windows[20], m.fmt)}</div></div>`).join('')}
<p class="k">“Sustained” needs 20+ games and the last 10 differing from everything before by about two standard errors.</p></section>` : '';

  // Recent change kept to the main position, so it can't contradict the trends above.
  const dev = role ? SC.development(roleMs, events, name, role) : { ready: false };
  const devSec = dev.ready ? `<section><h2>Recent change <span class="k">· last ${dev.nAfter} vs the ${dev.nBefore} before, ${ROLE[role]} games</span></h2>
${dev.items.length ? `<ul>${dev.items.map((x) => `<li>${x.up ? '▲' : '▼'} ${esc(x.label)}${D(x.confirmed)} <span class="v">${f(x.before, x.fmt)} → ${f(x.after, x.fmt)}</span></li>`).join('')}</ul>` : '<p class="k">No big changes.</p>'}<p class="k">Only bigger changes are listed; 10 games is still a small window.</p></section>` : '';

  const sumBest = (i.strengths || []).slice(0, 2).map((x) => esc(x.text)).join(' ');
  const sumReview = (i.review || []).slice(0, 2).map((x) => esc(x.text)).join(' ');
  return `${head}
<div class="summary"><b>Summary</b>${i.headline ? `<p>${esc(i.headline)}</p>` : ''}${sumBest ? `<p><b>Best evidence:</b> ${sumBest}</p>` : ''}${sumReview ? `<p><b>To review:</b> ${sumReview}</p>` : ''}</div>
<section><h2>Player DNA <span class="k">· ${role ? ROLE[role] : 'squad'} · 50 = ${group} average</span></h2><ul class="dims">${dims}</ul>
<p class="k">Each score compares per-90 stats with the squad’s other ${group}; players with few games are pulled toward 50.</p></section>
<section class="two"><div><h2>Strengths</h2><ul>${sw(s.strengths, 'Nothing well above average.')}</ul></div><div><h2>Areas to review</h2><ul>${sw(s.weaknesses, 'Nothing well below average.')}</ul></div></section>
<section><h2>Playing style</h2><ul>${styles}</ul>${arch ? `<p class="k">EA archetype used most: ${esc(arch.name)} (${arch.apps} games).</p>` : ''}</section>
<section><h2>By position</h2>${posRoles.length ? `<table><thead><tr><th></th>${posRoles.map((r) => `<th>${TITLE[r]}</th>`).join('')}</tr></thead><tbody>${posRows}</tbody></table>` : ''}
<ul style="margin-top:8px">${fit}</ul><p class="k">Fit scores are a heuristic from the whole profile (50 = squad average), not a prediction.</p></section>
${bandSec}${wwSec}${trendSec}${devSec}
${i.hypothesis ? `<section><h2>Something to test</h2><div class="test"><p style="margin:0 0 6px">${esc(i.hypothesis)}</p>${focus ? `<p class="k" style="margin:0">Suggested focus: ${esc(focus)}</p>` : ''}</div></section>` : ''}
${foot}`;
}
