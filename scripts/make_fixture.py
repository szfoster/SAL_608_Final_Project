#!/usr/bin/env python3
"""
Generates data.js with SAMPLE data in the exact shape export_bundle.R produces.

This exists so the page can be built and reviewed before the real pipeline
export is available. Everything except the team names and records is invented;
meta.fixture = true makes the page display a warning banner.

    python3 scripts/make_fixture.py
"""
import json, math, random, datetime, pathlib

random.seed(608)

ZONES = [
    {"key": "RA",      "label": "Restricted area", "short": "RA"},
    {"key": "Paint",   "label": "Lane",            "short": "Paint"},
    {"key": "Mid",     "label": "Mid-range",       "short": "Mid"},
    {"key": "C3",      "label": "Corner 3",        "short": "C3"},
    {"key": "AB3",     "label": "Above break 3",   "short": "AB3"},
]

# Team names and records are the real ACB 2025/26 table from the project's
# `standings` tribble. Everything else below is synthetic.
TEAMS = [
    ("Real Madrid",            "RMA", 26,  8, 92.9, 85.5),
    ("Valencia BC",            "VAL", 25,  9, 94.6, 83.2),
    ("Bitci Baskonia",         "BAS", 25,  9, 93.4, 86.8),
    ("CB UCAM Murcia",         "MUR", 25,  9, 91.6, 84.6),
    ("BC Barcelona",           "BAR", 24, 10, 89.6, 82.8),
    ("Club Joventut Badalona", "JOV", 22, 12, 85.5, 81.4),
    ("Bilbao Basket",          "BIL", 19, 15, 84.8, 86.0),
    ("Lenovo Tenerife",        "TEN", 18, 16, 89.4, 86.5),
    ("Malaga",                 "MAL", 17, 17, 87.6, 86.9),
    ("BAXI Manresa",           "MAN", 16, 18, 86.2, 90.6),
    ("Leche Rio Breogan",      "BRE", 15, 19, 91.0, 93.3),
    ("Basquet Girona",         "GIR", 14, 20, 85.7, 88.9),
    ("San Pablo Burgos",       "BUR", 12, 22, 89.7, 92.7),
    ("ICG Forca Lleida",       "LLE", 12, 22, 84.0, 91.1),
    ("Casademont Zaragoza",    "ZAR", 10, 24, 87.1, 93.4),
    ("BC MoraBanc Andorra",    "AND", 10, 24, 87.5, 93.2),
    ("Dreamland Gran Canaria", "GCA", 10, 24, 81.3, 86.2),
    ("Coviran Granada",        "GRA",  6, 28, 83.8, 92.7),
]

BASE_PRICE = {"RA": 1.26, "Paint": 0.94, "Mid": 0.83, "C3": 1.09, "AB3": 1.01}
BASE_SHARE = {"RA": 0.305, "Paint": 0.128, "Mid": 0.118, "C3": 0.118, "AB3": 0.331}

TYPE_SHARE = {
    "Interior":   {"RA": 0.55, "Paint": 0.24, "Mid": 0.10, "C3": 0.04, "AB3": 0.07},
    "Perimeter":  {"RA": 0.16, "Paint": 0.08, "Mid": 0.12, "C3": 0.17, "AB3": 0.47},
    "Mixed":      {"RA": 0.31, "Paint": 0.14, "Mid": 0.14, "C3": 0.11, "AB3": 0.30},
    "Low volume": {"RA": 0.28, "Paint": 0.13, "Mid": 0.13, "C3": 0.13, "AB3": 0.33},
}


def slug(name):
    out = "".join(c.lower() if c.isalnum() else "-" for c in name)
    while "--" in out:
        out = out.replace("--", "-")
    return out.strip("-")


def jitter(mu, sd, lo=None, hi=None):
    v = random.gauss(mu, sd)
    if lo is not None:
        v = max(lo, v)
    if hi is not None:
        v = min(hi, v)
    return v


teams, players = [], []
# Ten tracking games means 20 team-games; spread them over a handful of teams.
tracked = {}
for i, (name, ab, *_rest) in enumerate(TEAMS):
    tracked[slug(name)] = 2 if i < 4 else (1 if i < 12 else 0)

for name, ab, w, l, ps, pa in TEAMS:
    tid = slug(name)
    margin = ps - pa
    # Better teams lose slightly less to allocation, with noise.
    loss_pg = jitter(1.95 - 0.035 * margin, 0.22, 0.9, 2.9)
    games = random.choice([32, 33, 33, 34, 34, 34])
    poss = round(games * jitter(74.5, 2.0))
    se_pg = jitter(0.26, 0.04, 0.15, 0.45)

    share, rem = {}, 0.0
    for z in ZONES:
        share[z["key"]] = max(0.03, jitter(BASE_SHARE[z["key"]], 0.030))
        rem += share[z["key"]]
    share = {k: v / rem for k, v in share.items()}

    teams.append({
        "id": tid, "name": name, "abbrev": ab, "logo": None,
        "w": w, "l": l, "ps": ps, "pa": pa,
        "games": games, "poss": poss,
        "tracked_games": tracked[tid],
        "loss_pg": round(loss_pg, 3),
        "lo_pg": round(loss_pg - 1.96 * se_pg, 3),
        "hi_pg": round(loss_pg + 1.96 * se_pg, 3),
        "per100": round(loss_pg / (poss / games) * 100, 3),
        "zone_share": {k: round(v, 4) for k, v in share.items()},
    })

    n = random.randint(12, 15)
    for j in range(n):
        if j < 3:
            ptype = "Interior"
        elif j < 8:
            ptype = "Perimeter"
        elif j < 11:
            ptype = "Mixed"
        else:
            ptype = "Low volume"

        p_poss = round(jitter(900 if ptype != "Low volume" else 220, 320, 60, 2100))
        att = max(4, round(p_poss * jitter(0.19, 0.05, 0.06, 0.38)))
        skill = jitter(0.0, 0.085)

        zones, tot_v, tot_a = {}, 0.0, 0
        mix = TYPE_SHARE[ptype]
        for z in ZONES:
            k = z["key"]
            za = max(0, round(att * max(0.0, jitter(mix[k], mix[k] * 0.30))))
            # Shrink thin samples toward the league price.
            pull = za / (za + 25.0)
            val = BASE_PRICE[k] + skill * pull + jitter(0, 0.030)
            zones[k] = {"att": za, "value": round(val, 3)}
            tot_v += val * za
            tot_a += za

        players.append({
            "pid": f"{ab}{j+1:02d}",
            "name": f"Player {ab}-{j+1:02d}",
            "team_id": tid,
            "type": ptype,
            "att": tot_a,
            "poss": p_poss,
            "usage": round(tot_a / max(p_poss, 1) * 100, 2),
            "value_wtd": round(tot_v / max(tot_a, 1), 3),
            "zones": zones,
        })

shares = {z["key"]: sorted(t["zone_share"][z["key"]] for t in teams) for z in ZONES}


def q(xs, p):
    i = (len(xs) - 1) * p
    lo, hi = math.floor(i), math.ceil(i)
    return xs[lo] if lo == hi else xs[lo] + (xs[hi] - xs[lo]) * (i - lo)


league = {
    "zone_share_lo":   {k: round(q(v, 0.10), 4) for k, v in shares.items()},
    "zone_share_hi":   {k: round(q(v, 0.90), 4) for k, v in shares.items()},
    "zone_share_mean": {k: round(sum(v) / len(v), 4) for k, v in shares.items()},
    "zone_price":      {k: round(BASE_PRICE[k], 3) for k in BASE_PRICE},
    # Attempt-weighted league rates, so a team tile can say how it compares.
    "loss_pg_mean":    round(sum(t["loss_pg"] * t["games"] for t in teams)
                             / sum(t["games"] for t in teams), 3),
    "per100_mean":     round(sum(t["per100"] * t["poss"] for t in teams)
                             / sum(t["poss"] for t in teams), 3),
}

# ---------------------------------------------------------------- stages ----
# Evidence panels, in the same shape export_bundle.R emits. Numbers invented.
STAGE_PANELS = {
    "stage0": [
        {"type": "stat", "items": [
            {"k": "Tracking games", "v": "10", "n": "of 327 season games"},
            {"k": "Live frames", "v": "1.41 M", "n": "25 fps, ball in play"},
            {"k": "Dynamic events", "v": "48,206", "n": "shots, passes, touches"},
            {"k": "Median pass time", "v": "0.52 s", "n": "release to arrival"}]},
        {"type": "table", "title": "Measured pass duration by distance",
         "caption": "Used in Stage 4 instead of an assumed pass speed.",
         "cols": [{"k": "bucket", "label": "Distance", "align": "left"},
                  {"k": "n", "label": "Passes", "fmt": "int"},
                  {"k": "med", "label": "Median (s)", "fmt": "2"},
                  {"k": "p90", "label": "90th (s)", "fmt": "2"}],
         "rows": [{"bucket": "0–8 ft", "n": 1831, "med": 0.28, "p90": 0.44},
                  {"bucket": "8–16 ft", "n": 2417, "med": 0.41, "p90": 0.61},
                  {"bucket": "16–24 ft", "n": 1962, "med": 0.56, "p90": 0.79},
                  {"bucket": "24–32 ft", "n": 884, "med": 0.71, "p90": 0.98},
                  {"bucket": "32+ ft", "n": 311, "med": 0.92, "p90": 1.27}]},
    ],
    "stage1": [
        {"type": "table", "title": "What a shot is worth, by component",
         "caption": "Points per attempt. Field points alone understate every zone.",
         "cols": [{"k": "zone", "label": "Zone", "align": "left"},
                  {"k": "fg", "label": "Field", "fmt": "3"},
                  {"k": "foul", "label": "Foul", "fmt": "3"},
                  {"k": "oreb", "label": "O-reb", "fmt": "3"},
                  {"k": "total", "label": "Total", "fmt": "3", "em": True}],
         "rows": [{"zone": "Restricted area", "fg": 1.088, "foul": 0.131, "oreb": 0.062, "total": 1.281},
                  {"zone": "Lane", "fg": 0.772, "foul": 0.098, "oreb": 0.081, "total": 0.951},
                  {"zone": "Mid-range", "fg": 0.742, "foul": 0.031, "oreb": 0.072, "total": 0.845},
                  {"zone": "Corner 3", "fg": 1.014, "foul": 0.016, "oreb": 0.063, "total": 1.093},
                  {"zone": "Wing 3", "fg": 0.931, "foul": 0.018, "oreb": 0.069, "total": 1.018},
                  {"zone": "Top 3", "fg": 0.907, "foul": 0.017, "oreb": 0.070, "total": 0.994}]},
    ],
    "stage2": [
        {"type": "stat", "items": [
            {"k": "Players priced", "v": "251", "n": "at least one zone"},
            {"k": "Player-zones", "v": "1,284", "n": "after shrinkage"},
            {"k": "Median attempts", "v": "34", "n": "per priced zone"}]},
        {"type": "table", "title": "Spread of player prices within each zone",
         "caption": "Shrunk toward the league rate; thin samples move least.",
         "cols": [{"k": "zone", "label": "Zone", "align": "left"},
                  {"k": "n", "label": "Players", "fmt": "int"},
                  {"k": "p10", "label": "10th", "fmt": "2"},
                  {"k": "med", "label": "Median", "fmt": "2"},
                  {"k": "p90", "label": "90th", "fmt": "2"}],
         "rows": [{"zone": "Restricted area", "n": 243, "p10": 1.12, "med": 1.28, "p90": 1.44},
                  {"zone": "Lane", "n": 229, "p10": 0.81, "med": 0.95, "p90": 1.09},
                  {"zone": "Mid-range", "n": 197, "p10": 0.71, "med": 0.84, "p90": 0.97},
                  {"zone": "Corner 3", "n": 186, "p10": 0.93, "med": 1.09, "p90": 1.24},
                  {"zone": "Wing 3", "n": 211, "p10": 0.86, "med": 1.02, "p90": 1.17},
                  {"zone": "Top 3", "n": 204, "p10": 0.84, "med": 0.99, "p90": 1.15}]},
    ],
    "stage3": [
        {"type": "table", "title": "Value after the contest adjustment",
         "caption": "Fit on the 10 tracking games — the thinnest evidence in the chain.",
         "cols": [{"k": "lvl", "label": "Contest", "align": "left"},
                  {"k": "n", "label": "Shots", "fmt": "int"},
                  {"k": "d", "label": "Def. dist (ft)", "fmt": "1"},
                  {"k": "int", "label": "Interior", "fmt": "3"},
                  {"k": "jump", "label": "Jump", "fmt": "3"}],
         "rows": [{"lvl": "Open", "n": 1104, "d": 7.4, "int": 1.341, "jump": 1.072},
                  {"lvl": "Light", "n": 1876, "d": 4.9, "int": 1.268, "jump": 1.004},
                  {"lvl": "Average", "n": 1613, "d": 3.3, "int": 1.187, "jump": 0.931},
                  {"lvl": "Plus", "n": 742, "d": 2.1, "int": 1.079, "jump": 0.848},
                  {"lvl": "Blocked", "n": 188, "d": 1.2, "int": 0.943, "jump": 0.761}]},
    ],
    "stage4": [
        {"type": "stat", "items": [
            {"k": "Alternatives graded", "v": "6,974", "n": "teammates at release"},
            {"k": "Median pass-fail", "v": "0.14", "n": "probability"},
            {"k": "Excluded", "v": "18.7%", "n": "outside observed passes"}]},
        {"type": "bars", "title": "Why an alternative was excluded",
         "caption": "Share of all teammate-shot pairs removed before comparison.",
         "unit": "pairs",
         "items": [{"label": "Lane obstructed", "value": 681, "note": "9.8%"},
                   {"label": "Outside pass range", "value": 412, "note": "5.9%"},
                   {"label": "Clock too short", "value": 139, "note": "2.0%"},
                   {"label": "Rim traffic", "value": 71, "note": "1.0%"}]},
    ],
    "stage5": [
        {"type": "stat", "items": [
            {"k": "Shots compared", "v": "1,420", "n": "across 10 games"},
            {"k": "Mean loss", "v": "0.027", "n": "points per shot"},
            {"k": "No loss", "v": "77.9%", "n": "best option was taken"},
            {"k": "Max loss", "v": "0.538", "n": "single shot"}]},
        {"type": "bars", "title": "Distribution of allocation loss",
         "caption": "Heavily concentrated at zero. Most shots are fine.",
         "unit": "shots",
         "items": [{"label": "0.00", "value": 1106, "note": "77.9%"},
                   {"label": "0.00–0.05", "value": 142, "note": "10.0%"},
                   {"label": "0.05–0.15", "value": 103, "note": "7.3%"},
                   {"label": "0.15–0.30", "value": 51, "note": "3.6%"},
                   {"label": "0.30+", "value": 18, "note": "1.3%"}]},
    ],
    "stage6": [
        {"type": "bars", "title": "Shots by regime", "unit": "shots",
         "caption": "Thresholds: misallocation above 90%, close call 50–90%.",
         "items": [{"label": "Good resolution", "value": 981, "note": "69.1%"},
                   {"label": "Close call", "value": 227, "note": "16.0%"},
                   {"label": "Misallocation", "value": 134, "note": "9.4%"},
                   {"label": "Forced resolution", "value": 78, "note": "5.5%"}]},
        {"type": "table", "title": "What each regime looks like",
         "cols": [{"k": "regime", "label": "Regime", "align": "left"},
                  {"k": "n", "label": "Shots", "fmt": "int"},
                  {"k": "level", "label": "Level", "fmt": "2"},
                  {"k": "taken", "label": "Taken", "fmt": "2"},
                  {"k": "loss", "label": "Mean loss", "fmt": "3", "em": True}],
         "rows": [{"regime": "Good resolution", "n": 981, "level": 1.11, "taken": 1.11, "loss": 0.000},
                  {"regime": "Close call", "n": 227, "level": 1.14, "taken": 1.08, "loss": 0.061},
                  {"regime": "Misallocation", "n": 134, "level": 1.21, "taken": 1.02, "loss": 0.194},
                  {"regime": "Forced resolution", "n": 78, "level": 0.74, "taken": 0.74, "loss": 0.000}]},
    ],
    "stage7": [
        {"type": "table", "title": "Where misallocation happens",
         "caption": "Share of each zone's shots flagged, and the loss they carry.",
         "cols": [{"k": "zone", "label": "Zone", "align": "left"},
                  {"k": "n", "label": "Shots", "fmt": "int"},
                  {"k": "rate", "label": "Mis. rate", "fmt": "pct1"},
                  {"k": "share", "label": "Share of loss", "fmt": "pct1", "em": True}],
         "rows": [{"zone": "Lane", "n": 188, "rate": 0.197, "share": 0.284},
                  {"zone": "Mid-range", "n": 171, "rate": 0.163, "share": 0.212},
                  {"zone": "Restricted area", "n": 426, "rate": 0.073, "share": 0.191},
                  {"zone": "Above break 3", "n": 468, "rate": 0.062, "share": 0.189},
                  {"zone": "Corner 3", "n": 167, "rate": 0.054, "share": 0.124}]},
        {"type": "bars", "title": "Was the better option involved earlier?",
         "caption": "Misallocations vs good resolutions. A gap here points at play design.",
         "unit": "shots",
         "items": [{"label": "Never involved", "value": 81, "note": "60.4% vs 38.1%"},
                   {"label": "Touched it earlier", "value": 36, "note": "26.9% vs 41.2%"},
                   {"label": "Passed to shooter", "value": 17, "note": "12.7% vs 20.7%"}]},
    ],
    "stage8": [
        {"type": "stat", "items": [
            {"k": "Allocation loss", "v": "1.73", "n": "points per team-game"},
            {"k": "Teams covered", "v": "18", "n": "from 10 tracking games"},
            {"k": "LOGO validation", "v": "0.55", "n": "team-game correlation"}]},
    ],
}


def stage_payload():
    import json as _j
    import pathlib as _p
    src = _p.Path(__file__).resolve().parent.parent / "stages_text.json"
    doc = _j.loads(src.read_text(encoding="utf-8"))
    out = []
    for s in doc["stages"]:
        s = dict(s)
        s["panels"] = STAGE_PANELS.get(s["key"], [])
        out.append(s)
    return out


data = {
    "meta": {
        "fixture": True,
        "project": "Shot Allocation",
        "subtitle": "What teams give up by taking the shot in front of them",
        "authors": ["Zach Foster", "Shaelyn Rix"],
        "course": "SAL 608 — Machine Learning using R",
        "group": "Group 10 · Team Boston",
        "season": "2025/26",
        "league": "Liga Endesa ACB",
        "source": "SkillCorner Liga Endesa ACB 2025/26 open data",
        "built": datetime.date.today().isoformat(),
        "tracking_games": 10,
        "season_games_covered": 293,
        "season_games_total": 327,
    },
    "zones": ZONES,
    "teams": teams,
    "league": league,
    "players": players,
    "stages": stage_payload(),
}

out = pathlib.Path(__file__).resolve().parent.parent / "data.js"
out.write_text(
    "// Generated by scripts/make_fixture.py — SAMPLE DATA, not real results.\n"
    "window.APP_DATA = " + json.dumps(data, indent=1) + ";\n",
    encoding="utf-8",
)
print(f"wrote {out}  ({out.stat().st_size/1024:.0f} KB, "
      f"{len(teams)} teams, {len(players)} players)")
