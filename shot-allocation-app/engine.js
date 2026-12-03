/* =============================================================================
 * engine.js — Stage 5 of the shot allocation pipeline, in the browser
 * =============================================================================
 *
 * A line-for-line port of run_stage5_v2() and the Stage 4 feature builders,
 * driven entirely by the tables export_bundle.R writes into APP_DATA.sim.
 * Nothing here is fitted: every model arrives as coefficients or a lookup grid.
 *
 * R semantics are kept where they change results:
 *   - max() over a shot's options is NA if any option is NA
 *   - pmax(best_mate, hold, na.rm = TRUE) ignores a missing side
 *   - filter(time_ok) and filter(!is.na(p_priced)) drop rows, they do not zero them
 *   - case_when() treats an NA condition as FALSE
 *
 * The one deliberate difference is the random stream. R draws with set.seed(608);
 * here every option gets its own seeded stream keyed on (shot, player), so the
 * same option sees the same draws whatever else changes. Moving a slider then
 * changes results only through the parameter, never through Monte Carlo noise.
 *
 * Loaded by index.html (browser) and scripts/check_data.mjs (Node).
 * ========================================================================== */
(function (G) {
"use strict";

/* ------------------------------------------------------------------ maths */
const plogis = x => 1 / (1 + Math.exp(-x));
const qlogis = p => Math.log(p / (1 - p));
const fin = v => typeof v === "number" && Number.isFinite(v);

// Complementary error function, Numerical Recipes erfcc: |rel err| < 1.2e-7.
function erfc(x) {
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 +
    t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 +
    t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
const pnorm = x => 0.5 * erfc(-x / Math.SQRT2);

// mulberry32 — small, fast, good enough for Monte Carlo draws.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash3(a, b, c) {
  let h = 2166136261 >>> 0;
  for (const v of [a | 0, b | 0, c | 0]) {
    h ^= v & 0xff;          h = Math.imul(h, 16777619);
    h ^= (v >>> 8) & 0xff;  h = Math.imul(h, 16777619);
    h ^= (v >>> 16) & 0xff; h = Math.imul(h, 16777619);
    h ^= (v >>> 24) & 0xff; h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function strHash(s) {
  let h = 2166136261 >>> 0;
  s = String(s);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/* --------------------------------------------------------------- helpers */
// JSON null -> NaN. Never let a missing value become 0.
const toNum = a => Float64Array.from(a || [], v => (v === null || v === undefined) ? NaN : +v);
const toBool = a => Uint8Array.from(a || [], v => v ? 1 : 0);

/* ============================================================= prepare === */
function prepare(sim) {
  if (!sim) throw new Error("APP_DATA.sim is missing");
  const C = sim.consts, V = sim.val;

  /* ---- valuation: value_at() from the (zone, d) grid -------------------- */
  const grid = {};
  for (const z of V.zones) grid[z] = { s: Float64Array.from(V.shift[z]), f: Float64Array.from(V.fr[z]) };
  const step = V.dstep, dmax = V.dmax;

  function interp(arr, d) {
    const x = Math.min(Math.max(d, 0), dmax) / step;
    const i = Math.floor(x);
    if (i >= arr.length - 1) return arr[arr.length - 1];
    return arr[i] + (arr[i + 1] - arr[i]) * (x - i);
  }
  function value(p, zone, d) {
    const g = grid[zone];
    if (!g || !fin(p) || !fin(d)) return NaN;
    const shift = interp(g.s, d), fr = interp(g.f, d);
    const fx = V.foul[V.fgroup[zone]];
    const pd = plogis(qlogis(Math.min(Math.max(p, 0.01), 0.99)) + shift);
    const fmiss = fr * fx[1];
    return V.pts[zone] * pd * (1 - fmiss) + fr * fx[0] +
           (1 - fmiss) * (1 - pd) * V.oreb_rate * V.cont_val;
  }

  /* ---- geometry: zone_from_xy() and the lane features ------------------- */
  const R2D = 180 / Math.PI;
  function zoneFromXY(x, y) {
    if (x > 0) return "Backcourt";
    const dx = x - C.HOOP_X, dh = Math.hypot(dx, y), ay = Math.abs(y);
    const ang = Math.abs(Math.atan2(y, dx)) * R2D;
    const three = ay >= C.CORNER || dh >= C.R3;
    if (three && ang >= C.CORNER_CUT) return "Corner 3";
    if (three && ang <= C.TOP_CUT)    return "Top 3";
    if (three)                        return "Wing 3";
    if (dh <= C.RA_R)                 return "Restricted area";
    if (ay <= C.LANE_W && x <= C.FT_X) return "Lane";
    return "Mid-range";
  }

  /* ---- columnar tables ---------------------------------------------------- */
  const S = sim.shots, A = sim.alts, P = sim.pos;
  const nS = S.id.length;
  const shots = {
    n: nS, id: S.id, game: S.game, team: S.team, pid: S.pid, zone: S.zone,
    time_left: toNum(S.time_left), sx: toNum(S.sx), sy: toNum(S.sy),
    v_oos: toNum(S.v_oos), sd_oos: toNum(S.sd_oos),
    v_ins: toNum(S.v_ins), sd_ins: toNum(S.sd_ins),
    z5: toNum(S.z5), c2: toNum(S.c2), c3: toNum(S.c3), od2: toNum(S.od2), od3: toNum(S.od3),
    loss: toNum(S.loss), p_better: toNum(S.p_better), level: toNum(S.level),
    best_mate: toNum(S.best_mate), infl: toNum(S.infl)
  };
  const idx = new Map(); S.id.forEach((v, i) => idx.set(String(v), i));

  const alts = {
    n: A.shot.length, shot: Int32Array.from(A.shot), pid: A.pid, player: A.player,
    def1: toNum(A.def1), zone: A.zone, d_h: toNum(A.d_h), pass_dist: toNum(A.pass_dist),
    lane_clear: toNum(A.lane_clear), pass_len: toNum(A.pass_len), mid_clear: toNum(A.mid_clear),
    // R's own derived values, used only for the reproduction check
    v_shot: toNum(A.v_shot), ev: toNum(A.ev), p_priced: toNum(A.p_priced),
    arr_priced: toNum(A.arr_priced), zone_priced: A.zone_priced, p_fail: toNum(A.p_fail)
  };
  const altsBy = Array.from({ length: nS }, () => []);
  for (let i = 0; i < alts.n; i++) altsBy[alts.shot[i]].push(i);

  const pos = P ? {
    n: P.shot.length, shot: Int32Array.from(P.shot), pid: P.pid, player: P.player,
    off: toBool(P.off), shooter: toBool(P.shooter),
    x: toNum(P.x), y: toNum(P.y), x0: toNum(P.x0), y0: toNum(P.y0),
    x3: toNum(P.x3), y3: toNum(P.y3)
  } : null;
  const posBy = Array.from({ length: nS }, () => []);
  if (pos) for (let i = 0; i < pos.n; i++) posBy[pos.shot[i]].push(i);

  // Tracking coordinates are raw; event coordinates are normalised so the
  // offence attacks the left hoop. Infer the reflection per shot.
  const trkSign = new Int8Array(nS).fill(1);
  if (pos) for (let s = 0; s < nS; s++) {
    let ep = 0, em = 0, n = 0;
    for (const i of posBy[s]) {
      if (!fin(pos.x[i]) || !fin(pos.x0[i])) continue;
      ep += Math.hypot(pos.x0[i] - pos.x[i], pos.y0[i] - pos.y[i]);
      em += Math.hypot(-pos.x0[i] - pos.x[i], -pos.y0[i] - pos.y[i]);
      n++;
    }
    if (n && em < ep) trkSign[s] = -1;
  }

  const priceMap = { oos: new Map(), ins: new Map() };
  for (const k of ["oos", "ins"]) for (const key in (sim.price[k] || {})) priceMap[k].set(key, sim.price[k][key]);
  const skillMap = { oos: new Map(), ins: new Map() };
  for (const k of ["oos", "ins"]) for (const key in (sim.skill[k] || {})) skillMap[k].set(key, sim.skill[k][key]);
  const tau = { oos: sim.skill.tau_oos, ins: sim.skill.tau_ins };

  const SH = sim.shoot, LN = sim.lane, SUP = sim.support;
  // m_shoot: zone, the shot's value and openness, log(1 + def1); data written
  // before openness was in the model has no bo, and the term drops out
  const SH_BO = fin(SH.bo) ? SH.bo : 0;
  const openness = d1 => (fin(d1) ? Math.log1p(d1) : 0);

  /* ---- feasibility geometry from the event positions at the shot --------
   *   n_def4  defenders within 4 ft of the receiver: Stage 5's rim rule
   *   lane_e  closest defender to the straight passing line, middle 80% of
   *           it: an audit only, not in the Rmd (off by default)
   * ------------------------------------------------------------------------ */
  function audit(sx, sy, rx, ry, defs) {
    let n4 = 0, lane = Infinity;
    const ux = rx - sx, uy = ry - sy, L2 = ux * ux + uy * uy;
    for (const d of defs) {
      if (Math.hypot(d.x - rx, d.y - ry) < 4) n4++;
      if (L2 > 0) {
        const t = ((d.x - sx) * ux + (d.y - sy) * uy) / L2;
        if (t > 0.1 && t < 0.9) lane = Math.min(lane, Math.abs((d.x - sx) * uy - (d.y - sy) * ux) / Math.sqrt(L2));
      }
    }
    return { n_def4: n4, lane_e: Number.isFinite(lane) ? lane : 30 };
  }
  const auditMap = new Map();          // "shot|player" -> {n_def4, lane_e}
  if (pos) for (let s = 0; s < nS; s++) {
    const defs = posBy[s].filter(i => !pos.off[i] && fin(pos.x[i])).map(i => ({ x: pos.x[i], y: pos.y[i] }));
    const sx = shots.sx[s], sy = shots.sy[s];
    for (const i of posBy[s]) {
      if (!pos.off[i] || pos.shooter[i] || !fin(pos.x[i])) continue;
      auditMap.set(s + "|" + pos.player[i], audit(sx, sy, pos.x[i], pos.y[i], defs));
    }
  }

  /* ---- features from positions (the sandbox path) ----------------------- */
  // moves: Map(playerId -> [dx, dy]) in event coordinates.
  function features(si, moves) {
    const ids = posBy[si];
    const mv = id => (moves && moves.get(String(id))) || null;
    const sgn = trkSign[si];
    const P2 = ids.map(i => {
      const m = mv(pos.player[i]);
      const dx = m ? m[0] : 0, dy = m ? m[1] : 0;
      return {
        i, player: pos.player[i], pid: pos.pid[i], off: !!pos.off[i], shooter: !!pos.shooter[i],
        x: pos.x[i] + dx, y: pos.y[i] + dy,
        x0: pos.x0[i] + sgn * dx, y0: pos.y0[i] + sgn * dy,
        x3: pos.x3[i] + sgn * dx, y3: pos.y3[i] + sgn * dy
      };
    });
    const sx = shots.sx[si], sy = shots.sy[si];
    const defE = P2.filter(p => !p.off && fin(p.x));
    const defT = P2.filter(p => !p.off && fin(p.x0));
    const shooterT = P2.find(p => p.shooter && fin(p.x0));

    const rows = [];
    for (const p of P2) {
      if (!p.off || p.shooter || !fin(p.x)) continue;
      const dd = defE.map(d => Math.hypot(p.x - d.x, p.y - d.y)).sort((a, b) => a - b);
      const zone = zoneFromXY(p.x, p.y);
      if (zone === "Backcourt") continue;
      const row = {
        player: p.player, pid: p.pid,
        def1: dd.length ? dd[0] : NaN, def2: dd.length > 1 ? dd[1] : NaN,
        zone, d_h: Math.hypot(p.x - C.HOOP_X, p.y),
        pass_dist: Math.hypot(p.x - sx, p.y - sy),
        lane_clear: NaN, pass_len: NaN, mid_clear: 30, x: p.x, y: p.y
      };
      Object.assign(row, audit(sx, sy, p.x, p.y, defE));
      if (shooterT && fin(p.x0)) {
        const px = shooterT.x0, py = shooterT.y0;
        const t_arr = Math.hypot(p.x0 - px, p.y0 - py) / C.pass_speed;
        const vx = fin(p.x3) ? (p.x3 - p.x0) / C.lead_dt * t_arr : 0;
        const vy = fin(p.y3) ? (p.y3 - p.y0) / C.lead_dt * t_arr : 0;
        const tx = p.x0 + vx, ty = p.y0 + vy;
        const ux = tx - px, uy = ty - py, L2 = ux * ux + uy * uy;
        row.pass_len = Math.sqrt(L2);
        let lane = Infinity, mid = Infinity;
        for (const d of defT) {
          const t = ((d.x0 - px) * ux + (d.y0 - py) * uy) / L2;
          if (t > 0.1) {
            const tc = Math.min(Math.max(t, 0), 1);
            lane = Math.min(lane, Math.hypot(d.x0 - (px + tc * ux), d.y0 - (py + tc * uy)));
          }
          if (t > 0.15 && t < 0.85)
            mid = Math.min(mid, Math.abs((d.x0 - px) * uy - (d.y0 - py) * ux) / Math.sqrt(L2));
        }
        row.lane_clear = Number.isFinite(lane) ? lane : 30;
        row.mid_clear  = Number.isFinite(mid)  ? mid  : 30;
      }
      rows.push(row);
    }
    return rows;
  }

  // The same rows, built from R's exported features instead of positions.
  function baseRows(si) {
    return altsBy[si].map(i => ({
      player: alts.player[i], pid: alts.pid[i], def1: alts.def1[i], zone: alts.zone[i],
      d_h: alts.d_h[i], pass_dist: alts.pass_dist[i], lane_clear: alts.lane_clear[i],
      pass_len: alts.pass_len[i], mid_clear: fin(alts.mid_clear[i]) ? alts.mid_clear[i] : 30,
      _i: i,
      ...(auditMap.get(si + "|" + alts.player[i]) || { n_def4: NaN, lane_e: NaN })
    }));
  }

  /* ---- scoring: run_stage5_v2() for one shot ---------------------------- */
  const base = {
    FLOOR: C.FLOOR, HOLD_T: C.HOLD_T, ARR_FLOOR: C.ARR_FLOOR, DUNKER_D: C.DUNKER_D,
    pfail: 1, prices: "oos", support: true, infl: true, R: 1000, seed: 608,
    P_MIS: C.P_MIS, P_CLOSE: C.P_CLOSE,
    // feasibility rules. minPass and rimMaxDef4 are Stage 5's (on by default,
    // from consts); maxShotD and laneMin are audits only, off by default.
    minPass: fin(C.MIN_PASS) ? C.MIN_PASS : 0,
    rimMaxDef4: fin(C.MAX_RIM_DEF4) ? C.MAX_RIM_DEF4 : Infinity,
    maxShotD: fin(C.MAX_SHOT_D) ? C.MAX_SHOT_D : Infinity,
    laneMin: 0
  };

  // Lane model: logit = b0 + b1 log(lane_clear + .5) + b2 pass_len, se via vcov.
  function laneFit(lc, pl) {
    const x = [1, Math.log(lc + 0.5), pl], b = LN.b, Vc = LN.V;
    let fit = 0, q = 0;
    for (let j = 0; j < 3; j++) {
      fit += b[j] * x[j];
      for (let k = 0; k < 3; k++) q += x[j] * Vc[j][k] * x[k];
    }
    return { fit, se: Math.sqrt(Math.max(q, 0)) };
  }

  function option(row, si, prm) {
    const dunker = row.zone === "Mid-range" && row.d_h <= prm.DUNKER_D;
    const zp = dunker ? "Lane" : row.zone;
    const fam = V.family[zp];
    const arr_rule = sim.arr[0] + sim.arr[1] * row.def1;
    const arr_int  = sim.arr_int[0] + sim.arr_int[1] * row.def1;
    const arr = fam === "Interior" ? Math.min(row.def1, arr_int)
                                   : Math.min(row.def1, Math.max(arr_rule, prm.ARR_FLOOR));
    const pass_time = row.pass_dist / C.pass_speed;
    const tl = shots.time_left[si];
    const time_ok = tl >= pass_time + C.react_time;
    const must = (tl - pass_time) < prm.HOLD_T;
    const sup = SUP[fam];
    const unsupported = sup ? (row.def1 < sup[0] || row.mid_clear < sup[1]) : false;

    const lf = laneFit(row.lane_clear, row.pass_len);
    const p_int = plogis(lf.fit);
    const p_fail = prm.pfail * p_int + C.base_fail;
    const psd = prm.pfail * lf.se * p_int * (1 - p_int);

    const o = { player: row.player, pid: row.pid, zone: row.zone, zone_priced: zp, dunker, fam,
                def1: row.def1, arr, pass_time, time_ok, must, unsupported, lane_clear: row.lane_clear,
                pass_len: row.pass_len, p_fail, included: false, reason: "",
                pass_dist: row.pass_dist, n_def4: row.n_def4, lane_e: row.lane_e };

    if (!time_ok) { o.reason = "no time for the pass"; return o; }
    if (prm.support && unsupported) { o.reason = "outside observed passes"; return o; }
    if (prm.minPass > 0 && row.pass_dist < prm.minPass) { o.reason = "too close to the shooter"; return o; }
    if (zp === "Restricted area" && fin(row.n_def4) && row.n_def4 > prm.rimMaxDef4) { o.reason = "rim catch in heavy traffic"; return o; }
    if (fin(prm.maxShotD) && row.d_h > prm.maxShotD) { o.reason = "beyond shooting range"; return o; }
    if (prm.laneMin > 0 && fin(row.lane_e) && row.lane_e < prm.laneMin) { o.reason = "defender on the passing line"; return o; }
    const p = priceMap[prm.prices].get(row.pid + "|" + zp);
    if (p === undefined || p === null) { o.reason = "no price for this zone"; return o; }

    const v = value(p, zp, arr);
    const p_sh = must ? 1 : plogis(SH.b0 + (SH.bz[zp] || 0) + SH.bv * v + SH_BO * openness(row.def1));
    const v_sum = p_sh * v + (1 - p_sh) * prm.FLOOR;
    const ev = (1 - p_fail) * v_sum, keep = 1 - p_fail;

    let cs = skillMap[prm.prices].get(row.pid + "|" + fam);
    if (cs === undefined || cs === null || !fin(cs)) cs = tau[prm.prices][fam];
    const h = C.h, lp = qlogis(p);
    const dvs = (value(plogis(lp + h), zp, arr) - value(plogis(lp - h), zp, arr)) / (2 * h);
    const lo = Math.max(arr - 0.5, 0.1);
    const dvd = (value(p, zp, arr + 0.5) - value(p, zp, lo)) / ((arr + 0.5) - lo);
    const mult = p_sh + (v - prm.FLOOR) * p_sh * (1 - p_sh) * SH.bv;
    const sd = Math.sqrt((mult * dvs * cs * keep) ** 2 +
                         (mult * dvd * sim.arr_sigma[fam] * keep) ** 2 +
                         (v_sum * psd) ** 2);

    Object.assign(o, { included: true, p, v, p_sh, v_sum, ev, sd, cond_sd: cs });
    return o;
  }

  const buf = new Float64Array(8192);
  const zb  = new Float64Array(8192);
  function normals(n, seed) {
    const u = mulberry32(seed);
    for (let i = 0; i < n; i += 2) {
      let u1 = u(); if (u1 < 1e-300) u1 = 1e-300;
      const r = Math.sqrt(-2 * Math.log(u1)), th = 2 * Math.PI * u();
      zb[i] = r * Math.cos(th);
      if (i + 1 < n) zb[i + 1] = r * Math.sin(th);
    }
  }

  function scoreShot(si, rows, prm) {
    prm = prm || base;
    const R = Math.min(prm.R | 0, buf.length);
    const v_taken  = prm.prices === "ins" ? shots.v_ins[si]  : shots.v_oos[si];
    const sd_taken = prm.prices === "ins" ? shots.sd_ins[si] : shots.sd_oos[si];
    const opts = rows.map(r => option(r, si, prm));
    const inc = opts.filter(o => o.included);

    let best_mate = inc.length ? -Infinity : NaN, bestOpt = null;
    for (const o of inc) {
      if (!fin(o.ev)) { best_mate = NaN; bestOpt = null; break; }
      if (o.ev > best_mate) { best_mate = o.ev; bestOpt = o; }
    }
    const tl = shots.time_left[si];
    const hold = tl >= prm.HOLD_T ? prm.FLOOR : NaN;
    const cand = [best_mate, hold].filter(fin);
    const best_alt = cand.length ? Math.max(...cand) : NaN;
    const source = !fin(best_alt) ? "none"
                 : (fin(hold) && hold >= (fin(best_mate) ? best_mate : -Infinity)) ? "hold" : "teammate";
    const loss_raw = fin(best_alt - v_taken) ? Math.max(best_alt - v_taken, 0) : 0;

    // Monte Carlo over every option, with one seeded stream per option.
    const mc = inc.map(o => ({ mu: o.ev, s: o.sd, key: strHash(o.player) }));
    if (fin(hold)) mc.push({ mu: hold, s: C.floor_se, key: 0 });
    let mu_max = NaN, infl = NaN, sd_max = NaN;
    if (mc.length) {
      mu_max = -Infinity;
      for (const m of mc) { if (!fin(m.mu)) { mu_max = NaN; break; } if (m.mu > mu_max) mu_max = m.mu; }
      if (fin(mu_max)) {
        buf.fill(-Infinity, 0, R);
        const sk = strHash(shots.id[si]);
        for (const m of mc) {
          normals(R, hash3(sk, m.key, prm.seed));
          const s = fin(m.s) ? m.s : NaN;
          for (let r = 0; r < R; r++) { const d = m.mu + s * zb[r]; if (d > buf[r] || d !== d) buf[r] = d; }
        }
        let sum = 0; for (let r = 0; r < R; r++) sum += buf[r];
        const mean = sum / R;
        let ss = 0; for (let r = 0; r < R; r++) ss += (buf[r] - mean) ** 2;
        infl = mean - mu_max; sd_max = Math.sqrt(ss / (R - 1));
      }
    }
    const adj = prm.infl ? infl : 0;
    const best_c = fin(mu_max) && fin(adj) ? mu_max - adj : NaN;
    const gap_c = best_c - v_taken;
    const loss_c = fin(gap_c) ? Math.max(gap_c, 0) : 0;
    const p_better = !fin(best_c) ? 0 : pnorm(gap_c / Math.sqrt(sd_max * sd_max + sd_taken * sd_taken));
    const lm = fin(best_mate - adj) ? best_mate - adj : -Infinity;
    const level = fin(v_taken) ? Math.max(v_taken, lm) : NaN;

    return { si, v_taken, sd_taken, opts, best_mate, best: bestOpt, hold, best_alt, source,
             loss_raw, mu_max, infl, sd_max, best_c, gap_c, loss_c, p_better, level,
             regime: regime(p_better, level, prm) };
  }

  function regime(p, level, prm) {
    if (p > prm.P_MIS)   return "Misallocation";
    if (p > prm.P_CLOSE) return "Close call";
    if (level < prm.FLOOR) return "Forced resolution";
    return "Good resolution";
  }

  /* ---- full run --------------------------------------------------------- */
  function run(prm, opts) {
    prm = Object.assign({}, base, prm || {});
    const keepDetail = opts && opts.detail;
    const loss = new Float64Array(nS), pb = new Float64Array(nS), lvl = new Float64Array(nS);
    const reg = new Array(nS), detail = keepDetail ? new Array(nS) : null;
    for (let s = 0; s < nS; s++) {
      const r = scoreShot(s, baseRows(s), prm);
      loss[s] = r.loss_c; pb[s] = r.p_better; lvl[s] = r.level; reg[s] = r.regime;
      if (detail) detail[s] = r;
    }
    return { prm, loss, p_better: pb, level: lvl, regime: reg, detail, summary: summarise(loss, reg),
             season: season(loss) };
  }

  function summarise(loss, reg) {
    const counts = { "Good resolution": 0, "Close call": 0, "Misallocation": 0, "Forced resolution": 0 };
    let tot = 0, zero = 0;
    for (let i = 0; i < loss.length; i++) { tot += loss[i]; if (loss[i] === 0) zero++; counts[reg[i]]++; }
    const games = new Set(shots.game).size || 1;
    return { shots: loss.length, total: tot, mean: tot / Math.max(loss.length, 1),
             zero: zero / Math.max(loss.length, 1), counts,
             per_team_game: tot / (games * 2) };
  }

  /* ---- Stage 8 season extension, refit on new losses -------------------- */
  // lm(loss_c ~ zone5 + c2 + c3 + od2 + od3): intercept, four zone dummies
  // (RA is the reference), then the four creation/contest indicators.
  function season(loss) {
    const SE = sim.season; if (!SE) return null;
    const p = 9, XtX = Array.from({ length: p }, () => new Float64Array(p)), Xty = new Float64Array(p);
    const x = new Float64Array(p);
    for (let s = 0; s < nS; s++) {
      const z = shots.z5[s];
      const c2 = shots.c2[s], c3 = shots.c3[s], o2 = shots.od2[s], o3 = shots.od3[s];
      if (![z, c2, c3, o2, o3, loss[s]].every(fin)) continue;   // na.omit
      x.fill(0); x[0] = 1; if (z >= 1) x[z] = 1;
      x[5] = c2; x[6] = c3; x[7] = o2; x[8] = o3;
      for (let j = 0; j < p; j++) { Xty[j] += x[j] * loss[s]; for (let k = 0; k < p; k++) XtX[j][k] += x[j] * x[k]; }
    }
    const b = solve(XtX, Xty);
    if (!b) return null;
    const teams = SE.teams.map(t => {
      let e = 0; for (let j = 0; j < p; j++) e += t.X[j] * b[j];
      e *= SE.scale_fm;
      return { id: t.id, name: t.name, games: t.games, poss: t.poss,
               exp_loss: e, loss_pg: e / t.games, per100: e / t.poss * 100 };
    });
    const g = teams.reduce((a, t) => a + t.games, 0);
    return { coef: b, teams, league_pg: teams.reduce((a, t) => a + t.exp_loss, 0) / g };
  }
  function solve(A, y) {            // Gaussian elimination with partial pivoting
    const n = y.length, M = A.map((r, i) => [...r, y[i]]);
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-12) return null;
      [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) {
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  }

  /* ---- calibration: predicted catch value vs what the catches produced --- */
  function calibrate(prm) {
    prm = Object.assign({}, base, prm || {});
    const K = sim.cal; if (!K || !K.zone || !K.zone.length) return null;
    const vs = toNum(K.v_shot), rp = toNum(K.rest_pts), d1 = toNum(K.def1 || []);
    const rows = [];
    for (let i = 0; i < K.zone.length; i++) {
      if (!fin(vs[i]) || !fin(rp[i])) continue;
      const p_sh = plogis(SH.b0 + (SH.bz[K.zone[i]] || 0) + SH.bv * vs[i] + SH_BO * openness(d1[i]));
      rows.push({ pred: p_sh * vs[i] + (1 - p_sh) * prm.FLOOR, real: rp[i] });
    }
    if (!rows.length) return null;
    const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
    const pred = mean(rows.map(r => r.pred)), real = mean(rows.map(r => r.real));
    const sd = Math.sqrt(rows.reduce((s, r) => s + (r.real - real) ** 2, 0) / (rows.length - 1));
    rows.sort((a, b) => a.pred - b.pred);
    const bins = [];
    for (let b = 0; b < 5; b++) {
      const lo = Math.floor(b * rows.length / 5), hi = Math.floor((b + 1) * rows.length / 5);
      const sl = rows.slice(lo, hi);
      const rr = sl.map(r => r.real), m = mean(rr);
      const s = Math.sqrt(rr.reduce((a, v) => a + (v - m) ** 2, 0) / Math.max(rr.length - 1, 1));
      bins.push({ n: sl.length, pred: mean(sl.map(r => r.pred)), real: m, se: s / Math.sqrt(sl.length) });
    }
    return { n: rows.length, pred, real, se: sd / Math.sqrt(rows.length), bins };
  }

  return {
    sim, C, shots, alts, pos, altsBy, posBy, trkSign, idx, base,
    value, zoneFromXY, features, baseRows, option, scoreShot, regime, run, season, calibrate,
    names: sim.names || {}
  };
}

/* =============================================================================
 * Stage 8 reallocation optimizer — optimize_bounded() and team_points()
 * =============================================================================
 * Driven by APP_DATA.impact. A port of the Rmd's greedy reallocation: hand out
 * a team's season shots one at a time, each to the option whose next shot is
 * worth most, where a player's shots lose value as his volume rises past his
 * actual volume (kappa), no player goes past usage_cap times his actual
 * volume, and zone totals stay inside the scenario's bounds.
 *
 * R semantics kept:
 *   - which.max() takes the FIRST of tied rows, so rows keep opts_season's order
 *   - which.max() skips NA but not -Inf; an all -Inf vector returns row 1
 *   - zones are visited in tapply()'s order (sorted names) in phase 1
 *   - mv is (kappa * (2 S - S0)) / S0, in that order, so ties break identically
 *   - 0 * NA is NA: a team with an unpriced option has no total, as in R
 * ========================================================================== */
function prepareImpact(I) {
  const C = I.consts || {};
  const KCAP = C.usage_cap != null ? C.usage_cap : 1.5;
  const ZMULT = C.zone_mult != null ? C.zone_mult : 1.2;
  const peer = {};
  (I.peer || []).forEach(p => { peer[p.zone] = p; });
  const teams = I.teams || [];
  const byId = Object.fromEntries(teams.map(t => [t.id, t]));
  const cache = new Map();

  function frame(id, prices) {
    prices = prices === "value_mk" ? "value_mk" : "value";
    const key = id + "|" + prices;
    if (cache.has(key)) return cache.get(key);
    const t = byId[id];
    if (!t) return null;
    const R = t.rows, V = R[prices] || R.value;
    // player_opt_mk drops options without a makes-only price before anything else
    const keep = [];
    for (let j = 0; j < R.pid.length; j++)
      if (prices === "value" || fin(V[j])) keep.push(j);
    const n = keep.length;
    const pIndex = new Map(), pids = [], pk = new Int32Array(n);
    const zoneNames = [...new Set(keep.map(j => R.zone[j]))].sort();
    const zIndex = new Map(zoneNames.map((z, k) => [z, k]));
    const zi = new Int32Array(n), att = new Float64Array(n), value = new Float64Array(n);
    const zone = [], fam = [];
    keep.forEach((j, i) => {
      const p = String(R.pid[j]);
      if (!pIndex.has(p)) { pIndex.set(p, pids.length); pids.push(p); }
      pk[i] = pIndex.get(p);
      zi[i] = zIndex.get(R.zone[j]);
      att[i] = R.att[j];
      value[i] = fin(V[j]) ? V[j] : NaN;
      zone.push(R.zone[j]); fam.push(R.fam ? R.fam[j] : null);
    });
    const S0 = new Float64Array(pids.length), z = new Float64Array(zoneNames.length);
    let total = 0;
    for (let i = 0; i < n; i++) { S0[pk[i]] += att[i]; z[zi[i]] += att[i]; total += att[i]; }
    const f = { id, name: t.name, games: t.games, prices, n, pids, pk, zoneNames, zi, zone, fam,
                att, value, S0, z, total };
    cache.set(key, f);
    return f;
  }

  function bounds(f, scenario, zoneMult) {
    const nz = f.zoneNames.length, lo = new Float64Array(nz), hi = new Float64Array(nz);
    let missing = [];
    for (let k = 0; k < nz; k++) {
      const zk = f.z[k], p = peer[f.zoneNames[k]];
      if (scenario === "who") { lo[k] = zk; hi[k] = zk; }
      else if (scenario === "peer") {
        if (!p) { missing.push(f.zoneNames[k]); lo[k] = 0; hi[k] = Infinity; }
        else { lo[k] = Math.min(p.lo * f.total, zk); hi[k] = Math.max(p.hi * f.total, zk); }
      } else { lo[k] = 0; hi[k] = zk * zoneMult; }
    }
    return { lo, hi, missing };
  }

  function optimize(f, kappa, b, usageCap) {
    const n = f.n, np = f.pids.length;
    const s = new Float64Array(n), Si = new Float64Array(np), zuse = new Float64Array(f.zoneNames.length);
    const cap = new Float64Array(np);
    for (let p = 0; p < np; p++) cap[p] = usageCap * f.S0[p];
    let count = 0, stalled = false;
    const add = elig => {
      let best = -1, bv = 0;
      for (let j = 0; j < n; j++) {
        const p = f.pk[j];
        let mv;
        if (elig(j) && Si[p] < cap[p]) {
          mv = f.value[j] - (kappa * (2 * Si[p] - f.S0[p])) / f.S0[p];
          if (mv !== mv) continue;                       // NA: which.max skips it
        } else mv = -Infinity;
        if (best < 0 || mv > bv) { best = j; bv = mv; }
      }
      if (best < 0) return -1;
      s[best]++; Si[f.pk[best]]++; zuse[f.zi[best]]++; count++;
      return best;
    };
    // phase 1: each zone's minimum
    for (let k = 0; k < f.zoneNames.length; k++) {
      const target = Math.floor(b.lo[k]);
      while (zuse[k] < target) {
        const before = zuse[k];
        if (add(j => f.zi[j] === k) < 0 || zuse[k] === before) { stalled = true; break; }
      }
    }
    // phase 2: the rest, within the caps
    while (count < f.total) {
      if (add(j => zuse[f.zi[j]] < b.hi[f.zi[j]]) < 0) { stalled = true; break; }
    }
    return { s, zuse, stalled };
  }

  function points(f, alloc, kappa) {
    let a = 0;
    for (let j = 0; j < f.n; j++) a += alloc[j] * f.value[j];
    const S = new Float64Array(f.pids.length);
    for (let j = 0; j < f.n; j++) S[f.pk[j]] += alloc[j];
    let pen = 0;
    for (let p = 0; p < S.length; p++) pen += S[p] * (S[p] - f.S0[p]) / f.S0[p];
    return a - kappa * pen;
  }

  function run(id, o) {
    o = o || {};
    const scenario = o.scenario || "who", kappa = o.kappa != null ? o.kappa : 0.1;
    const usageCap = o.usageCap != null ? o.usageCap : KCAP;
    const zoneMult = o.zoneMult != null ? o.zoneMult : ZMULT;
    const f = frame(id, o.prices);
    if (!f) return null;
    const b = bounds(f, scenario, zoneMult);
    const r = optimize(f, kappa, b, usageCap);
    const cur = points(f, f.att, kappa), opt = points(f, r.s, kappa), g = f.games;
    const out = { id, scenario, kappa, usageCap, zoneMult, prices: f.prices, stalled: r.stalled,
                  missing: b.missing, cur_pg: cur / g, opt_pg: opt / g, gain_pg: (opt - cur) / g };
    if (o.detail) {
      const np = f.pids.length;
      const cs = new Float64Array(np), os = new Float64Array(np), pv = new Float64Array(np);
      for (let j = 0; j < f.n; j++) {
        cs[f.pk[j]] += f.att[j]; os[f.pk[j]] += r.s[j]; pv[f.pk[j]] += f.att[j] * f.value[j];
      }
      out.players = f.pids.map((pid, p) => ({ pid, current: cs[p] / g, optimal: os[p] / g,
                                              value_cur: pv[p] / cs[p] }));
      out.zones = f.zoneNames.map((zone, k) => ({ zone, current: f.z[k] / g, optimal: r.zuse[k] / g,
        lo: Number.isFinite(b.lo[k]) ? b.lo[k] / g : null, hi: Number.isFinite(b.hi[k]) ? b.hi[k] / g : null,
        peer_lo: peer[zone] ? peer[zone].lo * f.total / g : null,
        peer_hi: peer[zone] ? peer[zone].hi * f.total / g : null }));
      out.rows = Array.from({ length: f.n }, (_, j) => ({ pid: f.pids[f.pk[j]], zone: f.zone[j],
        current: f.att[j] / g, optimal: r.s[j] / g, value: f.value[j] }));
    }
    return out;
  }

  const league = o => teams.map(t => { const r = run(t.id, o); return { id: t.id, gain_pg: r ? r.gain_pg : NaN }; });

  // Standings if one team (alone) or every team (all) had reallocated. Ties use
  // the final table order, which carries the real head-to-head tiebreaks.
  function project(gains) {
    const W = I.wins || {}, st = W.standings || [], wpp = W.wins_per_pt;
    const g = st.map(r => gains[r.id]);
    const ok = g.filter(fin);
    const mean = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : NaN;
    const rows = st.map((r, i) => {
      const gi = fin(g[i]) ? g[i] : 0;
      return Object.assign({}, r, { gain_pg: g[i], W_alone: r.W + gi * wpp, W_all: r.W + (gi - mean) * wpp });
    });
    rows.forEach((r, i) => {
      let k = 1;
      rows.forEach((q, j) => { if (j !== i && (q.W > r.W_alone || (q.W === r.W_alone && q.pos < r.pos))) k++; });
      r.rank_alone = k;
    });
    [...rows].sort((a, b) => (b.W_all - a.W_all) || (a.pos - b.pos)).forEach((r, i) => { r.rank_all = i + 1; });
    return rows;
  }

  function flips(games, gain, tau) {
    return games.map(gm => {
      const loss = gm.margin < 0;
      return Object.assign({}, gm, {
        loss,
        flip_det: loss && -gm.margin < gain,
        flip_prob: loss ? 1 - pnorm((-gm.margin - gain) / tau) : 0
      });
    });
  }

  return { frame, bounds, optimize, points, run, league, project, flips, teams, byId };
}

const api = { prepare, prepareImpact, plogis, qlogis, pnorm };
G.SAEngine = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
