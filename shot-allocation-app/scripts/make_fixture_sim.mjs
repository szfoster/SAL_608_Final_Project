/**
 * Adds SAMPLE simulator, model and compare blocks to data.js.
 * Run after make_fixture.py:   node scripts/make_fixture_sim.mjs
 *
 * Everything here is invented so the Model, Compare and Simulator tabs can be
 * built and reviewed before export_bundle.R has a real cache/appendix.rds to read.
 * The "R baseline" is produced by engine.js itself, so the reproduction check
 * passes by construction on this data; it only means something on real data.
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

/* ------------------------------------------------------------- rng ----- */
let seed = 608;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = (m = 0, s = 1) => { const u = Math.max(rnd(), 1e-12), v = rnd();
  return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const pick = a => a[Math.floor(rnd() * a.length)];
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const r4 = v => Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null;
const r6 = v => Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null;

/* ------------------------------------------------------ constants ------ */
const M = 3.28084;
const consts = {
  FLOOR: 0.862, floor_se: 0.018, HOLD_T: 3.6, ARR_FLOOR: 2, DUNKER_D: 12,
  base_fail: 0.013, ANG_MAX: 45, h: 0.1, R: 2000, P_MIS: 0.9, P_CLOSE: 0.5, b_v: 1.4,
  HOOP_X: -40.75, R3: 6.75 * M, CORNER: (7.5 - 0.9) * M, LANE_W: 4.9 / 2 * M,
  FT_X: -14 * M + 5.8 * M, RA_R: 1.25 * M, TOP_CUT: 22.5, CORNER_CUT: 77.75,
  pass_speed: 52, react_time: 0.8, lead_dt: 0.12
};
const ZONES6 = ['Restricted area', 'Lane', 'Mid-range', 'Corner 3', 'Wing 3', 'Top 3'];
const family = { 'Restricted area': 'Interior', 'Lane': 'Interior', 'Mid-range': 'Jump',
                 'Corner 3': 'Jump', 'Wing 3': 'Jump', 'Top 3': 'Jump' };
const fgroup = { 'Restricted area': 'rim', 'Lane': 'paint', 'Mid-range': 'two',
                 'Corner 3': 'three', 'Wing 3': 'three', 'Top 3': 'three' };
const pts = { 'Restricted area': 2, 'Lane': 2, 'Mid-range': 2, 'Corner 3': 3, 'Wing 3': 3, 'Top 3': 3 };

const dstep = 0.02, dmax = 10, nG = Math.round(dmax / dstep) + 1;
const shift = {}, fr = {};
for (const z of ZONES6) {
  shift[z] = []; fr[z] = [];
  for (let i = 0; i < nG; i++) {
    const d = i * dstep;
    if (family[z] === 'Interior') {
      shift[z].push(r6(0.55 * Math.log((d + 0.6) / 3.2)));
      fr[z].push(r6(0.05 + 0.20 * Math.exp(-d / 2.5)));
    } else {
      shift[z].push(r6(0.35 * Math.log((d + 0.8) / 4.5)));
      fr[z].push(r6(0.008 + 0.05 * Math.exp(-(Math.max(d, 2) - 2) / 1.5)));
    }
  }
}
const val = { zones: ZONES6, family, fgroup, pts,
  foul: { rim: [1.35, 0.85], paint: [1.30, 0.86], two: [1.25, 0.88], three: [2.10, 0.92] },
  oreb_rate: 0.27, cont_val: 0.50, dstep, dmax, shift, fr };

/* ---------------------------------------------------- prices & skill --- */
const baseP = { 'Restricted area': 0.62, 'Lane': 0.45, 'Mid-range': 0.40,
                'Corner 3': 0.38, 'Wing 3': 0.35, 'Top 3': 0.34 };
const price = { oos: {}, ins: {} }, skill = { oos: {}, ins: {},
  tau_oos: { Jump: 0.32, Interior: 0.41 }, tau_ins: { Jump: 0.30, Interior: 0.39 } };
const lean = { Interior: { Interior: 0.05, Jump: -0.04 }, Perimeter: { Interior: -0.03, Jump: 0.04 },
               Mixed: { Interior: 0, Jump: 0 }, 'Low volume': { Interior: -0.01, Jump: -0.01 } };
for (const p of D.players) {
  const sk = (p.value_wtd - 1.06) * 0.6;
  for (const z of ZONES6) {
    const l = (lean[p.type] || lean.Mixed)[family[z]];
    const pr = clamp(baseP[z] + sk + l + gauss(0, 0.025), 0.12, 0.85);
    price.oos[`${p.pid}|${z}`] = r4(pr);
    price.ins[`${p.pid}|${z}`] = r4(clamp(pr + gauss(0, 0.012), 0.12, 0.86));
  }
  for (const f of ['Jump', 'Interior']) {
    const s = clamp(0.12 + rnd() * 0.28, 0.1, 0.45);
    skill.oos[`${p.pid}|${f}`] = r4(s);
    skill.ins[`${p.pid}|${f}`] = r4(s * 0.95);
  }
}

/* ---------------------------------------------------------- games ------ */
const T = D.teams;
const pairs = [[0, 1], [2, 3], [0, 2], [1, 3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15]];
const tracked = Object.fromEntries(T.map(t => [t.id, 0]));
const games = pairs.map(([a, b], g) => {
  tracked[T[a].id]++; tracked[T[b].id]++;
  const day = new Date(Date.UTC(2026, 0, 10 + g * 7));
  return { id: `g${g + 1}`, home: T[a].id, away: T[b].id,
           label: `${T[a].name} vs ${T[b].name}`, date: day.toISOString().slice(0, 10) };
});
T.forEach(t => { t.tracked_games = tracked[t.id]; });

const roster = {};
D.players.forEach(p => (roster[p.team_id] = roster[p.team_id] || []).push(p));
for (const k in roster) roster[k].sort((a, b) => b.att - a.att);

/* ---------------------------------------------------------- spots ------ */
const SPOTS = {
  ra: [-39.6, 1.5], lane: [-35.2, 4.0], post: [-36.0, 7.5], dunker: [-38.8, 9.4],
  elbow: [-27.8, 8.0], mid: [-30.0, 12.0], top3: [-16.8, 2.0], wing3: [-24.5, 17.8],
  corner3: [-42.2, 22.6], slot: [-20.5, 11.0]
};
const SHOT_SPOTS = {
  Interior:  ['ra', 'ra', 'lane', 'post', 'lane', 'mid'],
  Perimeter: ['wing3', 'corner3', 'top3', 'wing3', 'elbow', 'lane'],
  Mixed:     ['lane', 'wing3', 'mid', 'ra', 'top3', 'corner3'],
  'Low volume': ['wing3', 'lane', 'corner3', 'mid']
};
const MATE_SPOTS = ['corner3', 'wing3', 'top3', 'dunker', 'slot', 'post', 'elbow', 'corner3', 'wing3'];
const jitter = ([x, y], s, side) => [clamp(x + gauss(0, s), -45.5, -2), clamp(side * y + gauss(0, s), -24, 24)];

/* ---------------------------------------------------------- shots ------ */
const shots = { id: [], game: [], team: [], opp: [], pid: [], zone: [], contest: [], creation: [],
  period: [], clock: [], shot_clock: [], time_left: [], outcome: [], rest_pts: [], sx: [], sy: [],
  v_oos: [], sd_oos: [], v_ins: [], sd_ins: [], z5: [], c2: [], c3: [], od2: [], od3: [],
  involve: [] };
const pos = { shot: [], pid: [], player: [], off: [], shooter: [], x: [], y: [], x0: [], y0: [], x3: [], y3: [] };
const shotMeta = [];
const z5of = z => ({ 'Restricted area': 0, 'Lane': 1, 'Mid-range': 2, 'Corner 3': 3, 'Wing 3': 4, 'Top 3': 4 })[z];
const contestOf = d => d > 6 ? 'open' : d > 4 ? 'light' : d > 2.6 ? 'average' : d > 1.5 ? 'plus' : 'blocked';

const E0 = SAE.prepare({ consts, val, shots: { id: [] }, alts: { shot: [] }, price, skill,
  shoot: { b0: 0, bz: {}, bv: 0 }, lane: { b: [0, 0, 0], V: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] },
  arr: [0, 0], arr_int: [0, 0], arr_sigma: {}, support: {} });

let sid = 0;
games.forEach((g, gi) => {
  for (const [teamId, oppId] of [[g.home, g.away], [g.away, g.home]]) {
    const rr = roster[teamId].slice(0, 8), opp = roster[oppId].slice(0, 8);
    for (let k = 0; k < 71; k++, sid++) {
      const w = rr.map(p => p.att), tot = w.reduce((a, b) => a + b, 0);
      let u = rnd() * tot, si = 0; while (u > w[si]) u -= w[si++];
      const shooter = rr[si];
      const mates = rr.filter(p => p !== shooter).sort(() => rnd() - 0.5).slice(0, 4);
      const dfs = opp.slice().sort(() => rnd() - 0.5).slice(0, 5);
      const side = rnd() < 0.5 ? 1 : -1;
      const spotKey = pick(SHOT_SPOTS[shooter.type] || SHOT_SPOTS.Mixed);
      const [sx, sy] = jitter(SPOTS[spotKey], 1.1, side);
      const zone = E0.zoneFromXY(sx, sy);
      if (zone === 'Backcourt') { sid--; k--; continue; }

      const used = new Set([spotKey]);
      const off = [{ p: shooter, x: sx, y: sy, shooter: true }];
      mates.forEach((m, j) => {
        let key = MATE_SPOTS[(j + gi + k) % MATE_SPOTS.length];
        let tries = 0; while (used.has(key) && tries++ < 8) key = pick(MATE_SPOTS);
        used.add(key);
        const sd = (j % 2 ? -1 : 1) * (rnd() < 0.5 ? side : -side);
        const [x, y] = jitter(SPOTS[key], 1.4, sd);
        off.push({ p: m, x, y, shooter: false });
      });
      // Defenders: one per attacker, between him and the rim. A bad shot is a
      // tight contest with someone left alone.
      const bad = rnd() < 0.16;
      const leftAlone = bad ? 1 + Math.floor(rnd() * 4) : -1;
      const defs = off.map((o, j) => {
        const toH = [consts.HOOP_X - o.x, -o.y], L = Math.hypot(...toH) || 1;
        let gap = o.shooter ? (bad ? 1.3 + rnd() * 1.4 : 2.0 + rnd() * 4.5) : 3 + rnd() * 4;
        if (j === leftAlone) gap = 10 + rnd() * 6;
        const hx = o.x + toH[0] / L * gap + gauss(0, 0.6), hy = o.y + toH[1] / L * gap + gauss(0, 0.6);
        if (j === leftAlone) return { p: dfs[j], x: (hx + consts.HOOP_X) / 2, y: hy * 0.4 };
        return { p: dfs[j], x: hx, y: hy };
      });
      const closest = Math.min(...defs.map(d => Math.hypot(d.x - sx, d.y - sy)));

      const sgn = rnd() < 0.5 ? 1 : -1;
      const add = (pp, isOff, isShooter, x, y) => {
        const vx = gauss(0, 3), vy = gauss(0, 3);
        const x0 = sgn * x + gauss(0, 0.25), y0 = sgn * y + gauss(0, 0.25);
        pos.shot.push(sid); pos.pid.push(pp.pid); pos.player.push(pp.pid);
        pos.off.push(isOff ? 1 : 0); pos.shooter.push(isShooter ? 1 : 0);
        pos.x.push(r4(x)); pos.y.push(r4(y)); pos.x0.push(r4(x0)); pos.y0.push(r4(y0));
        pos.x3.push(r4(x0 + vx * 0.12)); pos.y3.push(r4(y0 + vy * 0.12));
      };
      off.forEach(o => add(o.p, true, o.shooter, o.x, o.y));
      defs.forEach(d => add(d.p, false, false, d.x, d.y));

      const period = 1 + Math.floor(rnd() * 4);
      const clock = Math.round(rnd() * 600);
      const shot_clock = Math.round(clamp(gauss(10, 5.5), 0.4, 24) * 10) / 10;
      const p_oos = price.oos[`${shooter.pid}|${zone}`], p_ins = price.ins[`${shooter.pid}|${zone}`];
      const v_o = E0.value(p_oos, zone, closest), v_i = E0.value(p_ins, zone, closest);
      const csd = skill.oos[`${shooter.pid}|${family[zone]}`];
      const dv = p => (E0.value(SAE.plogis(SAE.qlogis(p) + 0.1), zone, closest) -
                       E0.value(SAE.plogis(SAE.qlogis(p) - 0.1), zone, closest)) / 0.2;
      const three = pts[zone] === 3, contested = closest < 3.2, od = rnd() < (three ? 0.32 : 0.5);

      shots.id.push(`s${sid + 1}`); shots.game.push(g.id); shots.team.push(teamId); shots.opp.push(oppId);
      shots.pid.push(shooter.pid); shots.zone.push(zone); shots.contest.push(contestOf(closest));
      shots.creation.push(od ? 'Off the dribble' : (rnd() < 0.7 ? 'Catch and shoot' : 'No dribble'));
      shots.period.push(period); shots.clock.push(clock); shots.shot_clock.push(shot_clock);
      shots.time_left.push(Math.min(shot_clock, clock || 600));
      const made = rnd() < p_oos;
      shots.outcome.push(made ? 1 : 0);
      shots.rest_pts.push(made ? pts[zone] : (rnd() < 0.27 ? pick([0, 2, 2, 3]) : 0));
      shots.sx.push(r4(sx)); shots.sy.push(r4(sy));
      shots.v_oos.push(r6(v_o)); shots.sd_oos.push(r6(Math.abs(dv(p_oos)) * csd));
      shots.v_ins.push(r6(v_i)); shots.sd_ins.push(r6(Math.abs(dv(p_ins)) * csd * 0.95));
      shots.z5.push(z5of(zone)); shots.c2.push(contested && !three ? 1 : 0); shots.c3.push(contested && three ? 1 : 0);
      shots.od2.push(od && !three ? 1 : 0); shots.od3.push(od && three ? 1 : 0);
      shots.involve.push(pick(['Never involved', 'Never involved', 'Touched it earlier', 'Passed to the shooter']));
      shotMeta.push({ bad });
    }
  }
});

/* ------------------------------------------------------- the model ----- */
const sim = {
  consts, val, price, skill, games,
  shoot: { b0: -0.9, bv: consts.b_v,
           bz: { 'Lane': -0.25, 'Mid-range': -0.55, 'Restricted area': 0.9, 'Top 3': -0.1, 'Wing 3': -0.05 } },
  lane: { b: [-2.6, -0.85, 0.035],
          V: [[0.040, -0.006, -0.0004], [-0.006, 0.010, 0.00005], [-0.0004, 0.00005, 0.00002]] },
  arr: [1.1, 0.42], arr_int: [0.6, 0.62], arr_sigma: { Jump: 1.4, Interior: 1.15 },
  support: { Jump: [1.4, 1.0], Interior: [0.9, 0.7] },
  names: Object.fromEntries(D.players.map(p => [p.pid, p.name])),
  shots, pos, alts: { shot: [] }
};

// Alternatives' "R" features come from the engine's own geometry here.
let E = SAE.prepare(sim);
const alts = { shot: [], pid: [], player: [], def1: [], zone: [], d_h: [], pass_dist: [],
  lane_clear: [], pass_len: [], mid_clear: [], zone_priced: [], arr_priced: [], p_fail: [],
  time_ok: [], must: [], unsupported: [], p_priced: [], v_shot: [], p_sh: [], ev: [] };
for (let s = 0; s < E.shots.n; s++) {
  for (const r of E.features(s, null)) {
    const o = E.option(r, s, E.base);
    alts.shot.push(s); alts.pid.push(r.pid); alts.player.push(r.player);
    alts.def1.push(r4(r.def1)); alts.zone.push(r.zone); alts.d_h.push(r4(r.d_h));
    alts.pass_dist.push(r4(r.pass_dist)); alts.lane_clear.push(r4(r.lane_clear));
    alts.pass_len.push(r4(r.pass_len)); alts.mid_clear.push(r4(r.mid_clear));
    alts.zone_priced.push(o.zone_priced); alts.arr_priced.push(r4(o.arr));
    alts.p_fail.push(r6(o.p_fail)); alts.time_ok.push(o.time_ok ? 1 : 0); alts.must.push(o.must ? 1 : 0);
    alts.unsupported.push(o.unsupported ? 1 : 0);
    alts.p_priced.push(o.included ? r6(o.p) : null); alts.v_shot.push(o.included ? r6(o.v) : null);
    alts.p_sh.push(o.included ? r6(o.p_sh) : null); alts.ev.push(o.included ? r6(o.ev) : null);
  }
}
sim.alts = alts;
// Re-prepare from the rounded columns so the stored baseline is what the page sees.
E = SAE.prepare(sim);

/* -------------------------------------------- the season extension ----- */
sim.season = { scale_fm: 1.041, teams: T.map(t => {
  const N = Math.round(t.poss * 0.83), sh = t.zone_share;
  const twos = N * (sh.RA + sh.Paint + sh.Mid), threes = N * (sh.C3 + sh.AB3);
  return { id: t.id, name: t.name, games: t.games, poss: t.poss,
           X: [N, N * sh.Paint, N * sh.Mid, N * sh.C3, N * sh.AB3,
               twos * 0.34, threes * 0.21, twos * 0.46, threes * 0.29].map(r4) };
}) };

// calibration catches: realised possession value near the model's prediction
const cal = { zone: [], v_shot: [], rest_pts: [], catch_clock: [] };
for (let i = 0; i < 2600; i++) {
  const z = pick(ZONES6), d = Math.max(0.3, gauss(4.2, 2.2));
  const v = E.value(clamp(baseP[z] + gauss(0, 0.05), 0.1, 0.9), z, d);
  const p_sh = SAE.plogis(sim.shoot.b0 + (sim.shoot.bz[z] || 0) + sim.shoot.bv * v);
  const mu = p_sh * v + (1 - p_sh) * 0.875;
  // score 2.4 points on average when scoring, so E[rest_pts] = mu at FLOOR 0.875
  const draw = rnd() < mu / 2.4 ? pick([2, 2, 3, 2, 3]) : 0;
  cal.zone.push(z); cal.v_shot.push(r6(v)); cal.rest_pts.push(draw);
  cal.catch_clock.push(Math.round(clamp(gauss(11, 6), 0.3, 24) * 10) / 10);
}
sim.cal = cal;

/* ------------------------------------------------------- baseline ------ */
const B = E.run(E.base, { detail: true });
const add = (k, v) => (shots[k] = shots[k] || []).push(v);
B.detail.forEach(r => {
  add('loss', r6(r.loss_c)); add('p_better', r6(r.p_better)); add('best_c', r6(r.best_c));
  add('infl', r6(r.infl)); add('sd_max', r6(r.sd_max)); add('mu_max', r6(r.mu_max));
  add('best_mate', r6(r.best_mate)); add('level', r6(r.level)); add('regime', r.regime);
  add('source', r.source); add('best_pid', r.best ? r.best.pid : null);
  add('best_zone', r.best ? (r.best.dunker ? 'Dunker spot' : r.best.zone_priced) : null);
});
E = SAE.prepare(sim);

// Teams tab numbers follow the season refit so every tab tells one story.
const S0 = E.season(E.shots.loss);
S0.teams.forEach(st => {
  const t = T.find(x => x.id === st.id), half = (t.hi_pg - t.lo_pg) / 2;
  t.loss_pg = r4(st.loss_pg); t.lo_pg = r4(st.loss_pg - half); t.hi_pg = r4(st.loss_pg + half);
  t.per100 = r4(st.per100);
});
D.league.loss_pg_mean = r4(S0.league_pg);
D.league.per100_mean = r4(T.reduce((a, t) => a + t.per100 * t.poss, 0) / T.reduce((a, t) => a + t.poss, 0));
D.sim = sim;

/* ---------------------------------------------------- tracking stats --- */
const trk = {};
const bump = (pid, k) => { trk[pid] = trk[pid] || { shots: 0, flagged: 0, loss: 0, best: 0, overlooked: 0 }; trk[pid][k]++; };
B.detail.forEach((r, s) => {
  const pid = shots.pid[s];
  bump(pid, 'shots'); trk[pid].loss += r.loss_c;
  if (r.regime === 'Misallocation') bump(pid, 'flagged');
  if (r.best && r.best_alt > r.v_taken) {
    bump(r.best.pid, 'best');
    if (r.regime === 'Misallocation') bump(r.best.pid, 'overlooked');
  }
});
D.players.forEach(p => { if (trk[p.pid]) p.trk = Object.fromEntries(Object.entries(trk[p.pid]).map(([k, v]) => [k, r4(v)])); });
const ttrk = {};
B.detail.forEach((r, s) => {
  const t = shots.team[s]; ttrk[t] = ttrk[t] || { games: new Set(), shots: 0, flagged: 0, loss: 0 };
  ttrk[t].games.add(shots.game[s]); ttrk[t].shots++; ttrk[t].loss += r.loss_c;
  if (r.regime === 'Misallocation') ttrk[t].flagged++;
});
T.forEach(t => { const v = ttrk[t.id];
  if (v) t.trk = { games: v.games.size, shots: v.shots, flagged: v.flagged, loss: r4(v.loss) }; });

/* --------------------------------------------------------- model ------- */
// Shaped on the comparison Rmd's reported results, so the layout is realistic.
const metric = (model, MAE, RMSE, Correlation, R_squared, Bias, neg) =>
  ({ model, MAE, RMSE, Correlation, R_squared, Bias, Negative: neg });
D.model = {
  fixture: true,
  n_shots: 1420, n_games: 10, n_team_games: 20, zero_share: 0.779, mean_loss: 0.027, max_loss: 0.538,
  labels: { pred_naive: 'Naive baseline', pred_lm: 'Linear regression',
            pred_lm_clipped: 'Clipped linear', pred_rf: 'Random forest', pred_twopart: 'Two-part' },
  shot: [metric('pred_twopart', 0.0307, 0.0620, 0.4747, 0.2253, -0.0004, 0),
         metric('pred_rf', 0.0326, 0.0631, 0.4521, 0.1978, 0.0003, 0),
         metric('pred_lm_clipped', 0.0336, 0.0634, 0.4411, 0.1893, 0.0021, 0),
         metric('pred_lm', 0.0358, 0.0639, 0.4410, 0.1772, -0.0002, 149),
         metric('pred_naive', 0.0412, 0.0705, 0, -0.0013, 0.0001, 0)],
  team: [metric('pred_lm', 0.4540, 0.5203, 0.5525, 0.2813, -0.028, null),
         metric('pred_twopart', 0.4812, 0.5498, 0.5071, 0.1975, -0.011, null),
         metric('pred_rf', 0.4974, 0.5602, 0.4833, 0.1668, 0.031, null),
         metric('pred_lm_clipped', 0.5126, 0.5788, 0.5512, 0.1105, 0.142, null),
         metric('pred_naive', 0.5521, 0.6137, 0, 0.0001, -0.002, null)],
  team_games: Array.from({ length: 20 }, (_, i) => {
    const a = clamp(gauss(1.9, 0.62), 0.6, 3.4);
    return { game: `g${Math.floor(i / 2) + 1}`, team: T[i % 16].id, actual: r4(a),
             pred_lm: r4(1.9 + (a - 1.9) * 0.55 + gauss(0, 0.35)),
             pred_rf: r4(1.9 + (a - 1.9) * 0.45 + gauss(0, 0.38)),
             pred_twopart: r4(1.85 + (a - 1.9) * 0.5 + gauss(0, 0.37)) };
  }),
  coef: [{ term: '(Intercept)', est: 0.0168, se: 0.0040, p: 0.0000 },
         { term: 'Paint', est: 0.0291, se: 0.0068, p: 0.0000 },
         { term: 'Mid-range', est: 0.0204, se: 0.0067, p: 0.0024 },
         { term: 'Corner 3', est: -0.0118, se: 0.0071, p: 0.0973 },
         { term: 'Above break 3', est: -0.0089, se: 0.0052, p: 0.0871 },
         { term: 'Contested 2', est: 0.0245, se: 0.0049, p: 0.0000 },
         { term: 'Contested 3', est: 0.0063, se: 0.0062, p: 0.3101 },
         { term: 'Off-dribble 2', est: 0.0037, se: 0.0044, p: 0.4012 },
         { term: 'Off-dribble 3', est: 0.0021, se: 0.0060, p: 0.7262 }],
  r2: 0.209, adj_r2: 0.205,
  importance: [{ term: 'Shot location', v: 38.4 }, { term: 'Contested 2', v: 21.7 },
               { term: 'Off-dribble 2', v: 6.2 }, { term: 'Contested 3', v: 4.9 },
               { term: 'Off-dribble 3', v: 2.3 }],
  hist: [{ lo: 0, hi: 0.025, n: 1174 }, { lo: 0.025, hi: 0.05, n: 63 }, { lo: 0.05, hi: 0.1, n: 79 },
         { lo: 0.1, hi: 0.2, n: 66 }, { lo: 0.2, hi: 0.3, n: 24 }, { lo: 0.3, hi: 0.6, n: 14 }]
};

fs.writeFileSync(dataPath,
  '// Generated by scripts/make_fixture.py + make_fixture_sim.mjs — SAMPLE DATA, not real results.\n' +
  'window.APP_DATA = ' + JSON.stringify(D) + ';\n');
const mis = B.summary.counts.Misallocation;
console.log(`sim fixture: ${E.shots.n} shots, ${E.alts.n} alternatives, ${E.pos.n} player positions`);
console.log(`baseline: mean loss ${B.summary.mean.toFixed(4)}, zero ${(100 * B.summary.zero).toFixed(1)}%,` +
            ` misallocation ${mis} (${(100 * mis / E.shots.n).toFixed(1)}%), league ${S0.league_pg.toFixed(3)} pts/team-game`);
console.log(`data.js ${(fs.statSync(dataPath).size / 1024).toFixed(0)} KB`);
