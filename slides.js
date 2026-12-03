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
              "Each player gets a price per zone; contest level adjusts it."],
      viz: [{panel: ["1", "What a shot is worth, by component"]},
            {panel: ["3", "Value of the shot taken, by contest level"]}],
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
      lines: ["Loss concentrates in specific zones and creation types, not evenly across the floor."],
      viz: [{panel: ["7", "Where misallocation happens"]},
            {panel: ["7", "How the shot was created"]}],
      go: [["Stage 7 · diagnosis", "stages/7"], ["Stage 7C · four tests", "stages/7C"]],
      notes: "Contrast where the most total loss comes from against where the average loss per shot is highest."
    },
    {
      kicker: "Part 3 · Diagnosis",
      title: "Every team loses some; the spread is real",
      req: ["4.3", "4.5"],
      lines: ["Season-scaled loss averages {{loss_pg}} points per team-game.",
              "Most: {{top_team}} ({{top_loss}}). Least: {{low_team}} ({{low_loss}})."],
      viz: "teams",
      go: [["Teams", "teams"], ["Compare teams", "compare/teams"]],
      notes: "Ten tracked games carried to every team through the season model. Intervals are wide for one-game teams."
    },
    {
      kicker: "Part 4 · Prediction",
      title: "Can we predict loss without tracking every game?",
      req: ["4.4"],
      lines: ["Five models, the same five shot features, scored on games each never saw (leave-one-game-out).",
              "Shot level: {{best_shot}} wins. Team-game level: {{best_team}} wins, so the season extension uses it."],
      viz: "traintest",
      go: [["Model comparison", "model"], ["Stage 8 · season model", "stages/8"]],
      notes: "Read across each row: training error is the model scored on the games it learned from, test error on a game it never saw. The model to trust is the one that holds up on the test columns."
    },
    {
      kicker: "Part 5 · Front office",
      title: "What it is worth over a season",
      req: ["4.5"],
      lines: ["Central estimate: {{season_pts}} points per team per season, about {{season_wins}} wins.",
              "Realistically recoverable: {{rec_wins}} wins; plausible range {{range_pts}} points."],
      viz: "impact",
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
      kicker: "Wrap-up",
      title: "Limitations and what comes next",
      req: ["lim"],
      lines: ["{{games}} tracked games: one or two per team, so team estimates are wide.",
              "Broadcast tracking misses some off-screen players; feasibility rules are judgment calls, tested for sensitivity.",
              "The prediction model explains part of the variation (R² {{r2}}); more games would tighten it.",
              "Next: more tracked games, defense-specific closeouts, play-type context."],
      go: [["Impact · sample size", "impact"], ["How it works", "stages/0"]],
      notes: "Be direct about what ten games can and can't say. The sample-size section shows how many games would be needed."
    },

    // ---------------------------------------------------------------- appendix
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
      kicker: "Appendix",
      title: "Four economic tests",
      req: ["4.5"],
      lines: ["Crunch time, after a make, the shot clock, and whether the option was visible."],
      viz: {panel: ["7C", "Test 3 — the shot clock"]},
      go: [["Stage 7C · all four tests", "stages/7C"]],
      notes: "Behavioral tests of when decisions get worse."
    },
    {
      appendix: true,
      kicker: "Appendix",
      title: "Possession regimes",
      req: ["4.3"],
      lines: ["Each shot sorted into misallocation, close call, forced, or good."],
      viz: {panel: ["6", "Shots by regime"]},
      go: [["Stage 6 · regimes", "stages/6"]]
    }
  ]
};
