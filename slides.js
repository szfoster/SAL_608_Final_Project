// ============================================================================
// Slides — the presentation built into the app (the "Slides" tab).
//
// Edit this file to change wording or order. No numbers are typed in: anything
// in {{double braces}} is read from data.js when the page loads, so a re-knit
// and a re-run of export_bundle.R update every slide.
//
// Each slide:
//   title     the headline
//   kicker    small label above the title (optional)
//   req       requirement tags it covers (see REQS below), shown on the slide
//             and ticked off in the sidebar checklist once the slide is visited
//   lines     2–4 short lines; {{tokens}} are filled from the data
//   viz       one visual (or a list of them), drawn live from data.js:
//               {panel:[stage, "panel title"]}  a table/bar panel from How it works
//               {stats:[[label, value, note], ...]}  big-number tiles
//               "teams" "traintest" "impact" "example" "tool"  built-in charts
//   go        quick-nav buttons: [label, route]; routes are the app's own
//             (teams, compare/teams, model, impact, stages/5, sim/film/<shot id>,
//             sim/whatif, sim/params, sim/sandbox)
//   notes     speaker notes (shown under the slide, hidden when printing)
//   appendix  true puts it in the sidebar's Appendix group
//
// Tokens available: see slideVals() in index.html. {{stat:<stage>:<tile>}}
// reads any big-number tile from a How it works stage, e.g. {{stat:4:Must shoot}}.
// ============================================================================

window.APP_SLIDES = {
  // the example possession: Golden's made lane shot with Olinde open in the corner
  example_shot: "shot-114243-3-107",

  REQS: [
    {k: "ctx",  label: "Context, data and questions", short: "Context"},
    {k: "4.1",  label: "Import the data", short: "Import"},
    {k: "4.2",  label: "Clean and prepare", short: "Clean"},
    {k: "4.3",  label: "EDA visuals (5+)", short: "EDA"},
    {k: "4.4",  label: "2+ models, train vs test", short: "Models"},
    {k: "4.5",  label: "Interpret and answer", short: "Answers"},
    {k: "4.6",  label: "Commented R code", short: "Code"},
    {k: "4.7",  label: "Interactive tool", short: "Tool"},
    {k: "lim",  label: "Limitations", short: "Limits"}
  ],

  slides: [
    {
      kind: "title",
      title: "Beyond Shot Quality",
      kicker: "{{course}}",
      lines: ["Quantifying the cost of shot allocation in professional basketball",
              "{{league}} {{season}} · SkillCorner tracking · PySport Analytics Cup 2.0",
              "{{authors}} · {{group}}"],
      notes: "Who we are and the one-line idea: a good shot is not always the best shot available."
    },
    {
      kicker: "Part 1 · The problem",
      title: "A good shot isn't always the best available shot",
      req: ["ctx"],
      lines: ["Shot quality asks: was this a good look?",
              "Shot allocation asks: was it the best look on the floor at that moment?",
              "A made shot can still leave value behind, and a miss can be the right call."],
      viz: {stats: [["Best option taken", "{{zero_pct}}", "of {{shots}} shots"],
                    ["A better option existed", "{{pos_n}}", "shots, worth {{mean_pos}} pts each on average"]]},
      notes: "Frame the distinction. Box scores grade the result; we grade the decision against the realistic alternatives."
    },
    {
      kicker: "Part 1 · The problem",
      title: "How much scoring value are teams leaving on the floor?",
      req: ["ctx"],
      lines: ["Main question: how many expected points does shot allocation cost an ACB team?",
              "Where and when does the loss happen: zone, contest, creation, shot clock?",
              "Who gets overlooked, and is it selfishness or the shooter's own read?",
              "What is it worth over a season, in points and in wins?"],
      notes: "The main predictive question plus the smaller ones. Each later slide answers one of these."
    },
    {
      kicker: "Part 1 · Data",
      title: "Tracking shows the options a box score can't",
      req: ["ctx", "4.1"],
      lines: ["SkillCorner broadcast tracking at 25 frames per second, with event and season files.",
              "{{games}} tracked games; season aggregates cover {{season_cov}} league games."],
      viz: [{stats: [["Tracked games", "{{games}}", "every player, 25 fps"],
                     ["Shot events", "{{stat:0:Shot events}}", "in the tracked games"],
                     ["Shots compared", "{{shots}}", "after the filters"],
                     ["Teams", "{{n_teams}}", "season aggregates for all"]]},
            {panel: ["0", "What the event feed contains"]}],
      go: [["Stage 0 · the data", "stages/0"]],
      notes: "Import: JSON tracking, dynamic events and season CSVs read straight into R. Stage 0 characterizes them."
    },
    {
      kicker: "Part 1 · Data",
      title: "Raw frames become one row per shot decision",
      req: ["4.2", "4.6"],
      lines: ["14 event regions collapse to the six zones the season aggregates use; heaves dropped.",
              "Duplicate player IDs reconciled; traded players' duplicate season rows removed.",
              "Each shot gets its teammates' positions, nearest defenders, pass lanes and the shot clock.",
              "Ball speed on passes measured from the data: {{pass_speed}} ft/s."],
      viz: {stats: [["Shot events", "{{stat:0:Shot events}}", "raw"],
                    ["Shots compared", "{{shots}}", "clean, one row each"],
                    ["Teammates graded", "{{stat:4:Alternatives graded}}", "at the moment of release"]]},
      go: [["Stage 0 · data checks", "stages/0"], ["Stage 1 · zones", "stages/1"]],
      notes: "Cleaning and feature engineering. Every constant the method uses is measured in the file, not typed in."
    },
    {
      kicker: "Part 2 · Measuring it",
      title: "A shot is worth more than its make probability",
      req: ["4.3"],
      lines: ["Value = field-goal points + free throws from fouls + what offensive rebounds are worth.",
              "Best: the {{sv_best_zone}} at {{sv_best}} points per attempt. Worst: {{sv_worst_zone}} at {{sv_worst}}, where fouls and rebounds make up {{sv_extra_worst}} of its value.",
              "A tight contest costs {{ct_int_drop}} points per interior attempt and {{ct_jump_drop}} per jump shot, open against blocked."],
      viz: [{row: ["shotvalue",
                   {panel: ["1", "What a shot is worth, by component"], hl: {hi: ["total", "good"], lo: ["total", "bad"], shade: ["total"]}}]},
            {panel: ["3", "Value of the shot taken, by contest level"], hl: {hi: ["int", "good"], lo: ["jump", "bad"], shade: ["int", "jump"]}}],
      go: [["Stage 1 · shot value", "stages/1"], ["Stage 2 · player prices", "stages/2"],
           ["Stage 3 · contest", "stages/3"]],
      notes: "Fouls and rebounds narrow the gap between zones, so raw points per shot overstates the cost of a worse location."
    },
    {
      kicker: "Part 2 · Measuring it",
      title: "Not every open teammate is a real option",
      req: ["4.3"],
      lines: ["A pass takes time: {{pass_speed}} ft/s ball speed, plus the catch and release.",
              "Defenders close out while the ball travels, so openness is judged on arrival.",
              "Rim traffic and teammates too close to the shooter are ruled out."],
      viz: {panel: ["4", null]},
      go: [["Stage 4 · feasibility", "stages/4"], ["Simulator · parameters", "sim/params"]],
      notes: "Feasibility is what keeps this honest: only options a pass could actually reach in time count."
    },
    {
      kicker: "Part 2 · Measuring it",
      title: "One possession: the make that left points behind",
      req: ["4.5"],
      lines: ["{{ex_game}} · Q{{ex_period}} · {{ex_clock}} left · {{ex_shotclock}} s on the shot clock",
              "{{ex_shooter}} scores from the {{ex_zone}}; {{ex_alt}} is open in the {{ex_alt_zone}}."],
      viz: "example",
      go: [["Watch it in the film room", "sim/film/{{ex_id}}"]],
      notes: "The shot went in, which is the point: a good outcome is not proof of the best decision."
    },
    {
      kicker: "Part 3 · Diagnosis",
      title: "Most shots lose nothing; a few lose a lot",
      req: ["4.3", "4.5"],
      lines: ["{{zero_pct}} of shots took the best option available.",
              "{{total_loss}} expected points lost across {{team_games}} team-games: {{ten_rate}} per team-game.",
              "These are expected points a better pass could have recovered, not guaranteed points."],
      viz: [{stats: [["No loss", "{{zero_n}}", "shots"], ["Some loss", "{{pos_n}}", "shots, {{mean_pos}} pts each on average"],
                     ["Total", "{{total_loss}}", "expected points, {{team_games}} team-games"]]},
            {panel: ["5", "Distribution of allocation loss"]}],
      go: [["Film room · biggest gaps", "sim/film"], ["Stage 5 · the comparison", "stages/5"]],
      notes: "The heavy spike at zero is also why a two-part model is worth trying later."
    },
    {
      kicker: "Part 3 · Diagnosis",
      title: "Where and when the value is lost",
      req: ["4.3", "4.5"],
      lines: ["The {{mis_z1}} and {{mis_z2}} carry {{mis_z12_share}} of all lost value; the other {{mis_rest_n}} zones together, {{mis_rest_share}}.",
              "{{mis_z1_rate}} of {{mis_z1}} shots are misallocations: the shooter had a clearly better option.",
              "Shots {{cre1}} carry {{cre1_share}} of the loss ({{cre1_rate}} flagged, against {{cs_rate}} for catch-and-shoot)."],
      viz: [{row: ["heat",
                   {panel: ["7", "Where misallocation happens"], hl: {hi: ["share", "bad"], shade: ["rate", "share"], tone: "bad"}}]},
            {panel: ["7", "How the shot was created"], hl: {hi: ["share", "bad"], shade: ["rate", "share"], tone: "bad"}}],
      go: [["Stage 7 · diagnosis", "stages/7"], ["Stage 7C · four tests", "stages/7C"]],
      notes: "Contrast where the most total loss comes from against where the average loss per shot is highest."
    },
    {
      kicker: "Part 3 · Diagnosis",
      title: "Every team loses some; the ranking reflects shot mix",
      req: ["4.3", "4.5"],
      lines: ["Season-scaled loss averages {{loss_pg}} points per team-game.",
              "Most: {{top_team}} ({{top_loss}}). Least: {{low_team}} ({{low_loss}}).",
              "The gaps come from what shots each team takes. With one or two games per team, a team's own decision-making can't yet be separated from noise."],
      viz: "teams",
      go: [["Teams", "teams"], ["Compare teams", "compare/teams"]],
      notes: "Say this plainly: the ranking is the season model applied to each team's full-season shot mix. A direct test for real team-to-team differences in the tracked games is not significant (p = {{het_p}}), so this is not yet a verdict on any team's decision-makers."
    },
    {
      kicker: "Part 4 · Prediction",
      title: "Five ways to predict it, graded like a scout",
      req: ["4.4"],
      lines: ["Goal: estimate a team's lost value without tracking every one of its games.",
              "Every model is graded on a game it never saw, like judging a player on games, not practice reps.",
              "Per shot, the {{best_shot}} is most accurate. For a team's game total, the {{tg_best}} is, so the season numbers use it."],
      viz: "models",
      go: [["Model comparison", "model"]],
      notes: "Keep this light: five candidates from simplest to most flexible. Grading on unseen games is what stops a model from just memorising the ten games."
    },
    {
      kicker: "Part 4 · Prediction",
      title: "What drives the lost value",
      req: ["4.4", "4.5"],
      lines: ["A contested two costs {{c2_pts}} more points per 100 shots than an open one.",
              "Paint and mid-range shots leave more on the table than shots at the rim.",
              "Shots off the dribble add no reliable extra cost once location and contest are known."],
      viz: "drivers",
      go: [["Model comparison", "model"], ["Stage 7 · diagnosis", "stages/7"]],
      notes: "Coaching read: the leak is contested twos away from the rim, where an open teammate was usually available. Self-creation is not the problem by itself."
    },
    {
      kicker: "Part 4 · Prediction",
      title: "How far to trust the prediction",
      req: ["4.4"],
      lines: ["On a game it never saw, the model's team total is typically off by {{tg_mae}} points.",
              "That is {{tg_cut}} less error than assuming every team loses the league average.",
              "Good enough to rank teams and spot outliers; not precise enough to judge a single game."],
      viz: "accuracy",
      go: [["Model comparison", "model"], ["Stage 8 · season model", "stages/8"]],
      notes: "Translate the stats: MAE becomes points per game, R-squared becomes share of differences explained. The full train-vs-test table is in the appendix."
    },
    {
      kicker: "Part 5 · Front office",
      title: "What it is worth over a season",
      req: ["4.5"],
      lines: ["Central estimate: {{season_pts}} points per team per season, about {{season_wins}} wins.",
              "Realistically recoverable: {{rec_wins}} wins; plausible range {{range_pts}} points."],
      viz: ["range", "impact"],
      go: [["Impact · optimizer and standings", "impact"]],
      notes: "Translate points into wins with the league's own margin-to-wins line. Present a range, not a point."
    },
    {
      kicker: "Part 5 · Front office",
      title: "The tool: from a single play to a whole season",
      req: ["4.7"],
      lines: ["Film room: every flagged shot, the options, and why the better one was missed.",
              "What-if and parameters: change an assumption and watch the result move.",
              "Teams, Compare and Impact: the same numbers for scouting and planning."],
      viz: "tool",
      go: [["Film room", "sim/film"], ["What-if", "sim/whatif"], ["Sandbox", "sim/sandbox"],
           ["Teams", "teams"]],
      notes: "Built with AI as a static HTML app, reading the R results directly. Live demo here."
    },
    {
      kicker: "Wrap-up · Limitations",
      title: "What this can and can't tell you",
      req: ["lim"],
      lines: ["This is a measurement of decisions, not a verdict on players or coaches.",
              "Every number here is expected points: what a typical shot of that kind is worth, not what happened."],
      viz: "cancant",
      go: [["Teams · intervals", "teams"], ["Film room", "sim/film"]],
      notes: "Lead with the limits rather than hiding them. The league-wide findings are solid; the team-level and player-level reads need more games before anyone acts on them."
    },
    {
      kicker: "Wrap-up · Limitations",
      title: "How sure we are, and what would make us surer",
      req: ["lim"],
      lines: ["{{games}} tracked games. Teams with one game: {{teams_1}}; with two: {{teams_2}}; with none: {{teams_0}}.",
              "League-wide the estimate is within ±{{hw_league}} points per team-game. For one team from one game, ±{{hw_1}}.",
              "About {{games_05}} games per team would bring that to ±0.5; telling two teams 1 point apart takes about {{games_diff1}} each.",
              "Dropping any one game moves the league estimate only between {{logo_lo}} and {{logo_hi}}."],
      viz: "precision",
      go: [["Impact · sample size", "impact"], ["Stage 8 · season model", "stages/8"]],
      notes: "The fix is data, not a better model: the same pipeline runs unchanged on more tracked games."
    },
    // ---------------------------------------------------------------- appendix
    // detail_for: the start of a main slide's title. The slide then says which main slide it
    // backs up, gets a back button, and that main slide gets a button to it.
    {
      appendix: true,
      kicker: "Appendix",
      title: "Method, stage by stage",
      req: ["4.6"],
      lines: ["Every stage of the R pipeline, with what it produces and the evidence it produced.",
              "The R Markdown is commented chunk by chunk, with named chunks matching these stages."],
      go: [["Stage 0", "stages/0"], ["Stage 5", "stages/5"], ["Stage 8", "stages/8"]],
      notes: "Point to the Rmd: named chunks, a settings chunk, and a fingerprint table to check reruns."
    },
    {
      appendix: true,
      detail_for: "Most shots lose nothing",
      kicker: "Appendix",
      title: "Possession regimes",
      req: ["4.3"],
      lines: ["Every shot sorted by how clear the decision was: a clear misallocation, a close call, a forced shot (every option on the floor, this one included, was poor), or a good decision.",
              "This separates the losses worth coaching from the ones that were never really a choice."],
      viz: {panel: ["6", "Shots by regime"]},
      go: [["Stage 6 · regimes", "stages/6"]]
    },
    {
      appendix: true,
      detail_for: "Where and when the value is lost",
      kicker: "Appendix",
      title: "Who gets overlooked",
      req: ["4.5"],
      lines: ["Usage premium: {{stat:7B:Usage premium}} points per SD of usage ({{stat:7B:95% interval}})."],
      viz: {panel: ["7", "Who gets overlooked"]},
      go: [["Stage 7B · self-preference", "stages/7B"]],
      notes: "High-usage shooters keep the ball more than value alone would justify."
    },
    {
      appendix: true,
      detail_for: "Where and when the value is lost",
      kicker: "Appendix",
      title: "Four economic tests: is the loss a mistake, or a reason?",
      req: ["4.5"],
      lines: ["Not every flagged shot is a bad decision. Each test checks one rational reason a player might pass up the better option, and how much of the loss it explains.",
              "If a test explains a lot of the loss, the flag overstates the mistake. If it explains little, the loss is a real decision problem worth coaching."],
      viz: [{cards: [
              ["Test 1", "Crunch time", "Late in close games, chasing win probability can beat chasing expected points. How much loss falls in those moments?"],
              ["Test 2", "After a make", "Do players who just scored pass up better teammates more often (hot-hand behavior)?"],
              ["Test 3", "The shot clock", "As the clock runs down, the bar for shooting should fall. Does players' behavior fall with it?"],
              ["Test 4", "Was it visible?", "Was the overlooked teammate behind or beside the shooter? If so, the miss is about sight, not judgment."]]},
            "clock"],
      go: [["Stage 7C · all four tests", "stages/7C"]],
      notes: "Frame it as fairness to the players: before calling a flagged shot a mistake, we checked four reasons it might have been the right call. The shot-clock chart is the clearest result. Between 4 and 8 seconds players lower their bar by {{ck_m_shift}} points, close to the rational {{ck_m_rat}}. Under 4 seconds they lower it by {{ck_u_shift}} while the rational shift is {{ck_u_rat}}: late in the clock they shoot far more readily than the value of continuing justifies."
    },
    {
      appendix: true,
      detail_for: "How far to trust the prediction",
      kicker: "Appendix",
      title: "Training vs test results, all five models",
      req: ["4.4"],
      lines: ["Training: scored on the games the model learned from. Test: scored on a game it never saw.",
              "Shot level: {{best_shot}} wins. Team-game level: {{best_team}} wins, so the season extension uses it."],
      viz: ["dumbbell", "traintest"],
      go: [["Model comparison", "model"]],
      notes: "Read across each row. The model to trust is the one that holds up on the test columns."
    },
    {
      appendix: true,
      detail_for: "How sure we are",
      kicker: "Appendix · Limitations",
      title: "Every limitation, in one place",
      req: ["lim"],
      viz: {cards: [
        ["Data", "Ten games", "{{games}} of {{season_games}} season games are tracked, one or two per team. League-wide results are stable; team and player results are not yet."],
        ["Data", "Broadcast tracking", "Players off camera are missing or estimated, so some options are invisible to the model, and some may be wrongly placed."],
        ["Method", "Expected, not actual", "Shot values are league and player averages by zone and contest. A specific shooter on a specific night can beat or miss them."],
        ["Method", "Judgment calls", "Pass speed, closeouts and the feasibility rules ({{stat:4:Dropped by the rules}} options dropped) are choices. Changing them moves the season figure between {{range_pts}} points."],
        ["Method", "No play-call context", "The data does not know the set, the scheme, fatigue or the score plan. A better option on paper may not have been the designed read."],
        ["Model", "Partial fit", "The team-game model explains {{tg_r2}} of game-to-game differences. The rest is noise or things not measured."],
        ["Model", "Season extension", "Season totals assume the ten-game relationship holds for every team's full schedule."],
        ["Inference", "Teams not yet separable", "A direct test finds no team-to-team difference beyond noise in the tracked games (p = {{het_p}})."]
      ]},
      go: [["Stage 4 · rules", "stages/4"], ["Stage 8 · season model", "stages/8"]],
      notes: "The full list for questions. Each item says what it affects, so the audience knows which numbers to lean on."
    }
  ]
};
