import * as S from './stats.js';
import { CLUBS, CLUB_ORDER, THEMES, tagFor, clubId } from './clubs.js';
import * as E from './events.js';
import * as A from './analytics.js';
import * as X from './experiments.js';
import * as H from './history.js';
import * as SC from './scouting.js';
import * as EV from './eventlog.js';
import * as I from './intel.js';
import * as P from './patterns.js';
import * as RV from './review.js';

const cfg = window.MFC_CONFIG || {};
const TZ = cfg.timeZone || 'America/Chicago';
const qs = new URLSearchParams(location.search);
const BASE = (qs.get('data') || cfg.dataBase || '').replace(/\/?$/, '/');
const PLAYERS_URL = qs.get('players') || cfg.playersUrl || './players.json';
const EXP_URL = qs.get('experiments') || cfg.experimentsUrl || './experiments.json';
const HIST_URL = qs.get('history') || cfg.historyUrl || './history.json';
const REPO = cfg.repo || 'akshKN/madras-fc-stats';
const EXP_PATH = cfg.experimentsPath || 'experiments.json';
const EVLOG_PATH = cfg.eventLogPath || 'event-matches.json';
const EVLOG_URL = qs.get('eventlog') || cfg.eventLogUrl || './event-matches.json';
const DEMO = !!cfg.demoEditor; // offline preview: edits stay in memory
let NOW = Date.now();
// Normal loads share a 5-minute cache key (GitHub's file server caches each URL for about 5 minutes anyway).
// The Refresh button passes fresh=true and uses a one-off key, which skips that cache.
let bust = Math.floor(NOW / 300000);
const REDUCED = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const fx = (x, d = 1) => (x == null ? '–' : x.toFixed(d));
const dateFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
const dtFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const weekLabel = (k) => `Week of ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(k + 'T00:00:00Z'))}`;
function ago(ms) {
  const m = Math.round((NOW - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return `${Math.round(h / 24)} days ago`;
}

// localStorage can be unavailable (private mode, some in-app browsers) — never let that break the page.
const store = {
  get(k) { try { return localStorage.getItem('mfc.' + k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem('mfc.' + k) : localStorage.setItem('mfc.' + k, v); } catch { /* ignore */ } },
};

async function getJSON(url, fallback) {
  try {
    const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}v=${bust}`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${r.status}`);
    return await r.json();
  } catch (e) {
    if (fallback !== undefined) return fallback;
    throw e;
  }
}

const state = {
  week: null,
  mode: 'tracked', // squad table: tracked | career | defence
  period: 'all',
  sort: { key: 'rating', dir: -1 },
  cmp: { a: null, b: null, range: 10 },
  anView: 'team', // analytics: team | scout | exp
  scout: null, // scouting: selected player
  af: { range: 'all', from: '', to: '', humans: 'all' }, // Analytics filters
  intel: null, intelView: 'player',
  lineup: null, // lineup builder: { name: 'forward' | 'midfielder' }
  pairSort: 'n',
  pairAll: false,
  oppGap: 0,
  role: null, // analytics roles section
  hist: { season: 'fc27', split: 'before', type: 'all', result: 'all', player: '', opp: '', limit: 30 },
  me: store.get('me'),
  themeId: store.get('theme'),
  lastTab: null,
};
let D; // loaded data
let PICKS = {}; // gamertag → club id, from players.json

/* ---------------- clubs, badges, themes ---------------- */
const SHIELD = 'M20 2 L36 8 V22 C36 33 29 40 20 44 C11 40 4 33 4 22 V8 Z';
const SHIELD_HALF = 'M20 2 L36 8 V22 C36 33 29 40 20 44 Z';
const clubOf = (name) => PICKS[name] || null;

function badge(name, size = 40) {
  const c = CLUBS[clubOf(name) || 'madras'];
  const h = Math.round((size * 46) / 40);
  return `<svg class="badge" width="${size}" height="${h}" viewBox="0 0 40 46" role="img" aria-label="${esc(clubOf(name) ? c.label : 'No club picked')}"><path d="${SHIELD}" fill="${c.c1}" stroke="rgba(255,255,255,.35)" stroke-width="1"/><path d="${SHIELD_HALF}" fill="${c.c2}"/><text x="20" y="27" text-anchor="middle" font-family="Barlow Condensed, sans-serif" font-weight="800" font-size="12" fill="#fff" stroke="#000" stroke-width="2.4" paint-order="stroke">${esc(tagFor(name))}</text></svg>`;
}

// A tappable player name that opens their profile.
const plink = (name) => `<button type="button" class="pname js-player" data-player="${esc(name)}">${esc(name)}</button>`;

function activeThemeId() {
  if (state.themeId && THEMES[state.themeId]) return state.themeId;
  const mine = state.me && clubOf(state.me);
  return mine && THEMES[mine] ? mine : 'madras';
}
function applyTheme() {
  const th = THEMES[activeThemeId()];
  const r = document.documentElement.style;
  const map = { bg: '--bg', surface: '--surface', surface2: '--surface-2', border: '--border', text: '--text', muted: '--muted', accent: '--accent', onAccent: '--on-accent', accentText: '--accent-text', stripeA: '--stripe-a', stripeB: '--stripe-b', glow: '--glow' };
  for (const [k, v] of Object.entries(map)) r.setProperty(v, th[k]);
  r.setProperty('--grid', th.border);
  r.setProperty('--line', th.accentText);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', th.bg);
}

/* ---------------- tooltip ---------------- */
const tip = $('tip');
function showTip(html, x, y) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  const left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x + 12));
  const top = y - r.height - 12 < 8 ? y + 16 : y - r.height - 12;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}
const hideTip = () => { tip.hidden = true; };
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.chart')) hideTip(); });
window.addEventListener('scroll', hideTip, { passive: true });

/* ---------------- charts (hand-rolled SVG) ---------------- */
const tickStep = (range) => (range <= 6 ? 1 : range <= 12 ? 2 : range <= 30 ? 5 : 10);
function niceMax(v) {
  if (v <= 0) return 1;
  const st = tickStep(v);
  return Math.ceil(v / st) * st;
}
function ticks(min, max, step = tickStep(max - min)) {
  const out = [];
  for (let t = min; t <= max + 1e-9; t += step) out.push(+t.toFixed(6));
  return out;
}

/** Grouped bars (scored vs conceded per match). */
function barChart(matches) {
  const W = 380, H = 190, L = 22, R = 4, T = 10, B = 24;
  const iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(...matches.map((m) => Math.max(m.gf, m.ga)), 1));
  const y = (v) => T + ih - (v / max) * ih;
  const gw = iw / matches.length;
  const bw = Math.max(3, Math.min(14, (gw - 6) / 2));
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Goals scored and conceded in each of the last ${matches.length} matches">`;
  for (const t of ticks(0, max)) s += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`;
  const bar = (x, v, color) => {
    if (v <= 0) return `<rect x="${x}" y="${y(0) - 2}" width="${bw}" height="2" fill="${color}" opacity=".6"/>`;
    const top = y(v), h = y(0) - top, r = Math.min(4, bw / 2, h);
    // rounded top only, square at the baseline
    return `<path fill="${color}" d="M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y(0)} Z"/>`;
  };
  matches.forEach((m, i) => {
    const cx = L + gw * i + gw / 2;
    s += bar(cx - bw - 1, m.gf, 'var(--scored)') + bar(cx + 1, m.ga, 'var(--conceded)');
    s += `<text x="${cx}" y="${H - 8}" text-anchor="middle" style="fill:${m.result === 'W' ? 'var(--good)' : m.result === 'L' ? '#f07a7a' : 'var(--warn)'};font-weight:700">${m.result}</text>`;
    const t = `<b>${esc(m.result)} ${m.gf}–${m.ga}</b> vs ${esc(m.opp.name)}<div class="row">${esc(dtFmt.format(m.ts * 1000))}</div><div class="row"><span class="swatch" style="background:var(--scored)"></span>Scored ${m.gf}</div><div class="row"><span class="swatch" style="background:var(--conceded)"></span>Conceded ${m.ga}</div>${m.dnf ? '<div class="row">Forfeit</div>' : ''}`;
    s += `<rect class="hit" x="${L + gw * i}" y="${T}" width="${gw}" height="${ih + B}" data-tip="${esc(t)}"/>`;
  });
  s += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#55555c"/></svg>`;
  return s;
}

/** Line chart with crosshair. series: [{name,color,values}] over labels. */
function lineChart({ labels, series, fmt = (v) => fx(v), min = 0, max, step }) {
  const W = 380, H = 140, L = 34, R = 14, T = 8, B = 28;
  const iw = W - L - R, ih = H - T - B;
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  const hi = max ?? niceMax(Math.max(...all, min + 1));
  const x = (i) => L + (labels.length === 1 ? iw / 2 : (i / (labels.length - 1)) * iw);
  const y = (v) => T + ih - ((v - min) / (hi - min)) * ih;
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  for (const t of ticks(min, hi, step ?? tickStep(hi - min))) s += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`;
  const every = Math.ceil(labels.length / 5);
  labels.forEach((lb, i) => { if (i % every === 0 || i === labels.length - 1) s += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(lb)}</text>`; });
  for (const se of series) {
    const pts = se.values.map((v, i) => (v == null ? null : [x(i), y(v)]));
    const d = pts.reduce((acc, p, i) => (p ? acc + `${acc && pts[i - 1] ? 'L' : 'M'}${p[0]},${p[1]} ` : acc), '');
    s += `<path d="${d}" fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    pts.forEach((p) => { if (p) s += `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${se.color}" stroke="var(--surface)" stroke-width="2"/>`; });
  }
  s += `<line class="xhair" y1="${T}" y2="${T + ih}" x1="-10" x2="-10" visibility="hidden"/>`;
  const tips = labels.map((lb, i) => `<b>${esc(lb)}</b>` + series.map((se) => `<div class="row"><span class="swatch" style="background:${se.color}"></span>${esc(se.name)}: ${se.values[i] == null ? '–' : fmt(se.values[i])}</div>`).join(''));
  s += `<rect class="hit" x="${L}" y="${T}" width="${iw}" height="${ih}" data-line='${esc(JSON.stringify({ n: labels.length, L, iw, tips }))}'/></svg>`;
  return s;
}

function wireCharts(root) {
  root.querySelectorAll('.hit[data-tip]').forEach((el) => {
    const on = (e) => { root.querySelectorAll('.hit.on').forEach((h) => h.classList.remove('on')); el.classList.add('on'); showTip(el.dataset.tip, e.clientX, e.clientY); };
    el.addEventListener('pointermove', on);
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { el.classList.remove('on'); hideTip(); } });
  });
  root.querySelectorAll('.hit[data-line]').forEach((el) => {
    const cfgL = JSON.parse(el.dataset.line);
    const svg = el.ownerSVGElement;
    const xh = svg.querySelector('.xhair');
    const on = (e) => {
      const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const loc = pt.matrixTransform(svg.getScreenCTM().inverse());
      const i = cfgL.n === 1 ? 0 : Math.max(0, Math.min(cfgL.n - 1, Math.round(((loc.x - cfgL.L) / cfgL.iw) * (cfgL.n - 1))));
      const xx = cfgL.n === 1 ? cfgL.L + cfgL.iw / 2 : cfgL.L + (i / (cfgL.n - 1)) * cfgL.iw;
      xh.setAttribute('x1', xx); xh.setAttribute('x2', xx); xh.setAttribute('visibility', 'visible');
      showTip(cfgL.tips[i], e.clientX, e.clientY);
    };
    el.addEventListener('pointermove', on);
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { xh.setAttribute('visibility', 'hidden'); hideTip(); } });
  });
}


/* ---------------- rating sparkline ---------------- */
function sparkline(series, H0 = 70) {
  if (series.length < 2) return '<p class="empty" style="padding:8px 0">Not enough games yet for a trend.</p>';
  const W = 320, H = H0, L = 4, R = 4, T = 6, B = 6, iw = W - L - R, ih = H - T - B;
  const lo = 5, hi = 10;
  const x = (i) => L + (i / (series.length - 1)) * iw;
  const y = (v) => T + ih - ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * ih;
  const pts = series.map((d, i) => [x(i), y(d.rating)]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const avg = series.reduce((s, d) => s + d.rating, 0) / series.length;
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rating over last ${series.length} games, average ${avg.toFixed(1)}">`;
  s += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(avg)}" y2="${y(avg)}" style="stroke-dasharray:3 3"/>`;
  s += `<path d="${d}" fill="none" stroke="var(--line)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  pts.forEach((p, i) => { const c = series[i].rating >= 7.5 ? 'var(--good)' : series[i].rating < 6 ? '#f07a7a' : 'var(--line)'; s += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.2" fill="${c}" stroke="var(--surface)" stroke-width="1.5"/>`; });
  s += '</svg>';
  return s;
}


/* ---------------- small building blocks ---------------- */
const RESULT_WORD = { W: 'Win', D: 'Draw', L: 'Loss' };
const pill = (r, extra = '') => `<span class="pill ${r}" ${extra}>${r}</span>`;
const section = (title, sub = '') => `<div class="sec-head"><h2>${title}</h2>${sub ? `<span class="sub">${sub}</span>` : ''}</div>`;
const countNum = (value, dec = 0, suffix = '') =>
  value == null ? '–' : `<span class="num" data-count="${value}" data-dec="${dec}" data-suffix="${esc(suffix)}">${Number(value).toFixed(dec)}${esc(suffix)}</span>`;

function deltaHTML(cur, prev, { fmt = (v) => v, better = 1, unit = '' } = {}) {
  if (cur == null || prev == null) return '';
  const d = cur - prev;
  if (Math.abs(d) < 1e-9) return '<div class="delta">same as last week</div>';
  const good = d * better > 0;
  return `<div class="delta"><span class="${better === 0 ? '' : good ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}${unit}</span> vs last week</div>`;
}

function footerHTML() {
  const st = D.status;
  const first = D.matches.length ? D.matches[D.matches.length - 1].ts * 1000 : null;
  return `<footer class="foot">
    ${st?.lastSuccess ? `<div>Updated ${esc(ago(st.lastSuccess))}${st.lastNewMatch ? ` · last new match found ${esc(ago(st.lastNewMatch))}` : ''}</div>` : ''}
    <div>Checked ${esc(ago(D.fetchedAt || NOW))} · <button type="button" class="linkish" data-refresh>Refresh now</button>${isEditor() ? ` · <button type="button" class="linkish" data-fetch>Fetch new games from EA</button>` : ''}</div>
    ${first ? `<div>Tracking league matches since ${esc(dateFmt.format(first))}.</div>` : ''}
    <div>Data from EA’s unofficial Pro Clubs endpoints. Not affiliated with or endorsed by EA. · <a class="link-muted" href="/api/docs">Data &amp; API</a></div></footer>`;
}

/* ---------------- top bar + banner ---------------- */
function renderTopbar() {
  const c = D.club || {};
  const o = c.overall || {};
  const sub = [S.divisionLabel(c.currentDivision) || '', o.skillRating ? `Skill ${o.skillRating}` : ''].filter(Boolean).join(' · ');
  $('topbar').innerHTML = `<div class="brand"><div class="crest" aria-hidden="true">MFC</div>
    <div><div class="brand-name">${esc(cfg.clubName || c.name || 'Madras FC')}</div>${sub ? `<div class="brand-sub">${esc(sub)}</div>` : ''}</div></div>
    <div class="actions">
    <button type="button" class="icon-btn press" id="refresh" data-refresh aria-label="Refresh stats">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.9-3M4 5v3.5h3.5"/><path d="M4 13a8 8 0 0 0 14.9 3M20 19v-3.5h-3.5"/></svg>
    </button>
    <button type="button" class="icon-btn press" id="open-theme" aria-label="Change club colours">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.8-.5-1.1-.3-.3-.5-.7-.5-1.1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4.1-4-7.6-9-7.6z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7.5" r="1.2"/><circle cx="15" cy="7.8" r="1.2"/></svg>
    </button></div>`;
}

function renderBanner() {
  const st = D.status;
  const out = [];
  if (st?.lastSuccess) {
    const hrs = (NOW - st.lastSuccess) / 3.6e6;
    if (hrs > (cfg.pollEveryHours || 2) * 4) {
      // lastRun = when the updater last ran at all; lastSuccess = when it last got data from EA.
      const ranHrs = st.lastRun ? (NOW - st.lastRun) / 3.6e6 : hrs;
      const why = ranHrs > (cfg.pollEveryHours || 2) * 2
        ? `the updater hasn’t run for ${Math.round(ranHrs)} hours (GitHub sometimes skips its scheduled runs)`
        : 'the updater is running but EA isn’t returning data';
      const fix = isEditor() ? ' Tap “Fetch new games from EA” on the Matches tab to update now.' : ' An editor can update it from the Matches tab.';
      out.push(`<div class="warn"><span>Stats haven't refreshed in ${Math.round(hrs)} hours: ${why}.${fix} Matches still come in once it runs, as long as fewer than 10 are played in between.</span></div>`);
    }
  } else if (st && st.ok === false) {
    out.push(`<div class="warn"><span>The updater hasn't managed to reach EA yet.</span></div>`);
  }
  for (const g of (st?.gaps || []).filter((g) => NOW - g.detectedAt < 14 * 864e5)) {
    out.push(`<div class="info"><span>Some ${esc(g.type)} matches between ${esc(dateFmt.format(g.from * 1000))} and ${esc(dateFmt.format(g.to * 1000))} may be missing — EA only keeps the last 10.</span></div>`);
  }
  $('banner').className = out.length ? 'banner' : '';
  $('banner').innerHTML = out.join('');
}

/* ---------------- HOME ---------------- */
const AWARD_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>';

function viewHome() {
  const out = [];
  const m = D.matches[0];
  if (m) {
    const played = m.players.filter((p) => p.sec > 0).sort((a, b) => b.rt - a.rt);
    const scorers = m.players.filter((p) => p.g > 0).map((p) => `${plink(p.name)}${p.g > 1 ? ` ×${p.g}` : ''}`);
    out.push(`<article class="card hero rise">
      <div class="stripe" aria-hidden="true"></div>
      <div class="hero-body">
        <div class="hero-meta"><span class="eyebrow">Last match · ${esc(dtFmt.format(m.ts * 1000))}</span>${pill(m.result, `aria-label="${RESULT_WORD[m.result]}"`)}</div>
        <div class="scoreline">
          <span class="team">Madras FC</span>
          <span class="score num">${m.gf}–${m.ga}</span>
          <span class="team right">${esc(m.opp.name)}</span>
        </div>
        ${m.dnf ? `<div class="hero-note">${m.dnf === 'them' ? 'Opponent quit — awarded the win' : 'We quit — counted as a loss'}</div>` : ''}
        <div class="hero-foot">
          <span class="muted">Scored: <b>${scorers.length ? scorers.join(', ') : 'nobody'}</b></span>
          ${played[0] ? `<span class="muted">Top rated: ${plink(played[0].name)} <b class="accent">${played[0].rt.toFixed(1)}</b></span>` : ''}
        </div>
      </div></article>`);
    const last10 = D.matches.slice(0, 10).reverse();
    out.push(`<div class="rise" style="animation-delay:60ms"><div class="eyebrow" style="margin-bottom:8px">Form · last ${last10.length}, newest right</div>
      <div class="form">${last10.map((x) => pill(x.result, `title="${esc(`${x.result} ${x.gf}–${x.ga} vs ${x.opp.name}`)}"`)).join('')}</div></div>`);
  }

  const running = [...D.exps.list].filter((x) => !x.end).sort((a, b) => b.start.localeCompare(a.start))[0];
  if (running) {
    const r = X.evaluate(running, D.matches, TZ).during;
    out.push(`<button type="button" class="card pad xhome press rise" data-an="exp"><span class="eyebrow">Experiment running</span>
      <span class="row-between"><b>${esc(running.name)}</b><span class="chev" aria-hidden="true">›</span></span>
      <span class="k num">${r.n ? `${r.n} game${r.n === 1 ? '' : 's'} · ${r.w}W ${r.d}D ${r.l}L · ${pct(r.winPct)} wins` : `Since ${dayFmt(running.start)} · no games yet`}</span></button>`);
  }

  // This week
  const weeks = [...D.byWeek.keys()].sort().reverse();
  if (weeks.length) {
    if (!state.week || !D.byWeek.has(state.week)) state.week = weeks[0];
    const cur = S.summarize(D.byWeek.get(state.week));
    const prevKey = S.addDays(state.week, -7);
    const prev = D.byWeek.has(prevKey) ? S.summarize(D.byWeek.get(prevKey)) : null;
    const thisWk = S.weekKey(NOW / 1000, TZ);
    const opts = weeks.map((k) => `<option value="${k}" ${k === state.week ? 'selected' : ''}>${k === thisWk ? 'This week' : weekLabel(k)}</option>`).join('');
    out.push(`<section class="card pad rise" style="animation-delay:120ms" aria-labelledby="wk-h">
      <div class="card-head"><h2 id="wk-h">${state.week === thisWk ? 'This week' : esc(weekLabel(state.week))}</h2>
        <div class="tools"><button type="button" id="share-week" class="chip-btn press">Share</button>
        <label class="sr-wrap"><span class="sr-only">Week</span><select id="week-pick">${opts}</select></label></div></div>
      <div class="tiles">
        <div class="tile"><div class="label">Played</div><div class="big">${countNum(cur.n)}</div>${deltaHTML(cur.n, prev?.n, { better: 0 })}</div>
        <div class="tile"><div class="label">Record</div><div class="big num">${cur.w}-${cur.d}-${cur.l}</div><div class="delta">${prev ? `last week ${prev.w}-${prev.d}-${prev.l}` : 'won-drawn-lost'}</div></div>
        <div class="tile"><div class="label">Win rate</div><div class="big">${countNum(cur.winPct == null ? null : Math.round(cur.winPct * 100), 0, '%')}</div>${deltaHTML(cur.winPct, prev?.winPct, { fmt: (v) => Math.round(v * 100), unit: ' pts' })}</div>
        <div class="tile"><div class="label">Team rating</div><div class="big accent">${countNum(cur.rating, 2)}</div>${deltaHTML(cur.rating, prev?.rating, { fmt: (v) => v.toFixed(2) })}</div>
        <div class="tile wide"><div class="label">Goals for / against</div><div class="big">${countNum(cur.gf)}<span class="muted small-big"> / ${countNum(cur.ga)}</span></div><div class="delta">${fx(cur.gfPer)} scored and ${fx(cur.gaPer)} conceded per game</div></div>
      </div></section>`);

    // Awards
    const awards = S.weeklyAwards(D.byWeek.get(state.week), D.byWeek.get(prevKey) || []);
    if (awards.length) {
      out.push(`<section class="rise" style="animation-delay:180ms">${section('Awards', esc(weekLabel(state.week)))}
        <div class="rail">${awards.map((a) => `<div class="card award"><div class="accent">${AWARD_ICON}</div><div class="award-title">${esc(a.title)}</div>
          <div class="award-who">${a.names.map(plink).join(', ')}${a.names.length > 1 ? ' <span class="muted small">(shared)</span>' : ''}</div>
          <div class="muted small">${esc(a.value)}</div></div>`).join('')}</div></section>`);
    }
  }

  // Season
  const se = D.club?.season;
  if (se?.wins != null) {
    const total = se.wins + se.ties + se.losses || 1;
    out.push(`<section class="card pad rise" style="animation-delay:240ms"><div class="card-head"><h2>Season</h2><span class="muted small">${se.games} games${S.divisionLabel(D.club.currentDivision) ? ` · ${S.divisionLabel(D.club.currentDivision)}` : ''}</span></div>
      <div class="seasonbar" role="img" aria-label="${se.wins} won, ${se.ties} drawn, ${se.losses} lost">
        <i class="grow" style="width:${(se.wins / total) * 100}%;background:var(--good)"></i><i class="grow" style="width:${(se.ties / total) * 100}%;background:var(--warn);animation-delay:80ms"></i><i class="grow" style="width:${(se.losses / total) * 100}%;background:var(--bad);animation-delay:160ms"></i></div>
      <div class="legend-row"><span><b>${se.wins}</b> won</span><span><b>${se.ties}</b> drawn</span><span><b>${se.losses}</b> lost</span>${D.club.overall?.wins != null ? `<span class="muted">all-time ${D.club.overall.wins}-${D.club.overall.ties}-${D.club.overall.losses}</span>` : ''}</div></section>`);
  }

  // Career gains
  if (D.careerDelta?.length) {
    out.push(`<section class="card pad rise"><div class="card-head"><h2>Career gains</h2><span class="muted small">since ${esc(dateFmt.format(new Date(D.careerSince + 'T12:00:00Z')))} · EA totals</span></div>
      <ul class="list">${[...D.careerDelta].sort((a, b) => b.goals + b.assists - (a.goals + a.assists)).map((d) => `<li><span>${plink(d.name)} <span class="k">+${d.games} games</span></span><span class="v num">+${d.goals}G +${d.assists}A${d.mom ? ` · +${d.mom} MOTM` : ''}</span></li>`).join('')}</ul></section>`);
  }

  // Trends
  const weekly = S.weeklySeries(D.matches, TZ);
  if (weekly.length >= 2) {
    const labels = weekly.map((w) => dateFmt.format(new Date(w.week + 'T12:00:00Z')));
    out.push(`<section class="card pad rise chart-card"><div class="card-head"><h2>Week over week</h2><span class="muted small">${weekly.length} weeks</span></div>
      <div class="sm-title">Win rate</div>${lineChart({ labels, series: [{ name: 'Win rate', color: 'var(--line)', values: weekly.map((w) => w.winPct) }], fmt: (v) => `${Math.round(v * 100)}%`, min: 0, max: 1, step: 0.25 })}
      <div class="sm-title">Goals per game</div><div class="legend"><span><span class="swatch" style="background:var(--scored)"></span>For</span><span><span class="swatch" style="background:var(--conceded)"></span>Against</span></div>
      ${lineChart({ labels, series: [{ name: 'For', color: 'var(--scored)', values: weekly.map((w) => w.gfPer) }, { name: 'Against', color: 'var(--conceded)', values: weekly.map((w) => w.gaPer) }], fmt: (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)) })}
      <div class="sm-title">Average team rating</div>${lineChart({ labels, series: [{ name: 'Team rating', color: 'var(--line)', values: weekly.map((w) => w.rating) }], fmt: (v) => v.toFixed(0), min: 5, max: 10, step: 1 })}
    </section>`);
  } else if (weekly.length === 1) {
    out.push(`<section class="card pad rise"><div class="card-head"><h2>Week over week</h2></div><p class="empty">Trend charts appear once you’ve played in two different weeks.</p></section>`);
  }

  if (!D.matches.length) out.push('<section class="card pad"><p class="empty">No matches tracked yet — they’ll appear after your next league game.</p></section>');
  return out.join('') + footerHTML();
}

/* ---------------- MATCHES ---------------- */
function viewMatches() {
  const recent = D.matches.slice(0, 15).reverse();
  const r = S.records(D.matches);
  const mline = (m) => `${m.gf}–${m.ga} vs ${esc(m.opp.name)}`;
  const rec = [];
  if (r.bigWin) rec.push(['Biggest win', mline(r.bigWin), dateFmt.format(r.bigWin.ts * 1000)]);
  if (r.bigLoss) rec.push(['Heaviest loss', mline(r.bigLoss), dateFmt.format(r.bigLoss.ts * 1000)]);
  if (r.bestRating) rec.push(['Best match rating', `${plink(r.bestRating.name)} · ${r.bestRating.rt.toFixed(1)}`, `vs ${esc(r.bestRating.m.opp.name)}`]);
  if (r.mostScored) rec.push(['Most goals in a match', `${plink(r.mostScored.name)} · ${r.mostScored.g}`, `vs ${esc(r.mostScored.m.opp.name)}`]);
  rec.push(['Longest win streak', `${r.winStreak.best}`, `current: ${r.winStreak.current}`]);
  rec.push(['Longest unbeaten run', `${r.unbeaten.best}`, `current: ${r.unbeaten.current}`]);
  const h2h = S.headToHead(D.matches).slice(0, 8);

  return `<div class="page-title rise"><h1>Matches</h1><p class="muted">${D.matches.length} league matches tracked</p>
      ${isEditor() ? '<button type="button" class="chip-btn press fetchbtn" data-fetch>Fetch new games from EA</button>' : ''}</div>
    <section class="card pad rise chart-card" style="animation-delay:60ms"><div class="card-head"><h2>Recent matches</h2><span class="muted small">goals per game</span></div>
      <div class="legend"><span><span class="swatch" style="background:var(--scored)"></span>Scored</span><span><span class="swatch" style="background:var(--conceded)"></span>Conceded</span><span class="muted">Tap a match</span></div>
      ${recent.length ? barChart(recent) : '<p class="empty">No matches yet.</p>'}</section>
    <section class="card pad rise" style="animation-delay:120ms"><div class="card-head"><h2>Match log</h2><button type="button" id="share-week" class="chip-btn press">Share week</button></div>
      ${D.matches.slice(0, 60).map(matchRow).join('') || '<p class="empty">No matches tracked yet.</p>'}</section>
    <section class="card pad rise" style="animation-delay:180ms"><div class="card-head"><h2>Records</h2></div>
      <ul class="list">${rec.map(([k, v, sub]) => `<li><span><span class="k">${k}</span><br>${v}</span><span class="v k">${sub}</span></li>`).join('')}</ul>
      <p class="note">Forfeits don’t count toward scoreline records.</p></section>
    <section class="card pad rise" style="animation-delay:240ms"><div class="card-head"><h2>Opponents</h2></div>
      ${h2h.length ? `<ul class="list">${h2h.map((o) => `<li><span><b>${esc(o.name)}</b><br><span class="k">${o.n} meeting${o.n > 1 ? 's' : ''} · last ${esc(dateFmt.format(o.last * 1000))}</span></span><span class="v num">${o.w}W ${o.d}D ${o.l}L<br><span class="k">${o.gf}–${o.ga}</span></span></li>`).join('')}</ul>` : '<p class="empty">No opponents yet.</p>'}</section>
    ${footerHTML()}`;
}

function matchRow(m) {
  const tr = S.teamRating(m);
  const ps = [...m.players].sort((a, b) => (b.sec > 0) - (a.sec > 0) || b.rt - a.rt);
  return `<details class="match"><summary>${pill(m.result, `aria-label="${RESULT_WORD[m.result]}"`)}
    <span class="score num">${m.gf}–${m.ga}</span>
    <span class="mid"><span class="opp">${esc(m.opp.name)}</span><span class="when">${esc(dtFmt.format(m.ts * 1000))}${m.dnf ? `<span class="tag">${m.dnf === 'them' ? 'they quit' : 'we quit'}</span>` : ''}${m.type !== 'league' ? `<span class="tag">${esc(m.type)}</span>` : ''}</span></span>
    <span class="tr num">${tr ? tr.toFixed(1) : '–'}<span class="when">rating</span></span></summary>
    <div class="detail"><div class="table-wrap"><table><thead><tr><th>Player</th><th>Rating</th><th>G</th><th>A</th><th>Shots</th><th>Passes</th><th>Tackles</th><th>Mins</th></tr></thead><tbody>
    ${ps.map((p) => p.sec > 0
      ? `<tr><td>${plink(p.name)}${p.mom ? ' <span class="star" title="Man of the match">★</span>' : ''}<span class="pos">${esc((p.pos || '').slice(0, 3).toUpperCase())}</span></td><td class="num">${p.rt.toFixed(1)}</td><td class="num">${p.g}</td><td class="num">${p.a}</td><td class="num">${p.sh}</td><td class="num">${p.rebuilt ? '~' : ''}${p.pm}/${p.pa}</td><td class="num">${p.rebuilt ? '–' : `${p.tm}/${p.ta}`}</td><td class="num">${Math.round(p.sec / 60)}</td></tr>`
      : `<tr class="dnp"><td>${plink(p.name)}</td><td colspan="7" style="text-align:left">didn’t get on the pitch</td></tr>`).join('')}
    </tbody></table></div>${ps.some((p) => p.rebuilt) ? '<p class="note">~ Disconnected player: EA left their row blank, so goals, assists and shots were rebuilt from the match’s event codes, and passes estimated (may be 1–2 low). Tackles aren’t recoverable.</p>' : ''}</div></details>`;
}

/* ---------------- SQUAD ---------------- */
// Stats table views. fmt: pct | f1 | f2 | int.  Source tier comes from events.js SOURCE (EA when absent).
const VIEWS = {
  tracked: { label: 'Overview', sort: 'rating', cols: [['apps', 'Apps'], ['g', 'G'], ['a', 'A'], ['gaPerGame', 'G+A/gm', 'f2'], ['rating', 'Rating', 'f2'], ['passPct', 'Pass %', 'pct'], ['tacklePct', 'Tackle %', 'pct'], ['sh', 'Shots'], ['mom', 'MOTM'], ['winPct', 'Win %', 'pct']] },
  passing: { label: 'Passing', sort: 'fwdPer90', adv: true, cols: [['apps', 'Apps'], ['passesPer90', 'Cmp/90', 'f1'], ['passPct', 'Pass %', 'pct'], ['fwdShare', 'Fwd share', 'pct'], ['fwdPct', 'Fwd acc', 'pct'], ['fwdPer90', 'Fwd/90', 'f1'], ['throughBalls', 'Through balls'], ['throughPer90', 'TB/90', 'f1'], ['longPct', 'Long acc', 'pct'], ['switches', 'Switches'], ['secondAssists', '2nd ast']] },
  attack: { label: 'Attack', sort: 'gaPer90', adv: true, cols: [['apps', 'Apps'], ['goals', 'G'], ['assists', 'A'], ['gaPer90', 'G+A/90', 'f2'], ['shots', 'Shots'], ['shotsPer90', 'Shots/90', 'f1'], ['conversion', 'Conversion', 'pct'], ['inBoxShare', 'In box', 'pct'], ['throughBallAssists', 'TB ast']] },
  possession: { label: 'Dribbling', sort: 'dribblesPer90', adv: true, cols: [['apps', 'Apps'], ['dribblesCompleted', 'Dribbles'], ['dribblesPer90', 'Drib/90', 'f1'], ['beatTotal', 'Beaten'], ['beatSkill', 'Skill beat'], ['foulsWon', 'Fouls won']] },
  defence: { label: 'Defence', sort: 'defActionsPer90', adv: true, cols: [['apps', 'Apps'], ['tacklesWon', 'Tackles won'], ['tacklePct', 'Tackle %', 'pct'], ['standingWon', 'Standing'], ['slidingWon', 'Sliding'], ['interceptions', 'Interceptions'], ['interceptionsPer90', 'Int/90', 'f1'], ['dispossessed', 'Dispossess'], ['defActionsPer90', 'Won ball/90', 'f1'], ['concededPer90', 'Conceded/90', 'f2'], ['cs', 'Clean sheets'], ['inPositionPct', 'Positioning', 'pct']] },
  career: { label: 'Career', sort: 'ratingAve', cols: [['gamesPlayed', 'GP'], ['goals', 'G'], ['assists', 'A'], ['ratingAve', 'Rating', 'f1'], ['passSuccessRate', 'Pass %', 'rawpct'], ['tackleSuccessRate', 'Tackle %', 'rawpct'], ['shotSuccessRate', 'Shot %', 'rawpct'], ['manOfTheMatch', 'MOTM'], ['winRate', 'Win %', 'rawpct'], ['proOverall', 'OVR']] },
};
const srcOf = (view, key) => (VIEWS[view].adv ? E.SOURCE[key] || 'ea' : 'ea');
const srcMark = (tier) => (tier === 'verified' ? '' : tier === 'decoded' ? '<sup class="src-mark d" aria-label="decoded">D</sup>' : tier === 'unverified' ? '<sup class="src-mark u" aria-label="unverified">?</sup>' : '');
const srcTag = (tier) => (tier === 'ea' || !tier ? '' : `<span class="src-tag ${tier}">${E.SOURCE_INFO[tier]?.label || 'EA'}</span>`);

function fmtVal(v, fmt) {
  if (v == null || Number.isNaN(v)) return '–';
  if (fmt === 'pct') return pct(v);
  if (fmt === 'rawpct') return `${v}%`;
  if (fmt === 'f1') return fx(v, 1);
  if (fmt === 'f2') return fx(v, 2);
  return v;
}
function nameCell(r) {
  const pos = r.mainPos || r.favoritePosition;
  return `${plink(r.name)}${pos ? `<span class="pos">${esc(pos.slice(0, 3).toUpperCase())}</span>` : ''}`;
}

/** Rows for a table view: EA tracked stats merged with decoded event stats. */
function tableRows(view, matches) {
  if (view === 'career') return D.members;
  const tracked = S.playerTable(matches);
  if (!VIEWS[view].adv) return tracked;
  const adv = new Map(E.advancedTable(matches, D.events).map((r) => [r.name, r]));
  return tracked.map((t) => ({ ...adv.get(t.name), ...t }));
}

function viewSquad() {
  const tracked = S.playerTable(D.matches);
  const byName = new Map(tracked.map((r) => [r.name, r]));
  const roster = (D.members.length ? D.members : tracked.map((t) => ({ name: t.name })))
    .map((m) => ({ m, t: byName.get(m.name) }))
    .sort((a, b) => (b.t?.rating ?? 0) - (a.t?.rating ?? 0) || a.m.name.localeCompare(b.m.name));

  const rows = roster.map(({ m, t }, i) => {
    const club = clubOf(m.name);
    return `<li class="card squad-row rise" style="animation-delay:${i * 40}ms">
      <button type="button" class="row-btn press js-player" data-player="${esc(m.name)}">
        ${badge(m.name, 40)}
        <span class="row-main"><span class="row-name">${esc(m.name)}${m.name === state.me ? ' <span class="you">You</span>' : ''}</span>
          <span class="row-sub">${esc((t?.mainPos || m.favoritePosition || '').slice(0, 3).toUpperCase() || '—')}${m.proOverall ? ` · OVR ${m.proOverall}` : ''}${club ? ` · ${esc(CLUBS[club].label)}` : ''}</span></span>
        <span class="row-stat"><span class="accent num">${t?.rating != null ? t.rating.toFixed(2) : '—'}</span><span class="row-sub">${t ? `${t.apps} apps · ${t.g}G ${t.a}A` : 'not in tracked games'}</span></span>
      </button></li>`;
  }).join('');

  // stats table
  const view = VIEWS[state.mode] ? state.mode : 'tracked';
  const V = VIEWS[view];
  const cols = [['name', 'Player'], ...V.cols];
  const src = tableRows(view, view !== 'career' && state.period === 'week' && state.week ? D.byWeek.get(state.week) || [] : D.matches);
  const { key, dir } = state.sort;
  const validKey = cols.some(([k]) => k === key) ? key : V.sort;
  const small = (r) => (view !== 'career' && r.apps < 5 ? 1 : 0);
  const sorted = [...src].sort((a, b) => {
    if (small(a) !== small(b)) return small(a) - small(b); // under-5-game rows always sink below the rest
    const va = a[validKey], vb = b[validKey];
    if (typeof va === 'string' || typeof vb === 'string') return dir * String(va ?? '').localeCompare(String(vb ?? ''), undefined, { sensitivity: 'base' });
    return dir * ((va ?? -Infinity) - (vb ?? -Infinity));
  });
  const th = cols.map(([k, label]) => `<th scope="col" ${k === validKey ? `aria-sort="${dir < 0 ? 'descending' : 'ascending'}"` : ''}><button type="button" data-sort="${k}">${label}${srcMark(srcOf(view, k))}${k === validKey ? (dir < 0 ? ' ↓' : ' ↑') : ''}</button></th>`).join('');
  const body = sorted.map((r) => `<tr class="${small(r) ? 'faint' : ''}${r.name === state.me ? ' me' : ''}">${cols.map(([k, , f]) => `<td class="num">${k === 'name' ? nameCell(r) : fmtVal(r[k], f)}</td>`).join('')}</tr>`).join('');
  const seg = (attr, val, label, cur) => `<button type="button" class="seg press" data-${attr}="${val}" aria-pressed="${cur === val}">${label}</button>`;
  const hasDecoded = V.cols.some(([k]) => srcOf(view, k) !== 'ea');
  const notes = {
    tracked: 'Tracked league matches only, counting appearances with game time.',
    career: 'Career totals come straight from EA and include matches from before tracking started.',
  };
  const duos = S.partnerships(D.matches, 3).slice(0, 6);
  const adv = E.advancedTable(D.matches, D.events).filter((x) => !x.lowSample);
  const lead = (label, key, f) => {
    const c = adv.filter((x) => x[key] != null).sort((a, b) => b[key] - a[key])[0];
    return c ? `<button type="button" class="lead press js-player" data-player="${esc(c.name)}"><span class="lead-k">${label}</span><b class="lead-n">${esc(c.name)}</b><span class="lead-v num accent">${fmtVal(c[key], f)}</span></button>` : '';
  };
  const leaders = adv.length >= 3 ? `<section class="rise"><div class="card-head"><h2>Squad leaders</h2><span class="muted small">5+ tracked games</span></div><div class="leads">${[
    lead('Pass accuracy', 'passPct', 'pct'), lead('Through balls /90', 'throughPer90', 'f1'), lead('Dribbles /90', 'dribblesPer90', 'f1'),
    lead('Conversion', 'conversion', 'pct'), lead('Interceptions /90', 'interceptionsPer90', 'f1'), lead('G+A /90', 'gaPer90', 'f2'),
  ].join('')}</div></section>` : '';

  return `<div class="page-title rise"><h1>Squad</h1><p class="muted">Tap a player for their profile. Badges show each player’s club.</p></div>
    ${leaders}
    <ul class="squad">${rows}</ul>
    <section class="card pad rise"><div class="card-head"><h2>Stats table</h2><button type="button" class="link-accent small" data-explain-view="${view}">What these mean</button></div>
      <div class="segs scroll">${Object.entries(VIEWS).map(([k, v]) => seg('mode', k, v.label, view)).join('')}</div>
      ${view !== 'career' ? `<div class="segs">${seg('period', 'all', 'All tracked', state.period)}${seg('period', 'week', 'This week', state.period)}</div>` : ''}
      ${sorted.length ? `<div class="tw"><div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div></div>` : '<p class="empty">No data for this view yet.</p>'}
      <p class="note">${notes[view] || 'Tracked league matches. “/90” = per full match, from actual minutes played.'}${view !== 'career' ? ' Faded rows: fewer than 5 games, listed last.' : ''}</p>
      ${hasDecoded ? '<p class="note"><sup class="src-mark d">D</sup> decoded from EA’s hidden event codes (not yet checked against the game) · no mark = EA’s own stat, or checked against the in-game screen</p>' : ''}
    </section>
    <section class="card pad rise"><div class="card-head"><h2>Best duos</h2><span class="muted small">3+ games together</span></div>
      ${duos.length ? `<ul class="list">${duos.map((d) => `<li class="block"><div class="row-between"><span>${plink(d.a)} + ${plink(d.b)}</span><span class="v num">${pct(d.winPct)}</span></div><div class="k num">${d.n} games · ${d.w}W ${d.d}D ${d.l}L · ${d.gf}–${d.ga}</div><div class="bar" aria-hidden="true"><i class="grow" style="width:${Math.round(d.winPct * 100)}%"></i></div></li>`).join('')}</ul>` : '<p class="empty">Needs a few more games together.</p>'}</section>
    <p class="note center">Want a badge? Tell AkshKN your club — or edit <b>players.json</b> in the GitHub repo.</p>
    ${footerHTML()}`;
}


/* ---------------- analytics tab ---------------- */
// Analytics filters apply to Players & team, Scouting and Intelligence (not Experiments, which have their own dates).
let afMemo = { key: null, list: null };
function filteredMatches(all) {
  const f = state.af;
  const key = `${JSON.stringify(f)}|${all.length}|${all[0]?.id}`;
  if (afMemo.key === key) return afMemo.list;
  let list = all;
  if (f.from) list = list.filter((m) => X.localDate(m.ts, TZ) >= f.from);
  if (f.to) list = list.filter((m) => X.localDate(m.ts, TZ) <= f.to);
  if (f.humans !== 'all') list = list.filter((m) => m.players.filter((p) => p.sec > 0).length === Number(f.humans));
  if (f.range !== 'all') list = [...list].sort((a, b) => b.ts - a.ts).slice(0, Number(f.range));
  afMemo = { key, list: list === all ? all : list };
  return afMemo.list;
}
function filterBarHTML(total) {
  const f = state.af;
  const counts = [...new Set(D.matches.map((m) => m.players.filter((p) => p.sec > 0).length))].sort((a, b) => a - b);
  const rs = (v, l) => `<button type="button" class="seg press" data-afr="${v}" aria-pressed="${f.range === v}">${l}</button>`;
  const on = f.range !== 'all' || f.from || f.to || f.humans !== 'all';
  return `<section class="card pad fbar rise">
    <div class="segs">${rs('all', 'All')}${rs('20', 'Last 20')}${rs('10', 'Last 10')}${rs('5', 'Last 5')}</div>
    <div class="frow"><label>From <input type="date" id="af-from" value="${esc(f.from)}"></label><label>To <input type="date" id="af-to" value="${esc(f.to)}"></label>
      <label>Humans <select id="af-hum"><option value="all">Any</option>${counts.map((n) => `<option value="${n}"${String(n) === f.humans ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <p class="k num" style="margin:6px 0 0">${on ? `Showing <b>${D.matches.length}</b> of ${total} matches · <button type="button" class="linkish" data-afreset>Clear filters</button>` : `All ${total} tracked matches`}${D.matches.length && D.matches.length < 10 ? ' · small sample, numbers will swing' : ''}</p></section>`;
}

function viewAnalytics() {
  if (state.anView === 'exp') return viewAnalyticsInner(D.matches.length);
  const all = D.matches;
  D.matches = filteredMatches(all);
  try { return viewAnalyticsInner(all.length); } finally { D.matches = all; }
}

function viewAnalyticsInner(total) {
  const tracked = S.playerTable(D.matches).sort((x, y) => y.apps - x.apps);
  const names = tracked.map((t) => t.name);
  const c = state.cmp;
  if (!names.includes(c.a)) c.a = names.includes(state.me) ? state.me : names[0];
  if (!names.includes(c.b) || c.b === c.a) c.b = names.find((n) => n !== c.a) || c.a;
  const cmp = A.compare(D.matches, D.events, c.a, c.b, c.range);
  const opt = (sel) => names.map((n) => `<option value="${esc(n)}"${n === sel ? ' selected' : ''}>${esc(n)}</option>`).join('');
  const seg = (val, label) => `<button type="button" class="seg press" data-range="${val}" aria-pressed="${String(c.range) === String(val)}">${label}</button>`;
  const rows = cmp.rows.map((r) => `<tr><td class="num cv ${r.edge === 'a' ? 'edge' : ''}">${fmtVal(r.a, r.fmt)}</td><td class="cl">${esc(r.label)}</td><td class="num cv ${r.edge === 'b' ? 'edge' : ''}">${fmtVal(r.b, r.fmt)}</td></tr>`).join('');
  const thin = [[c.a, cmp.appsA], [c.b, cmp.appsB]].filter(([, n]) => n < 5);
  const warn = thin.length ? `<p class="note warnnote">${thin.map(([n, k]) => `${esc(n)}: ${k} game${k === 1 ? '' : 's'}`).join(' · ')} in this window — small samples swing a lot.</p>` : '';
  const hc = A.byHeadcount(D.matches);
  const hcRows = hc.map((r) => `<li class="block"><div class="row-between"><span><b>${r.humans}</b> of us</span><span class="v num">${pct(r.winPct)} wins</span></div><div class="k num">${r.n} game${r.n === 1 ? '' : 's'} · ${r.w}W ${r.d}D ${r.l}L · ${r.gf}–${r.ga} (${r.gdPerGame >= 0 ? '+' : ''}${fx(r.gdPerGame, 1)}/game)</div><div class="bar" aria-hidden="true"><i class="grow" style="width:${Math.round((r.winPct || 0) * 100)}%"></i></div></li>`).join('');
  const os = A.byOpponentStrength(D.matches);
  const osRow = (label, r) => (r.n ? `<li class="block"><div class="row-between"><span>${label}</span><span class="v num">${pct(r.winPct)} wins</span></div><div class="k num">${r.n} game${r.n === 1 ? '' : 's'} · ${r.w}W ${r.d}D ${r.l}L · ${r.gf}–${r.ga} (${r.gdPerGame >= 0 ? '+' : ''}${fx(r.gdPerGame, 1)}/game)</div><div class="bar" aria-hidden="true"><i class="grow" style="width:${Math.round((r.winPct || 0) * 100)}%"></i></div></li>` : '');
  const oppHTML = os.rated ? `<section class="card pad rise"><div class="card-head"><h2>By opponent strength</h2><span class="muted small">${os.rated} rated game${os.rated === 1 ? '' : 's'}</span></div>
      <ul class="list">${osRow('Rated <b>above</b> us', os.stronger)}${osRow('Rated <b>below</b> us', os.weaker)}</ul>
      <p class="note">Uses EA’s skill rating for both clubs, looked up shortly after each match.${os.unknown ? ` ${os.unknown} older game${os.unknown === 1 ? '' : 's'} have no rating.` : ''}${os.rated < 10 ? ' Small sample so far.' : ''}</p></section>` : '';
  const tr = A.trios(D.matches, 4).slice(0, 6);
  const trRows = tr.map((t) => `<li class="block"><div class="row-between"><span>${t.names.map(plink).join(' · ')}</span><span class="v num">${pct(t.winPct)}</span></div><div class="k num">${t.n} games · ${t.w}W ${t.d}D ${t.l}L · ${t.gf}–${t.ga}</div></li>`).join('');
  const anSeg = (v, label) => `<button type="button" class="seg press" data-an="${v}" aria-pressed="${state.anView === v}">${label}</button>`;
  const head = `<div class="page-title rise"><h1>Analytics</h1><p class="muted">Compare players and see what works for the squad.</p></div>
    <div class="segs scroll">${anSeg('team', 'Players & team')}${anSeg('intel', 'Intelligence')}${anSeg('scout', 'Scouting')}${anSeg('exp', 'Experiments')}</div>
    ${state.anView !== 'exp' ? filterBarHTML(total) : ''}`;
  if (state.anView === 'exp') return `${head}${experimentsHTML()}${footerHTML()}`;
  if (!D.matches.length) return `${head}<section class="card pad"><p class="empty">No matches match these filters.</p></section>${footerHTML()}`;
  if (state.anView === 'intel') return `${head}${intelHTML()}${footerHTML()}`;
  if (state.anView === 'scout') return `${head}${scoutingHTML()}${footerHTML()}`;
  return `${head}
    <section class="card pad rise"><div class="card-head"><h2>Compare</h2><span class="muted small">${cmp.games} club games</span></div>
      <div class="cmp-pick"><select id="cmp-a" aria-label="Player one">${opt(c.a)}</select><span class="muted">vs</span><select id="cmp-b" aria-label="Player two">${opt(c.b)}</select></div>
      <div class="segs">${seg(5, 'Last 5')}${seg(10, 'Last 10')}${seg('all', 'All tracked')}</div>
      <table class="cmp"><tbody>${rows}</tbody></table>
      ${warn}<p class="note">Highlighted = better. Per-90 stats use actual minutes. Through balls, dribbles, interceptions and conversion are decoded from EA’s hidden event codes.</p></section>
    ${rolesSectionHTML()}
    ${resultPatternsHTML()}
    ${teamBandsHTML()}
    ${distributionHTML()}
    ${archetypeSquadHTML()}
    <section class="card pad rise"><div class="card-head"><h2>Results by squad size</h2><span class="muted small">how many of us played</span></div>
      ${hcRows ? `<ul class="list">${hcRows}</ul>` : '<p class="empty">No data yet.</p>'}</section>
    ${oppHTML}
    <section class="card pad rise"><div class="card-head"><h2>Best trios</h2><span class="muted small">4+ games together</span></div>
      ${trRows ? `<ul class="list">${trRows}</ul>` : '<p class="empty">Needs a few more games together.</p>'}</section>
    ${footerHTML()}`;
}

/* ---------------- experiments ---------------- */
const isEditor = () => DEMO || !!store.get('gh');
const ghOpts = () => ({ token: store.get('gh'), repo: REPO, path: EXP_PATH, branch: 'main' });
const evOpts = () => ({ token: store.get('gh'), repo: REPO, path: EVLOG_PATH, branch: 'main' });
async function saveEvlog(mutate, message) {
  if (DEMO) { D.evlog = { list: EV.sortList(mutate(D.evlog.list).map(EV.clean)), error: null }; return; }
  D.evlog = { list: await X.saveListFile(evOpts(), EV, mutate, message), error: null };
}
async function saveExps(mutate, message) {
  if (DEMO) { D.exps = { list: mutate(D.exps.list).map(X.clean), error: null }; return; }
  D.exps = { list: await X.saveExperiments(ghOpts(), mutate, message), error: null };
}
const dayFmt = (iso) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));
const today = () => X.localDate(NOW / 1000, TZ);
const signed = (v, d, mult = 1, suffix = '') => (v == null ? '' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v * mult).toFixed(d)}${suffix}`);
const expById = (id) => D.exps.list.find((x) => x.id === id);

function expCard(x) {
  const r = X.evaluate(x, D.matches, TZ);
  const d = r.during, dl = r.delta;
  const cell = (label, val, delta) => `<div class="xcell"><span class="k">${label}</span><b class="num">${val}</b>${delta ? `<span class="xd num">${delta}</span>` : ''}</div>`;
  const grid = d.n ? `<div class="xgrid">
      ${cell('Record', `${d.w}–${d.d}–${d.l}`)}
      ${cell('Win rate', pct(d.winPct), signed(dl.winPct, 0, 100, ' pts'))}
      ${cell('Scored /game', fx(d.gfPer, 1), signed(dl.gfPer, 1))}
      ${cell('Conceded /game', fx(d.gaPer, 1), signed(dl.gaPer, 1))}
      ${cell('Team rating', fx(d.rating, 2), signed(dl.rating, 2))}
      ${cell('Clean sheets', d.cleanSheets)}
    </div>
    <p class="note">${r.baseline.n ? `Small numbers show the change from the ${r.baseline.n} game${r.baseline.n === 1 ? '' : 's'} before it started.` : 'No earlier tracked games to compare against.'}${r.lowSample ? ' Fewer than 5 games so far — too early to judge.' : ''}</p>`
    : `<p class="empty">No league games ${r.active ? 'since it started yet' : 'were played in this window'}.</p>`;
  const edit = isEditor() ? `<div class="xacts">${r.active ? `<button type="button" class="chip-btn press" data-x="end" data-id="${esc(x.id)}">End experiment</button>` : ''}<button type="button" class="link-muted" data-x="edit" data-id="${esc(x.id)}">Edit</button><button type="button" class="link-muted" data-x="del" data-id="${esc(x.id)}">Delete</button></div>` : '';
  return `<li class="card pad xcard rise">
    <div class="row-between"><h3>${esc(x.name)}</h3>${x.formation ? `<span class="fchip num">${esc(x.formation)}</span>` : ''}</div>
    <div class="k">${r.active ? `Running since ${dayFmt(x.start)}` : `${dayFmt(x.start)} – ${dayFmt(x.end)}`} · ${d.n} game${d.n === 1 ? '' : 's'}</div>
    ${x.change ? `<p class="xnote">${esc(x.change)}</p>` : ''}
    ${grid}
    ${x.expect ? `<p class="k">Expected: ${esc(x.expect)}</p>` : ''}
    ${!r.active && (x.outcome || x.verdict) ? `<p class="xverdict"><b>${esc(X.OUTCOMES[x.outcome] || 'Ended')}</b>${x.verdict ? ` — ${esc(x.verdict)}` : ''}</p>` : ''}
    ${edit}</li>`;
}

function experimentsHTML() {
  const list = [...D.exps.list].sort((a, b) => b.start.localeCompare(a.start));
  const active = list.filter((x) => !x.end), done = list.filter((x) => x.end);
  const ed = isEditor();
  return `${D.exps.error ? `<p class="note warnnote">${esc(D.exps.error)}</p>` : ''}
    ${ed ? '<button type="button" class="primary press" data-x="add" style="margin:0 0 14px">+ New experiment</button>' : ''}
    <div class="card-head"><h2>Running now</h2></div>
    ${active.length ? `<ul class="xcards">${active.map(expCard).join('')}</ul>` : `<p class="empty">Nothing running. ${ed ? 'Start one above.' : ''}</p>`}
    ${done.length ? `<div class="card-head" style="margin-top:18px"><h2>Finished</h2></div><ul class="xcards">${done.map(expCard).join('')}</ul>` : ''}
    <p class="note center">${DEMO ? 'Preview: changes here are not saved anywhere.' : ed ? 'You can edit on this phone. <button type="button" class="link-muted" data-x="signout">Remove access</button>' : '<button type="button" class="link-muted" data-x="setup">Editor setup</button>'}</p>`;
}

const field = (id, label, value, attrs = '') => `<label class="fld"><span>${label}</span><input id="${id}" value="${esc(value)}" ${attrs}></label>`;
function expFormSheet(id) {
  const x = (id && expById(id)) || { name: '', start: today(), formation: '', change: '', expect: '', end: '', outcome: '', verdict: '' };
  return `<div class="sheet-head"><h2>${id ? 'Edit experiment' : 'New experiment'}</h2><button type="button" class="chip-btn press" data-close>Cancel</button></div>
    <div class="sheet-body">
      ${field('x-name', 'Name', x.name, 'maxlength="60" placeholder="e.g. Switch to 3-5-2" autocomplete="off"')}
      ${field('x-start', 'Start date', x.start, 'type="date"')}
      <div class="fld"><span>Formation <small>(optional)</small></span>
        <div class="segs">${X.FORMATIONS.map((f) => `<button type="button" class="seg press" data-fm="${f}" aria-pressed="${f === x.formation}">${f}</button>`).join('')}</div>
        <input id="x-formation" value="${esc(x.formation)}" maxlength="20" placeholder="or type your own" aria-label="Formation" autocomplete="off"></div>
      ${field('x-change', 'What are you changing? <small>(optional)</small>', x.change, 'maxlength="240" placeholder="e.g. KRRN96 as lone striker" autocomplete="off"')}
      ${field('x-expect', 'What do you expect? <small>(optional)</small>', x.expect, 'maxlength="240" placeholder="e.g. concede less" autocomplete="off"')}
      ${x.end ? `${field('x-end', 'End date', x.end, 'type="date"')}${field('x-verdict', 'Verdict', x.verdict, 'maxlength="240" autocomplete="off"')}` : ''}
      <button type="button" class="primary press" data-x="save" data-id="${esc(id || '')}">${id ? 'Save changes' : 'Start experiment'}</button>
      <p class="k center" id="x-msg" aria-live="polite"></p></div>`;
}
function expEndSheet(id) {
  const x = expById(id);
  return `<div class="sheet-head"><h2>End experiment</h2><button type="button" class="chip-btn press" data-close>Cancel</button></div>
    <div class="sheet-body"><p class="muted small" style="margin-top:0">${esc(x.name)}</p>
      <div class="fld"><span>How did it go?</span><div class="segs">${Object.entries(X.OUTCOMES).map(([k, v]) => `<button type="button" class="seg press" data-oc="${k}" aria-pressed="false">${v}</button>`).join('')}</div></div>
      ${field('x-end', 'End date', today() < x.start ? x.start : today(), 'type="date"')}
      ${field('x-verdict', 'One-line verdict <small>(optional)</small>', '', 'maxlength="240" placeholder="e.g. Conceded less, keeping it" autocomplete="off"')}
      <button type="button" class="primary press" data-x="saveend" data-id="${esc(id)}">End experiment</button>
      <p class="k center" id="x-msg" aria-live="polite"></p></div>`;
}
function expDeleteSheet(id) {
  return `<div class="sheet-head"><h2>Delete?</h2><button type="button" class="chip-btn press" data-close>Cancel</button></div>
    <div class="sheet-body"><p style="margin-top:0">Delete “${esc(expById(id).name)}”? This can’t be undone from the site.</p>
      <button type="button" class="primary danger press" data-x="confirmdel" data-id="${esc(id)}">Delete experiment</button>
      <p class="k center" id="x-msg" aria-live="polite"></p></div>`;
}
function setupSheet() {
  const u = X.tokenUrls();
  return `<div class="sheet-head"><h2>Editor setup</h2><button type="button" class="chip-btn press" data-close>Close</button></div>
    <div class="sheet-body"><p class="muted small" style="margin-top:0">One-time, about 3 minutes. Only for editors: people who log experiments or event results, or fetch new games. Everyone else can just read.</p>
      ${store.get('gh') ? '<p class="note warnnote" style="margin-top:0">Already set up? Tokens made before Dec 7 can’t fetch new games. Make a new one from step 1 (it now includes “Actions”) and paste it below to replace the old one.</p>' : ''}
      <ol class="steps">
        <li><a class="link-accent" href="${u.owner}" target="_blank" rel="noopener">Open GitHub’s token page</a> and sign in. The name, expiry (1 year) and permission are filled in for you.</li>
        <li>Under <b>Repository access</b> choose <b>Only select repositories</b> and pick <b>madras-fc-stats</b>.</li>
        <li>Tap <b>Generate token</b>, copy it, and paste it here.</li>
      </ol>
      <label class="fld"><span>Access token</span><input id="x-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…"></label>
      <button type="button" class="primary press" data-x="savetoken">Save on this phone</button>
      <p class="k center" id="x-msg" aria-live="polite"></p>
      <p class="note">The token stays on this phone only and is sent only to GitHub. Never share it in a chat. Not the repo owner? Ask AkshKN to add you as a collaborator, then <a class="link-muted" href="${u.collaborator}" target="_blank" rel="noopener">create this kind of token instead</a>.</p></div>`;
}
async function expAction(btn) {
  const act = btn.dataset.x, id = btn.dataset.id;
  if (act === 'add') return openSheet(expFormSheet(null));
  if (act === 'edit') return openSheet(expFormSheet(id));
  if (act === 'end') return openSheet(expEndSheet(id));
  if (act === 'del') return openSheet(expDeleteSheet(id));
  if (act === 'setup') return openSheet(setupSheet());
  if (act === 'signout') { store.set('gh', null); return render(); }
  const msg = $('x-msg'), val = (k) => $(k)?.value ?? '';
  const busy = (on, text) => { btn.disabled = on; if (msg) msg.textContent = text; };
  try {
    if (act === 'savetoken') {
      const token = val('x-token').trim();
      busy(true, 'Checking with GitHub…');
      await X.checkToken({ token, repo: REPO });
      store.set('gh', token);
      try { const cur = await X.loadExperiments(ghOpts()); D.exps = { list: cur.list, error: cur.error }; } catch { /* keep what we have */ }
    } else if (act === 'save') {
      const old = id ? expById(id) : {};
      const entry = X.clean({ ...old, id: id || X.newId(), name: val('x-name'), start: val('x-start'), formation: val('x-formation'), change: val('x-change'), expect: val('x-expect'), ...(old.end ? { end: val('x-end'), verdict: val('x-verdict') } : {}) });
      busy(true, 'Saving…');
      await saveExps((l) => X.upsert(l, entry), `${id ? 'Update' : 'Start'} experiment: ${entry.name}`);
    } else if (act === 'saveend') {
      const entry = X.clean({ ...expById(id), end: val('x-end'), verdict: val('x-verdict'), outcome: modal.querySelector('[data-oc][aria-pressed="true"]')?.dataset.oc || '' });
      busy(true, 'Saving…');
      await saveExps((l) => X.upsert(l, entry), `End experiment: ${entry.name}`);
    } else if (act === 'confirmdel') {
      busy(true, 'Deleting…');
      await saveExps((l) => X.remove(l, id), 'Delete experiment');
    } else return;
    closeSheet(); render();
  } catch (e) { busy(false, e.message || 'Something went wrong. Try again.'); }
}

/* ---------------- roles ---------------- */
function rolesHTML(name) {
  const rows = A.playerRoles(D.matches, D.events, name);
  if (!rows.length) return '';
  const block = (r) => {
    const R = A.ROLES[r.role];
    return `<div class="rblock"><div class="row-between"><b>As a ${R.label.toLowerCase()}</b><span class="k num">${r.apps} game${r.apps === 1 ? '' : 's'} · ${r.w}W ${r.d}D ${r.l}L</span></div>
      <div class="xgrid">${R.metrics.map(([k, label, f]) => `<div class="xcell"><span class="k">${label}</span><b class="num">${fmtVal(r[k], f)}</b></div>`).join('')}</div>
      ${r.small ? '<p class="note warnnote">Fewer than 5 games in this role — treat as a rough guide.</p>' : ''}</div>`;
  };
  return `<section class="card pad rise"><div class="card-head"><h2>By role</h2><span class="muted small">where EA says they lined up</span></div>
    ${rows.map(block).join('')}
    <p class="note">EA reports the line (forward, midfielder, defender, keeper) for each match, not the exact position.</p></section>`;
}
function archetypesHTML(name) {
  const rows = A.playerArchetypes(D.matches, name);
  if (!rows.length) return '';
  const tr = (r) => `<tr class="${r.small ? 'faint' : ''}"><td><b>${esc(r.name)}</b><span class="pos">${esc(r.line.slice(0, 3).toUpperCase())}</span></td><td class="num">${r.apps}</td><td class="num">${pct(r.winPct)}</td><td class="num">${fx(r.rating, 2)}</td><td class="num">${r.g}</td><td class="num">${r.a}</td><td class="num">${fx(r.gaPerGame, 2)}</td><td class="num">${pct(r.passPct)}</td><td class="num">${pct(r.tacklePct)}</td></tr>`;
  return `<section class="card pad rise"><div class="card-head"><h2>By archetype</h2><span class="muted small">the build they used</span></div>
    <div class="table-wrap"><table><thead><tr><th>Archetype</th><th>GP</th><th>Win</th><th>Rating</th><th>G</th><th>A</th><th>G+A/gm</th><th>Pass</th><th>Tackle</th></tr></thead><tbody>${rows.map(tr).join('')}</tbody></table></div>
    <p class="note">The archetype is the build picked for that match, which can differ from the line they played in (a Marauder can line up in midfield). Faded rows: fewer than 5 games.</p></section>`;
}
function archetypeSquadHTML() {
  const rows = A.squadArchetypes(D.matches);
  if (!rows.length) return '';
  const best = rows.filter((r) => !r.small).sort((a, b) => b.winPct - a.winPct)[0];
  return `<section class="card pad rise"><div class="card-head"><h2>Archetypes</h2><span class="muted small">every player-game</span></div>
    ${best ? `<p class="k" style="margin-top:0">Best win rate: <b>${esc(best.name)}</b> ${pct(best.winPct)} over ${best.apps} player-games.</p>` : ''}
    <ul class="list">${rows.map((r) => `<li class="block${r.small ? ' faint' : ''}"><div class="row-between"><span><b>${esc(r.name)}</b> <span class="k">${esc(r.line)}</span></span><span class="v num">${pct(r.winPct)} wins</span></div>
      <div class="k num">${r.apps} player-games · rating ${fx(r.rating, 2)} · ${fx(r.gaPerGame, 2)} G+A/game · ${r.players.map(esc).join(', ')}</div>
      <div class="bar" aria-hidden="true"><i class="grow" style="width:${Math.round((r.winPct || 0) * 100)}%"></i></div></li>`).join('')}</ul>
    <p class="note">Win rate counts a game once for each player who used that archetype, so archetypes used by several players in the same match share those results. Associations, not proof.</p></section>`;
}
function rolesSectionHTML() {
  const roles = A.rolesPlayed(D.matches);
  if (!roles.length) return '';
  if (!roles.includes(state.role)) state.role = roles[0];
  const R = A.ROLES[state.role];
  const rows = A.roleTable(D.matches, D.events, state.role);
  const th = `<th scope="col">Player</th><th scope="col" class="num">Games</th>${R.metrics.map(([, label]) => `<th scope="col" class="num">${label}</th>`).join('')}`;
  const body = rows.map((r) => `<tr class="${r.small ? 'faint' : ''}${r.name === state.me ? ' me' : ''}"><td>${plink(r.name)}</td><td class="num">${r.apps}</td>${R.metrics.map(([k, , f]) => `<td class="num">${fmtVal(r[k], f)}</td>`).join('')}</tr>`).join('');
  return `<section class="card pad rise"><div class="card-head"><h2>Roles</h2><span class="muted small">ranked by rating</span></div>
    ${roles.length > 1 ? `<div class="segs">${roles.map((k) => `<button type="button" class="seg press" data-role="${k}" aria-pressed="${k === state.role}">${A.ROLES[k].plural}</button>`).join('')}</div>` : ''}
    <div class="tw"><div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div></div>
    <p class="note">Counts only the games each player spent as a ${R.label.toLowerCase()}. Faded rows: fewer than 5 games in the role, listed last.${roles.length < 3 ? ' Nobody has played the other lines in tracked games yet.' : ''}</p></section>`;
}

/* ---------------- advanced stats (profile) ---------------- */
function advancedHTML(name) {
  const r = E.advancedTable(D.matches, D.events).find((x) => x.name === name);
  if (!r) return '';
  const pool = E.advancedTable(D.matches, D.events).filter((x) => !x.lowSample);
  const rk = (key, fn) => {
    if (r.lowSample || pool.length < 3) return '';
    const val = fn ? fn(r) : r[key];
    if (val == null) return '';
    const n = 1 + pool.filter((x) => (fn ? fn(x) : x[key]) > val).length;
    return ` <small class="rank">#${n} of ${pool.length}</small>`;
  };
  const p90 = (v) => (v == null ? '' : ` <small>${fx(v, 1)}/90</small>`);
  const row = (key, value, extra = '', rank = '') => `<li><button type="button" class="xlabel" data-explain="${key}">${esc(E.EXPLAIN[key]?.[0] || key)}</button><span class="xv num">${value}${extra}${rank}</span>${srcTag(E.SOURCE[key] || 'ea')}</li>`;
  const known = r.fwdCompleted + r.backCompleted + r.sideCompleted;
  const dirBar = known
    ? `<div class="dirbar" role="img" aria-label="Pass direction: ${pct(r.fwdShare)} forward, ${pct(r.sideShare)} sideways, ${pct(r.backShare)} backward">
        <i class="f" style="width:${(r.fwdShare || 0) * 100}%"></i><i class="s" style="width:${(r.sideShare || 0) * 100}%"></i><i class="b" style="width:${(r.backShare || 0) * 100}%"></i></div>
       <div class="dirlegend num"><span>${pct(r.fwdShare)} forward</span><span>${pct(r.sideShare)} sideways</span><span>${pct(r.backShare)} back</span></div>`
    : '';
  const group = (title, items) => `<div class="xgroup"><h3>${title}</h3><ul class="xlist">${items.join('')}</ul></div>`;
  return `<details class="card adv rise">
    <summary><span><b>Advanced stats</b><span class="muted small"> · ${r.apps} tracked game${r.apps === 1 ? '' : 's'}, ${r.mins} min</span></span><span class="chev" aria-hidden="true">›</span></summary>
    <div class="adv-body">
      ${r.lowSample ? '<p class="note warnnote">Fewer than 5 tracked games — these numbers will swing a lot.</p>' : ''}
      ${group('Passing', [
        row('passPct', `${pct(r.passPct)} <small>${r.passesCompleted}/${r.passesAttempted}</small>`, '', rk('passPct')),
        `<li class="xwide"><button type="button" class="xlabel" data-explain="fwdShare">Pass direction</button>${srcTag('decoded')}${dirBar}</li>`,
        row('fwdPct', pct(r.fwdPct), p90(r.fwdPer90), rk('fwdPct')),
        row('throughBalls', r.throughBalls, p90(r.throughPer90), rk('throughBalls')),
        row('switches', r.switches),
        row('firstTime', r.firstTime),
        row('longPct', pct(r.longPct)),
        row('secondAssists', r.secondAssists),
        row('crossesCompleted', r.crossesCompleted),
      ])}
      ${group('Attacking', [
        row('conversion', pct(r.conversion), ` <small>${r.goals}/${r.shots}</small>`, rk('conversion')),
        row('gaPer90', fx(r.gaPer90, 2)),
        row('inBoxShare', pct(r.inBoxShare)),
        row('throughBallAssists', r.throughBallAssists),
      ])}
      ${group('Dribbling', [
        row('dribblesCompleted', r.dribblesCompleted, p90(r.dribblesPer90), rk('dribblesCompleted')),
        row('beatTotal', r.beatTotal, ` <small>${r.beatSkill} with skills</small>`),
        row('foulsWon', r.foulsWon),
      ])}
      ${group('Defending', [
        row('tacklePct', pct(r.tacklePct), ` <small>${r.tacklesWon}/${r.tacklesAttempted}</small>`),
        row('standingWon', r.standingWon, ` <small>${r.slidingWon} sliding</small>`),
        row('interceptions', r.interceptions, p90(r.interceptionsPer90)),
        row('dispossessed', r.dispossessed),
        row('aerialsWon', r.aerialsWon),
        row('foulsConceded', r.foulsConceded),
        row('inPositionPct', pct(r.inPositionPct)),
      ])}
      <p class="note">Tap any stat to see what it measures. <b>Decoded</b> stats come from EA’s hidden event codes (community-mapped) and haven’t been checked against the game yet; <b>Checked</b> ones matched the in-game screen. Possession won/lost and shots on target are left out: the codes didn’t match the game. EA doesn’t record xG, progressive passes or pressure.</p>
    </div></details>`;
}

const EA_EXPLAIN = {
  apps: ['Apps', 'Tracked league games where the player got game time.'],
  g: ['Goals', 'Goals in tracked league games.'], goals: ['Goals', 'Goals.'],
  a: ['Assists', 'Assists in tracked league games.'], assists: ['Assists', 'Assists.'],
  sh: ['Shots', 'Shots in tracked league games.'], shots: ['Shots', 'Shots.'],
  gaPerGame: ['G+A per game', 'Goals plus assists per appearance.'],
  rating: ['Rating', 'Average EA match rating in tracked games.'],
  mom: ['MOTM', 'Man of the Match awards.'], winPct: ['Win %', 'Share of the player’s tracked games that were won.'],
  tacklesWon: ['Tackles won', 'Tackles won.'], concededPer90: ['Conceded per 90', 'Goals the team let in while this player was on the pitch, per full match.'],
  cs: ['Clean sheets', 'Tracked games with no goals conceded while the player played.'],
  gamesPlayed: ['Games', 'All-time games for the club, per EA.'], ratingAve: ['Rating', 'All-time average rating, per EA.'],
  passSuccessRate: ['Pass %', 'All-time pass accuracy, per EA.'], tackleSuccessRate: ['Tackle %', 'All-time tackle success, per EA.'],
  shotSuccessRate: ['Shot %', 'All-time shot accuracy, per EA.'], manOfTheMatch: ['MOTM', 'All-time Man of the Match awards.'],
  winRate: ['Win %', 'All-time win rate, per EA.'], proOverall: ['OVR', 'The player’s Pro overall rating.'],
};

function explainSheet(keys, title) {
  const items = keys.filter((k) => E.EXPLAIN[k] || EA_EXPLAIN[k]).map((k) => {
    const [label, text] = E.EXPLAIN[k] || EA_EXPLAIN[k];
    const tier = E.SOURCE[k] || 'ea';
    return `<li class="block"><div class="row-between"><b>${esc(label)}</b>${srcTag(tier)}</div><div class="k" style="margin-top:4px">${esc(text)}</div></li>`;
  });
  return `<div class="sheet-head"><h2>${esc(title)}</h2><button type="button" class="chip-btn press" data-close>Done</button></div>
    <div class="sheet-body"><ul class="list">${items.join('')}</ul>
      <p class="note">${Object.values(E.SOURCE_INFO).map((s) => `<b>${s.label}:</b> ${esc(s.text)}`).join('<br>')}</p></div>`;
}

/* ---------------- PROFILE ---------------- */
function viewWhoami() {
  const names = (D.members.length ? D.members.map((m) => m.name) : S.playerTable(D.matches).map((r) => r.name)).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return `<div class="page-title rise"><h1>Who are you?</h1><p class="muted">Pick your player once. This phone remembers it, so the Profile tab opens straight to you. No login needed.</p></div>
    <ul class="squad">${names.map((n, i) => `<li class="card squad-row rise" style="animation-delay:${i * 40}ms">
      <button type="button" class="row-btn press" data-me="${esc(n)}">${badge(n, 36)}
        <span class="row-main"><span class="row-name">${esc(n)}</span></span><span class="accent small"><b>That’s me</b></span></button></li>`).join('')}</ul>`;
}

function viewProfile(name) {
  const pr = S.playerProfile(D.matches, D.members, name);
  if (!pr.tracked && !pr.career) {
    return `<div class="page-title"><h1>${esc(name)}</h1><p class="muted">No stats found for this player.</p></div><a class="chip-btn" href="#squad">Back to squad</a>`;
  }
  const club = clubOf(name);
  const c = CLUBS[club || 'madras'];
  const t = pr.tracked, k = pr.career;
  const isMe = state.me === name;
  const cellm = (label, val) => `<div class="cellm"><div class="l">${label}</div><div class="v num">${val}</div></div>`;
  const series = pr.ratingSeries;
  const avg = series.length ? series.reduce((s, d) => s + d.rating, 0) / series.length : null;
  const today = dateFmt.format(NOW);

  // The card always wears the player's own club colours, whoever is viewing it.
  const pt = THEMES[club || 'madras'];
  const cardVars = `--surface:${pt.surface};--surface-2:${pt.surface2};--border:${pt.border};--text:${pt.text};--muted:${pt.muted};--accent:${pt.accent};--on-accent:${pt.onAccent};--accent-text:${pt.accentText};--line:${pt.accentText};background:${pt.surface};color:${pt.text};border-color:${pt.border}`;
  const card = `<article class="card pcard rise" style="${cardVars}" aria-label="${esc(name)} player card">
    <div class="pstripe" style="background:repeating-linear-gradient(115deg, ${c.c1} 0 14px, ${c.c2} 14px 28px)" aria-hidden="true"></div>
    <div class="pcard-head">${badge(name, 46)}
      <div class="min0 grow1"><div class="profile-name">${esc(name)}${isMe ? ' <span class="you">You</span>' : ''}</div>
        <div class="muted small">${esc(pr.favoritePosition || '')}${club ? ` · ${esc(c.label)} fan` : ''}</div></div>
      ${k?.proOverall ? `<div class="ovr"><b class="num">${k.proOverall}</b><span>OVR</span></div>` : ''}
    </div>
    ${t ? `<div class="pcard-sec"><div class="mini-h"><span>Tracked league</span><span>${t.apps} app${t.apps === 1 ? '' : 's'}</span></div>
      <div class="mini-grid">${cellm('Rating', fx(t.rating, 2))}${cellm('Goals', t.g)}${cellm('Assists', t.a)}${cellm('MOTM', t.mom)}
      ${cellm('Pass', pct(t.passPct))}${cellm('Tackle', pct(t.tacklePct))}${cellm('Shots', t.sh)}${cellm('Win', pct(t.winPct))}</div></div>` : ''}
    ${series.length >= 2 ? `<div class="pcard-sec"><div class="mini-h"><span>Match rating</span><span>last ${series.length} · avg ${avg.toFixed(2)}</span></div>${sparkline(series, 40)}</div>` : ''}
    ${k ? `<div class="pcard-sec"><div class="mini-h"><span>Career · EA totals</span><span>${k.gamesPlayed} games</span></div>
      <div class="mini-grid">${cellm('Rating', fx(k.ratingAve, 1))}${cellm('Goals', k.goals)}${cellm('Assists', k.assists)}${cellm('MOTM', k.manOfTheMatch)}
      ${cellm('Pass', k.passSuccessRate != null ? k.passSuccessRate + '%' : '–')}${cellm('Tackle', k.tackleSuccessRate != null ? k.tackleSuccessRate + '%' : '–')}${cellm('Shot', k.shotSuccessRate != null ? k.shotSuccessRate + '%' : '–')}${cellm('Win', k.winRate != null ? k.winRate + '%' : '–')}</div></div>` : ''}
    ${pr.milestones.length ? `<div class="pcard-sec"><div class="mini-h"><span>Next milestones</span></div><div class="ms-grid">${pr.milestones.map((m) => `<div class="ms"><div class="row-between"><span class="cap">${m.label}</span><span class="num"><b>${m.value}</b><span class="muted">/${m.target}</span></span></div><div class="bar thin"><i class="grow" style="width:${Math.max(2, Math.round((m.value / m.target) * 100))}%"></i></div></div>`).join('')}</div></div>` : ''}
    <div class="pcard-foot"><span>Madras FC · EA FC 27 Pro Clubs</span><span>${esc(today)}</span></div>
  </article>`;

  const extras = [];
  if (pr.best.length) extras.push(`<section class="card pad rise"><div class="card-head"><h2>Best games</h2></div><ul class="list">${pr.best.map((b) => `<li><span><b class="num">${b.rating.toFixed(1)}</b> <span class="k">vs ${esc(b.opp)} (${b.gf}–${b.ga})</span></span><span class="v k">${b.g}G ${b.a}A${b.mom ? ' ★' : ''} · ${esc(dateFmt.format(b.ts * 1000))}</span></li>`).join('')}</ul></section>`);
  if (pr.partners.length) extras.push(`<section class="card pad rise"><div class="card-head"><h2>Plays best with</h2></div><ul class="list">${pr.partners.map((p) => `<li><span>${plink(p.name)}</span><span class="v num">${pct(p.winPct)} <span class="k">${p.n} gm</span></span></li>`).join('')}</ul></section>`);

  return `<div class="profile-nav">
      <a class="link-muted" href="#squad">‹ Squad</a>
      ${isMe ? '<button type="button" class="link-muted" id="switch-me">Not you? Switch</button>' : state.me ? '<a class="link-accent" href="#profile">My profile ›</a>' : ''}
    </div>
    ${card}
    ${rolesHTML(name)}
    ${archetypesHTML(name)}
    ${advancedHTML(name)}
    ${extras.join('')}
    ${footerHTML()}`;
}

/* ---------------- player review export ---------------- */
function reviewRangeLabel() {
  const f = state.af, parts = [];
  if (f.range !== 'all') parts.push(`last ${f.range} matches`);
  if (f.from || f.to) parts.push(`${f.from || '…'} to ${f.to || '…'}`);
  if (f.humans !== 'all') parts.push(`${f.humans}-human games`);
  return parts.length ? `Filtered: ${parts.join(', ')}` : 'All tracked games';
}
function openReview(name, mode) {
  const ms = filteredMatches(D.matches);
  const fmtDate = (t) => new Date(t * 1000).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' });
  const opts = { matches: ms, events: D.events, name, mode, club: cfg.clubName || 'Madras FC', rangeLabel: reviewRangeLabel(), fmtDate };
  let html;
  try { html = RV.build({ ...opts, embedded: true }); } catch (e) { toast(`Couldn’t build the review: ${e.message}`, 6000); return; }
  const v = document.createElement('div');
  v.className = 'rv-viewer';
  v.innerHTML = `<div class="rv-bar"><button type="button" class="chip-btn press" data-rv="close">Close</button><b>${esc(name)} · ${mode === 'full' ? 'full' : 'short'} review</b>
    <button type="button" class="chip-btn press" data-rv="tab">Open in tab</button><button type="button" class="chip-btn press accentbtn" data-rv="print">Save PDF</button></div><iframe title="Player review"></iframe>`;
  document.body.appendChild(v);
  document.body.classList.add('locked');
  const frame = v.querySelector('iframe');
  frame.srcdoc = html;
  v.addEventListener('click', (e) => {
    const a = e.target.closest('[data-rv]')?.dataset.rv;
    if (a === 'close') { v.remove(); document.body.classList.remove('locked'); }
    if (a === 'print') { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { toast('Use “Open in tab”, then print or share as PDF.', 4000); } }
    if (a === 'tab') {
      const url = URL.createObjectURL(new Blob([RV.build(opts)], { type: 'text/html' }));
      const w = window.open(url, '_blank');
      if (!w) toast('Your browser blocked the new tab. Use Save PDF instead.', 4000);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  });
}

/* ---------------- sheets (theme picker, weekly recap) ---------------- */
const modal = $('modal');
function openSheet(html) {
  modal.innerHTML = `<div class="backdrop" data-close></div><div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  modal.hidden = false;
  document.body.classList.add('locked');
  modal.querySelector('.sheet button, .sheet textarea')?.focus({ preventScroll: true });
}
function closeSheet() {
  if (modal.hidden) return;
  modal.hidden = true;
  modal.innerHTML = '';
  document.body.classList.remove('locked');
}

function themeSheetHTML() {
  const cur = activeThemeId();
  const mine = state.me && clubOf(state.me);
  return `<div class="sheet-head"><h2>Your colours</h2><button type="button" class="chip-btn press" data-close>Done</button></div>
    <div class="sheet-body"><p class="muted small" style="margin-top:0">Theme the app in your club’s colours. Saved on this phone only.</p>
      <div class="choices">${CLUB_ORDER.map((id) => `<button type="button" class="choice press" data-theme="${id}" aria-pressed="${id === cur}">
        <span class="dot" aria-hidden="true"><i style="background:${CLUBS[id].c1}"></i><i style="background:${CLUBS[id].c2}"></i></span>${esc(CLUBS[id].label)}</button>`).join('')}</div>
      ${mine ? `<button type="button" class="link-accent" data-theme="auto" style="margin-top:12px">Match my badge (${esc(CLUBS[mine].label)})</button>` : ''}
    </div>`;
}

function recapHTML() {
  const weeks = [...D.byWeek.keys()].sort().reverse();
  const wk = state.week && D.byWeek.has(state.week) ? state.week : weeks[0];
  if (!wk) return `<div class="sheet-head"><h2>Share</h2><button type="button" class="chip-btn" data-close>Done</button></div><div class="sheet-body"><p class="empty">No matches yet.</p></div>`;
  const label = wk === S.weekKey(NOW / 1000, TZ) ? 'This week' : weekLabel(wk);
  const week = D.byWeek.get(wk) || [];
  // Extras: best pair of the week (3+ games together), event results that week, running experiment.
  // Best pair: points per game pulled toward the week's average (as if 5 extra average games; 5+ games together), so a short perfect run doesn't beat a strong 20-game one.
  const wkPpg = week.length ? S.summarize(week) : null;
  const avgPpg = wkPpg ? (3 * wkPpg.w + wkPpg.d) / week.length : 1.5;
  const adj = (x) => (x.together.ppg * x.together.n + avgPpg * 5) / (x.together.n + 5);
  const pr = SC.pairs(week).pairs.filter((x) => x.together.n >= 5).sort((a, b) => adj(b) - adj(a))[0];
  const bestPair = pr ? { a: pr.a, b: pr.b, n: pr.together.n, w: pr.together.w, d: pr.together.d, l: pr.together.l } : null;
  const wkEnd = S.addDays(wk, 6);
  const events = EV.byComp(EV.between(D.evlog?.list || [], wk, wkEnd)).map((g) => ({ comp: g.comp, w: g.w, d: g.d, l: g.l }));
  const xr = (D.exps?.list || []).find((x) => !x.end);
  let experiment = null;
  if (xr) { const inWeek = week.filter((m) => X.localDate(m.ts, TZ) >= xr.start); if (inWeek.length) { const r = S.summarize(inWeek); experiment = { name: xr.name, w: r.w, d: r.d, l: r.l, n: inWeek.length }; } }
  const text = S.weeklyRecap(week, { clubName: cfg.clubName || 'Madras FC', weekLabel: label, prevMatches: D.byWeek.get(S.addDays(wk, -7)) || [], bestPair, events, experiment });
  return `<div class="sheet-head"><h2>Share ${esc(label.toLowerCase())}</h2><button type="button" class="chip-btn press" data-close>Done</button></div>
    <div class="sheet-body"><p class="muted small" style="margin-top:0">Copy this into your group chat.</p>
      <textarea id="recap-text" readonly rows="${Math.min(14, text.split('\n').length + 1)}">${esc(text)}</textarea>
      <button type="button" class="primary press" id="recap-copy">Copy text</button>
      <p class="k center" id="recap-done" aria-live="polite"></p></div>`;
}

async function copyRecap() {
  const ta = $('recap-text');
  try {
    await navigator.clipboard.writeText(ta.value);
    $('recap-done').textContent = 'Copied ✓';
  } catch {
    ta.focus(); ta.select();
    $('recap-done').textContent = document.execCommand?.('copy') ? 'Copied ✓' : 'Select the text above and copy it manually.';
  }
}




/* ---------------- EVENTS & TOURNAMENTS (logged by hand) ---------------- */
const evById = (id) => D.evlog.list.find((x) => x.id === id);
function eventLogHTML() {
  const { list, error } = D.evlog || { list: [] };
  const groups = EV.byComp(list);
  const add = isEditor() ? '<button type="button" class="chip-btn press" data-ev="add">Add result</button>' : '';
  const game = (e) => { const r = EV.result(e); return `<li><span>${pill(r)} <b class="num">${e.gf}–${e.ga}</b>${e.pens ? ` <span class="k">(pens ${e.pens})</span>` : ''} vs ${esc(e.opp)}<br>
      <span class="k">${esc(dayFmt(e.date))}${e.round ? ` · ${esc(e.round)}` : ''}${e.players.length ? ` · ${e.players.map(esc).join(', ')}` : ''}</span>${e.note ? `<br><span class="k">${esc(e.note)}</span>` : ''}</span>
      ${isEditor() ? `<span class="v"><button type="button" class="linkish" data-ev="edit" data-id="${esc(e.id)}">Edit</button></span>` : ''}</li>`; };
  const body = groups.length ? groups.map((g) => `<h3 class="sub">${esc(g.comp)} <span class="k num">· ${g.w}W ${g.d}D ${g.l}L · ${g.gf}–${g.ga}</span></h3><ul class="list">${g.games.map(game).join('')}</ul>`).join('')
    : `<p class="empty">${isEditor() ? 'No event or tournament results logged yet.' : 'No event or tournament results logged yet. An editor can add them.'}</p>`;
  return `<section class="card pad rise"><div class="card-head"><h2>Events &amp; tournaments</h2>${add}</div>
    ${error ? `<p class="note warnnote">${esc(error)}</p>` : ''}${body}
    <p class="note">EA’s match data doesn’t appear to include live events, tournaments or cups, so these are logged by hand and kept out of every league stat on the site.</p></section>`;
}

function evFormSheet(id) {
  const e = id ? evById(id) : null;
  const comps = [...new Set(D.evlog.list.map((x) => x.comp))];
  const names = [...new Set([...(D.members || []).map((m) => m.name), ...D.matches.slice(0, 40).flatMap((m) => m.players.map((p) => p.name))])].sort((a, b) => a.localeCompare(b));
  const picked = new Set(e?.players || []);
  return `<div class="sheet-head"><h2>${e ? 'Edit result' : 'Add event result'}</h2><button type="button" class="chip-btn press" data-close>Cancel</button></div>
    <div class="sheet-body">
      ${field('ev-date', 'Date played', e?.date || today(), 'type="date"')}
      <label class="fld"><span>Event or tournament</span><input id="ev-comp" list="ev-comps" maxlength="80" autocomplete="off" placeholder="e.g. Season 2 Stadium 11v11 Event" value="${esc(e?.comp || comps[0] || '')}"><datalist id="ev-comps">${comps.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
      ${field('ev-round', 'Round <small>(optional)</small>', e?.round || '', 'maxlength="40" placeholder="e.g. Round 2/3" autocomplete="off"')}
      ${field('ev-opp', 'Opponent', e?.opp || '', 'maxlength="60" autocomplete="off"')}
      <div class="fld"><span>Score</span><div class="scorein"><input id="ev-gf" type="number" inputmode="numeric" min="0" max="99" value="${e ? e.gf : ''}" aria-label="Our goals" placeholder="Us"><b>–</b><input id="ev-ga" type="number" inputmode="numeric" min="0" max="99" value="${e ? e.ga : ''}" aria-label="Their goals" placeholder="Them"></div></div>
      <div class="fld"><span>If it was a draw: penalties?</span><div class="segs">${[['', 'No / not a draw'], ['won', 'Won on pens'], ['lost', 'Lost on pens']].map(([v, l]) => `<button type="button" class="seg press" data-evpens="${v}" aria-pressed="${(e?.pens || '') === v}">${l}</button>`).join('')}</div></div>
      <div class="fld"><span>Who played <small>(optional)</small></span><div class="segs">${names.map((n) => `<button type="button" class="seg press" data-evp="${esc(n)}" aria-pressed="${picked.has(n)}">${esc(n)}</button>`).join('')}</div></div>
      ${field('ev-note', 'Note <small>(optional)</small>', e?.note || '', 'maxlength="240" autocomplete="off"')}
      <button type="button" class="primary press" data-ev="save" data-id="${esc(id || '')}">${e ? 'Save changes' : 'Add result'}</button>
      ${e ? `<button type="button" class="linkish danger-link" data-ev="del" data-id="${esc(id)}">Delete this result</button>` : ''}
      <p class="k center" id="ev-msg" aria-live="polite"></p></div>`;
}

async function evAction(btn) {
  const act = btn.dataset.ev, id = btn.dataset.id;
  if (act === 'add' || act === 'edit') {
    if (!DEMO && !store.get('gh')) return openSheet(setupSheet());
    return openSheet(evFormSheet(act === 'edit' ? id : null));
  }
  const msg = $('ev-msg');
  const busy = (on) => { btn.disabled = on; if (msg) msg.textContent = on ? 'Saving…' : ''; };
  try {
    if (act === 'save') {
      const entry = EV.clean({
        id: id || EV.newId(), date: $('ev-date').value, comp: $('ev-comp').value, round: $('ev-round').value, opp: $('ev-opp').value,
        gf: $('ev-gf').value === '' ? null : $('ev-gf').value, ga: $('ev-ga').value === '' ? null : $('ev-ga').value,
        pens: document.querySelector('[data-evpens][aria-pressed="true"]')?.dataset.evpens || null,
        players: [...document.querySelectorAll('[data-evp][aria-pressed="true"]')].map((b) => b.dataset.evp),
        note: $('ev-note').value,
      });
      busy(true);
      await saveEvlog((list) => EV.upsert(list, entry), `${id ? 'Edit' : 'Add'} event result: ${entry.gf}-${entry.ga} vs ${entry.opp}`);
    } else if (act === 'del') {
      if (!btn.dataset.sure) { btn.dataset.sure = '1'; btn.textContent = 'Tap again to delete'; return; }
      busy(true);
      const e = evById(id);
      await saveEvlog((list) => EV.remove(list, id), `Delete event result vs ${e?.opp || ''}`);
    }
    closeSheet(); render(); toast('Saved');
  } catch (err) {
    busy(false);
    if (msg) msg.textContent = err.message;
  }
}



/* ---------------- COLLECTIVE PATTERNS (Players & team) ---------------- */
const pfmt = (v, f) => (v == null || !Number.isFinite(v) ? '–' : f === 'pct' ? `${(v * 100).toFixed(1)}%` : f === 'f1' ? v.toFixed(1) : v.toFixed(2));
const dmark = (d) => (d ? '<sup class="src-mark d">D</sup>' : '');
const BAND_LABEL = { stronger: 'Stronger opponents', comparable: 'Comparable', weaker: 'Weaker opponents' };

function distributionHTML() {
  const roles = ['midfielder', 'forward'].map((role) => {
    const rows = P.distribution(D.matches, D.events, role);
    if (!rows.length) return '';
    const tr = (r) => `<tr class="${r.eligible ? '' : 'faint'}"><td>${plink(r.name)}</td><td class="num">${r.apps}</td><td class="num">${pfmt(r.attPer90, 'f1')}</td><td class="num">${pfmt(r.compPer90, 'f1')}</td><td class="num">${pfmt(r.failPer90, 'f1')}</td>
      <td class="num">${pfmt(r.passPct, 'pct')}${r.lowVolume ? ' <span class="k">low vol.</span>' : ''}</td><td class="num">${pfmt(r.shareOfPosition, 'pct')}</td>
      <td class="num">${pfmt(r.fwdPer90, 'f1')} · ${pfmt(r.fwdPct, 'pct')}</td><td class="num">${pfmt(r.sbPer90, 'f1')} · ${pfmt(r.sbPct, 'pct')}</td>
      <td class="num">${pfmt(r.carriesPerPass, 'f2')}</td><td class="num">${pfmt(r.throughPerPass, 'f2')}</td><td class="num">${pfmt(r.beatenPerCarry, 'f2')}</td><td class="num">${pfmt(r.secondAstPer90, 'f2')}</td></tr>`;
    return `<h3 class="sub">${role === 'midfielder' ? 'Midfield' : 'Forward'}</h3><div class="table-wrap"><table class="bench"><thead><tr><th>Player</th><th>GP</th><th>Att/90</th><th>Cmp/90</th><th>Fail/90</th><th>Acc.</th><th>Share</th><th>Fwd/90 · acc${dmark(1)}</th><th>S/B/90 · acc${dmark(1)}</th><th>Carry/pass${dmark(1)}</th><th>Thru/pass${dmark(1)}</th><th>Beat/carry${dmark(1)}</th><th>2A/90${dmark(1)}</th></tr></thead><tbody>${rows.map(tr).join('')}</tbody></table></div>`;
  }).join('');
  return `<section class="card pad rise"><div class="card-head"><h2>Distribution</h2><span class="muted small">volume and efficiency together</span></div>${roles}
    <p class="note"><b>Share</b> = the player’s completed passes ÷ all completed passes by players in that position in the same matches, so accuracy is read next to how much of the passing they do. <b>low vol.</b> = under half the position’s typical attempts. <b>Carry/pass, Thru/pass, Beat/carry</b> are descriptive ratios (tendencies), not success rates: EA’s counters aren’t linked events. A failed pass isn’t counted as a possession loss. Accuracies pool completions and attempts. Faded: under ${P.MIN_GAMES} games.</p></section>`;
}

function teamBandsHTML() {
  const t = P.teamBands(D.matches, D.events);
  const cols = P.BANDS.map((b) => t.bands[b]);
  const row = (label, f, fmt, dec) => `<tr><td>${label}${dmark(dec)}</td>${cols.map((c) => `<td class="num">${c.n ? pfmt(f(c), fmt) : '–'}</td>`).join('')}</tr>`;
  return `<section class="card pad rise"><div class="card-head"><h2>By opponent strength</h2><span class="muted small">EA skill rating gap</span></div>
    <div class="table-wrap"><table class="bench"><thead><tr><th></th>${P.BANDS.map((b) => `<th>${esc(BAND_LABEL[b])}</th>`).join('')}</tr></thead><tbody>
      <tr><td>Matches</td>${cols.map((c) => `<td class="num">${c.n}</td>`).join('')}</tr>
      ${row('Win rate', (c) => c.winPct, 'pct')}${row('Points per game', (c) => c.ppg, 'f2')}${row('Goal difference per game', (c) => c.gdPerGame, 'f2')}
      ${row('Goals for / game', (c) => c.gfPerGame, 'f2')}${row('Goals against / game', (c) => c.gaPerGame, 'f2')}
      ${row('Team pass accuracy', (c) => c.avg.passPct, 'pct')}${row('Shots per match', (c) => c.avg.shots, 'f1')}${row('Shot conversion', (c) => c.avg.conversion, 'pct')}
      ${row('Carries per pass attempt', (c) => c.avg.carriesPerPass, 'f2', 1)}${row('Sideways/backward share', (c) => c.avg.sbShare, 'pct', 1)}${row('Through balls per match', (c) => c.avg.throughBalls, 'f1', 1)}
      ${row('Tackles won per match', (c) => c.avg.tackles, 'f1')}${row('Interceptions per match', (c) => c.avg.interceptions, 'f1', 1)}
    </tbody></table></div>
    <p class="note">Stronger / weaker = opponent rated more than ${P.BAND_GAP} points above / below our rating going into the match (our previous match’s rating, so the result itself isn’t counted). The opponent’s rating is looked up just after the match, so it already includes that one result. ${t.unrated} match${t.unrated === 1 ? '' : 'es'} without a rating left out.</p></section>`;
}

function resultPatternsHTML() {
  const rp = P.resultPatterns(D.matches, D.events);
  if (rp.n < 20) return `<section class="card pad rise"><div class="card-head"><h2>What goes with winning</h2></div><p class="empty">Needs at least 20 matches in this range (${rp.n} now).</p></section>`;
  const R = ['W', 'D', 'L'];
  const wdl = P.TEAM_METRICS.map((m) => `<tr><td>${esc(m.label)}${dmark(m.decoded)}</td>${R.map((r) => `<td class="num">${rp.byResult[r].n ? pfmt(rp.byResult[r].avg[m.key], m.fmt) : '–'}</td>`).join('')}</tr>`).join('');
  const word = { strong: 'Strong', moderate: 'Moderate', weak: 'Weak', unclear: 'Unclear', none: '–' };
  const assoc = rp.assoc.map((a) => `<li class="block${a.strength === 'unclear' ? ' faint' : ''}"><div class="row-between"><span>${esc(a.label)}${dmark(a.decoded)}${a.outcomeLinked ? ' <span class="k">(partly the result itself)</span>' : ''}</span><span class="v num">${a.r == null ? '–' : `${a.r > 0 ? '+' : ''}${a.r.toFixed(2)}`}</span></div>
    <div class="k">${word[a.strength]} ${a.r > 0 ? 'link with more points' : a.r < 0 ? 'link with fewer points' : ''} · after accounting for opponent strength: ${a.withinBands == null ? '–' : `${a.withinBands > 0 ? '+' : ''}${a.withinBands.toFixed(2)} (${word[a.withinStrength].toLowerCase()})`} · ${a.n} matches</div></li>`).join('');
  const get = (k) => rp.assoc.find((a) => a.key === k);
  const q = (title, a, lowerIsWorse) => { if (!a || a.r == null) return ''; const dir = a.r > 0 ? 'more' : 'less'; return `<li><b>${title}</b> ${a.strength === 'unclear' ? `No clear link (r ${a.r.toFixed(2)}).` : `${a.strength === 'weak' ? 'Weakly' : a.strength === 'moderate' ? 'Moderately' : 'Strongly'}: matches with ${dir} ${lowerIsWorse} tended to earn more points (r ${a.r > 0 ? '+' : ''}${a.r.toFixed(2)}; ${a.withinStrength === 'unclear' ? 'the link mostly disappears once opponent strength is accounted for' : `still ${a.withinStrength} after accounting for opponent strength`}).`}</li>`; };
  const cb = rp.conversionByBand;
  return `<section class="card pad rise"><div class="card-head"><h2>What goes with winning</h2><span class="muted small">${rp.n} matches · associations</span></div>
    <ul class="bul qa">
      ${q('Does more carrying go with worse results?', get('carriesPerPass'), 'carrying relative to passing')}
      ${q('Does more recycling go with better results?', get('sbShare'), 'sideways/backward passing')}
      <li><b>Does attacking efficiency drop against stronger teams?</b> Conversion ${pfmt(cb.stronger.conversion, 'pct')} vs stronger, ${pfmt(cb.comparable.conversion, 'pct')} vs comparable, ${pfmt(cb.weaker.conversion, 'pct')} vs weaker; shots per match ${pfmt(cb.stronger.shots, 'f1')} / ${pfmt(cb.comparable.shots, 'f1')} / ${pfmt(cb.weaker.shots, 'f1')}.</li>
      ${q('Does squad size matter?', get('humans'), 'human players')}
    </ul>
    <h3 class="sub">Average per match by result</h3>
    <div class="table-wrap"><table class="bench"><thead><tr><th></th><th>Wins (${rp.byResult.W.n})</th><th>Draws (${rp.byResult.D.n})</th><th>Losses (${rp.byResult.L.n})</th></tr></thead><tbody>${wdl}</tbody></table></div>
    <h3 class="sub">Link with points, strongest first</h3><ul class="list">${assoc}</ul>
    <p class="note">r is a rank correlation between the metric and points (3 / 1 / 0) across matches: +1 always together, 0 no link. “Unclear” = could easily be chance with this many matches. These are associations, not causes, and they can run backwards: a team that’s already winning or losing may pass, carry or shoot differently because of the score. EA doesn’t record when goals happened, so match state can’t be separated out.</p></section>`;
}

/* ---------------- Intelligence: per-player patterns ---------------- */
function playerBandsHTML(name, role) {
  if (!role) return '';
  const pb = P.playerBands(D.matches, D.events, name, role);
  const cols = P.BANDS.map((b) => pb.bands[b]);
  const rows = P.PLAYER_METRICS.map((m) => `<tr><td>${esc(m.label)}${dmark(m.decoded)}</td>${cols.map((c) => `<td class="num${c.n < P.MIN_GAMES ? ' faintc' : ''}">${c.n ? pfmt(c[m.key], m.fmt) : '–'}</td>`).join('')}<td class="num">${pfmt(pb.all[m.key], m.fmt)}</td></tr>`).join('');
  const sum = pb.bands.stronger.n < P.MIN_GAMES ? `<p class="k">Only ${pb.bands.stronger.n} games against stronger teams in this position, so no verdict on what holds up.</p>`
    : `<p>${pb.holdsUp.length ? `Holds up against stronger teams: ${pb.holdsUp.slice(0, 3).map((x) => `${x.label.toLowerCase()} (${x.rel >= 0 ? '+' : ''}${Math.round(x.rel * 100)}%)`).join(', ')}.` : 'Nothing holds its level against stronger teams.'} ${pb.dropsOff.length ? `Drops off: ${pb.dropsOff.slice(0, 3).map((x) => `${x.label.toLowerCase()} (${Math.round(x.rel * 100)}%)`).join(', ')}.` : ''}</p>`;
  return `<section class="card pad rise"><div class="card-head"><h2>By opponent strength</h2><span class="muted small">${ROLE_TITLE[role] || role} games</span></div>${sum}
    <div class="table-wrap"><table class="bench"><thead><tr><th></th><th>Stronger (${cols[0].n})</th><th>Comparable (${cols[1].n})</th><th>Weaker (${cols[2].n})</th><th>All</th></tr></thead><tbody>
    <tr><td>Win rate</td>${cols.map((c) => `<td class="num">${c.n ? pfmt(c.winPct, 'pct') : '–'}</td>`).join('')}<td class="num">${pfmt(pb.all.winPct, 'pct')}</td></tr>${rows}</tbody></table></div>
    <p class="note">“Holds up” = within 5% of the player’s own overall level (or better); “drops off” = 15% or more below. Faded cells: under ${P.MIN_GAMES} games.</p></section>`;
}

function withWithoutHTML(name, role) {
  if (!role) return '';
  const list = P.withWithout(D.matches, D.events, name, role);
  if (!list.length) return '';
  const delta = (a, b, f) => (a == null || b == null ? '–' : `${pfmt(a, f)} <span class="k">vs ${pfmt(b, f)}</span>`);
  const items = list.map((x) => `<li class="block${x.reliable ? '' : ' faint'}"><div class="row-between"><b>${esc(x.mate)}</b><span class="k num">${x.with.n} with · ${x.without.n} without</span></div>
    ${x.reliable ? `<div class="wwgrid num">
      <span>Points/game</span><span>${delta(x.with.ppg, x.without.ppg, 'f2')}</span>
      <span>Team GF–GA/game</span><span>${pfmt(x.with.gfPerGame, 'f1')}–${pfmt(x.with.gaPerGame, 'f1')} <span class="k">vs ${pfmt(x.without.gfPerGame, 'f1')}–${pfmt(x.without.gaPerGame, 'f1')}</span></span>
      <span>Passes/90 · acc.</span><span>${pfmt(x.with.passesPer90, 'f1')} · ${pfmt(x.with.passPct, 'pct')} <span class="k">vs ${pfmt(x.without.passesPer90, 'f1')} · ${pfmt(x.without.passPct, 'pct')}</span></span>
      <span>Carries/90${dmark(1)}</span><span>${delta(x.with.carriesPer90, x.without.carriesPer90, 'f1')}</span>
      <span>Fwd · S/B share${dmark(1)}</span><span>${pfmt(x.with.fwdShare, 'pct')} · ${pfmt(x.with.sbShare, 'pct')} <span class="k">vs ${pfmt(x.without.fwdShare, 'pct')} · ${pfmt(x.without.sbShare, 'pct')}</span></span>
      <span>G+A/90</span><span>${delta(x.with.gaPer90, x.without.gaPer90, 'f2')}</span>
      <span>Tkl+Int/90${dmark(1)}</span><span>${delta(x.with.defPer90, x.without.defPer90, 'f2')}</span>
    </div>${x.notes.length ? `<div class="k warnline">Not like-for-like: ${esc(x.notes.join('; '))}.</div>` : ''}` : `<div class="k">Too few games ${x.without.n < P.MIN_GAMES ? 'apart' : 'together'} to compare (needs ${P.MIN_GAMES}+ each).</div>`}</li>`).join('');
  return `<section class="card pad rise"><div class="card-head"><h2>With and without teammates</h2><span class="muted small">${esc(name)}’s own numbers</span></div>
    <ul class="list">${items}</ul>
    <p class="note">${esc(name)}’s numbers in ${ROLE_TITLE[role]?.toLowerCase() || role} games when each teammate played vs didn’t. Differences in squad size or opponent strength between the two groups are flagged, because they can explain a change on their own. Associations only: they can suggest who complements whom, not prove it.</p></section>`;
}

function sparkSVG(m) {
  const xs = m.values; if (xs.length < 5) return '';
  const W = 320, H = 90, pad = 6;
  const lo = Math.min(...xs), hi = Math.max(...xs), span = hi - lo || 1;
  const x = (i) => pad + (i / (xs.length - 1)) * (W - 2 * pad), y = (v) => H - pad - ((v - lo) / span) * (H - 2 * pad);
  const line = (arr) => arr.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ');
  const by = y(m.baseline);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m.label)}: each game, 5-game and 10-game averages, and the overall baseline">
    <line x1="${pad}" x2="${W - pad}" y1="${by.toFixed(1)}" y2="${by.toFixed(1)}" class="sp-base"/>
    ${xs.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="1.6" class="sp-dot"/>`).join('')}
    <polyline points="${line(m.roll5)}" class="sp-r5"/><polyline points="${line(m.roll10)}" class="sp-r10"/></svg>`;
}

function trendsHTML(name, role) {
  if (!role) return '';
  const t = P.trends(D.matches, D.events, name, role);
  if (t.games < 5) return '';
  const cards = t.metrics.filter((m) => m.n >= 5).map((m) => `<div class="trend">
      <div class="row-between"><b>${esc(m.label)}${dmark(m.decoded)}</b>${m.sustained ? `<span class="evb ${m.sustained.direction === 'up' ? 'strong' : 'low'}">${m.sustained.direction === 'up' ? '▲ sustained rise' : '▼ sustained drop'}</span>` : '<span class="k">no sustained change</span>'}</div>
      ${sparkSVG(m)}
      <div class="k num">Baseline ${pfmt(m.baseline, m.fmt)} (± ${pfmt(m.spread, m.fmt)}) · last 5: ${pfmt(m.windows[5], m.fmt)} · last 10: ${pfmt(m.windows[10], m.fmt)} · last 20: ${pfmt(m.windows[20], m.fmt)}</div></div>`).join('');
  return `<section class="card pad rise"><div class="card-head"><h2>Form trends</h2><span class="muted small">${t.games} ${ROLE_TITLE[role]?.toLowerCase() || role} games</span></div>
    <div class="legend k"><span class="lg r10"></span>10-game average <span class="lg r5"></span>5-game average <span class="lg base"></span>overall baseline · dots = single games</div>${cards}
    <p class="note">A “sustained” change needs at least 20 games and means the last 10 games differ from everything before by about two standard errors or more, so one big match can’t trigger it. ± = typical game-to-game spread.</p></section>`;
}

/* ---------------- PLAYER INTELLIGENCE ---------------- */
const ROLE_TITLE = { midfielder: 'Midfield', forward: 'Forward' };
function benchTableHTML(rows, highlight) {
  const avg = (k) => { const xs = rows.filter((r) => r.eligible && r[k] != null).map((r) => r[k]); return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null; };
  const head = `<tr><th>Player</th><th>GP</th>${I.COLUMNS.map((c) => `<th title="${esc(c.label)}">${esc(c.short)}${c.checked ? '' : '<sup class="src-mark d">D</sup>'}</th>`).join('')}</tr>`;
  const body = rows.map((r) => `<tr class="${r.eligible ? '' : 'faint'}${r.name === highlight ? ' me' : ''}"><td>${plink(r.name)}</td><td class="num">${r.apps}</td>${I.COLUMNS.map((c) => `<td class="num">${I.fmt(r[c.key], c.fmt)}</td>`).join('')}</tr>`).join('');
  const foot = `<tr class="avg"><td>Group avg</td><td class="num">–</td>${I.COLUMNS.map((c) => `<td class="num">${I.fmt(avg(c.key), c.fmt)}</td>`).join('')}</tr>`;
  return `<div class="table-wrap"><table class="bench">${`<thead>${head}</thead>`}<tbody>${body}${foot}</tbody></table></div>`;
}
const BENCH_NOTE = `Per 90 minutes of actual game time; percentages pool completions and attempts. Drib. = dribbles (checked against the game), Carry = carries, Beat = players beaten, 2A = second assists (the pass before an assist), Fwd % / S/B % = share of passes played forward / sideways or backward, acc. = their accuracy, Int. = interceptions. <sup class="src-mark d">D</sup> = decoded from EA’s event codes, not yet checked against the game. Carries, dribbles and players beaten are separate counters, not linked events. Faded rows: under ${I.MIN_GAMES} games, so not in the group average. Possession lost is not shown: those codes didn’t match the in-game screen.`;

function intelHTML() {
  const rep = scoutReport();
  const iseg = (v, l) => `<button type="button" class="seg press" data-iv="${v}" aria-pressed="${state.intelView === v}">${l}</button>`;
  const segs = `<div class="segs">${iseg('player', 'Player profile')}${iseg('squad', 'Squad summary')}</div>`;
  if (state.intelView === 'squad') {
    const rows = I.squadSummary(D.matches, D.events, rep);
    const benches = I.BENCH_ROLES.map((r) => { const b = I.benchmarks(D.matches, D.events, r); return b.length ? `<section class="card pad rise"><div class="card-head"><h2>${ROLE_TITLE[r]} benchmarks</h2><span class="muted small">${b.filter((x) => x.eligible).length} with ${I.MIN_GAMES}+ games</span></div>${benchTableHTML(b)}</section>` : ''; }).join('');
    return `${segs}${benches}<p class="note" style="margin:-4px 4px 14px">${BENCH_NOTE}</p>
      <section class="card pad rise"><div class="card-head"><h2>Squad summary</h2><span class="muted small">same rules for every player · no ranking</span></div>
      <ul class="list">${rows.map((r) => `<li class="block"><div class="row-between"><span><button type="button" class="pname" data-intel="${esc(r.name)}">${esc(r.name)}</button> <span class="k">${esc(r.games)}</span></span>${evBadge(r.evidence)}</div>
        ${r.trait ? `<div class="k">Strength: ${esc(r.trait)}</div>` : ''}${r.review ? `<div class="k">Review: ${esc(r.review)}</div>` : ''}${r.role ? `<div class="k">Role to test: <b>${esc(r.role)}</b></div>` : '<div class="k">Not enough games for verdicts.</div>'}</li>`).join('')}</ul></section>`;
  }
  const names = [...rep.players.values()].filter((p) => p.apps >= 2).map((p) => p.name).sort((a, b) => a.localeCompare(b));
  if (!names.length) return `${segs}<section class="card pad"><p class="empty">Not enough games in this range.</p></section>`;
  if (!names.includes(state.intel)) state.intel = names.includes(state.me) ? state.me : names[0];
  const pr = I.profile(D.matches, D.events, rep, state.intel);
  const pick = `<div class="cmp-pick"><select id="in-player" aria-label="Player">${names.map((n) => `<option value="${esc(n)}"${n === pr.name ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>`;
  const ul = (xs, empty) => (xs.length ? `<ul class="bul">${xs.map((x) => `<li>${esc(x.text)}${x.checked === false ? '' : ''}</li>`).join('')}</ul>` : `<p class="k">${empty}</p>`);
  const benchRows = I.BENCH_ROLES.filter((r) => pr.bench[r].length).map((r) => `<h3 class="sub">${ROLE_TITLE[r]} — ${pr.rows[r] ? `${pr.rows[r].apps} games` : 'no games'}</h3>${pr.rows[r] ? benchTableHTML(pr.bench[r], pr.name) : '<p class="k">No recorded games in this position, so suitability here can’t be judged.</p>'}`).join('');
  const dir = I.BENCH_ROLES.filter((r) => pr.rows[r]).map((r) => { const x = pr.rows[r]; const bar = (label, share, acc) => `<li><span class="dl">${label}</span><div class="sbar" aria-hidden="true"><i style="width:${Math.round((share || 0) * 100)}%"></i></div><span class="num dv2">${I.fmt(share, 'pct')}<br><span class="k">${I.fmt(acc, 'pct')} acc.</span></span></li>`;
    const side = x.sideCompleted + x.sideFailed, back = x.backCompleted + x.backFailed, fwd = x.fwdCompleted + x.fwdFailed, all = side + back + fwd;
    return `<h3 class="sub">${ROLE_TITLE[r]} · ${all} passes with a known direction</h3><ul class="dims dir">${bar('Forward', all ? fwd / all : null, x.fwdPct)}${bar('Sideways', all ? side / all : null, x.sidePct)}${bar('Backward', all ? back / all : null, x.backPct)}</ul>`; }).join('');
  const dv = pr.development;
  return `${segs}
    <section class="card pad rise"><div class="card-head"><h2>${esc(pr.name)}</h2>${evBadge(pr.evidence)}</div>${pick}
      <p class="k" style="margin:0">${pr.primary ? `Main position: <b>${ROLE_TITLE[pr.primary] || pr.primary}</b> · ` : ''}${pr.confidence.gamesByRole.midfielder} midfield, ${pr.confidence.gamesByRole.forward} forward games in this range · ${esc(pr.confidence.note)}</p>
      ${pr.roleToTest ? `<p class="roletest">Role to test: <b>${esc(pr.roleToTest)}</b> <span class="k">(hypothesis)</span></p>` : ''}
      <div class="rv-btns"><span class="k">Player review</span><button type="button" class="chip-btn press" data-review="short" data-player="${esc(pr.name)}">Short</button><button type="button" class="chip-btn press" data-review="full" data-player="${esc(pr.name)}">Full</button></div>
      <p class="k" style="margin:4px 0 0">Uses the date and squad filters above. Save as PDF from the review.</p></section>
    <section class="card pad rise"><div class="card-head"><h2>Positional benchmarks</h2></div>${benchRows}<p class="note">${BENCH_NOTE}</p></section>
    <section class="card pad rise"><div class="card-head"><h2>What the stats show</h2><span class="muted small">measured</span></div>
      ${pr.headline ? `<p>${esc(pr.headline)}</p>` : `<p class="k">Fewer than ${I.MIN_GAMES} games in any position.</p>`}${pr.direction ? `<p>${esc(pr.direction)}</p>` : ''}</section>
    <section class="card pad rise"><div class="card-head"><h2>Passing direction</h2><span class="muted small">share of passes · accuracy</span></div>${dir || '<p class="k">No direction data.</p>'}<p class="note">Decoded (codes 30–35). Sideways/backward accuracy shows reset reliability, not overall ball security.</p></section>
    ${playerBandsHTML(pr.name, pr.primary)}
    ${withWithoutHTML(pr.name, pr.primary)}
    ${trendsHTML(pr.name, pr.primary)}
    <section class="card pad rise"><div class="card-head"><h2>Strengths</h2><span class="muted small">measured</span></div>${ul(pr.strengths, pr.headline ? 'Nothing clearly above the position average yet.' : 'Needs more games.')}</section>
    <section class="card pad rise"><div class="card-head"><h2>Areas for review</h2><span class="muted small">measured</span></div>${ul(pr.review, pr.headline ? 'Nothing clearly below the position average.' : 'Needs more games.')}
      <p class="note">These counters show what happened, not why. Pressure, support and decision-making aren’t in EA’s data.</p></section>
    <section class="card pad rise"><div class="card-head"><h2>Tactical hypothesis</h2><span class="muted small">to test, not proven</span></div><p>${esc(pr.hypothesis || 'Needs more games.')}</p></section>
    <section class="card pad rise"><div class="card-head"><h2>Development focus</h2></div>
      ${dv.changes.length ? `<ul class="list">${dv.changes.map((c) => `<li><span>${c.up ? '▲' : '▼'} ${esc(c.text)}</span></li>`).join('')}</ul>` : dv.needMore ? `<p class="k">${dv.needMore} more games needed to compare recent with earlier form.</p>` : '<p class="k">No large changes between recent and earlier games.</p>'}
      ${dv.track ? `<p>${esc(dv.track)}</p>` : ''}</section>
    <section class="card pad rise"><div class="card-head"><h2>Sample &amp; confidence</h2></div>
      <ul class="bul"><li>${pr.confidence.gamesByRole.midfielder} midfield and ${pr.confidence.gamesByRole.forward} forward games in this range; evidence level: ${esc(pr.confidence.level)}.</li>
      <li>Compared only with squad-mates in the same broad position (EA doesn’t record exact positions or formation).</li>
      <li>Statements are generated by the same rules for every player and update with each new match.</li>
      <li>Not available: possession lost (codes failed the in-game check), linked sequences, movement and pressure.</li></ul></section>`;
}

/* ---------------- SCOUTING ---------------- */
let scoutCache = null;
function scoutReport() {
  if (!scoutCache || scoutCache.matches !== D.matches) scoutCache = { matches: D.matches, r: SC.build(D.matches, D.events) };
  return scoutCache.r;
}
const ROLE_SHORT = { forward: 'FWD', midfielder: 'MID', defender: 'DEF', goalkeeper: 'GK' };
const evBadge = (ev) => `<span class="evb ${ev.level}">${ev.label}</span>`;
const decMark = (confirmed) => (confirmed ? '' : '<sup class="src-mark d" aria-label="decoded">D</sup>');
const scoreBar = (v) => `<div class="sbar" aria-hidden="true"><i style="width:${v ?? 0}%"></i><b></b></div>`;

function scoutingHTML() {
  const rep = scoutReport();
  const rows = SC.squadRows(rep);
  if (!rows.length) return '<section class="card pad"><p class="empty">Not enough matches yet.</p></section>';
  if (!rep.players.has(state.scout)) state.scout = rep.players.has(state.me) ? state.me : rows[0].name;
  const table = `<section class="card pad rise"><div class="card-head"><h2>Squad scouting</h2><span class="muted small">tap a player</span></div>
    <div class="table-wrap"><table class="sctab"><thead><tr><th>Player</th><th>Style</th><th>Best fit</th><th>Key strength</th><th>Key weakness</th><th>Evidence</th></tr></thead><tbody>
    ${rows.map((r) => `<tr${r.name === state.scout ? ' class="me"' : ''}><td><button type="button" class="pname" data-scout="${esc(r.name)}">${esc(r.name)}</button>${r.role ? `<span class="pos">${ROLE_SHORT[r.role]}</span>` : ''}</td><td>${r.style ? esc(r.style) : '<span class="k">—</span>'}</td><td>${r.fit ? esc(r.fit) : '<span class="k">—</span>'}</td><td>${r.strength ? esc(r.strength) : '<span class="k">—</span>'}</td><td>${r.weakness ? esc(r.weakness) : '<span class="k">—</span>'}</td><td>${evBadge(r.evidence)}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="note">Everyone is compared with squad-mates in the same broad role (forward or midfielder: EA doesn’t record exact positions). Players with under ${SC.MIN_APPS} games in a role get no labels.</p></section>`;
  return table + playerScoutHTML(rep, rep.players.get(state.scout), rows) + outlookHTML(state.scout) + chemistryHTML() + lineupHTML(rep) + forecastHTML() + methodHTML(rep);
}

function playerScoutHTML(rep, p, rows) {
  const roleWord = p.primary ? { forward: 'forwards', midfielder: 'midfielders', defender: 'defenders', goalkeeper: 'keepers' }[p.primary] : 'the squad';
  const pick = `<select id="sc-player" aria-label="Player">${rows.map((r) => `<option value="${esc(r.name)}"${r.name === p.name ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select>`;
  const low = p.evidence.level === 'low';
  // Optional side-by-side: a second player's DNA drawn under each of this player's bars.
  const q = state.scoutVs && state.scoutVs !== p.name ? rep.players.get(state.scoutVs) : null;
  const vsPick = `<select id="sc-vs" aria-label="Compare with"><option value="">Compare with…</option>${rows.filter((r) => r.name !== p.name).map((r) => `<option value="${esc(r.name)}"${q && r.name === q.name ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select>`;
  const dims = q
    ? Object.entries(SC.DIMENSIONS).map(([k, d]) => {
      const a = p.dims[k], b = q.dims[k], gap = a != null && b != null ? a - b : null;
      const edge = gap == null || Math.abs(gap) < 8 ? '' : gap > 0 ? 'a' : 'b';
      return `<li class="vs"><span class="dl">${d.label}${edge ? `<span class="k"> · ${edge === 'a' ? esc(p.name) : esc(q.name)} +${Math.abs(gap)}</span>` : gap != null ? '<span class="k"> · close</span>' : ''}</span>
        <div class="vsbars">${scoreBar(a)}<div class="sbar b2" aria-hidden="true"><i style="width:${b ?? 0}%"></i><b></b></div></div>
        <span class="num dv2">${a ?? '–'}<br><span class="k">${b ?? '–'}</span></span></li>`;
    }).join('')
    : Object.entries(SC.DIMENSIONS).map(([k, d]) => `<li><span class="dl">${d.label}</span>${scoreBar(p.dims[k])}<span class="num dv">${p.dims[k] ?? '–'}</span></li>`).join('');
  const vsNote = q ? `<div class="legend k"><span class="nw"><span class="lg r10"></span> ${esc(p.name)} (top)</span><span class="nw"><span class="lg r5 solid"></span> ${esc(q.name)}</span><span>Gaps under 8 points: close</span></div>
      ${q.primary !== p.primary ? `<p class="note warnnote">${esc(q.name)} mostly plays as a ${q.primary || 'different role'} and ${esc(p.name)} as a ${p.primary || 'mixed role'}, so each is scored against a different group. Compare shapes, not exact numbers.</p>` : ''}
      ${q.evidence.level === 'low' ? `<p class="note warnnote">${esc(q.name)}: only ${q.roleApps} games in their role, so their scores sit close to 50.</p>` : ''}` : '';
  const styles = p.styles.length ? p.styles.map((st) => `<li class="block"><div class="row-between"><b>${esc(st.label)}</b><span class="evb ${st.strength === 'Strong' ? 'strong' : 'moderate'}">${st.strength}</span></div>
      <div class="k">${st.evidence.map((f) => `${esc(f.label)}${decMark(f.confirmed)} ${fmtVal(f.value, f.fmt)} vs ${fmtVal(f.avg, f.fmt)} avg`).join(' · ')}</div>
      ${st.decoded ? '<div class="k">Partly based on decoded event codes.</div>' : ''}</li>`).join('')
    : `<li class="k">${low ? `Needs ${SC.MIN_APPS}+ games in one role.` : 'No style stands out clearly yet — the numbers sit close to the role average.'}</li>`;
  const sw = (xs, empty) => (xs.length ? xs.map((x) => `<li><span>${esc(x.sentence)}${decMark(x.confirmed)}</span><span class="v num">${fmtVal(x.value, x.fmt)}<br><span class="k">avg ${fmtVal(x.avg, x.fmt)}</span></span></li>`).join('') : `<li class="k">${empty}</li>`);
  const fit = p.fit.map((f, i) => {
    const close = i === 0 && p.fit[1] && f.projected - p.fit[1].projected < 5;
    return `<li class="block"><div class="row-between"><b>${f.label}</b><span class="num">${f.projected ?? '–'}</span></div>${scoreBar(f.projected)}
      <div class="k">${f.observed ? `Played there ${f.observed.apps}× · rating ${fx(f.observed.rating, 2)} vs ${fx(f.observed.roleRating, 2)} for all ${f.label.toLowerCase() === 'midfield' ? 'midfielders' : 'forwards'}` : 'Never played there — projection only'}</div>
      ${f.supports.length ? `<div class="k">Backed by: ${f.supports.join(', ')}</div>` : ''}${f.limits.length ? `<div class="k">Holding it back: ${f.limits.join(', ')}</div>` : ''}
      ${close ? '<div class="k">Too close to call between the top two.</div>' : ''}</li>`;
  }).join('');
  const tactics = p.tactics.map((t) => `<li><span class="dl">${t.label}</span>${scoreBar(t.score)}<span class="num dv">${t.score}</span></li>`).join('');
  const dev = p.development;
  const devHTML = !dev.ready ? `<p class="empty">${dev.need ? `${dev.need} more game${dev.need === 1 ? '' : 's'} needed to compare recent form with earlier form.` : 'Not enough data yet.'}</p>`
    : dev.items.length ? `<ul class="list">${dev.items.map((x) => `<li><span>${x.up ? '▲' : '▼'} ${esc(x.label)}${decMark(x.confirmed)}</span><span class="v num ${x.up ? 'up' : 'down'}">${fmtVal(x.before, x.fmt)} → ${fmtVal(x.after, x.fmt)}</span></li>`).join('')}</ul><p class="note">Last ${dev.nAfter} games vs the ${dev.nBefore} before. Only bigger changes are listed; 10 games is still a small window.</p>`
    : '<p class="empty">No big changes between the last 10 games and earlier.</p>';
  const tr = p.trend;
  const trendLine = tr.delta != null ? `<p class="k num">Match rating: ${fx(tr.earlier, 2)} earlier → ${fx(tr.recent, 2)} over the last 10 (${tr.delta >= 0 ? '+' : ''}${fx(tr.delta, 2)}).</p>` : '';
  const primaryNote = p.primary ? `${p.roleApps} of ${p.apps} games as ${ROLE_SHORT[p.primary]}` : `${p.apps} games`;

  return `<section class="card pad rise" id="sc-dna"><div class="card-head"><h2>Player DNA</h2>${evBadge(p.evidence)}</div>
      <div class="cmp-pick">${pick}${vsPick}</div>
      <p class="k">${esc(primaryNote)} · compared with the squad’s ${roleWord} · 50 = their average</p>
      ${vsNote}<ul class="dims">${dims}</ul>
      ${low ? `<p class="note warnnote">Only ${p.roleApps} games in this role — scores are pulled toward average and no verdicts are given.</p>` : ''}</section>
    <section class="card pad rise"><div class="card-head"><h2>Playing style</h2></div><ul class="list">${styles}</ul></section>
    <section class="card pad rise"><div class="card-head"><h2>Strengths &amp; weaknesses</h2></div>
      <h3 class="sub">Strengths</h3><ul class="list">${sw(p.strengths, low ? 'Needs more games.' : 'Nothing well above the role average.')}</ul>
      <h3 class="sub">Weaknesses</h3><ul class="list">${sw(p.weaknesses, low ? 'Needs more games.' : 'Nothing well below the role average.')}</ul></section>
    <section class="card pad rise"><div class="card-head"><h2>Position fit</h2><span class="muted small">projected · 50 = squad average</span></div>
      <ul class="list">${fit}</ul>
      <p class="note">A heuristic fit score from the player’s whole profile, not a prediction. EA only records forward / midfielder / defender / keeper, so exact positions like ST or CAM can’t be judged. Defence appears once someone plays there.</p></section>
    <section class="card pad rise"><div class="card-head"><h2>Tactical fit</h2><span class="muted small">50 = role average</span></div>
      <ul class="dims">${tactics}</ul>
      <p class="note">Measured from: ${Object.values(SC.TACTICS).map((t) => `<b>${t.label.toLowerCase()}</b> — ${t.desc}`).join('; ')}.</p></section>
    <section class="card pad rise"><div class="card-head"><h2>Development</h2></div>${trendLine}${devHTML}</section>`;
}


const ppgFmt = (x) => (x == null ? '–' : x.toFixed(2));
const sgn = (x, d = 2) => (x == null ? '–' : `${x >= 0 ? '+' : ''}${x.toFixed(d)}`);
const recTxt = (r) => `${r.w}W ${r.d}D ${r.l}L`;

function chemistryHTML() {
  const { squad, pairs } = SC.pairs(D.matches);
  const sortBy = { n: (a, b) => b.together.n - a.together.n, ppg: (a, b) => (b.together.ppg - a.together.ppg) || b.together.n - a.together.n, lift: (a, b) => (b.lift ?? -9) - (a.lift ?? -9) }[state.pairSort] || ((a, b) => b.together.n - a.together.n);
  const reliable = pairs.filter((p) => p.reliable).sort(sortBy);
  const thin = pairs.filter((p) => !p.reliable).length;
  const pseg = (v, l) => `<button type="button" class="seg press" data-psort="${v}" aria-pressed="${state.pairSort === v}">${l}</button>`;
  const pairRow = (p) => `<tr><td>${plink(p.a)} + ${plink(p.b)}</td><td class="num">${p.together.n}</td><td class="num">${ppgFmt(p.together.ppg)}</td><td class="num ${p.lift > 0.25 ? 'up' : p.lift < -0.25 ? 'down' : ''}">${sgn(p.lift)}</td><td class="num">${pct(p.together.winPct)}</td><td class="num">${recTxt(p.together)}</td><td class="num">${sgn(p.together.gdPerGame, 1)}</td><td class="num">${pct(p.together.passPct)}</td><td class="num">${p.oppHarder == null ? '–' : sgn(p.oppHarder, 0)}</td></tr>`;
  const unitList = (role, label) => {
    const us = SC.units(D.matches, role);
    return `<h3 class="sub">${label}</h3>${us.length ? `<ul class="list">${us.slice(0, 6).map((u) => `<li class="block"><div class="row-between"><span>${u.names.map(plink).join(' + ')}</span><span class="v num">${pct(u.winPct)}</span></div><div class="k num">${u.n} games · ${recTxt(u)} · ${u.gf}–${u.ga} · ${ppgFmt(u.ppg)} pts/game</div><div class="bar" aria-hidden="true"><i class="grow" style="width:${Math.round((u.winPct || 0) * 100)}%"></i></div></li>`).join('')}</ul>` : '<p class="empty">No combination has played 3+ games together yet.</p>'}`;
  };
  return `<section class="card pad rise"><div class="card-head"><h2>Chemistry · pairs</h2><span class="muted small">squad avg ${ppgFmt(squad.ppg)} pts/game</span></div>
      <div class="segs">${pseg('n', 'Most games')}${pseg('ppg', 'Best results')}${pseg('lift', 'Better together')}</div>
      <div class="table-wrap"><table class="pairtab"><thead><tr><th>Pair</th><th>GP</th><th>Pts/gm</th><th>Lift</th><th>Win</th><th>Record</th><th>GD/gm</th><th>Team pass</th><th>Opp ±</th></tr></thead><tbody>${reliable.slice(0, state.pairAll ? 999 : 12).map(pairRow).join('')}</tbody></table></div>${reliable.length > 12 ? `<button type="button" class="chip-btn press hmore" data-pall>${state.pairAll ? 'Show top 12' : `Show all ${reliable.length}`}</button>` : ''}
      <p class="note"><b>Lift</b> = points per game together minus the better of the two playing without the other (each needs 3+ games apart). <b>Opp ±</b> = how much stronger (+) or weaker (−) the opponents were by EA skill rating, vs the squad’s usual opposition. ${thin} pair${thin === 1 ? '' : 's'} with under ${SC.MIN_TOGETHER} games together are hidden. These are associations — a pair doing well together doesn’t prove the pairing caused it.</p></section>
    <section class="card pad rise"><div class="card-head"><h2>Chemistry · units</h2><span class="muted small">exact groups, 3+ games</span></div>
      ${unitList('forward', 'Front line (players tagged forward)')}${unitList('midfielder', 'Midfield (players tagged midfielder)')}
      <p class="note">A unit is the exact set of players EA listed in that role for a match. Formation isn’t recorded, so a 2-man front line could be any shape.</p></section>`;
}

function lastLineup() {
  const m = D.matches[0];
  if (!m) return {};
  return Object.fromEntries(m.players.filter((p) => p.sec > 0 && (p.pos === 'forward' || p.pos === 'midfielder')).map((p) => [p.name, p.pos]));
}

function lineupHTML(rep) {
  if (!state.lineup) state.lineup = lastLineup();
  const sel = state.lineup;
  const names = SC.squadRows(rep).map((r) => r.name);
  const chips = names.map((n) => { const r = sel[n]; return `<button type="button" class="seg press luchip" data-lu="${esc(n)}" aria-pressed="${!!r}">${esc(n)}${r ? ` <b>${r === 'forward' ? 'FWD' : 'MID'}</b>` : ''}</button>`; }).join('');
  const L = SC.lineup(D.matches, rep, sel);
  const head = `<section class="card pad rise" id="lineup"><div class="card-head"><h2>Lineup builder</h2><span class="muted small">tap: FWD → MID → off</span></div>
    <div class="segs">${chips}</div>
    <div class="segs"><button type="button" class="chip-btn press" data-lu-reset>Last match’s lineup</button><button type="button" class="chip-btn press" data-lu-clear>Clear</button></div>`;
  if (!L) return `${head}<p class="empty">Pick at least two players.</p></section>`;
  const recLine = (label, r, sub) => `<li><span>${label}${sub ? `<br><span class="k">${sub}</span>` : ''}</span><span class="v num">${r.n ? `${recTxt(r)} · ${pct(r.winPct)}<br><span class="k">${r.gf}–${r.ga} · ${ppgFmt(r.ppg)} pts/game</span>` : '<span class="k">never</span>'}</span></li>`;
  const history = `<h3 class="sub">Past results</h3><ul class="list">
      ${recLine('This exact group, same roles', L.sameRoles)}
      ${recLine('This exact group, any roles', L.exact)}
      ${L.mostSize >= 3 ? recLine(`At least ${L.mostSize} of these ${L.players.length}`, L.most) : ''}
    </ul>`;
  const roleRows = L.players.map((p) => `<tr><td>${plink(p.name)}<span class="pos">${p.role === 'forward' ? 'FWD' : 'MID'}</span></td><td class="num">${p.roleApps}</td><td class="num">${p.roleApps ? fx(p.rating, 2) : '–'}</td><td class="num">${fx(p.roleRating, 2)}</td><td class="num">${p.projected ?? '–'}</td></tr>`).join('');
  const roles = `<h3 class="sub">Role check</h3><div class="table-wrap"><table><thead><tr><th>Player</th><th>GP there</th><th>Rating there</th><th>Role avg</th><th>Fit</th></tr></thead><tbody>${roleRows}</tbody></table></div>`;
  const dims = Object.entries(SC.DIMENSIONS).filter(([k]) => k !== 'consistency').map(([k, d]) => { const t = L.dimsTop[k]; return `<li><span class="dl">${d.label}</span>${scoreBar(t?.score)}<span class="num dv">${t?.score ?? '–'}</span><span class="k lnm">${t ? esc(t.name) : ''}</span></li>`; }).join('');
  const profile = `<h3 class="sub">Group profile · best in the group</h3><ul class="dims lu">${dims}</ul>`;
  const flags = L.flags.length ? `<ul class="flags">${L.flags.map((f) => `<li class="${f.kind}">${f.kind === 'gap' ? '△' : f.kind === 'plus' ? '✓' : '•'} ${esc(f.text)}</li>`).join('')}</ul>` : '<p class="k">No obvious gaps in the measurable areas.</p>';
  const best = L.pairs.filter((p) => p.reliable).sort((a, b) => b.together.ppg - a.together.ppg);
  const pairsHTML = best.length ? `<h3 class="sub">Pairs inside this group</h3><ul class="list">${[best[0], best[best.length - 1]].filter((x, i, a) => a.indexOf(x) === i).map((p, i) => `<li><span>${i ? 'Weakest' : 'Strongest'}: ${esc(p.a)} + ${esc(p.b)}<br><span class="k">${p.together.n} games together</span></span><span class="v num">${ppgFmt(p.together.ppg)} pts/game</span></li>`).join('')}</ul>` : '';
  return `${head}${history}${roles}${profile}${flags}${pairsHTML}
    ${winChanceHTML(Object.keys(sel))}
    <p class="note">Profile scores compare each player with squad-mates in their usual role, so a midfielder’s finishing score is relative to midfielders.</p></section>`;
}


let fcCache = null;
function forecasts() {
  if (!fcCache || fcCache.matches !== D.matches) fcCache = { matches: D.matches, t: SC.forecastTest(D.matches), w: SC.winTest(D.matches) };
  return fcCache;
}

function outlookHTML(name) {
  const { t } = forecasts();
  const rows = SC.nextMatch(D.matches, t, name);
  if (!rows) return '';
  const whole = (v) => (v == null ? '–' : String(Math.round(v)));
  const show = (v, f) => (f === 'f1' ? whole(v) : fmtVal(v, f));
  const typ = (r) => (r.key === 'rt' ? fmtVal(r.median, 'f1') : whole(r.median));
  const rng = (r) => (r.key === 'rt' ? `${fmtVal(r.range[0], 'f1')}–${fmtVal(r.range[1], 'f1')}` : `${whole(r.range[0])}–${whole(r.range[1])}`);
  return `<section class="card pad rise"><div class="card-head"><h2>Next-match outlook</h2><span class="muted small">${esc(name)}</span></div>
    <ul class="list">${rows.map((r) => `<li class="block"><div class="row-between"><b>${esc(r.label)}</b><span class="v num">usually ${rng(r)}</span></div>
      <div class="k num">Typical game: ${typ(r)} · ${r.est ? `model: <b class="hl">${fmtVal(r.est.value, r.fmt)}</b> (likely ${show(r.est.lo, r.fmt)}–${show(r.est.hi, r.fmt)})` : 'no model beat the plain average, so none shown'}</div></li>`).join('')}</ul>
    <p class="note">“Usually” = the middle 80% of this player’s ${rows[0].games} games. Model estimates appear only where a model beat the plain average in the forecast check, and assume an average-strength opponent; “likely” covers 80% of the misses seen in testing.</p></section>`;
}

function winChanceHTML(names) {
  const { w } = forecasts();
  if (!w.ready || !w.passed) return `<p class="k">No win chance shown: no model beat the squad’s plain win rate in testing.</p>`;
  const gseg = (v, l) => `<button type="button" class="seg press" data-ogap="${v}" aria-pressed="${state.oppGap === v}">${l}</button>`;
  const p = SC.lineupWinChance(D.matches, names, state.oppGap);
  return `<h3 class="sub">Win chance (tested model)</h3>
    <div class="segs">${gseg(-150, 'Weaker opponent')}${gseg(0, 'Similar')}${gseg(150, 'Stronger opponent')}</div>
    <div class="wchance"><span class="big num">${pct(p)}</span><span class="k">rough estimate · from ${w.n} test games, error ${Math.round(w.gain * 100)}% lower than the plain win rate</span></div>
    <p class="note">Uses only the rating gap (±150 = about the gap between the clubs we beat and the clubs we don’t) and these players’ past win rates. Lineup and opponent strength are the only things it knows; treat it as a rough guide.</p>`;
}

function forecastHTML() {
  const { t, w } = forecasts();
  if (!t.ready) return `<section class="card pad rise"><div class="card-head"><h2>Forecast check</h2></div><p class="empty">${t.need} more matches needed before models can be tested.</p></section>`;
  const item = (label, passed, gain, baseErr, bestLabel, bestErr) => `<li class="block"><div class="row-between"><b>${esc(label)}</b><span class="evb ${passed ? 'strong' : 'low'}">${passed ? `✓ ${Math.round(gain * 100)}% better` : '✗ average kept'}</span></div>
    <div class="k num">Plain average misses by ${baseErr} · best model (${esc(bestLabel)}) by ${bestErr}${!passed ? (gain > 0 ? ` — only ${Math.round(gain * 100)}% better` : ' — no better') : ''}</div></li>`;
  const items = Object.entries(t.targets).map(([k, v]) => item(SC.TARGETS[k].label, v.passed, v.gain, fx(v.mae.baseline, 2), t.models[v.best].label, fx(v.mae[v.best], 2))).join('');
  const win = w.ready ? item('Win or not', w.passed, w.gain, fx(w.brier.baseline, 3), 'lineup history + rating gap', fx(w.brier.model, 3)) : '';
  return `<section class="card pad rise"><div class="card-head"><h2>Forecast check</h2><span class="muted small">${t.trainMatches} earlier · ${t.testMatches} test matches</span></div>
    <ul class="list">${items}${win}</ul>
    <p class="note">Each test match is predicted using only games played before it, then compared with what happened. “Misses by” = average error per player-game (for wins: Brier score, lower is better). A model is used only if it beats the plain average by ${Math.round(SC.MIN_GAIN * 100)}%+; otherwise the average stays. This re-runs automatically as matches are added. ${esc(SC.LEAK_NOTE)} With ${t.testMatches} test matches, treat this as early evidence, not proof.</p></section>`;
}

function methodHTML() {
  return `<section class="card pad rise"><div class="card-head"><h2>How this works</h2></div>
    <ul class="bul">
      <li>Built automatically from every archived match — nothing is entered by hand. It updates whenever new matches arrive.</li>
      <li>Stats are per 90 minutes of actual game time, compared with squad-mates in the same broad role.</li>
      <li>Small samples are pulled toward the average (as if every player had ${SC.PRIOR_APPS} extra average games), so one big game can’t make a label.</li>
      <li>Stats marked <sup class="src-mark d">D</sup> come from EA’s hidden event codes. Goals, assists, shots, passes, tackles, ratings and dribbles are confirmed; the rest are decoded but not yet checked against the game.</li>
      <li>Left out on purpose: possession won/lost and shots on target (the codes didn’t match the game), and anything EA doesn’t record — ${SC.UNMEASURABLE.join('; ')}.</li>
    </ul></section>`;
}

/* ---------------- HISTORY ---------------- */
const recLine = (r) => `${r.w}W ${r.d}D ${r.l}L`;
const SEASONS = [['fc27', 'FC 27'], ['fc26', 'FC 26'], ['fc25', 'FC 25']];

function viewHistory() {
  const h = state.hist;
  const hseg = (attr, val, label, cur) => `<button type="button" class="seg press" data-${attr}="${val}" aria-pressed="${cur === val}">${label}</button>`;
  // Earlier games only appear once their totals have been imported into history.json.
  const avail = SEASONS.filter(([v, l]) => v === 'fc27' || (D.seasons || []).some((x) => x.game === l));
  if (!avail.some(([v]) => v === h.season)) h.season = 'fc27';
  const head = `<div class="page-title rise"><h1>History</h1><p class="muted">${avail.length > 1 ? 'Every season, all in one place.' : 'The whole FC 27 season, all in one place.'}</p></div>
    ${avail.length > 1 ? `<div class="segs">${avail.map(([v, l]) => hseg('hs', v, l, h.season)).join('')}</div>` : ''}`;
  if (h.season !== 'fc27') return `${head}${oldSeasonHTML(h.season)}${footerHTML()}`;

  const first = D.matches.length ? Math.min(...D.matches.map((m) => m.ts)) : null;
  const since = first ? dateFmt.format(first * 1000) : '–';
  const cs = H.clubSplit(D.club?.overall, D.matches);
  const row = (label, r, sub) => r ? `<tr><th scope="row">${label}${sub ? `<span class="k">${sub}</span>` : ''}</th><td class="num">${r.n}</td><td class="num">${r.w}-${r.d}-${r.l}</td><td class="num">${r.gf}–${r.ga}</td><td class="num">${r.n ? pct(r.w / r.n) : '–'}</td></tr>` : '';
  const tot = cs.total;
  const tiles = tot ? `<div class="tiles">
      <div class="tile"><div class="label">Games</div><div class="big">${countNum(tot.n)}</div><div class="delta">${D.club?.overall?.gamesPlayedPlayoff ? `${esc(D.club.overall.gamesPlayedPlayoff)} playoff` : 'league + playoff'}</div></div>
      <div class="tile"><div class="label">Record</div><div class="big num hsm">${tot.w}-${tot.d}-${tot.l}</div><div class="delta">won-drawn-lost</div></div>
      <div class="tile"><div class="label">Goals</div><div class="big num hsm">${tot.gf}–${tot.ga}</div><div class="delta">${tot.gf - tot.ga >= 0 ? '+' : ''}${tot.gf - tot.ga} difference</div></div>
      <div class="tile"><div class="label">Win rate</div><div class="big num">${pct(tot.w / tot.n)}</div><div class="delta">whole season</div></div>
    </div>` : '';
  const club = `<section class="card pad rise"><div class="card-head"><h2>FC 27 season</h2><span class="muted small">as Madras FC</span></div>
      ${tiles}
      <div class="table-wrap"><table class="htab"><thead><tr><th>Period</th><th>GP</th><th>W-D-L</th><th>Goals</th><th>Win</th></tr></thead><tbody>
      ${row('Before', cs.before, `up to ${since}`)}${row('Tracked', cs.tracked, `since ${since}`)}${row('Season', tot, 'EA totals')}
      </tbody></table></div>
      <p class="note">EA keeps only the last 10 games, so games before ${since} survive as totals only: no dates, opponents or scores.</p></section>`;

  const ps = H.playerSplit(D.members, D.matches);
  const sp = h.split;
  const pick = (r) => (sp === 'before' ? r.before : sp === 'tracked' ? r.tracked : r.total);
  const prow = ps.map((r) => {
    const v = pick(r);
    if (!v) return `<tr class="dnp"><td>${plink(r.name)}</td><td colspan="5" style="text-align:left">${r.left ? 'left the club — tracked games only' : '–'}</td></tr>`;
    if (!v.gp) return `<tr class="dnp"><td>${plink(r.name)}</td><td colspan="5" style="text-align:left">no games in this period</td></tr>`;
    const approx = sp === 'before' ? '<span class="k">≈</span>' : '';
    return `<tr${r.name === state.me ? ' class="me"' : ''}><td>${plink(r.name)}</td><td class="num">${v.gp}</td><td class="num">${v.g}</td><td class="num">${v.a}</td><td class="num">${approx}${fx(v.rating, 1)}</td><td class="num">${v.mom}</td></tr>`;
  }).join('');
  const players = `<section class="card pad rise"><div class="card-head"><h2>Players</h2></div>
      <div class="segs">${hseg('hsplit', 'before', `Before ${since}`, sp)}${hseg('hsplit', 'tracked', 'Tracked', sp)}${hseg('hsplit', 'total', 'Whole season', sp)}</div>
      <div class="table-wrap"><table><thead><tr><th>Player</th><th>GP</th><th>G</th><th>A</th><th>Rating</th><th>MOTM</th></tr></thead><tbody>${prow}</tbody></table></div>
      <p class="note">“Before” = EA’s career totals minus tracked games. Counts are exact; ≈ ratings are worked back from EA’s rounded average.</p></section>`;

  const months = H.byMonth(D.matches, TZ);
  const monthsHTML = `<section class="card pad rise"><div class="card-head"><h2>By month</h2><span class="muted small">tracked games</span></div>
      <ul class="list">${months.map((r) => `<li class="block"><div class="row-between"><span><b>${esc(r.label)}</b></span><span class="v num">${pct(r.winPct)} wins</span></div><div class="k num">${r.n} games · ${recLine(r)} · ${r.gf}–${r.ga}</div><div class="bar" aria-hidden="true"><i class="grow" style="width:${Math.round((r.winPct || 0) * 100)}%"></i></div></li>`).join('')}</ul></section>`;

  const names = [...new Set(D.matches.flatMap((m) => m.players.filter((p) => p.sec > 0).map((p) => p.name)))].sort((a, b) => a.localeCompare(b));
  const filters = `<section class="card pad rise"><div class="card-head"><h2>All tracked matches</h2></div>
      <div class="segs">${hseg('htype', 'all', 'All', h.type)}${hseg('htype', 'league', 'League', h.type)}${hseg('htype', 'playoff', 'Playoff', h.type)}</div>
      <div class="segs">${hseg('hres', 'all', 'Any result', h.result)}${hseg('hres', 'W', 'Wins', h.result)}${hseg('hres', 'D', 'Draws', h.result)}${hseg('hres', 'L', 'Losses', h.result)}</div>
      <div class="hfil"><select id="h-player" aria-label="Played in by"><option value="">Any player</option>${names.map((n) => `<option value="${esc(n)}"${n === h.player ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <input id="h-opp" type="search" placeholder="Opponent" aria-label="Search opponent" value="${esc(h.opp)}" autocomplete="off"></div>
      <div id="h-list">${historyListHTML()}</div></section>`;
  return `${head}${club}${eventLogHTML()}${players}${monthsHTML}${filters}${footerHTML()}`;
}

function historyListHTML() {
  const h = state.hist;
  const list = H.filterMatches(D.matches, h);
  if (!list.length) return '<p class="empty">No matches match these filters.</p>';
  const r = { n: list.length, w: 0, d: 0, l: 0, gf: 0, ga: 0 };
  for (const m of list) { r[m.result.toLowerCase()]++; r.gf += m.gf; r.ga += m.ga; }
  const more = list.length > h.limit ? `<button type="button" class="chip-btn press hmore" data-hmore="1">Show ${Math.min(30, list.length - h.limit)} more</button>` : '';
  return `<p class="k num hsum">${r.n} match${r.n === 1 ? '' : 'es'} · ${recLine(r)} · ${r.gf}–${r.ga}</p>${list.slice(0, h.limit).map(matchRow).join('')}${more}`;
}

function oldSeasonHTML(id) {
  const game = id === 'fc26' ? 'FC 26' : 'FC 25';
  const s = (D.seasons || []).find((x) => x.game === game);
  if (!s) {
    return `<section class="card pad rise"><div class="card-head"><h2>${game} · Champions CT</h2></div>
      <p class="empty">Not imported yet.</p>
      <p class="note">EA doesn’t keep matches from earlier games, so ${game} can show each player’s season totals only: games, goals, assists, average rating, man of the match, pass and tackle rates, clean sheets.</p></section>`;
  }
  const rows = [...s.players].sort((a, b) => (b.gp ?? 0) - (a.gp ?? 0)).map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${p.gp ?? '–'}</td><td class="num">${p.g ?? '–'}</td><td class="num">${p.a ?? '–'}</td><td class="num">${fx(p.rating, 1)}</td><td class="num">${p.mom ?? '–'}</td><td class="num">${p.winPct != null ? Math.round(p.winPct) + '%' : '–'}</td><td class="num">${p.passPct != null ? Math.round(p.passPct) + '%' : '–'}</td></tr>`).join('');
  const c = s.club;
  return `<section class="card pad rise"><div class="card-head"><h2>${game} · ${esc(s.club?.name || 'Champions CT')}</h2>${s.source ? `<span class="muted small">${esc(s.source)}</span>` : ''}</div>
    ${c?.games ? `<div class="tiles"><div class="tile"><div class="label">Games</div><div class="big">${countNum(c.games)}</div></div>${c.w != null ? `<div class="tile"><div class="label">Record</div><div class="big num">${c.w}-${c.d}-${c.l}</div></div>` : ''}</div>` : ''}
    <div class="table-wrap"><table><thead><tr><th>Player</th><th>GP</th><th>G</th><th>A</th><th>Rating</th><th>MOTM</th><th>Win %</th><th>Pass %</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note">Season totals only — EA doesn’t keep match-by-match data from earlier games.</p></section>`;
}

/* ---------------- router + render ---------------- */
// The URL hash is the route on the real site. Inside embedded previews the hash can be unreliable,
// so in-app navigation also keeps the route in memory and never depends on a hashchange event.
let memRoute = null;
function route() {
  const h = memRoute ?? decodeURIComponent(location.hash.replace(/^#/, ''));
  if (h.startsWith('p=')) return { tab: 'profile', who: h.slice(2) };
  if (['matches', 'squad', 'analytics', 'history', 'profile'].includes(h)) return { tab: h };
  return { tab: 'home' };
}

function countUp(root) {
  const els = root.querySelectorAll('[data-count]');
  if (REDUCED || !els.length) return;
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / 900);
    const e = 1 - Math.pow(1 - p, 3);
    els.forEach((el) => { el.textContent = (Number(el.dataset.count) * e).toFixed(Number(el.dataset.dec)) + el.dataset.suffix; });
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function render() {
  if (!D) return;
  applyTheme();
  renderTopbar();
  const r = route();
  const view = $('view');
  if (r.tab === 'home') view.innerHTML = viewHome();
  else if (r.tab === 'matches') view.innerHTML = viewMatches();
  else if (r.tab === 'squad') view.innerHTML = viewSquad();
  else if (r.tab === 'analytics') view.innerHTML = viewAnalytics();
  else if (r.tab === 'history') view.innerHTML = viewHistory();
  else if (r.who) view.innerHTML = viewProfile(r.who);
  else view.innerHTML = state.me ? viewProfile(state.me) : viewWhoami();
  document.querySelectorAll('.tab').forEach((a) => a.setAttribute('aria-current', a.dataset.tab === r.tab ? 'page' : 'false'));
  const key = r.tab + (r.who || '');
  if (state.lastTab !== null && state.lastTab !== key) window.scrollTo({ top: 0 });
  state.lastTab = key;
  wireCharts(view);
  countUp(view);
}

const go = (hash) => {
  memRoute = decodeURIComponent(hash);
  try { if (location.protocol !== 'about:' && location.hash !== '#' + hash) location.hash = hash; } catch { /* ignore */ }
  render();
};

document.addEventListener('click', (e) => {
  // Never match <html>/<body>: a host page or browser extension can put attributes like data-theme on them,
  // which would otherwise swallow every tap.
  const el = (sel) => { const m = e.target.closest?.(sel); return m && m !== document.documentElement && m !== document.body ? m : null; };
  if (el('[data-close]')) { closeSheet(); return; }
  const rv = el('[data-review]');
  if (rv) { openReview(rv.dataset.player, rv.dataset.review); return; }
  const nav = el('a[href^="#"]');
  if (nav) { e.preventDefault(); closeSheet(); go(nav.getAttribute('href').slice(1) || 'home'); return; }
  const player = el('.js-player');
  if (player) { e.preventDefault(); closeSheet(); go('p=' + encodeURIComponent(player.dataset.player)); return; }
  const me = el('[data-me]');
  if (me) { state.me = me.dataset.me; store.set('me', state.me); render(); return; }
  if (el('#switch-me')) { state.me = null; store.set('me', null); go('profile'); return; }
  if (el('[data-refresh]')) { refresh(true); return; }
  if (el('[data-fetch]')) { fetchGames(); return; }
  const evb = el('[data-ev]');
  if (evb) { evAction(evb); return; }
  const evp = el('[data-evp]');
  if (evp) { evp.setAttribute('aria-pressed', evp.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); return; }
  const evpen = el('[data-evpens]');
  if (evpen) { document.querySelectorAll('[data-evpens]').forEach((b) => b.setAttribute('aria-pressed', String(b === evpen))); return; }
  if (el('#open-theme')) { openSheet(themeSheetHTML()); return; }
  const th = el('[data-theme]');
  if (th) {
    state.themeId = th.dataset.theme === 'auto' ? null : th.dataset.theme;
    store.set('theme', state.themeId);
    applyTheme();
    modal.querySelectorAll('[data-theme]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.theme === activeThemeId()));
    return;
  }
  if (el('#share-week')) { openSheet(recapHTML()); return; }
  const ex = el('[data-explain]');
  if (ex) { openSheet(explainSheet([ex.dataset.explain], E.EXPLAIN[ex.dataset.explain]?.[0] || 'Stat')); return; }
  const exv = el('[data-explain-view]');
  if (exv) { const v = VIEWS[exv.dataset.explainView]; openSheet(explainSheet(v.cols.map(([k]) => k), `${v.label} stats`)); return; }
  if (el('#recap-copy')) { copyRecap(); return; }
  const seg = el('[data-mode],[data-period]');
  if (seg) {
    if (seg.dataset.mode) { state.mode = seg.dataset.mode; state.sort = { key: VIEWS[seg.dataset.mode]?.sort || 'rating', dir: -1 }; }
    if (seg.dataset.period) state.period = seg.dataset.period;
    render(); return;
  }
  const xb = el('[data-x]');
  if (xb) { expAction(xb); return; }
  const hs = el('[data-hs],[data-hsplit],[data-htype],[data-hres],[data-hmore]');
  if (hs) {
    const h = state.hist, d = hs.dataset;
    if (d.hs) h.season = d.hs;
    if (d.hsplit) h.split = d.hsplit;
    if (d.htype) { h.type = d.htype; h.limit = 30; }
    if (d.hres) { h.result = d.hres; h.limit = 30; }
    if (d.hmore) { h.limit += 30; }
    render(); return;
  }
  const lu = el('[data-lu]');
  if (lu) {
    const n = lu.dataset.lu, cur = state.lineup[n];
    if (!cur) state.lineup[n] = 'forward'; else if (cur === 'forward') state.lineup[n] = 'midfielder'; else delete state.lineup[n];
    render(); return;
  }
  if (el('[data-lu-reset]')) { state.lineup = null; render(); return; }
  if (el('[data-lu-clear]')) { state.lineup = {}; render(); return; }
  const og = el('[data-ogap]');
  if (og) { state.oppGap = Number(og.dataset.ogap); render(); return; }
  const afr = el('[data-afr]');
  if (afr) { state.af.range = afr.dataset.afr; render(); return; }
  if (el('[data-afreset]')) { state.af = { range: 'all', from: '', to: '', humans: 'all' }; render(); return; }
  const iv = el('[data-iv]');
  if (iv) { state.intelView = iv.dataset.iv; render(); return; }
  if (el('[data-pall]')) { state.pairAll = !state.pairAll; render(); return; }
  const ps = el('[data-psort]');
  if (ps) { state.pairSort = ps.dataset.psort; render(); return; }
  const inb = el('[data-intel]');
  if (inb) { state.intel = inb.dataset.intel; state.intelView = 'player'; render(); window.scrollTo(0, 0); return; }
  const scp = el('[data-scout]');
  if (scp) { state.scout = scp.dataset.scout; render(); $('sc-dna')?.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' }); return; }
  const an = el('[data-an]');
  if (an) { state.anView = an.dataset.an; go('analytics'); return; }
  const fm = el('[data-fm]');
  if (fm) { $('x-formation').value = fm.dataset.fm; modal.querySelectorAll('[data-fm]').forEach((b) => b.setAttribute('aria-pressed', b === fm)); return; }
  const oc = el('[data-oc]');
  if (oc) { modal.querySelectorAll('[data-oc]').forEach((b) => b.setAttribute('aria-pressed', b === oc)); return; }
  const rl = el('[data-role]');
  if (rl) { state.role = rl.dataset.role; render(); return; }
  const rng = el('[data-range]');
  if (rng) { state.cmp.range = rng.dataset.range === 'all' ? 'all' : Number(rng.dataset.range); render(); return; }
  const sort = el('th button[data-sort]');
  if (sort) {
    const k = sort.dataset.sort;
    state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : k === 'name' ? 1 : -1 };
    render(); return;
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'week-pick') { state.week = e.target.value; render(); }
  if (e.target.id === 'cmp-a') { state.cmp.a = e.target.value; render(); }
  if (e.target.id === 'cmp-b') { state.cmp.b = e.target.value; render(); }
  if (e.target.id === 'sc-player') { state.scout = e.target.value; render(); }
  if (e.target.id === 'sc-vs') { state.scoutVs = e.target.value; render(); }
  if (e.target.id === 'in-player') { state.intel = e.target.value; render(); }
  if (e.target.id === 'af-from') { state.af.from = e.target.value; render(); }
  if (e.target.id === 'af-to') { state.af.to = e.target.value; render(); }
  if (e.target.id === 'af-hum') { state.af.humans = e.target.value; render(); }
  if (e.target.id === 'h-player') { state.hist.player = e.target.value; state.hist.limit = 30; render(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
window.addEventListener('hashchange', () => {
  const h = decodeURIComponent(location.hash.replace(/^#/, ''));
  if (memRoute === h) return; // already rendered by go()
  memRoute = null; closeSheet(); render();
});

/* ---------------- boot ---------------- */
// Reads every data file and returns the new data set (throws if the main files can't be read).
async function loadData(fresh) {
  NOW = Date.now();
  bust = fresh ? NOW : Math.floor(NOW / 300000);
  const [matches, members, club, status, snapIndex, players, events, expFile, histFile, evFile] = await Promise.all([
    getJSON(BASE + 'matches.json'),
    getJSON(BASE + 'members.json', []),
    getJSON(BASE + 'club.json', null),
    getJSON(BASE + 'status.json', null),
    getJSON(BASE + 'snapshots/index.json', []),
    getJSON(PLAYERS_URL, {}),
    getJSON(BASE + 'events.json', {}),
    getJSON(EXP_URL, null),
    getJSON(HIST_URL, null),
    getJSON(EVLOG_URL, null),
  ]);
  const picks = Object.fromEntries(Object.entries(players || {}).map(([n, v]) => [n, clubId(v)]).filter(([n, v]) => !n.startsWith('_') && v));
  E.fillDisconnects(matches, events || {}); // rebuild disconnected players' rows from the event codes
  const d = { matches, members, club, status, events: events || {}, byWeek: S.groupByWeek(matches, TZ), exps: X.parseFile(expFile), seasons: H.parseSeasons(histFile), evlog: EV.parseFile(evFile), fetchedAt: NOW };
  if (!DEMO && store.get('gh')) { // editors read straight from GitHub so they never see a 5-minute-old copy
    try { const cur = await X.loadExperiments(ghOpts()); d.exps = { list: cur.list, error: cur.error }; } catch { /* fall back to the public copy */ }
    try { const cur = await X.loadListFile(evOpts(), EV); if (!cur.error) d.evlog = { list: cur.list, error: null }; } catch { /* public copy */ }
  }
  if (snapIndex.length >= 2) {
    const latest = snapIndex[snapIndex.length - 1];
    const cutoff = S.addDays(latest, -7);
    const older = [...snapIndex].reverse().find((d2) => d2 <= cutoff) ?? snapIndex[0];
    if (older !== latest) {
      const [a, b] = await Promise.all([getJSON(`${BASE}snapshots/${latest}.json`, []), getJSON(`${BASE}snapshots/${older}.json`, [])]);
      d.careerDelta = S.careerDeltas(a, b);
      d.careerSince = older;
    }
  }
  return { d, picks };
}

async function main() {
  applyTheme();
  try {
    const { d, picks } = await loadData(false);
    PICKS = picks; D = d;
    if (state.me && !D.members.some((m) => m.name === state.me) && !D.matches.some((m) => m.players.some((p) => p.name === state.me))) {
      state.me = null; store.set('me', null); // player left the club
    }
  } catch (e) {
    $('view').innerHTML = `<div class="page-title"><h1>Madras FC</h1><p class="muted">Couldn’t load the stats right now. If this is a brand-new site, the updater may not have run yet — check the repo’s Actions tab, then refresh.</p></div>`;
    console.error(e);
    return;
  }
  renderBanner();
  render();
  setTimeout(maybeAutoFetch, 1500);
}

// Re-read the data without reloading the page. fresh=true (the Refresh button) skips GitHub's 5-minute cache.
let refreshing = false;
async function refresh(fresh) {
  if (refreshing || !D) return;
  refreshing = true;
  const btn = $('refresh');
  btn?.classList.add('spin');
  const y = window.scrollY;
  try {
    const { d, picks } = await loadData(fresh);
    const before = D.matches.length;
    PICKS = picks; D = d;
    renderTopbar(); renderBanner(); render();
    window.scrollTo(0, y);
    const added = D.matches.length - before;
    toast(added > 0 ? `${added} new match${added === 1 ? '' : 'es'} loaded` : 'Up to date');
  } catch (e) {
    console.error(e);
    toast('Couldn’t refresh — showing what was already loaded');
  } finally {
    refreshing = false;
    $('refresh')?.classList.remove('spin');
  }
}

// Editors only: start the updater on GitHub, wait for it, then reload the data.
let fetching = false;
async function fetchGames({ auto = false } = {}) {
  if (fetching) return;
  if (DEMO) { toast(auto ? `Preview: on the live site, an editor opening the site now would start the updater, because the data is ${staleHours().toFixed(1)} hours old.` : 'Preview only: on the live site this starts the updater and reloads in about a minute.', auto ? 6000 : 2600); return; }
  fetching = true;
  document.querySelectorAll('[data-fetch]').forEach((b) => { b.disabled = true; b.textContent = 'Fetching…'; });
  toast(auto ? `Data is ${Math.round(staleHours())} hours old — fetching new games…` : 'Asking EA for new games — about a minute…', 0);
  try {
    const res = await X.runUpdate({ token: store.get('gh'), repo: REPO }, { onTick: (run) => toast(run?.status === 'in_progress' ? 'Updater running — reading EA’s match list…' : 'Waiting for GitHub to start the updater…', 0) });
    if (res === 'done') await refresh(true);
    else toast(res === 'failed' ? 'The updater ran into a problem. The data was left as it was; try again later.' : 'The updater is taking longer than usual. Tap Refresh in a few minutes.');
  } catch (e) {
    // A token without the Actions permission: say so once, then stop trying automatically for a day.
    if (auto) store.set('autoFetchOff', Date.now() + 864e5);
    toast(auto ? `Couldn’t fetch new games automatically: ${e.message}` : e.message, 7000);
  } finally {
    fetching = false;
    document.querySelectorAll('[data-fetch]').forEach((b) => { b.disabled = false; b.textContent = 'Fetch new games from EA'; });
  }
}

// Editors: if the updater hasn't run for 3+ hours, start it when the site is opened (at most every 30 minutes).
const AUTO_AFTER_H = 3;
const staleHours = () => { const t = D?.status?.lastRun || D?.status?.lastSuccess; return t ? (Date.now() - t) / 3.6e6 : 0; };
function maybeAutoFetch() {
  if (!D || fetching || !isEditor() || staleHours() < AUTO_AFTER_H) return;
  if (!DEMO && (Number(store.get('autoFetchOff')) || 0) > Date.now()) return;
  if (Date.now() - (Number(store.get('autoFetchAt')) || 0) < 30 * 60000) return;
  store.set('autoFetchAt', Date.now());
  fetchGames({ auto: true });
}

let toastTimer;
function toast(msg, ms = 2600) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// Coming back to the app after a while (phone unlocked, tab revisited): pick up new matches on its own.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && D && !refreshing && modal.hidden && Date.now() - NOW > 10 * 60000) refresh(false).then(maybeAutoFetch);
});
main();

// fade hint on wide tables: hide once scrolled to the right edge
document.addEventListener('scroll', (e) => {
  const el = e.target;
  if (el?.classList?.contains('table-wrap')) el.parentElement.classList.toggle('end', el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
}, true);

// clear a stale form message as soon as the editor types again
document.addEventListener('input', (e) => {
  if (e.target.id === 'h-opp') { state.hist.opp = e.target.value; state.hist.limit = 30; const box = $('h-list'); if (box) box.innerHTML = historyListHTML(); return; } if (e.target.closest?.('.sheet') && $('x-msg')) $('x-msg').textContent = ''; });
