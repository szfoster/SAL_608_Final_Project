/**
 * Adds a SAMPLE Impact block, and sample Stage 7B / 7C / 8 panels, to data.js.
 * Run after make_fixture_sim.mjs:   node scripts/make_fixture_impact.mjs
 *
 * Options are built from the sample players' zone attempts and values, so the
 * optimizer has something realistic to move. The "R results" in impact.check
 * are produced by engine.js itself, so the optimizer check passes by
 * construction here; it only means something on real data. Standings and the
 * two teams' game margins are the supplemental tables from the Rmd.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dataPath = path.join(root, 'data.js');

const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(dataPath, 'utf8'), ctx);
const D = ctx.window.APP_DATA;
const eng = { globalThis: {} }; vm.createContext(eng);
vm.runInContext(fs.readFileSync(path.join(root, 'engine.js'), 'utf8'), eng);
const SAE = eng.globalThis.SAEngine;

let seed = 8608;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = (m = 0, s = 1) => { const u = Math.max(rnd(), 1e-12), v = rnd();
  return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const r4 = v => Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null;
const r6 = v => Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null;
const sum = a => a.reduce((x, y) => x + y, 0);
const mean = a => sum(a) / a.length;
const q7 = (a, p) => { const s = [...a].sort((x, y) => x - y), h = (s.length - 1) * p, l = Math.floor(h);
  return s[l] + (h - l) * ((s[Math.min(l + 1, s.length - 1)]) - s[l]); };   // R type 7

/* ------------------------------------------------- options per team ----- */
const MODEL = { RA: ['Restricted area'], Paint: ['Lane'], Mid: ['Mid-range'], C3: ['Corner 3'],
                AB3: ['Wing 3', 'Top 3'] };
const FAM = z => (z === 'Restricted area' || z === 'Lane') ? 'Interior' : 'Jump';
const SCALE = 1.0;                       // sample rosters already carry season-sized volumes

// real prices are shrunk toward the league; shrink the sample ones the same way
const zmean = {};
Object.keys(MODEL).forEach(zk => { const v = D.players.filter(p => p.zones && p.zones[zk])
  .map(p => p.zones[zk]); zmean[zk] = sum(v.map(c => c.value * c.att)) / sum(v.map(c => c.att)); });
const SHRINK = 0.4;
const allRows = [];                       // every option, attempts > 0 (rearrange uses these)
D.teams.forEach(t => {
  D.players.filter(p => p.team_id === t.id).forEach(p => {
    Object.entries(p.zones || {}).forEach(([zk, c]) => {
      const parts = MODEL[zk] || [];
      const tot = Math.round(c.att * SCALE);
      const split = parts.length === 2 ? [Math.round(tot * 0.6), tot - Math.round(tot * 0.6)] : [tot];
      parts.forEach((zone, i) => {
        if (split[i] <= 0) return;
        const value = r4(zmean[zk] + SHRINK * (c.value - zmean[zk]) + gauss(0, parts.length === 2 ? 0.012 : 0.005));
        allRows.push({ team: t.id, pid: p.pid, zone, fam: FAM(zone), attempts: split[i], value,
                       value_mk: r4(value + gauss(-0.005, 0.02)) });
      });
    });
  });
});
// teams mostly do give better options more shots: tilt value toward volume within each team-zone
D.teams.forEach(t => [...new Set(allRows.map(r => r.zone))].forEach(zone => {
  const r = allRows.filter(x => x.team === t.id && x.zone === zone);
  if (r.length < 2) return;
  const la = r.map(x => Math.log(x.attempts)), m = mean(la),
        sd = Math.sqrt(mean(la.map(v => (v - m) ** 2))) || 1;
  r.forEach((x, i) => { const z = (la[i] - m) / sd;
    x.value = r4(x.value + 0.022 * z); x.value_mk = r4(x.value_mk + 0.014 * z); });
}));
// R's group_by(team, pid, zone) order
allRows.sort((a, b) => a.team < b.team ? -1 : a.team > b.team ? 1 :
  a.pid < b.pid ? -1 : a.pid > b.pid ? 1 : a.zone < b.zone ? -1 : a.zone > b.zone ? 1 : 0);

const teams = D.teams.map(t => {
  const rows = allRows.filter(r => r.team === t.id && r.attempts >= 5);
  return { id: t.id, name: t.name, games: t.games,
    rows: { pid: rows.map(r => r.pid), zone: rows.map(r => r.zone), fam: rows.map(r => r.fam),
            att: rows.map(r => r.attempts), value: rows.map(r => r.value), value_mk: rows.map(r => r.value_mk) } };
});

const zonesAll = ['Corner 3', 'Lane', 'Mid-range', 'Restricted area', 'Top 3', 'Wing 3'];
const peer = zonesAll.map(zone => {
  const sh = D.teams.map(t => { const r = allRows.filter(x => x.team === t.id);
    return sum(r.filter(x => x.zone === zone).map(x => x.attempts)) / sum(r.map(x => x.attempts)); });
  return { zone, lo: r6(q7(sh, 0.1)), hi: r6(q7(sh, 0.9)) };
});

const names = Object.fromEntries(D.players.map(p => [p.pid, p.name]));
const usage = Object.fromEntries(D.players.map(p => [p.pid, p.usage]));
const scale_fm = D.sim ? D.sim.season.scale_fm : 1.04;

/* --------------------------------------------------- equimarginal ------ */
function rearrange(v) {
  const out = [];
  D.teams.forEach(t => zonesAll.forEach(zone => {
    const r = allRows.filter(x => x.team === t.id && x.zone === zone && Number.isFinite(x[v]));
    if (r.length < 2) return;
    const a = r.map(x => x.attempts), val = r.map(x => x[v]);
    const sa = [...a].sort((x, y) => y - x), sv = [...val].sort((x, y) => y - x);
    out.push({ prices: v, team: t.id, zone, options: r.length,
      actual: r6(sum(a.map((x, i) => x * val[i]))), best: r6(sum(sa.map((x, i) => x * sv[i]))),
      random: r6(mean(val) * sum(a)), tot_att: sum(a), games: t.games });
  }));
  return out;
}
const rr = [...rearrange('value_mk'), ...rearrange('value')];
const col = rows => Object.fromEntries(Object.keys(rows[0]).map(k => [k, rows.map(r => r[k])]));
const totalGames = sum(D.teams.map(t => t.games));
const rr_league = ['value_mk', 'value'].map(p => { const r = rr.filter(x => x.prices === p);
  return { prices: p,
    efficiency: r6((sum(r.map(x => x.actual)) - sum(r.map(x => x.random))) / (sum(r.map(x => x.best)) - sum(r.map(x => x.random)))),
    gap_per_team_game: r6(sum(r.map(x => x.best - x.actual)) * scale_fm / totalGames) }; });

const equi = {
  vol: [{ prices: 'value', interior: 1.912, interior_se: 0.318, jump: 1.164, jump_se: 0.281, n: allRows.length },
        { prices: 'value_mk', interior: 0.874, interior_se: 0.297, jump: 0.402, jump_se: 0.266, n: allRows.length }],
  within: [
    { zone: 'Corner 3', team_zones: 18, mean_cor: 0.183, share_top_half: 0.612 },
    { zone: 'Lane', team_zones: 18, mean_cor: 0.276, share_top_half: 0.648 },
    { zone: 'Mid-range', team_zones: 17, mean_cor: 0.214, share_top_half: 0.633 },
    { zone: 'Restricted area', team_zones: 18, mean_cor: 0.402, share_top_half: 0.701 },
    { zone: 'Top 3', team_zones: 16, mean_cor: 0.157, share_top_half: 0.598 },
    { zone: 'Wing 3', team_zones: 18, mean_cor: 0.239, share_top_half: 0.641 }],
  rr: col(rr), rr_league
};

/* ------------------------------------------------------- ranks --------- */
const nT = D.teams.length, ND = 4000;
const sims = D.teams.map(() => new Float64Array(ND));
for (let d = 0; d < ND; d++) {
  const common = gauss(0, 0.12);
  D.teams.forEach((t, i) => { sims[i][d] = t.per100 + common + gauss(0, 0.16); });
}
const ranks = D.teams.map(() => new Float64Array(ND));
for (let d = 0; d < ND; d++) {
  const ord = D.teams.map((t, i) => i).sort((a, b) => sims[b][d] - sims[a][d]);
  ord.forEach((i, k) => { ranks[i][d] = k + 1; });
}
const ti = D.teams.map((t, i) => i);
const top = ti.reduce((a, b) => D.teams[b].per100 > D.teams[a].per100 ? b : a, 0);
const bot = ti.reduce((a, b) => D.teams[b].per100 < D.teams[a].per100 ? b : a, 0);
const diff = Array.from(sims[top], (v, d) => v - sims[bot][d]);
const rankBlock = {
  teams: D.teams.map((t, i) => { const r = Array.from(ranks[i]), s = Array.from(sims[i]);
    return { id: t.id, per100: t.per100, per100_lo: r4(q7(s, .025)), per100_hi: r4(q7(s, .975)),
      med_rank: q7(r, .5), lo_rank: q7(r, .05), hi_rank: q7(r, .95),
      p_top3: r4(mean(r.map(x => x <= 3 ? 1 : 0))), p_bottom3: r4(mean(r.map(x => x >= nT - 2 ? 1 : 0))) }; }),
  gap: { top: D.teams[top].id, bottom: D.teams[bot].id, lo: r4(q7(diff, .025)), mid: r4(q7(diff, .5)),
         hi: r4(q7(diff, .975)), p_pos: r4(mean(diff.map(x => x > 0 ? 1 : 0))) },
  draws: ND
};

/* ------------------------------------------------ scale and wins ------- */
const season_rate = sum(D.teams.map(t => t.loss_pg * t.games)) / totalGames;
const ten_rate = season_rate * 1.12, conf = ten_rate * 0.64;
const scale = { season_rate: r4(season_rate), ten_rate: r4(ten_rate), adj: r4(season_rate / ten_rate),
  confident_pg: r4(conf), share_conf: r4(conf / ten_rate), half_conf_pg: r4(0.5 * conf * season_rate / ten_rate),
  season_games: 34, team_game_sd: 1.06, season_avg_sd: r4(1.06 / Math.sqrt(34)) };

const st = D.teams.map((t, i) => ({ pos: i + 1, id: t.id, name: t.name, W: t.w, L: t.l, ps: t.ps, pa: t.pa }));
const x = st.map(r => r.ps - r.pa), y = st.map(r => r.W / (r.W + r.L));
const mx = mean(x), my = mean(y);
const slope = sum(x.map((v, i) => (v - mx) * (y[i] - my))) / sum(x.map(v => (v - mx) ** 2));
const intercept = my - slope * mx;
const r2 = 1 - sum(y.map((v, i) => (v - intercept - slope * x[i]) ** 2)) / sum(y.map(v => (v - my) ** 2));
const cor = (a, b) => { const ma = mean(a), mb = mean(b);
  return sum(a.map((v, i) => (v - ma) * (b[i] - mb))) / Math.sqrt(sum(a.map(v => (v - ma) ** 2)) * sum(b.map(v => (v - mb) ** 2))); };
const wins = { wins_per_pt: r6(slope * 34), r2: r6(r2), slope: r6(slope), intercept: r6(intercept),
  cor_loss_scoring: r4(cor(D.teams.map(t => t.per100), D.teams.map(t => t.ps))),
  cor_loss_winpct: r4(cor(D.teams.map(t => t.per100), y)), games: 34,
  standings: st, lines: { home: 4, playoff: 8, relegate: st.length - 1 } };

const scen = [
  ['Best case', 'lower 95% bound, no rim options at all (extreme)', 0.46],
  ['Low plausible', 'lower 95% bound, no rim options in heavy traffic', 0.71],
  ['Central', 'final estimate', 1],
  ['High plausible', 'upper 95% bound', 1.37],
  ['Worst case', 'upper 95% bound, interior coverage 0.5 s earlier', 1.61]
].map(([scenario, basis, f]) => { const pg = season_rate * f;
  return { scenario, basis, ten_game: r4(ten_rate * f), per_game: r4(pg), season_points: r4(pg * 34),
           season_wins: r4(pg * wins.wins_per_pt), recoverable_wins: r4(pg * wins.wins_per_pt * scale.share_conf * 0.5) }; });

// Supplemental margins, as typed into the Rmd
const bilbao = [[ '2025-10-04','Unicaja',-18],['2025-10-12','San Pablo Burgos',10],['2025-10-19','Joventut',-32],
  ['2025-10-26','MoraBanc Andorra',10],['2025-11-01','Baxi Manresa',-2],['2025-11-09','Casademont Zaragoza',31],
  ['2025-11-16','Real Madrid',-12],['2025-11-23','Baskonia',-19],['2025-12-07','Dreamland Gran Canaria',7],
  ['2025-12-14','Hiopos Lleida',18],['2025-12-21','Río Breogán',-1],['2025-12-28','Barça',-5],
  ['2026-01-02','Valencia Basket',-44],['2026-01-04','Bàsquet Girona',4],['2026-01-10','UCAM Murcia',14],
  ['2026-01-17','La Laguna Tenerife',17],['2026-01-24','Covirán Granada',4],['2026-01-31','Joventut',4],
  ['2026-02-07','Casademont Zaragoza',2],['2026-02-15','Baskonia',-7],['2026-02-18','Dreamland Gran Canaria',1],
  ['2026-03-07','San Pablo Burgos',-8],['2026-03-14','Río Breogán',10],['2026-03-21','MoraBanc Andorra',4],
  ['2026-03-28','UCAM Murcia',-19],['2026-04-04','Unicaja',16],['2026-04-12','Barça',-29],
  ['2026-04-18','Baxi Manresa',-4],['2026-05-03','Covirán Granada',5],['2026-05-10','Hiopos Lleida',-9],
  ['2026-05-14','Real Madrid',6],['2026-05-17','Valencia Basket',-5],['2026-05-24','Bàsquet Girona',6],
  ['2026-05-29','La Laguna Tenerife',5]];
const barca = [['2025-10-05','Valencia BC',-12],['2025-10-12','ICG Forca Lleida',-5],['2025-10-19','Malaga',6],
  ['2025-10-25','Leche Rio Breogan',15],['2025-11-02','CB UCAM Murcia',-3],['2025-11-09','Basquet Girona',-18],
  ['2025-11-16','Bitci Baskonia',8],['2025-11-23','Dreamland Gran Canaria',11],['2025-12-07','BC MoraBanc Andorra',31],
  ['2025-12-14','BAXI Manresa',27],['2025-12-21','Club Joventut Badalona',10],['2025-12-28','Bilbao Basket',5],
  ['2026-01-02','Casademont Zaragoza',20],['2026-01-04','Real Madrid',5],['2026-01-11','Coviran Granada',37],
  ['2026-01-18','San Pablo Burgos',1],['2026-01-25','Lenovo Tenerife',-7],['2026-02-01','CB UCAM Murcia',-1],
  ['2026-02-08','Basquet Girona',5],['2026-02-15','BAXI Manresa',37],['2026-03-08','Leche Rio Breogan',31],
  ['2026-03-15','Club Joventut Badalona',-12],['2026-03-22','Real Madrid',-19],['2026-03-29','Malaga',6],
  ['2026-04-05','Casademont Zaragoza',6],['2026-04-12','Bilbao Basket',29],['2026-04-19','ICG Forca Lleida',-10],
  ['2026-04-26','Bitci Baskonia',3],['2026-05-03','Dreamland Gran Canaria',22],['2026-05-09','San Pablo Burgos',15],
  ['2026-05-13','Coviran Granada',3],['2026-05-17','Lenovo Tenerife',5],['2026-05-29','BC MoraBanc Andorra',5],
  ['2026-05-31','Valencia BC',-25]];
const g3 = a => a.map(([date, opponent, margin]) => ({ date, opponent, margin }));
const close = { tau: 1.06, teams: [{ id: 'bilbao-basket', name: 'Bilbao Basket', games: g3(bilbao) },
                                   { id: 'bc-barcelona', name: 'BC Barcelona', games: g3(barca) }] };

/* ----------------------------------------------------- assemble -------- */
const impact = {
  fixture: true,
  consts: { kappas: [0, 0.1, 0.2, 0.4], usage_cap: 1.5, zone_mult: 1.2, scale_fm, example_team: 'bilbao-basket' },
  teams, names, usage, peer, equi, ranks: rankBlock, scale, scen, wins, close
};

// "R results" from the engine itself, so the check has something to compare
const IE = SAE.prepareImpact(impact);
const res = [];
for (const sc of ['who', 'peer', 'free']) for (const k of impact.consts.kappas)
  res.push({ scenario: sc, kappa: k, gain_pg: r6(IE.run('bilbao-basket', { scenario: sc, kappa: k }).gain_pg) });
const league_opt = [], pl = { id: [], pid: [], kappa: [], current: [], optimal: [] }, proj = [];
for (const k of [0.1, 0.2]) {
  const gains = {};
  D.teams.forEach(t => {
    const w = IE.run(t.id, { scenario: 'who', kappa: k, detail: true });
    const p = IE.run(t.id, { scenario: 'peer', kappa: k });
    gains[t.id] = w.gain_pg;
    league_opt.push({ id: t.id, kappa: k, who_pg: r6(w.gain_pg), peer_pg: r6(p.gain_pg) });
    w.players.forEach(q => { pl.id.push(t.id); pl.pid.push(q.pid); pl.kappa.push(k);
                             pl.current.push(r6(q.current)); pl.optimal.push(r6(q.optimal)); });
  });
  IE.project(gains).forEach(r => proj.push({ kappa: k, id: r.id, W_alone: r6(r.W_alone), W_all: r6(r.W_all) }));
}
impact.check = { res_team: 'bilbao-basket', res, league_opt, player_opt: pl, proj };
D.impact = impact;

/* --------------------------------------- sample Stage 8 / 7B / 7C panels */
const T = (title, caption, cols, rows) => ({ type: 'table', title, caption, cols, rows });
const C = (k, label, fmt, align, em) => Object.fromEntries(Object.entries({ k, label, fmt, align, em }).filter(([, v]) => v != null));
const zoneEff = zonesAll.map(zone => { const r = rr.filter(x => x.prices === 'value_mk' && x.zone === zone);
  return { zone, team_zones: r.length,
    efficiency: r4((sum(r.map(x => x.actual)) - sum(r.map(x => x.random))) / (sum(r.map(x => x.best)) - sum(r.map(x => x.random)))),
    gap_pg: r4(sum(r.map(x => x.best - x.actual)) * scale_fm / sum(r.map(x => x.games))) }; })
  .sort((a, b) => b.gap_pg - a.gap_pg);
const PANELS = {
  stage8: [
    T('Do better options get more shots?', 'Log attempts on shot value, with possessions, zone and team held fixed. Positive means volume follows value. Makes-only prices are fit on makes and misses alone, so a player\'s volume cannot set his own price.',
      [C('prices', 'Prices', null, 'left'), C('interior', 'Interior', '2', null, true), C('interior_se', 'SE', '2'), C('jump', 'Jump shots', '2', null, true), C('jump_se', 'SE', '2')],
      equi.vol.map(v => ({ ...v, prices: v.prices === 'value' ? 'Original' : 'Makes only' }))),
    T('How much of the within-zone gain teams capture', 'Within each team and zone, the points from the actual pairing of shots and shooters, against a random pairing (0%) and the best possible one (100%). Gap: points per team-game left between actual and best. Makes-only prices.',
      [C('zone', 'Zone', null, 'left'), C('team_zones', 'Team-zones', 'int'), C('efficiency', 'Captured', 'pct1', null, true), C('gap_pg', 'Gap / game', '3')], zoneEff),
    T('What it is worth over a season', 'Sampling and modeling uncertainty kept separate (Stage 8, Step 8). Recoverable: half of the high-confidence misallocations fixed.',
      [C('scenario', 'Scenario', null, 'left'), C('basis', 'Basis', null, 'left'), C('per_game', 'Pts / game', '2', null, true), C('season_points', 'Pts / season', '1'), C('season_wins', 'Wins', '2'), C('recoverable_wins', 'Recoverable wins', '2')], scen),
    T('Whose volume the optimizer cuts', 'Who-shoots optimizer at the moderate decline (kappa 0.1), players with at least two shots a game. Cut: more than 0.1 shots a game fewer.',
      [C('usage_third', 'Usage third', 'int'), C('players', 'Players', 'int'), C('usage', 'Usage', '1'), C('share_cut', 'Share cut', 'pct1', null, true), C('median_pct', 'Median change', 'pct1'), C('shots_moved_pg', 'Shots moved / game', '1')],
      [{ usage_third: 1, players: 61, usage: 12.8, share_cut: 0.246, median_pct: 0.031, shots_moved_pg: -9.4 },
       { usage_third: 2, players: 61, usage: 18.2, share_cut: 0.361, median_pct: -0.012, shots_moved_pg: -17.8 },
       { usage_third: 3, players: 60, usage: 24.9, share_cut: 0.483, median_pct: -0.044, shots_moved_pg: -31.2 }])
  ],
  stage7b: [
    { type: 'stat', items: [{ k: 'Usage premium', v: '+0.041', n: 'points per SD of usage, clustered SEs' },
                            { k: '95% interval', v: '0.012 to 0.070', n: 'by decision maker' },
                            { k: 'Without the ten games', v: '+0.036', n: 'usage measured out of sample' }] },
    T('The premium, three ways', 'The extra value a player acts as if his own shot carries, per standard deviation of usage, from the conditional logit\'s usage and value coefficients (delta-method SEs).',
      [C('version', 'Version', null, 'left'), C('premium', 'Premium', '3', null, true), C('se', 'SE', '3'), C('lo', 'Low', '3'), C('hi', 'High', '3')],
      [{ version: 'Decision-level standard errors', premium: 0.041, se: 0.009, lo: 0.023, hi: 0.059 },
       { version: 'Clustered by decision maker', premium: 0.041, se: 0.015, lo: 0.012, hi: 0.070 },
       { version: 'Usage measured outside the ten games', premium: 0.036, se: 0.016, lo: 0.005, hi: 0.067 }]),
    T('Selfishness or underpricing?', 'Shots by usage third: modeled value of the shot taken against what the possession produced. A positive gap for high-usage players means the model underprices their shots, and part of the premium is not selfishness.',
      [C('usage_third', 'Usage third', 'int'), C('shots', 'Shots', 'int'), C('usage', 'Usage', '1'), C('predicted', 'Modeled', '3'), C('realized', 'Realized', '3'), C('gap', 'Gap', '3', null, true), C('se', 'SE', '3')],
      [{ usage_third: 1, shots: 452, usage: 13.1, predicted: 1.032, realized: 1.011, gap: -0.021, se: 0.052 },
       { usage_third: 2, shots: 471, usage: 18.6, predicted: 1.047, realized: 1.058, gap: 0.011, se: 0.051 },
       { usage_third: 3, shots: 497, usage: 25.2, predicted: 1.041, realized: 1.093, gap: 0.052, se: 0.049 }])
  ],
  stage7c: [
    T('Test 1 — crunch time', 'Fourth quarter or overtime, within the last minutes and points shown. If misallocation in these moments is mostly correct win-probability play, their share of the loss is the most it could explain.',
      [C('last_minutes', 'Last min', 'int'), C('within_pts', 'Within pts', 'int'), C('crunch_shots', 'Shots', 'int'), C('mis_rate_crunch', 'Mis. rate, crunch', 'pct1'), C('mis_rate_other', 'Mis. rate, other', 'pct1'), C('share_of_loss', 'Share of loss', 'pct1', null, true), C('share_of_mis', 'Share of mis.', 'pct1')],
      [[2, 3, 21, .095, .071, .024, .027], [2, 6, 34, .088, .071, .039, .041], [3, 3, 30, .1, .071, .036, .041],
       [3, 6, 49, .082, .071, .052, .055], [5, 3, 47, .085, .071, .051, .055], [5, 6, 77, .078, .071, .079, .082]]
        .map(([a, b, c, d, e, f, g]) => ({ last_minutes: a, within_pts: b, crunch_shots: c, mis_rate_crunch: d, mis_rate_other: e, share_of_loss: f, share_of_mis: g }))),
    T('Test 2 — after a make', 'The player\'s previous shot in the same game. Heavy: plus or blocked contest.',
      [C('prev_shot', 'Previous shot', null, 'left'), C('shots', 'Shots', 'int'), C('mis_rate', 'Mis. rate', 'pct1', null, true), C('mean_loss', 'Mean loss', '3'), C('shot_value', 'Shot value', '3'), C('heavy_share', 'Heavy contest', 'pct1')],
      [{ prev_shot: 'After a make', shots: 512, mis_rate: 0.078, mean_loss: 0.029, shot_value: 1.021, heavy_share: 0.241 },
       { prev_shot: 'After a miss', shots: 603, mis_rate: 0.069, mean_loss: 0.026, shot_value: 1.039, heavy_share: 0.212 }]),
    T('Test 3 — the shot clock', 'Own-shot shift by clock bin, in points, relative to over 12 seconds, against how far the value of continuing actually falls (rational shift).',
      [C('cbin', 'Shot clock', null, 'left'), C('shift', 'Shift', '3', null, true), C('se', 'SE', '3'), C('continuation', 'Continuation', '3'), C('rational_shift', 'Rational shift', '3', null, true)],
      [{ cbin: 'under 4', shift: 0.212, se: 0.061, continuation: 0.874, rational_shift: 0.187 },
       { cbin: '4 to 8', shift: 0.094, se: 0.044, continuation: 0.991, rational_shift: 0.07 },
       { cbin: '8 to 12', shift: 0.031, se: 0.039, continuation: 1.043, rational_shift: 0.018 }]),
    T('Test 4 — was the option visible?', 'Behind: more than 90 degrees from the shooter\'s line to the basket at release.',
      [C('group', 'Options', null, 'left'), C('n', 'n', 'int'), C('behind', 'Behind the shooter', 'pct1', null, true), C('median_angle', 'Median angle', '1')],
      [{ group: 'All feasible teammates', n: 5530, behind: 0.312, median_angle: 68.4 },
       { group: 'Best option, Misallocation', n: 104, behind: 0.394, median_angle: 79.1 },
       { group: 'Best option, Close call', n: 211, behind: 0.351, median_angle: 72.6 },
       { group: 'Best option, Good resolution', n: 688, behind: 0.305, median_angle: 66.9 }]),
    T('Calibration: why the obvious valuation overstates the alternatives', 'Points the possession produced regressed on the predicted value of the receiver\'s option. A calibrated valuation has slope near 1 and mean predicted near mean realized.',
      [C('version', 'Valuation', null, 'left'), C('slope', 'Slope', '3', null, true), C('se', 'SE', '3'), C('mean_pred', 'Mean predicted', '3'), C('mean_real', 'Mean realized', '3')],
      [{ version: 'Best action', slope: 0.512, se: 0.118, mean_pred: 1.241, mean_real: 1.082 },
       { version: 'Summed: what receivers actually do', slope: 0.947, se: 0.211, mean_pred: 1.094, mean_real: 1.082 }])
  ]
};
D.stages.forEach(s => { if (PANELS[s.key]) s.panels = [...(s.panels || []), ...PANELS[s.key]]; });

/* ------------------------------------------- sample Appendix C block ---- */
{
  const games = (D.sim && D.sim.games) || [];
  const tau = 1.06, z = 1.959964, G = 20;
  const comp = [
    ['(Intercept)', 'Shots per team-game', 71.0, 69.4, 0.0215],
    ['zone5Paint', 'Paint (non-RA)', 8.1, 8.6, 0.0041],
    ['zone5Mid', 'Mid-range', 8.9, 7.7, 0.0124],
    ['zone5Corner3', 'Corner 3', 7.4, 7.0, 0.0063],
    ['zone5AboveBreak3', 'Above-break 3', 19.6, 18.1, 0.0092],
    ['c2', 'Contested 2s', 14.2, 12.6, 0.0081],
    ['c3', 'Contested 3s', 9.3, 8.4, 0.0113],
    ['od2', 'Off-dribble 2s', 15.8, 14.9, 0.0052],
    ['od3', 'Off-dribble 3s', 6.1, 5.2, 0.0071]
  ].map(([term, label, tracked_pg, season_pg, coef]) =>
    ({ term, label, tracked_pg, season_pg, coef, contribution: r6(coef * (tracked_pg - season_pg)) }));
  const explained = sum(comp.map(c => c.contribution));
  const sr = scale.season_rate, tr = r4(sr + explained);
  const coverage = D.teams.filter(t => t.tracked_games > 0).map(t => ({ team: t.name, id: t.id, tracked_games: t.tracked_games }));
  const logoRows = games.map((g, i) => {
    const e = gauss(0, 0.07);
    return { gameId: g.id, match: g.label.replace(' vs ', ' – '), ten_rate: r4(tr + e), season_rate: r4(sr + 0.55 * e + gauss(0, 0.02)),
             mis_share: r4(0.089 + gauss(0, 0.004)), conf_share: r4(scale.share_conf + gauss(0, 0.012)) };
  });
  const jk = x => { const n = x.length, m = mean(x); return Math.sqrt((n - 1) / n * sum(x.map(v => (v - m) ** 2))); };
  const full = { ten_rate: tr, season_rate: sr, mis_share: 0.0894, conf_share: scale.share_conf };
  const summary = ['ten_rate', 'season_rate', 'mis_share', 'conf_share'].map(m => { const x = logoRows.map(r => r[m]);
    return { measure: m, full: full[m], jack_se: r4(jk(x)), min: Math.min(...x), max: Math.max(...x) }; });
  const sdGame = tau / Math.SQRT2 * 0.9;
  const curve = [3, 5, 10, 20, 34, 68, 153, 306].map(k => {
    const w = z * sdGame / Math.sqrt(k), ws = w * 0.62, wm = z * 0.045 / Math.sqrt(k);
    const drift = gauss(0, 0.004);
    return { games: k, draws: k >= 68 ? 100 : 200,
      ten_mean: r4(tr + drift), ten_lo: r4(tr + drift - w), ten_hi: r4(tr + drift + w),
      season_mean: r4(sr + drift * 0.6), season_lo: r4(sr - ws), season_hi: r4(sr + ws),
      mis_mean: r4(0.0894 + drift / 20), mis_lo: r4(0.0894 - wm), mis_hi: r4(0.0894 + wm) };
  });
  const tgRows = [];
  games.forEach(g => [g.home, g.away].forEach(id => { const t = D.teams.find(x => x.id === id); if (!t) return;
    const shots = Math.round(gauss(71, 5)), pred = r4(t.loss_pg * 1.12 + gauss(0, 0.05)), actual = r4(pred + gauss(0, 0.9));
    tgRows.push({ team: t.name, id, gameId: g.id, shots, actual, pred, resid: r4(actual - pred) }); }));
  D.sample = {
    fixture: true,
    rep: { components: comp, ten_measured: tr, ten_model: tr, season_rate: sr, team_games: G, shots: 1420 },
    coverage: { teams: coverage, season_teams: D.teams.length, season_team_games: totalGames },
    logo: { full, rows: logoRows, summary },
    curve,
    het: { sd_tg_mom: 0.41, sd_tg_lmer: 0.37, lrt: 2.06, p: 0.0756, sigma_e: 0.191, shots_pg: 71.0,
           sd_model: r4(Math.sqrt(mean(D.teams.map(t => (t.loss_pg - mean(D.teams.map(u => u.loss_pg))) ** 2)) * 18 / 17)),
           team_games: tgRows },
    need: { tau,
      now: [['One team, one game', 1], ['One team, two games', 2], ['League, all tracked team-games', G]]
        .map(([level, n]) => ({ level, n, half_width: r4(z * tau / Math.sqrt(n)) })),
      precision: [1, 0.75, 0.5, 0.3, 0.2].map(h => ({ half_width: h, games: Math.ceil((z * tau / h) ** 2) })),
      difference: [1.5, 1, 0.75, 0.5, 0.3].map(d => ({ difference: d, games_per_team: Math.ceil(2 * (z + 0.841621) ** 2 * tau ** 2 / d ** 2) })) }
  };
}

fs.writeFileSync(dataPath,
  '// Generated by scripts/make_fixture.py + make_fixture_sim.mjs + make_fixture_impact.mjs — SAMPLE DATA, not real results.\n' +
  'window.APP_DATA = ' + JSON.stringify(D) + ';\n');
const b = res.filter(r => r.kappa === 0.1);
console.log(`impact fixture: ${teams.length} teams, ${sum(teams.map(t => t.rows.pid.length))} options`);
console.log(`Bilbao gain at kappa 0.1: ${b.map(r => r.scenario + ' ' + r.gain_pg.toFixed(3)).join(', ')} pts/game`);
console.log(`wins per point ${wins.wins_per_pt.toFixed(3)} (R² ${wins.r2.toFixed(3)}), allocation loss ${season_rate.toFixed(2)}`);
console.log(`data.js ${(fs.statSync(dataPath).size / 1024).toFixed(0)} KB`);
