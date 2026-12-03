/**
 * Validates data.js against the contract index.html expects.
 * Run after export_bundle.R:   node scripts/check_data.mjs
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { createRequire } from 'module';

const file = path.resolve(process.argv[2] || 'data.js');
const ctx = { window: {} };
vm.createContext(ctx);
try {
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
} catch (e) {
  console.error('FAIL  data.js is not valid JavaScript:', e.message);
  process.exit(1);
}
const D = ctx.window.APP_DATA;
const errs = [], warns = [];
const bad = (c, m) => { if (c) errs.push(m); };
const warn = (c, m) => { if (c) warns.push(m); };
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const numOrNull = v => v === null || isNum(v);

bad(!D, 'window.APP_DATA is not defined');
if (!D) { console.error(errs.join('\n')); process.exit(1); }

for (const k of ['meta', 'zones', 'teams', 'league', 'players'])
  bad(!D[k], `missing top-level key: ${k}`);
if (errs.length) { console.error(errs.join('\n')); process.exit(1); }

for (const k of ['project', 'subtitle', 'authors', 'course', 'group', 'season',
                 'league', 'source', 'built', 'tracking_games',
                 'season_games_covered', 'season_games_total'])
  bad(D.meta[k] == null, `meta.${k} is missing`);
bad(!Array.isArray(D.meta.authors), 'meta.authors must be an array');

const ZK = D.zones.map(z => z.key);
bad(D.zones.length !== 5, `zones should have 5 entries, found ${D.zones.length}`);
D.zones.forEach((z, i) => {
  for (const k of ['key', 'label', 'short'])
    bad(!z[k], `zones[${i}].${k} is missing`);
});

const ids = new Set();
D.teams.forEach((t, i) => {
  const at = `teams[${i}] (${t.name || t.id || '?'})`;
  for (const k of ['id', 'name', 'abbrev']) bad(!t[k], `${at}: ${k} is missing`);
  bad(ids.has(t.id), `${at}: duplicate id "${t.id}"`);
  ids.add(t.id);
  for (const k of ['games', 'poss', 'loss_pg', 'lo_pg', 'hi_pg', 'per100', 'tracked_games'])
    bad(!isNum(t[k]), `${at}: ${k} must be a finite number, got ${JSON.stringify(t[k])}`);
  for (const k of ['w', 'l', 'ps', 'pa'])
    bad(!numOrNull(t[k]), `${at}: ${k} must be a number or null`);
  bad(!t.zone_share, `${at}: zone_share is missing`);
  if (t.zone_share) {
    ZK.forEach(k => bad(!isNum(t.zone_share[k]), `${at}: zone_share.${k} missing`));
    const s = ZK.reduce((a, k) => a + (t.zone_share[k] || 0), 0);
    warn(Math.abs(s - 1) > 0.005, `${at}: zone_share sums to ${s.toFixed(4)}, not 1`);
  }
  warn(t.lo_pg > t.loss_pg || t.hi_pg < t.loss_pg,
       `${at}: loss_pg ${t.loss_pg} outside its interval ${t.lo_pg}-${t.hi_pg}`);
  warn(t.tracked_games > D.meta.tracking_games,
       `${at}: tracked_games ${t.tracked_games} exceeds meta.tracking_games`);
});

for (const g of ['zone_share_lo', 'zone_share_hi', 'zone_share_mean', 'zone_price']) {
  bad(!D.league[g], `league.${g} is missing`);
  if (D.league[g]) ZK.forEach(k =>
    bad(!isNum(D.league[g][k]), `league.${g}.${k} must be a finite number`));
}
for (const k of ['loss_pg_mean', 'per100_mean'])
  bad(!isNum(D.league[k]), `league.${k} must be a finite number`);

const counts = {};
D.players.forEach((p, i) => {
  const at = `players[${i}] (${p.name || p.pid || '?'})`;
  for (const k of ['pid', 'name', 'team_id', 'type']) bad(!p[k], `${at}: ${k} missing`);
  bad(!ids.has(p.team_id), `${at}: team_id "${p.team_id}" matches no team`);
  counts[p.team_id] = (counts[p.team_id] || 0) + 1;
  bad(!isNum(p.att), `${at}: att must be a finite number`);
  for (const k of ['poss', 'usage', 'value_wtd']) bad(!numOrNull(p[k]), `${at}: ${k} bad`);
  bad(!p.zones || typeof p.zones !== 'object', `${at}: zones missing`);
  if (p.zones) Object.entries(p.zones).forEach(([k, c]) => {
    bad(!ZK.includes(k), `${at}: unknown zone key "${k}"`);
    bad(!isNum(c && c.value), `${at}: zones.${k}.value must be a number`);
    bad(!isNum(c && c.att), `${at}: zones.${k}.att must be a number`);
  });
});
ids.forEach(id => warn(!counts[id], `team "${id}" has no players; its roster table will be empty`));

// stages are optional; when present they must be well formed
let nStages = 0, nPanels = 0;
if (D.stages !== undefined) {
  bad(!Array.isArray(D.stages), 'stages must be an array');
  if (Array.isArray(D.stages)) {
    nStages = D.stages.length;
    const seen = new Set();
    D.stages.forEach((s, i) => {
      const at = `stages[${i}] (${s.title || s.key || '?'})`;
      for (const k of ['key', 'title']) bad(!s[k], `${at}: ${k} is missing`);
      bad(!isNum(s.n) && !(typeof s.n === 'string' && s.n.length), `${at}: n must be a number or a label like "7B"`);
      bad(seen.has(s.n), `${at}: duplicate stage number ${s.n}`);
      seen.add(s.n);
      bad(!Array.isArray(s.body), `${at}: body must be an array`);
      (s.body || []).forEach((b, j) => bad(
        b.p === undefined && b.ul === undefined,
        `${at}: body[${j}] has neither p nor ul`));
      warn(!s.question, `${at}: no question line`);
      warn(!s.produces, `${at}: no produces line`);
      const panels = s.panels || [];
      bad(!Array.isArray(panels), `${at}: panels must be an array`);
      nPanels += panels.length;
      (Array.isArray(panels) ? panels : []).forEach((p, j) => {
        const pat = `${at}: panels[${j}]`;
        bad(!['table', 'stat', 'bars'].includes(p.type),
            `${pat}: unknown type "${p.type}"`);
        if (p.type === 'table') {
          bad(!Array.isArray(p.cols) || !p.cols.length, `${pat}: cols missing`);
          bad(!Array.isArray(p.rows), `${pat}: rows must be an array`);
          warn(Array.isArray(p.rows) && !p.rows.length, `${pat}: no rows`);
          (p.cols || []).forEach(c => {
            bad(!c.k || !c.label, `${pat}: a column is missing k or label`);
            warn(Array.isArray(p.rows) && p.rows.length && !(c.k in p.rows[0]),
                 `${pat}: column "${c.k}" is not in the rows`);
          });
        }
        if (p.type === 'stat') {
          bad(!Array.isArray(p.items) || !p.items.length, `${pat}: items missing`);
          (p.items || []).forEach(it =>
            bad(!it.k || it.v == null, `${pat}: an item is missing k or v`));
        }
        if (p.type === 'bars') {
          bad(!Array.isArray(p.items) || !p.items.length, `${pat}: items missing`);
          (p.items || []).forEach(it => {
            bad(!it.label, `${pat}: an item is missing label`);
            bad(!isNum(it.value), `${pat}: item "${it.label}" value must be a number`);
          });
        }
      });
      warn(!panels.length, `${at}: no evidence panels — shows an empty state`);
    });
  }
}

/* ---------------------------------------------------------- model block -- */
if (D.model) {
  const M = D.model;
  for (const k of ['labels', 'shot', 'team', 'team_games', 'coef', 'importance', 'hist'])
    bad(!M[k], `model.${k} is missing`);
  for (const k of ['n_shots', 'n_games', 'zero_share', 'mean_loss', 'max_loss', 'r2', 'adj_r2'])
    bad(!isNum(M[k]), `model.${k} must be a number`);
  (M.shot || []).concat(M.team || []).forEach((m, i) => {
    for (const k of ['MAE', 'RMSE', 'Correlation', 'R_squared'])
      bad(!isNum(m[k]), `model metrics[${i}] (${m.model}): ${k} must be a number`);
  });
  bad(!(M.shot || []).some(m => m.model === 'pred_lm'), 'model.shot has no pred_lm row');
}

/* ------------------------------------------ sample-size block (App. C) --- */
if (D.sample) {
  const Sm = D.sample;
  if (Sm.rep) {
    const tot = (Sm.rep.components || []).reduce((a, c) => a + (isNum(c.contribution) ? c.contribution : 0), 0);
    warn(isNum(Sm.rep.ten_model) && isNum(Sm.rep.season_rate) && Math.abs(Sm.rep.ten_model - Sm.rep.season_rate - tot) > 1e-3,
      `sample.rep: contributions sum to ${tot.toFixed(4)} but ten-game model minus season rate is ${(Sm.rep.ten_model - Sm.rep.season_rate).toFixed(4)}`);
  }
  if (Sm.curve) bad(!Array.isArray(Sm.curve) || !Sm.curve.every(r => isNum(r.games) && isNum(r.ten_mean)), 'sample.curve rows need games and ten_mean');
  if (Sm.het) for (const k of ['sd_tg_mom', 'sd_model']) bad(!isNum(Sm.het[k]), `sample.het.${k} must be a number`);
  if (Sm.need) bad(!isNum(Sm.need.tau), 'sample.need.tau must be a number');
}

/* ------------------------------------------ impact: optimizer vs R -------- */
// The browser re-runs optimize_bounded(). It is deterministic, so on real data
// every gain should match R to rounding.
const impReport = [];
if (D.impact) {
  const I = D.impact;
  for (const k of ['consts', 'teams', 'peer']) bad(I[k] === undefined, `impact.${k} is missing`);
  (I.teams || []).forEach((t, i) => {
    const at = `impact.teams[${i}] (${t.name || t.id})`;
    bad(!ids.has(t.id), `${at}: id "${t.id}" matches no team`);
    bad(!isNum(t.games), `${at}: games must be a number`);
    const R = t.rows || {}, n = (R.pid || []).length;
    for (const k of ['pid', 'zone', 'att', 'value'])
      bad(!Array.isArray(R[k]) || R[k].length !== n, `${at}: rows.${k} missing or wrong length`);
    warn(n && (R.value || []).some(v => !isNum(v)), `${at}: an option has no price; its gain will be NA, as in R`);
  });
  if (I.wins && I.wins.standings) I.wins.standings.forEach(r =>
    warn(!ids.has(r.id), `impact standings: "${r.name}" matches no team (check the tribble's spelling)`));
  if (!errs.length && I.check) {
    const require = createRequire(import.meta.url);
    let SAE = null;
    try { SAE = require(path.resolve(path.dirname(file), 'engine.js')); } catch (e) { bad(true, `engine.js could not be loaded: ${e.message}`); }
    if (SAE && SAE.prepareImpact) {
      const IE = SAE.prepareImpact(I), C = I.check;
      const row = (what, value, limit, unit, note) => impReport.push({ what, value, limit, unit, note, ok: value <= limit });
      const maxd = (pairs) => pairs.reduce((m, [a, b]) => (isNum(a) && isNum(b)) ? Math.max(m, Math.abs(a - b)) : m, 0);
      if (C.res && C.res.length) {
        const pr = C.res.map(r => [IE.run(C.res_team, { scenario: r.scenario, kappa: r.kappa }).gain_pg, r.gain_pg]);
        row(`${C.res_team}: three scenarios x kappa`, maxd(pr), 1e-6, 'pts / game', `${pr.length} runs (res)`);
      }
      if (C.league_opt && C.league_opt.length) {
        const w = C.league_opt.map(r => [IE.run(r.id, { scenario: 'who', kappa: r.kappa }).gain_pg, r.who_pg]);
        const q = C.league_opt.map(r => [IE.run(r.id, { scenario: 'peer', kappa: r.kappa }).gain_pg, r.peer_pg]);
        row('every team, who shoots', maxd(w), 1e-6, 'pts / game', `${w.length} runs (league_opt)`);
        row('every team, peer range', maxd(q), 1e-6, 'pts / game', `${q.length} runs (league_opt)`);
      }
      if (C.player_opt && C.player_opt.id) {
        const P = C.player_opt, cache = new Map(); let d = 0, nn = 0, miss = 0;
        for (let i = 0; i < P.id.length; i++) {
          const key = P.id[i] + '|' + P.kappa[i];
          if (!cache.has(key)) { const r = IE.run(P.id[i], { scenario: 'who', kappa: P.kappa[i], detail: true });
            cache.set(key, r ? Object.fromEntries(r.players.map(p => [String(p.pid), p])) : {}); }
          const p = cache.get(key)[String(P.pid[i])];
          if (!p) { miss++; continue; }
          d = Math.max(d, Math.abs(p.optimal - P.optimal[i]), Math.abs(p.current - P.current[i])); nn++;
        }
        row('every player, shots per game', d, 1e-6, 'shots', `${nn} player-kappas` + (miss ? `, ${miss} unmatched` : ''));
      }
      if (C.proj && C.proj.length && I.wins && I.wins.standings) {
        let d = 0;
        for (const k of [...new Set(C.proj.map(r => r.kappa))]) {
          const gains = {}; IE.league({ scenario: 'who', kappa: k }).forEach(g => { gains[g.id] = g.gain_pg; });
          const P = IE.project(gains);
          C.proj.filter(r => r.kappa === k).forEach(r => { const q = P.find(x => x.id === r.id);
            if (q) d = Math.max(d, Math.abs(q.W_alone - r.W_alone), Math.abs(q.W_all - r.W_all)); });
        }
        row('standings projection, wins', d, 1e-6, 'wins', 'W_alone and W_all (proj)');
      }
      impReport.forEach(r => warn(!r.ok, `optimizer check: ${r.what} = ${r.value} (limit ${r.limit} ${r.unit})`));
    }
  }
}

/* ------------------------------------------ simulator: engine vs R -------- */
// The browser engine re-implements Stage 5. On real data this is the test that
// it reproduces R: deterministic pieces should agree to rounding, the Monte
// Carlo pieces to simulation noise.
const report = [];
if (D.sim) {
  for (const k of ['consts', 'val', 'shoot', 'lane', 'arr', 'arr_int', 'arr_sigma', 'support',
                   'price', 'skill', 'shots', 'alts', 'pos'])
    bad(D.sim[k] === undefined, `sim.${k} is missing`);
  if (!errs.length) {
    const require = createRequire(import.meta.url);
    const enginePath = path.resolve(path.dirname(file), 'engine.js');
    let SAE = null;
    try { SAE = require(enginePath); } catch (e) { bad(true, `engine.js could not be loaded: ${e.message}`); }
    if (SAE) {
      let E = null;
      try { E = SAE.prepare(D.sim); } catch (e) { bad(true, `engine could not read sim: ${e.message}`); }
      if (E) engineCheck(E);
    }
  }
}

function engineCheck(E) {
  const fin = Number.isFinite;
  const row = (what, value, limit, unit, note) =>
    report.push({ what, value, limit, unit, note, ok: value <= limit });

  // 1. valuation grid against R's value_at() on every priced alternative
  let dv = 0, nv = 0;
  for (let i = 0; i < E.alts.n; i++) {
    const p = E.alts.p_priced[i], v = E.alts.v_shot[i], d = E.alts.arr_priced[i], z = E.alts.zone_priced[i];
    if (!fin(p) || !fin(v) || !fin(d) || !z) continue;
    dv = Math.max(dv, Math.abs(E.value(p, z, d) - v)); nv++;
  }
  row('value_at from the grid', dv, 1e-4, 'pts', `${nv} alternatives`);

  // 2. every option's value and inclusion, from R's own features
  let de = 0, ne = 0, incMiss = 0, bm = 0;
  for (let s = 0; s < E.shots.n; s++) {
    const r = E.scoreShot(s, E.baseRows(s), Object.assign({}, E.base, { R: 50 }));
    r.opts.forEach((o, j) => {
      const i = E.altsBy[s][j], ev = E.alts.ev[i];
      if (o.included !== fin(ev)) incMiss++;
      else if (o.included) { de = Math.max(de, Math.abs(o.ev - ev)); ne++; }
    });
    const b0 = E.shots.best_mate[s];
    if (fin(b0) && fin(r.best_mate)) bm = Math.max(bm, Math.abs(r.best_mate - b0));
  }
  row('option value (1 - p_fail) x v_sum', de, 1e-4, 'pts', `${ne} options`);
  row('options kept vs dropped, disagreements', incMiss, 0, 'rows', 'time_ok, support, price');
  row('best teammate per shot', bm, 1e-4, 'pts', `${E.shots.n} shots`);

  // 3. Stage 4 geometry rebuilt from positions (the sandbox path)
  let dd = 0, dl = 0, zm = 0, nf = 0;
  for (let s = 0; s < E.shots.n; s++) {
    const a = E.features(s, null), b = E.baseRows(s);
    for (const x of a) {
      const y = b.find(q => String(q.player) === String(x.player)); if (!y) continue;
      nf++;
      for (const k of ['def1', 'pass_dist']) if (fin(x[k]) && fin(y[k])) dd = Math.max(dd, Math.abs(x[k] - y[k]));
      for (const k of ['lane_clear', 'pass_len', 'mid_clear']) if (fin(x[k]) && fin(y[k])) dl = Math.max(dl, Math.abs(x[k] - y[k]));
      if (x.zone !== y.zone) zm++;
    }
  }
  row('sandbox: def1 / pass distance', dd, 1e-3, 'ft', `${nf} teammate-shots`);
  row('sandbox: lane clearance / pass length', dl, 0.05, 'ft', 'tracking positions, reflected per shot');
  row('sandbox: zone disagreements', zm, Math.ceil(nf * 0.002), 'rows', 'zone_from_xy');

  // 4. full run with the engine's own Monte Carlo
  const R0 = E.run(E.base);
  let ad = 0, mx = 0, agree = 0, misJ = 0, misR = 0;
  for (let s = 0; s < E.shots.n; s++) {
    const d = Math.abs(R0.loss[s] - E.shots.loss[s]); ad += d; mx = Math.max(mx, d);
    if (R0.regime[s] === D.sim.shots.regime[s]) agree++;
    if (R0.regime[s] === 'Misallocation') misJ++;
    if (D.sim.shots.regime[s] === 'Misallocation') misR++;
  }
  row('loss_c, mean |engine - R|', ad / E.shots.n, 0.003, 'pts', 'Monte Carlo noise only');
  row('regime disagreements', E.shots.n - agree, Math.ceil(E.shots.n * 0.03), 'shots',
      `engine ${misJ} vs R ${misR} misallocations`);

  // 5. the season model refit on R's own losses must reproduce the Teams tab
  const S = E.season(E.shots.loss);
  if (S) {
    let ds = 0; S.teams.forEach(t => { const u = D.teams.find(x => x.id === t.id);
      if (u) ds = Math.max(ds, Math.abs(t.loss_pg - u.loss_pg)); });
    row('season refit vs Teams tab', ds, 1e-3, 'pts / game', `${S.teams.length} teams`);
  }
  report.forEach(r => warn(!r.ok, `engine check: ${r.what} = ${r.value} (limit ${r.limit} ${r.unit})`));
}

if (impReport.length) {
  console.log('\noptimizer reproduction (browser Stage 8 vs R)' + (D.impact.fixture ? '  — fixture: passes by construction' : ''));
  for (const r of impReport)
    console.log(`  ${r.ok ? 'ok  ' : 'WARN'}  ${r.what.padEnd(40)} ${r.value.toExponential(2).padStart(9)} ${r.unit.padEnd(10)} ${r.note || ''}`);
}

const show = (list, tag) => list.slice(0, 25).forEach(m => console.log(`${tag}  ${m}`));
show(errs, 'FAIL');
show(warns, 'WARN');
if (errs.length > 25) console.log(`      ...and ${errs.length - 25} more errors`);

if (report.length) {
  console.log('\nengine reproduction (browser Stage 5 vs R)' + (D.meta.fixture ? '  — fixture: passes by construction' : ''));
  for (const r of report) {
    const v = Number.isInteger(r.value) ? String(r.value) : r.value.toExponential(2);
    console.log(`  ${r.ok ? 'ok  ' : 'WARN'}  ${r.what.padEnd(40)} ${v.padStart(9)} ${r.unit.padEnd(10)} ${r.note || ''}`);
  }
}

console.log(
  `\n${errs.length ? 'FAILED' : 'OK'}  ${D.teams.length} teams, ` +
  `${D.players.length} players, ${ZK.length} zones, ` +
  `${nStages} stages (${nPanels} panels)` +
  (D.model ? ', model' : '') + (D.impact ? `, impact (${D.impact.teams.length} teams)` : '') + (D.sample ? ', sample-size checks' : '') + (D.sim ? `, simulator (${D.sim.shots.id.length} shots)` : '') +
  `${D.meta.fixture ? '  [FIXTURE DATA]' : ''}` +
  `  —  ${errs.length} error(s), ${warns.length} warning(s)`);
process.exit(errs.length ? 1 : 0);
