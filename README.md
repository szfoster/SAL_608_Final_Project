# SAL 608 Final Project

Final Project Analysis: Shot Misallocation In Liga Endesa ACB 

**Project Link:** https://szfoster.github.io/SAL_608_Final_Project/

**Question:** What makes one shot better than another?

**Prompt:** Use tracking and contextual data to explore how player positioning, defensive pressure, movement, spacing and game context influence shot selection and shot quality.

The Basketball challenge uses SkillCorner's Liga Endesa ACB dataset 2025/2026, providing access to multiple layers of data for analysis and research.

**INCLUDES:**

Season-level aggregated Dynamic Events data for shots, picks and drives from 327 games
10 games of XY Tracking Data
Game Intelligence Dynamic Events for those 10 games
Supporting documentation

# Shot Allocation — interactive front end

A static page. No server, no R at runtime. R writes `data.js`; the page reads it
and does everything else in the browser — including re-running Stage 5 for the
simulator.

# Files:
```
index.html              the app — markup, styles, views
engine.js               Stage 4–5 and the season model, ported to JavaScript
data.js                 window.APP_DATA = {...}   ← the only thing R produces
stages_text.json        the Stage 0–8 narrative; edit the prose here
export_bundle.R         writes data.js from the caches SAL_608_Final_Project.Rmd writes
scripts/
  make_fixture.py          writes a SAMPLE data.js (teams, players, stages)
  make_fixture_sim.mjs     adds SAMPLE simulator, model and compare data to it
  make_fixture_impact.mjs  adds SAMPLE Impact data and Stage 7B / 7C / 8 panels
  check_data.mjs           validates data.js and tests the engine and optimizer against R
```

## Tabs

| Tab | What it shows | Needs |
|---|---|---|
| **Teams** | All 18 teams, then each team's roster, shot mix and data coverage | the four stage caches |
| **Compare** | Up to three teams or three players side by side | the four stage caches; tracking rows need `appendix.rds` |
| **Model** | The LM / random forest / two-part comparison, leave-one-game-out, with calibration | `RUN_MODEL = TRUE` and the `randomForest` package |
| **Simulator** | Film room, what-if, parameters, sandbox | `cache/appendix.rds` |
| **Impact** | Equimarginal tests, rank simulation, the reallocation optimizer live, standings and close-loss flips, and how much the ten-game sample limits the tracked results | `cache/impact.rds`; the sample-size section needs `cache/sample.rds`; standings sections need `SHOW_STANDINGS = TRUE` |
| **How it works** | Stages 0–8 plus 7B and 7C, narrative with evidence panels | `stages_text.json`; 7B, 7C and the extra Stage 8 panels need `cache/impact.rds` |

## Running it

Open `index.html`. It runs from `file://` with no web server. The sample build
shows an amber banner, which disappears once `data.js` comes from R.

To regenerate the sample data:

```bash
python3 scripts/make_fixture.py && node scripts/make_fixture_sim.mjs && node scripts/make_fixture_impact.mjs
```

The optimizer has no randomness, so every row should agree to rounding. The
impact block is written to `data.js` at full precision for that reason: the
greedy compares option values, and rounding could flip a near-tie.

In the Stage 5 table, the first seven rows are deterministic and should agree to rounding. The last
three involve the Monte Carlo correction, so they agree to simulation noise: R
draws with `set.seed(608)`, the engine with its own seeded streams. A `WARN` on
any row names the layer where the port differs from R. On sample data every
row passes by construction, so the check only means something on real data.

## How the simulator works

- **Film room and what-if** show R's own results. Nothing is recomputed: the
  film room draws each shot from the exported positions and option values, and
  the what-if only moves the two Stage 6 cutoffs.
- **Parameters** re-runs Stage 5 for every shot in the browser (about 0.2 s),
  refits the Stage 8 season model on the new losses, and checks the result
  against real catches. Every change is compared with the engine's own run at
  default settings, so differences come from the parameter, never from
  Monte Carlo noise.
- **Sandbox** rebuilds one shot's Stage 4 features from player positions — the
  event positions for defender distance, zone and pass distance, and the
  tracking positions for lane clearance and pass length — and re-scores every
  option. The shooter and his shot are held fixed, because his contest label
  comes from SkillCorner rather than from geometry.

Every fitted model reaches the browser as coefficients or a lookup grid, so no
R model object is needed at runtime:

| R object | in the browser |
|---|---|
| `m_cont`, `typical_zone`, `m_foul4` | `value_at()` as a zone × distance grid (0.02 ft) |
| `m_shoot` | six intercepts, a slope on the shot's value and one on openness, log(1 + def1) |
| `m_lane2` | three coefficients and the 3 × 3 covariance, for the prediction SE |
| `m_arr`, `m_arr_int` | two lines |
| `m_jump_oos`, `m_int_oos` (and the in-sample pair) | conditional SD per player and family |
| `m_season` | refit in the browser with the normal equations |

## Terms

**Allocation loss** is the points a possession gives up by taking the shot
instead of the best available alternative, net of the Stage 5 corrections
(`loss_c`). Summed per team-game it is the tracked rate; applied to every
team's season shot mix through the Stage 8 model it is the season rate.

## Feasibility rules

Stage 5 drops two kinds of option the earlier checks let through: rim catches
with two or more defenders within 4 ft at the shot, and teammates closer to the
shooter than `MIN_PASS`. `appendix.rds` saves `MIN_PASS`; the export adds the
rim limit (`MAX_RIM_DEF4 = 1`) and checks it reproduces Stage 5's flags. The
engine applies both by default, so its Stage 5 reproduction compares like with
like.

Simulator → Parameters can change both, and adds two audits that are not in the
Rmd, off by default: the deepest teammate counted as an option, and a clear
passing line in the event positions at the shot. Each re-runs Stage 5 for every
shot. The film room can filter to misallocations whose better option trips one
of them, and marks it under the court.

## How the Impact tab works

- **Equimarginal tests and the rank simulation** show R's results as exported.
  The share-of-best-pairing chart is computed in the browser from R's
  `rearrange()` rows, so team and zone totals match the Rmd's tables.
- **The optimizer** is `optimize_bounded()` and `team_points()` ported to
  `engine.js` (`SAEngine.prepareImpact`). It keeps R's tie-breaking: rows in
  `opts_season` order, `which.max()` taking the first of equal rows, and zones
  visited in sorted order in phase 1. Team, scenario (who shoots / peer range /
  free mix ±20%), decline (kappa), usage cap and makes-only prices are all live.
  Every team re-runs in about 25 ms.
- **Standings** use `wins_per_pt` and the standings tribble. Ties keep the
  tribble's row order, taken as the final table order, so the real head-to-head
  tiebreaks carry through. The Rmd's `rank(ties.method = "min")` gives three
  10–24 teams all 15th; here they are 15th, 16th and 17th as they finished.
- **Close losses** use the Bilbao and Barcelona margins and `tau = sd(og$off_loss)`.
- **The sample-size section** (the Rmd's Sample size section) concerns the tracked allocation
  loss only. The optimizer, standings and close losses use full-season data for
  every team. Its precision curve resamples the ten games with replacement, so
  it shows how fast uncertainty narrows with more games but stays centred on
  the ten-game estimate by construction; whether more games would raise the
  rate is answered by the representativeness check instead.
- **A negative gain** can appear at a strong decline. The actual allocation is
  always feasible, so the true optimum is never below it: a negative number
  means the greedy fill stopped short, not that reallocating would hurt. The
  page says so when it happens.

## The data contract

`window.APP_DATA` is one object. `check_data.mjs` enforces this shape.

```js
meta    { project, subtitle, authors[], course, group, season, league, source,
          built, fixture, has_standings,
          tracking_games, season_games_covered, season_games_total }
zones   [ { key, label, short } ]          // exactly 5, in display order
teams   [ { id, name, abbrev, logo, w, l, ps, pa, games, poss, tracked_games,
            loss_pg, lo_pg, hi_pg, per100, zone_share: { RA, Paint, Mid, C3, AB3 },
            trk?: { games, shots, flagged, loss } } ]
league  { zone_share_lo / _hi / _mean, zone_price, loss_pg_mean, per100_mean }
players [ { pid, name, team_id, type, att, poss, usage, value_wtd,
            zones: { <zone>: { att, value } },
            trk?: { shots, flagged, loss, best, overlooked } } ]
stages  [ { n (0–8, or a label such as "7B"), key, title, question, produces, body: [...], panels: [...] } ]
impact? { consts { kappas, usage_cap, zone_mult, scale_fm, example_team },
          teams: [{ id, name, games, rows (columnar: pid, zone, fam, att, value, value_mk) }],
          names, usage, peer: [{ zone, lo, hi }],
          equi { vol, within, rr (columnar), rr_league }, ranks { teams, gap, draws },
          scale, scen, wins { wins_per_pt, r2, standings?, lines? }, close? { tau, teams },
          check { res_team, res, league_opt, player_opt, proj } }
model?  { n_shots, n_games, zero_share, mean_loss, max_loss, r2, adj_r2, labels,
          shot: [metrics], team: [metrics], team_games: [...], coef, importance, hist }
sim?    { consts, val (grid), shoot, lane, arr, arr_int, arr_sigma, support,
          price { oos, ins }, skill { oos, ins, tau_oos, tau_ins }, names,
          shots (columnar), alts (columnar), pos (columnar), cal (columnar),
          season { teams: [{ id, X[9], games, poss }], scale_fm }, games }
```

`shots`, `alts`, `pos` and `cal` are columnar — an object of equal-length
arrays — which keeps `data.js` about half the size of row objects. `alts.shot`
and `pos.shot` are zero-based indexes into `shots`.

### Evidence panels

A stage's `panels` array takes three shapes, rendered generically, so adding a
panel is an R-side edit only:

```js
{ type: "stat",  items: [ { k, v, n } ] }
{ type: "table", title, caption, cols: [ { k, label, align?, fmt?, em? } ], rows: [ {...} ] }
{ type: "bars",  title, caption, unit, items: [ { label, value, note } ] }
```

`fmt` is one of `int`, `1`, `2`, `3`, `pct0`, `pct1`, `txt`.

## Notes on the mapping

- **Five display zones, six model zones.** `Wing 3` and `Top 3` merge into `AB3`
  for display; the simulator keeps all six, as the model does.
- **Regime names.** The Rmd labels them `Forced` and `Good`; the export renames
  them to `Forced resolution` and `Good resolution`, matching Stage 6.
- **`team_id`** is a slug of the team name and joins `teams`, `players` and the
  simulator's shots. If `rosters$teamName` doesn't match the aggregate names, the
  simulator falls back to the roster name and that team's page link is skipped.
- **`value`** is expected points per attempt, shrunk toward the league rate.


## Data and attribution

This project uses **SkillCorner's open data for the Liga Endesa ACB 2025/26 season**:
broadcast tracking and event data for 10 games, plus season aggregates for every team
and player. Data © SkillCorner, used with thanks.

- SkillCorner Open Data: https://skillcorner.github.io/opendata/
- SkillCorner: https://skillcorner.com

The data is not redistributed here. This repository contains only the analysis code and
derived results (`data.js`, written by `export_bundle.R`). To reproduce the analysis,
download the data from SkillCorner and point `ROOT` in `SAL_608_Final_Project.Rmd` at it.

Team standings (wins, losses, points for and against) are not SkillCorner data. They were
entered by hand from the published 2025/26 regular-season table and match
Basketball-Reference's Liga ACB 2025-26 standings.

This is an academic project (SAL 608, Syracuse University) and is not affiliated with or
endorsed by SkillCorner or the ACB.
