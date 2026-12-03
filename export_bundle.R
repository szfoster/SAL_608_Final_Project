# =============================================================================
# export_bundle.R  —  writes data.js for the Shot Allocation page
# =============================================================================
#
# Runs entirely from the caches SAL_608_Final_Project.Rmd writes. Nothing here
# changes a result: the Stage 8 season model is refit with the Rmd's own code,
# and the "stage5.rds vs the other caches" check at the end confirms the
# numbers agree.
#
#   1. Knit SAL_608_Final_Project.Rmd. It writes every file in cache/.
#   2. Set PROJ below to the project folder, then source("export_bundle.R").
#   3. node scripts/check_data.mjs     (optional but recommended)
#   4. Reload index.html.
#
# Required:
#   cache/skillcorner.rds  events, rosters, aliases, shots_agg   (Data load)
#   cache/stage1.rds       agg_cols, the zone column crosswalk    (Stage 1)
#   cache/stage2.rds       price, names_lookup                    (Stage 2)
#   cache/stage5.rds       s5_final, the final Stage 5 run        (Stage 5)
# Optional, each turning on more of the page:
#   cache/appendix.rds     Simulator, film room, tracking rows in Compare
#   cache/impact.rds       Impact tab, Stage 7B / 7C / 8 panels, standings
#                          (both written by the Rmd's "Export for the interactive app")
#   cache/sample.rds       the Impact tab's sample-size section (the Rmd's "Sample size")
#
# Rebuilt here with the Rmd's code: pz, poss, usage, ptype, opts_season,
# team_zone_share, sf, m_season, season_x. sf comes from s5_final, which is
# exactly the Stage 8 model's data.
#
# Everything runs inside local(), so sourcing never replaces an object in your
# R session. To look at what it built:
#   ex <- source("export_bundle.R")$value      then  ls(ex), ex$season_x, ...
# Run it whole (source() or the Source button), not line by line.
# =============================================================================

local({

# --------------------------------------------------------------- settings ---
PROJ    <- "/Users/zach/Desktop/Syracuse Course Work/SAL 608/Final Project"

# Where index.html lives. NULL searches for it: the working directory first,
# then PROJ and its subfolders. Set an explicit path to override.
OUT_DIR <- NULL

SHOW_STANDINGS <- TRUE   # W/L/PS/PA are NOT SkillCorner data: the Rmd's Stage 8 table

# The leave-one-game-out model comparison refits a 500-tree random forest ten
# times, which takes up to a minute. FALSE skips it and hides the Model tab.
RUN_MODEL <- TRUE

META <- list(
  project  = "Shot Allocation",
  subtitle = "What teams give up by taking the shot in front of them",
  authors  = c("Zach Foster", "Shaelyn Rix"),
  course   = "SAL 608 — Machine Learning using R",
  group    = "Group 10 · Team Boston",
  season   = "2025/26",
  league   = "Liga Endesa ACB",
  source   = "SkillCorner Liga Endesa ACB 2025/26 open data",
  # coverage, as SkillCorner states it: games in the season aggregates, and all
  # league games including the playoffs
  season_games_covered = 293L,
  season_games_total   = 327L
)

# ------------------------------------------------------------------ setup ---
for (p in c("dplyr", "tidyr", "purrr", "stringr", "tibble", "jsonlite"))
  if (!requireNamespace(p, quietly = TRUE))
    stop("Package '", p, "' is not installed. install.packages(\"", p, "\")",
         call. = FALSE)

suppressPackageStartupMessages({
  library(dplyr); library(tidyr); library(purrr)
  library(stringr); library(tibble); library(jsonlite)
})

# Resolve where data.js goes, and fail before doing any work if it would land
# away from the page -- otherwise the page keeps showing the sample data.
has_page <- function(d)
  !is.na(d) && nzchar(d) && file.exists(file.path(d, "index.html"))

if (is.null(OUT_DIR)) {
  OUT_DIR <- NA_character_
  for (d in c(getwd(), PROJ))
    if (has_page(d)) { OUT_DIR <- d; break }

  if (is.na(OUT_DIR)) {
    hits <- list.files(PROJ, pattern = "^index\\.html$",
                       recursive = TRUE, full.names = TRUE)
    if (length(hits) > 1)
      message("Found ", length(hits), " copies of index.html; using the first:\n  ",
              paste(hits, collapse = "\n  "))
    if (length(hits)) OUT_DIR <- dirname(hits[1])
  }

  if (is.na(OUT_DIR))
    stop("Could not find index.html in:\n  ", getwd(), "\n  ", PROJ,
         " (including subfolders)",
         "\n\nSet OUT_DIR at the top of this file to the folder you unzipped:",
         "\n  OUT_DIR <- \"~/Downloads/shot-allocation-app\"", call. = FALSE)
}

OUT_DIR <- normalizePath(OUT_DIR, mustWork = FALSE)
if (!has_page(OUT_DIR))
  stop("No index.html in OUT_DIR:\n  ", OUT_DIR,
       "\n\ndata.js would be written there, but the page is somewhere else, so",
       "\nthe page would keep showing the sample data. Point OUT_DIR at the",
       "\nfolder holding index.html.", call. = FALSE)
cat("writing data.js to ", OUT_DIR, "\n", sep = "")

CACHE <- file.path(PROJ, "cache")
if (!dir.exists(CACHE))
  stop("No cache folder at:\n  ", CACHE, "\nCheck PROJ at the top of this file.",
       call. = FALSE)

want <- c("skillcorner.rds", "stage1.rds", "stage2.rds", "stage5.rds")
gone <- want[!file.exists(file.path(CACHE, want))]
if (length(gone))
  stop("Missing cache file(s): ", paste(gone, collapse = ", "),
       "\nRun the final project far enough to write them.", call. = FALSE)

# Every section that fails is recorded here and listed in the status report at
# the end, so nothing goes missing silently.
PROBLEMS <- character()
note_problem <- function(...) PROBLEMS <<- c(PROBLEMS, paste0(...))
`%or%` <- function(a, b) if (is.null(a) || length(a) == 0) b else a

cat("reading cache from ", CACHE, "\n", sep = "")
CACHE_FILES <- c(skillcorner = "skillcorner.rds", stage1 = "stage1.rds", stage2 = "stage2.rds",
                 stage5 = "stage5.rds", simulator = "appendix.rds",
                 impact = "impact.rds", sample = "sample.rds")
cinfo <- file.info(file.path(CACHE, CACHE_FILES))
for (i in seq_along(CACHE_FILES))
  cat(sprintf("  %-12s %-16s %s\n", names(CACHE_FILES)[i], CACHE_FILES[i],
              if (is.na(cinfo$mtime[i])) "-- missing --" else format(cinfo$mtime[i], "%Y-%m-%d %H:%M")))
sk <- readRDS(file.path(CACHE, "skillcorner.rds"))
s1 <- readRDS(file.path(CACHE, "stage1.rds"))
s2 <- readRDS(file.path(CACHE, "stage2.rds"))
s5 <- readRDS(file.path(CACHE, "stage5.rds"))

# the optional caches; each one missing hides the part of the page it feeds
read_opt <- function(f) { f <- file.path(CACHE, f); if (file.exists(f)) readRDS(f) else NULL }
app  <- read_opt("appendix.rds")
impx <- read_opt("impact.rds")
smpx <- read_opt("sample.rds")
for (x in list(list("appendix", app), list("impact", impx), list("sample", smpx)))
  if (!is.null(x[[2]]))
    cat("  ", x[[1]], " log: ", paste(x[[2]]$log %or% "none", collapse = " | "), "\n", sep = "")

events   <- sk$events
rosters  <- sk$rosters
aliases  <- sk$aliases
price    <- s2$price
names_lookup <- s2$names_lookup
agg_cols <- s1$agg_cols
s5_final <- s5$s5_final

for (nm in c("events", "rosters", "aliases", "price", "names_lookup",
             "agg_cols", "s5_final"))
  if (is.null(get(nm)))
    stop("'", nm, "' is not in the cache files. ",
         "Your caches may predate the current pipeline - re-run that stage.",
         call. = FALSE)

# ------------------------------------------------------- rebuild from sa ----
canon <- function(x) {
  m <- setNames(aliases$canonical_player_id, aliases$player_id)
  as.integer(ifelse(as.character(x) %in% names(m), m[as.character(x)], x))
}

sa        <- sk$shots_agg |> filter(team_name != "total")
zone_cols <- imap(agg_cols, \(p, z) tibble(zone = z, col = p)) |> list_rbind()

family_map <- c("Restricted area" = "Interior", "Lane" = "Interior",
                "Mid-range" = "Jump", "Corner 3" = "Jump",
                "Wing 3" = "Jump", "Top 3" = "Jump")

pz <- sa |>
  mutate(pid = canon(player_id)) |>
  select(pid, matches("^zone_.*_(attempts|mades)$")) |>
  pivot_longer(-pid, names_to = c("col", "stat"),
               names_pattern = "^(zone_.*)_(attempts|mades)$") |>
  inner_join(zone_cols, by = "col") |>
  group_by(pid, zone, stat) |>
  summarise(v = sum(value, na.rm = TRUE), .groups = "drop") |>
  pivot_wider(names_from = stat, values_from = v)

poss <- sa |>
  mutate(pid = canon(player_id)) |>
  group_by(pid) |>
  summarise(poss = sum(possessions_played, na.rm = TRUE), .groups = "drop")

usage <- sa |>
  mutate(pid = canon(player_id)) |>
  group_by(pid) |>
  summarise(att = sum(attempts, na.rm = TRUE),
            poss = sum(possessions_played, na.rm = TRUE), .groups = "drop") |>
  mutate(usage = att / pmax(poss, 1) * 100)

ptype <- pz |>
  mutate(fam = unname(family_map[zone])) |>
  group_by(pid) |>
  summarise(att = sum(attempts),
            int_share = sum(attempts[fam == "Interior"]) / pmax(att, 1),
            .groups = "drop") |>
  mutate(type = case_when(att < 20         ~ "Low volume",
                          int_share >= 0.6 ~ "Interior",
                          int_share <= 0.4 ~ "Perimeter",
                          TRUE             ~ "Mixed"))

opts_season <- sa |>
  mutate(pid = canon(player_id)) |>
  select(team = team_name, pid, matches("^zone_.*_attempts$")) |>
  pivot_longer(-c(team, pid), names_to = "col", values_to = "attempts") |>
  mutate(col = str_remove(col, "_attempts$")) |>
  inner_join(zone_cols, by = "col") |>
  group_by(team, pid, zone) |>
  summarise(attempts = sum(attempts, na.rm = TRUE), .groups = "drop") |>
  filter(attempts > 0) |>
  left_join(price |> select(pid, zone, value), by = c("pid", "zone")) |>
  left_join(ptype |> select(pid, type), by = "pid") |>
  left_join(poss, by = "pid")

team_zone_share <- opts_season |>
  group_by(team, zone) |>
  summarise(att = sum(attempts), .groups = "drop") |>
  group_by(team) |>
  mutate(share = att / sum(att)) |>
  ungroup()

# ------------------------------------------- Stage 8 model and season_x -----
zone5_map <- c("Restricted area" = "RA", "Lane" = "Paint", "Mid-range" = "Mid",
               "Corner 3" = "Corner3", "Wing 3" = "AboveBreak3",
               "Top 3" = "AboveBreak3")

sf <- s5_final |>
  select(-any_of(c("contested_flag", "dribbles_ev"))) |>
  left_join(events$shots |> transmute(shotId = id,
                                      contested_flag = contested,
                                      dribbles_ev = dribblesBefore),
            by = "shotId") |>
  mutate(gameId = as.character(gameId),
         zone5  = factor(zone5_map[zone],
                         levels = c("RA","Paint","Mid","Corner3","AboveBreak3")),
         od  = coalesce(dribbles_ev > 0, FALSE),
         c2  = as.numeric(contested_flag & !three),
         c3  = as.numeric(contested_flag &  three),
         od2 = as.numeric(od & !three),
         od3 = as.numeric(od &  three))

# scale_fm needs the box-score convention columns; join them if Stage 5
# did not carry them through.
if (!all(c("fouled", "outcome") %in% names(sf)))
  sf <- sf |>
    left_join(events$shots |> transmute(shotId = id, fouled, outcome),
              by = "shotId")

m_season <- lm(loss_c ~ zone5 + c2 + c3 + od2 + od3, data = sf)
scale_fm <- nrow(sf) / sum(!(sf$fouled & !sf$outcome))

season_x <- sa |>
  group_by(team = team_name) |>
  summarise(games       = max(games_played, na.rm = TRUE),
            poss        = sum(possessions_played, na.rm = TRUE) / 5,
            RA          = sum(zone_restricted_area_attempts, na.rm = TRUE),
            Paint       = sum(zone_paint_non_ra_attempts,    na.rm = TRUE),
            Mid         = sum(zone_mid_range_attempts,       na.rm = TRUE),
            Corner3     = sum(zone_corner_3_attempts,        na.rm = TRUE),
            AboveBreak3 = sum(zone_above_break_3_attempts,   na.rm = TRUE),
            c2          = sum(contested_two_attempts,        na.rm = TRUE),
            c3          = sum(contested_three_attempts,      na.rm = TRUE),
            od2         = sum(od_two_attempts,               na.rm = TRUE),
            od3         = sum(od_three_attempts,             na.rm = TRUE),
            .groups = "drop") |>
  mutate(N = RA + Paint + Mid + Corner3 + AboveBreak3)

X <- with(season_x, cbind(N, Paint, Mid, Corner3, AboveBreak3, c2, c3, od2, od3))
b <- coef(m_season); V <- vcov(m_season)

season_x <- season_x |>
  mutate(exp_loss = as.vector(X %*% b) * scale_fm,
         se       = sqrt(rowSums((X %*% V) * X)) * scale_fm,
         loss_pg  = exp_loss / games,
         lo_pg    = (exp_loss - 1.96 * se) / games,
         hi_pg    = (exp_loss + 1.96 * se) / games,
         per100   = exp_loss / poss * 100)

cat("rebuilt: ", nrow(sf), " shots, ", nrow(season_x), " teams, league ",
    round(sum(season_x$exp_loss) / sum(season_x$games), 2),
    " pts lost per team-game\n", sep = "")

# ------------------------------------------------------------- standings ----
# NOT SkillCorner data: the Rmd's Stage 8 table (entered by hand from the
# published 2025-26 regular season), saved in impact.rds.
standings <- impx$wins$standings
if (SHOW_STANDINGS && is.null(standings)) {
  note_problem("standings: impact.rds has no standings table, so W/L are left out")
  SHOW_STANDINGS <- FALSE
}

# ----------------------------------------------------------------- helpers --
slug <- function(x) x |> str_to_lower() |>
  str_replace_all("[^a-z0-9]+", "-") |> str_remove_all("^-|-$")

abbrev <- function(x) {
  drop <- "\\b(bc|cb|club|basket|baloncesto|basquet|sa|sad|ab|bk)\\b"
  core <- x |> str_to_lower() |> str_replace_all(drop, " ") |> str_squish()
  core <- ifelse(core == "", str_to_lower(x), core)
  map_chr(str_split(core, " "),
          \(p) str_to_upper(str_sub(paste0(p, collapse = ""), 1, 3)))
}

# Six model zones collapse to five for display; Wing 3 and Top 3 merge.
ZKEY <- c("Restricted area" = "RA", "Lane" = "Paint", "Mid-range" = "Mid",
          "Corner 3" = "C3", "Wing 3" = "AB3", "Top 3" = "AB3")
ZONES <- list(
  list(key = "RA",    label = "Restricted area", short = "RA"),
  list(key = "Paint", label = "Lane",            short = "Paint"),
  list(key = "Mid",   label = "Mid-range",       short = "Mid"),
  list(key = "C3",    label = "Corner 3",        short = "C3"),
  list(key = "AB3",   label = "Above break 3",   short = "AB3"))
ZORDER <- c("RA", "Paint", "Mid", "C3", "AB3")

num_or_null <- function(x)
  if (all(is.na(x))) rep(NA_real_, length(x)) else as.numeric(x)

# ------------------------------------------------------------------ teams ---
tm <- season_x |>
  transmute(team, id = slug(team), abbrev = abbrev(team),
            games = as.integer(games), poss = as.numeric(poss),
            loss_pg = as.numeric(loss_pg), lo_pg = as.numeric(lo_pg),
            hi_pg = as.numeric(hi_pg), per100 = as.numeric(per100))

if (SHOW_STANDINGS) {
  gap <- setdiff(tm$team, standings$team)
  if (length(gap)) {
    note_problem("standings: no row for ", paste(gap, collapse = ", "), " (check the Rmd's standings table)")
    warning("No standings row for: ", paste(gap, collapse = ", "),
            " - null W/L for those.", call. = FALSE)
  }
  tm <- tm |>
    left_join(standings |> select(team, W, L, ps, pa), by = "team") |>
    rename(w = W, l = L)
} else {
  tm <- tm |> mutate(w = NA_real_, l = NA_real_, ps = NA_real_, pa = NA_real_)
}

# Tracking coverage: offTeamId -> teamName -> season_x$team.
tracked <- tibble(team = tm$team, tracked_games = 0L)
hit <- s5_final |>
  distinct(gameId, offTeamId) |>
  left_join(rosters |> distinct(teamId, teamName),
            by = c("offTeamId" = "teamId")) |>
  count(team = teamName, name = "tracked_games")

if (length(intersect(hit$team, tm$team)) == 0) {
  note_problem("team names: tracking names (rosters) match none of the season names, so tracked games, ",
               "simulator shots and team pages cannot be linked")
  warning("rosters$teamName does not match season_x$team - tracking coverage ",
          "left at 0.\n  rosters: ", paste(head(sort(unique(hit$team)), 3), collapse = ", "),
          "\n  season : ", paste(head(sort(tm$team), 3), collapse = ", "),
          "\n  Add a crosswalk here if you want that row filled.", call. = FALSE)
} else {
  tracked <- tibble(team = tm$team) |>
    left_join(hit, by = "team") |>
    mutate(tracked_games = coalesce(as.integer(tracked_games), 0L))
}
miss_trk <- setdiff(hit$team, tm$team)
if (length(miss_trk) && length(miss_trk) < nrow(hit))
  note_problem("team names: tracked team(s) not in the season file, so their games don't link to a team page: ",
               paste(miss_trk, collapse = ", "))
tm <- tm |> left_join(tracked, by = "team")

tshare <- team_zone_share |>
  mutate(z = unname(ZKEY[zone])) |>
  filter(!is.na(z)) |>
  group_by(team, z) |>
  summarise(att = sum(att), .groups = "drop_last") |>
  mutate(share = att / sum(att)) |>
  ungroup()

share_list <- tshare |> select(team, z, share) |>
  pivot_wider(names_from = z, values_from = share, values_fill = 0)
for (k in ZORDER) if (!k %in% names(share_list)) share_list[[k]] <- 0
share_list <- share_list[, c("team", ZORDER)]

teams_json <- tm |>
  left_join(share_list, by = "team") |>
  arrange(desc(loss_pg)) |>
  pmap(function(...) {
    r <- list(...)
    list(id = r$id, name = r$team, abbrev = r$abbrev, logo = NULL,
         w = r$w, l = r$l, ps = r$ps, pa = r$pa,
         games = r$games, poss = r$poss, tracked_games = r$tracked_games,
         loss_pg = r$loss_pg, lo_pg = r$lo_pg, hi_pg = r$hi_pg,
         per100 = r$per100,
         zone_share = set_names(map(ZORDER, \(k) r[[k]]), ZORDER))
  })

# ---------------------------------------------------------------- players ---
pz5 <- price |>
  mutate(z = unname(ZKEY[zone])) |>
  filter(!is.na(z), !is.na(value)) |>
  group_by(pid, z) |>
  summarise(att = sum(attempts, na.rm = TRUE),
            value = if (sum(attempts, na.rm = TRUE) > 0)
                      weighted.mean(value, attempts) else mean(value),
            .groups = "drop")

pteam <- opts_season |>
  group_by(pid, team) |>
  summarise(att = sum(attempts, na.rm = TRUE), .groups = "drop_last") |>
  slice_max(att, n = 1, with_ties = FALSE) |>
  ungroup() |> select(pid, team)

pbase <- pteam |>
  left_join(names_lookup, by = "pid") |>
  left_join(ptype |> select(pid, type), by = "pid") |>
  left_join(usage |> select(pid, poss, usage), by = "pid") |>
  left_join(pz5 |> group_by(pid) |>
              summarise(att_p = sum(att),
                        value_wtd = if (sum(att) > 0)
                          weighted.mean(value, att) else NA_real_,
                        .groups = "drop"),
            by = "pid") |>
  filter(!is.na(att_p), att_p > 0) |>
  transmute(pid = as.character(pid),
            name = coalesce(player_name, paste0("Player ", pid)),
            team_id = slug(team),
            type = coalesce(type, "Unclassified"),
            att = as.numeric(att_p),
            poss = num_or_null(poss), usage = num_or_null(usage),
            value_wtd = as.numeric(value_wtd))

zone_by_pid <- lapply(
  split(pz5, as.character(pz5$pid)),
  function(d) set_names(
    lapply(seq_len(nrow(d)), \(i) list(att = d$att[i], value = d$value[i])),
    d$z))

players_json <- pbase |>
  arrange(team_id, desc(att)) |>
  pmap(function(...) {
    r <- list(...)
    c(r[c("pid","name","team_id","type","att","poss","usage","value_wtd")],
      list(zones = zone_by_pid[[r$pid]] %or% list()))
  })

# ----------------------------------------------------------------- league ---
pr5 <- tshare |>
  group_by(z) |>
  summarise(lo = unname(quantile(share, .10)),
            hi = unname(quantile(share, .90)),
            mean = mean(share), .groups = "drop")
pick <- function(col) set_names(map(ZORDER, \(k) pr5[[col]][pr5$z == k][1]), ZORDER)

league_json <- list(
  zone_share_lo = pick("lo"), zone_share_hi = pick("hi"),
  zone_share_mean = pick("mean"),
  zone_price = set_names(
    map(ZORDER, \(k) { d <- pz5[pz5$z == k, ]
                       if (nrow(d)) weighted.mean(d$value, d$att) else NA_real_ }),
    ZORDER),
  loss_pg_mean = weighted.mean(tm$loss_pg, tm$games),
  per100_mean  = weighted.mean(tm$per100,  tm$poss))

# ------------------------------------------------------- stage evidence -----
# Narrative comes from stages_text.json; the panels below are computed here.
# Each stage is wrapped so that one failure costs that panel, not the export.

col <- function(k, label, fmt = NULL, align = NULL, em = NULL)
  Filter(Negate(is.null), list(k = k, label = label, fmt = fmt,
                               align = align, em = em))
p_table <- function(title, caption, cols, rows)
  list(type = "table", title = title, caption = caption, cols = cols,
       rows = rows)
p_stat <- function(...) list(type = "stat", items = list(...))
item   <- function(k, v, n = NULL) Filter(Negate(is.null), list(k = k, v = v, n = n))
p_bars <- function(title, caption, unit, df)   # df: label, value, note
  list(type = "bars", title = title, caption = caption, unit = unit,
       items = pmap(df, \(label, value, note)
                    list(label = label, value = value, note = note)))
fmt_pct <- function(x, d = 1) paste0(formatC(100 * x, format = "f", digits = d), "%")
fmt_n   <- function(x) formatC(x, format = "d", big.mark = ",")

SIM_STEP <- NULL
safe <- function(key, expr) tryCatch(expr, error = function(e) {
  # name the failing call, and for the simulator the step it was on
  cl    <- conditionCall(e)
  where <- if (is.null(cl)) "" else paste0("  [in ", paste(deparse(cl, width.cutoff = 70L), collapse = " "), "]")
  step  <- if (key == "sim" && !is.null(SIM_STEP)) paste0(" (step: ", SIM_STEP, ")") else ""
  note_problem(key, step, ": ", conditionMessage(e), where)
  warning("stage panel '", key, "' skipped: ", conditionMessage(e), call. = FALSE)
  list()
})

# The hold value and the Stage 6 cutoffs, as the Rmd set them (appendix.rds).
# Without it: s5_final$hold is FLOOR or NA, and the Rmd's cutoffs are 0.90 / 0.50.
FLOOR   <- app$consts$FLOOR   %or% suppressWarnings(max(s5_final$hold, na.rm = TRUE))
P_MIS   <- app$consts$P_MIS   %or% 0.90
P_CLOSE <- app$consts$P_CLOSE %or% 0.50
if (!is.finite(FLOOR)) FLOOR <- NA_real_

# Stage 6/7 reclassification, rebuilt from s5_final exactly as the Rmd does.
s6x <- safe("s6", {
  d <- s5_final |>
    mutate(level = pmax(v_taken, coalesce(best_mate - infl, -Inf)),
           regime = case_when(p_better > P_MIS   ~ "Misallocation",
                              p_better > P_CLOSE ~ "Close call",
                              level < FLOOR      ~ "Forced resolution",
                              TRUE               ~ "Good resolution"),
           regime = factor(regime, levels = c("Good resolution", "Close call",
                                              "Misallocation", "Forced resolution")))
  d
})

PANELS <- list()

PANELS$stage0 <- safe("stage0", {
  tabs <- keep(events, is.data.frame)
  list(
    p_stat(item("Tracking games", fmt_n(n_distinct(s5_final$gameId)),
                paste0("of ", META$season_games_total, " league games")),
           item("Event tables", fmt_n(length(tabs)), "shots, passes, touches, ..."),
           item("Shot events", fmt_n(nrow(events$shots)), "across the tracked games"),
           item("Shots compared", fmt_n(nrow(s5_final)), "after Stage 5 filters")),
    p_table("What the event feed contains",
            "Row counts per table. Stage 5 uses only the shots that survive filtering.",
            list(col("table", "Table", align = "left"),
                 col("rows", "Rows", fmt = "int"),
                 col("cols", "Columns", fmt = "int")),
            tibble(table = names(tabs),
                   rows  = map_int(tabs, nrow),
                   cols  = map_int(tabs, ncol)) |> arrange(desc(rows))))
})

PANELS$stage1 <- safe("stage1", {
  z <- price |>
    group_by(zone) |>
    summarise(fg   = weighted.mean(fg_value,   attempts),
              foul = weighted.mean(foul_value, attempts),
              oreb = weighted.mean(oreb_value, attempts),
              total = weighted.mean(value,     attempts),
              .groups = "drop") |>
    arrange(desc(total))
  list(p_table("What a shot is worth, by component",
               "Attempt-weighted points per attempt. Field points alone understate every zone.",
               list(col("zone", "Zone", align = "left"),
                    col("fg", "Field", fmt = "3"), col("foul", "Foul", fmt = "3"),
                    col("oreb", "O-reb", fmt = "3"),
                    col("total", "Total", fmt = "3", em = TRUE)),
               z))
})

PANELS$stage2 <- safe("stage2", {
  z <- price |>
    group_by(zone) |>
    summarise(n = n(), p10 = unname(quantile(value, .10)),
              med = median(value), p90 = unname(quantile(value, .90)),
              .groups = "drop") |>
    arrange(desc(med))
  list(
    p_stat(item("Players priced", fmt_n(n_distinct(price$pid)), "at least one zone"),
           item("Player-zones", fmt_n(nrow(price)), "after shrinkage"),
           item("Median attempts", fmt_n(round(median(price$attempts))),
                "per priced player-zone")),
    p_table("Spread of player prices within each zone",
            "Shrunk toward the league rate; the thinnest samples move least.",
            list(col("zone", "Zone", align = "left"), col("n", "Players", fmt = "int"),
                 col("p10", "10th", fmt = "2"), col("med", "Median", fmt = "2", em = TRUE),
                 col("p90", "90th", fmt = "2")),
            z))
})

PANELS$stage3 <- safe("stage3", {
  stopifnot(all(c("contestLevel", "closestDefDist", "v_taken") %in% names(s5_final)))
  z <- s5_final |>
    mutate(fam = unname(family_map[zone])) |>
    filter(!is.na(contestLevel)) |>
    group_by(lvl = as.character(contestLevel)) |>
    summarise(n = n(), d = mean(closestDefDist, na.rm = TRUE),
              int  = mean(v_taken[fam == "Interior"], na.rm = TRUE),
              jump = mean(v_taken[fam == "Jump"],     na.rm = TRUE),
              .groups = "drop") |>
    arrange(desc(d))
  list(p_table("Value of the shot taken, by contest level",
               "Fit on the tracking games alone - the thinnest evidence in the chain.",
               list(col("lvl", "Contest", align = "left"), col("n", "Shots", fmt = "int"),
                    col("d", "Def. dist (ft)", fmt = "1"),
                    col("int", "Interior", fmt = "3"), col("jump", "Jump", fmt = "3")),
               z))
})

PANELS$stage4 <- safe("stage4", {
  # the options the final Stage 5 compares: inside the range of real passes,
  # and through its feasibility rules
  a <- s5$alt_feasible %or% s5$alt_supported
  if (is.null(a)) stop("alt_supported not in stage5.rds")
  ok <- if ("time_ok" %in% names(a)) a$time_ok else rep(TRUE, nrow(a))
  dropped <- if (!is.null(s5$alt_feasible)) nrow(s5$alt_supported) - nrow(s5$alt_feasible) else NA
  list(p_stat(
    item("Alternatives graded", fmt_n(sum(ok, na.rm = TRUE)), "teammates at release"),
    if (is.na(dropped)) item("Teammate-shot pairs", fmt_n(nrow(a)), "before the clock filter")
    else item("Dropped by the rules", fmt_n(dropped), "rim traffic, too close to the shooter"),
    item("Median pass-fail", formatC(median(a$p_fail, na.rm = TRUE), format = "f", digits = 3),
         "probability the pass misses"),
    item("Must shoot", fmt_pct(mean(a$must_shoot[ok], na.rm = TRUE)),
         "no time to pass and reset")))
})

PANELS$stage5 <- safe("stage5", {
  l <- s5_final$loss_c
  br <- cut(l, c(-Inf, 1e-9, .05, .15, .30, Inf),
            labels = c("0.00", "0.00-0.05", "0.05-0.15", "0.15-0.30", "0.30+"))
  d <- tibble(label = levels(br), value = as.integer(table(br))) |>
    mutate(note = fmt_pct(value / sum(value)))
  list(
    p_stat(item("Shots compared", fmt_n(nrow(s5_final)),
                paste0("across ", n_distinct(s5_final$gameId), " games")),
           item("Mean loss", formatC(mean(l), format = "f", digits = 3), "points per shot"),
           item("No loss", fmt_pct(mean(l == 0)), "best option was taken"),
           item("Max loss", formatC(max(l), format = "f", digits = 3), "single shot")),
    p_bars("Distribution of allocation loss",
           "Heavily concentrated at zero. Most shots are fine.", "shots", d))
})

PANELS$stage6 <- safe("stage6", {
  if (!nrow(s6x)) stop("regime rebuild failed")
  cnt <- s6x |> count(regime, name = "value") |>
    mutate(label = as.character(regime), note = fmt_pct(value / sum(value))) |>
    select(label, value, note)
  tab <- s6x |>
    group_by(regime) |>
    summarise(n = n(), level = mean(level[is.finite(level)]),
              taken = mean(v_taken), loss = mean(loss_c), .groups = "drop") |>
    mutate(regime = as.character(regime))
  list(
    p_bars("Shots by regime",
           paste0("Thresholds: misallocation above ", fmt_pct(P_MIS, 0),
                  ", close call ", fmt_pct(P_CLOSE, 0), "-", fmt_pct(P_MIS, 0),
                  "; hold value ", formatC(FLOOR, format = "f", digits = 3), "."),
           "shots", cnt),
    p_table("What each regime looks like", NULL,
            list(col("regime", "Regime", align = "left"), col("n", "Shots", fmt = "int"),
                 col("level", "Level", fmt = "2"), col("taken", "Taken", fmt = "2"),
                 col("loss", "Mean loss", fmt = "3", em = TRUE)),
            tab))
})

PANELS$stage7 <- safe("stage7", {
  if (!nrow(s6x)) stop("regime rebuild failed")
  tot <- sum(s6x$loss_c)
  byz <- s6x |>
    group_by(zone) |>
    summarise(n = n(), rate = mean(regime == "Misallocation"),
              share = sum(loss_c) / tot, .groups = "drop") |>
    arrange(desc(share))
  cre <- s6x |>
    left_join(events$shots |> transmute(shotId = id, catchAndShoot, dribblesBefore),
              by = "shotId") |>
    mutate(creation = case_when(catchAndShoot       ~ "Catch and shoot",
                                dribblesBefore == 0 ~ "No dribble",
                                TRUE                ~ "Off the dribble")) |>
    group_by(creation) |>
    summarise(n = n(), rate = mean(regime == "Misallocation"),
              share = sum(loss_c) / tot, .groups = "drop") |>
    arrange(desc(share))
  list(
    p_table("Where misallocation happens", "Share of each zone's shots flagged, and the loss they carry.",
            list(col("zone", "Zone", align = "left"), col("n", "Shots", fmt = "int"),
                 col("rate", "Mis. rate", fmt = "pct1"),
                 col("share", "Share of loss", fmt = "pct1", em = TRUE)),
            byz),
    p_table("How the shot was created", NULL,
            list(col("creation", "Creation", align = "left"), col("n", "Shots", fmt = "int"),
                 col("rate", "Mis. rate", fmt = "pct1"),
                 col("share", "Share of loss", fmt = "pct1", em = TRUE)),
            cre))
})

PANELS$stage8 <- safe("stage8", {
  r2 <- summary(m_season)$r.squared
  top <- season_x |> arrange(desc(loss_pg)) |>
    transmute(team, games = as.integer(games), loss_pg, per100) |>
    slice(c(1:3, (n() - 2):n()))
  list(
    p_stat(item("Allocation loss", formatC(sum(season_x$exp_loss) / sum(season_x$games),
                                       format = "f", digits = 2), "points per team-game"),
           item("Teams covered", fmt_n(nrow(season_x)),
                paste0("from ", n_distinct(s5_final$gameId), " tracking games")),
           item("Model R²", formatC(r2, format = "f", digits = 3),
                "shot-level, in sample")),
    p_table("Highest and lowest allocation loss", "Top three and bottom three teams by points given up per game.",
            list(col("team", "Team", align = "left"), col("games", "Games", fmt = "int"),
                 col("loss_pg", "Loss / game", fmt = "2", em = TRUE),
                 col("per100", "Per 100", fmt = "2")),
            top))
})

# ----------------------------------------------------- assemble stages ------
stages_json <- list()
txt_path <- file.path(OUT_DIR, "stages_text.json")
if (!file.exists(txt_path)) {
  warning("stages_text.json not found in ", OUT_DIR,
          " - the How it works tab will be hidden.", call. = FALSE)
} else {
  doc <- fromJSON(txt_path, simplifyDataFrame = FALSE)
  stages_json <- map(doc$stages, \(s) {
    s$panels <- PANELS[[s$key]] %or% list()
    s
  })
  filled <- sum(map_int(stages_json, \(s) length(s$panels) > 0))
  cat("  stages           ", length(stages_json),
      " (", filled, " with evidence panels)\n", sep = "")
}

# =============================================================================
# Simulator, film room and compare  —  from cache/appendix.rds
# =============================================================================
# Written by the Rmd's "Export for the interactive app". Without it the
# Simulator tab is hidden and Compare shows season data only; nothing else
# changes.

I_ <- function(x) I(x)                     # keep length-1 columns as arrays
columnar <- function(df) {
  lapply(as.list(df), \(v) {
    if (is.factor(v))  v <- as.character(v)
    if (is.logical(v)) v <- as.integer(v)
    I_(unname(v))
  })
}
named_list <- function(keys, vals) as.list(setNames(vals, keys))

sim_json <- NULL; model_json <- NULL
if (is.null(app))
  message("NOTE: no cache/appendix.rds - knit the Rmd through its Export section ",
          "to enable the Simulator tab.")

team_slug_of <- function(ids) {
  tn <- (app$team_names %or% rosters |> distinct(teamId, teamName))
  slug(tn$teamName[match(ids, tn$teamId)])
}
team_name_of <- function(ids) {
  tn <- (app$team_names %or% rosters |> distinct(teamId, teamName))
  tn$teamName[match(ids, tn$teamId)]
}

sim_json <- if (!is.null(app)) safe("sim", {
  SIM_STEP <- "checking parts"
  need_parts <- c("shots", "alts", "valuation", "taken", "prices", "skill", "coefs", "consts")
  gone <- need_parts[map_lgl(need_parts, \(k) is.null(app[[k]]))]
  if (length(gone)) stop("appendix.rds is missing: ", paste(gone, collapse = ", "))

  Vv <- app$valuation; K <- app$coefs; Cc <- app$consts

  # Stage 5's rim rule drops rim catches with two or more defenders within 4 ft,
  # i.e. it allows at most one. The engine reads that limit from consts.
  Cc$MAX_RIM_DEF4 <- Cc$MAX_RIM_DEF4 %or% 1
  if (all(c("heavy_rim", "n_def4", "zone_priced") %in% names(app$alts))) {
    a <- app$alts |> filter(!is.na(heavy_rim))
    rule <- a$zone_priced == "Restricted area" & coalesce(a$n_def4, 0L) > Cc$MAX_RIM_DEF4
    if (isTRUE(any(rule != a$heavy_rim, na.rm = TRUE)))
      note_problem("sim: MAX_RIM_DEF4 = ", Cc$MAX_RIM_DEF4, " does not reproduce Stage 5's heavy_rim flags")
  }

  SIM_STEP <- "shots"
  # ---- shots: the order of s5_final, so every array lines up -------------
  sh <- app$shots |>
    semi_join(s5_final |> select(shotId), by = "shotId") |>
    mutate(shotId = as.character(shotId))
  sh <- sh[match(as.character(s5_final$shotId), sh$shotId), ] |> filter(!is.na(shotId))
  tko <- app$taken$oos |> mutate(shotId = as.character(shotId))
  tki <- app$taken$ins |> mutate(shotId = as.character(shotId))
  sfd <- sf |> transmute(shotId = as.character(shotId),
                         z5 = as.integer(zone5) - 1L, c2, c3, od2, od3)
  opp_tbl <- app$opp %or% tibble(gameId = character(), offTeamId = integer(), oppTeamId = integer())

  shots_tbl <- sh |>
    left_join(tko |> select(shotId, v_oos = v_taken, sd_oos = sd_taken), by = "shotId") |>
    left_join(tki |> select(shotId, v_ins = v_taken, sd_ins = sd_taken), by = "shotId") |>
    left_join(sfd, by = "shotId") |>
    left_join(opp_tbl |> mutate(gameId = as.character(gameId)) |> select(gameId, offTeamId, oppTeamId),
              by = c("gameId", "offTeamId")) |>
    transmute(id = shotId, game = as.character(gameId),
              team = team_slug_of(offTeamId), team_name = team_name_of(offTeamId),
              opp = team_slug_of(oppTeamId), opp_name = team_name_of(oppTeamId),
              pid = as.character(pid), shooter_id = as.character(shooterId),
              zone, contest = as.character(contestLevel),
              creation = if ("creation" %in% names(sh)) creation else NA_character_,
              period = as.integer(period), clock = as.numeric(startGameClock),
              shot_clock = as.numeric(shotClock), time_left = as.numeric(time_left),
              outcome = as.integer(outcome), rest_pts = as.numeric(rest_pts),
              sx = round(sx, 4), sy = round(sy, 4),
              v_oos, sd_oos, v_ins, sd_ins, z5, c2, c3, od2, od3,
              loss = loss_c, p_better, best_c, infl, sd_max, mu_max, best_mate,
              # the Rmd says "Forced" and "Good"; the app uses the Stage 6 names in full
              level,
              regime = dplyr::recode(as.character(regime), "Forced" = "Forced resolution",
                                     "Good" = "Good resolution"),
              source,
              best_pid = as.character(best_pid),
              best_zone = if ("best_label" %in% names(sh)) best_label else best_zone,
              involve = if ("involve" %in% names(sh)) involve else NA_character_)

  ix <- setNames(seq_len(nrow(shots_tbl)) - 1L, shots_tbl$id)

  SIM_STEP <- "alternatives"
  # ---- alternatives: every feature Stage 4 built, plus R's own values ----
  ao <- (app$alts_oos %or% tibble(shotId = integer(), pid = integer())) |>
    mutate(shotId = as.character(shotId), pid = as.character(pid)) |>
    select(shotId, pid, any_of(c("p_priced", "v_shot2", "p_sh", "ev")))
  for (k in c("p_priced", "v_shot2", "p_sh", "ev")) if (!k %in% names(ao)) ao[[k]] <- NA_real_
  alts_tbl <- app$alts |>
    mutate(shotId = as.character(shotId), pid = as.character(pid)) |>
    filter(shotId %in% names(ix)) |>
    left_join(ao, by = c("shotId", "pid")) |>
    transmute(shot = unname(ix[shotId]), pid, player = as.character(playerId),
              def1 = round(def1, 4), zone, d_h = round(d_h, 4),
              pass_dist = round(pass_dist, 4), lane_clear = round(lane_clear, 4),
              pass_len = round(pass_len_lane, 4), mid_clear = round(mid_clear, 4),
              zone_priced, arr_priced = round(arr_priced, 4), p_fail,
              time_ok = as.integer(time_ok), must = as.integer(must_shoot),
              unsupported = as.integer(unsupported),
              p_priced, v_shot = v_shot2, p_sh, ev) |>
    arrange(shot)

  SIM_STEP <- "positions"
  # ---- positions: event coordinates plus tracking at release and LEAD_DT later
  cpt <- (app$cp %or% tibble(shotId = integer(), playerId = integer())) |>
    mutate(shotId = as.character(shotId)) |> filter(shotId %in% names(ix))
  trt <- (app$trk %or% tibble(shotId = integer(), playerId = integer())) |>
    mutate(shotId = as.character(shotId)) |> filter(shotId %in% names(ix))
  pos_tbl <- full_join(cpt |> select(shotId, playerId, off_e = offense, x, y),
                       trt |> select(shotId, playerId, off_t = offense, x0, y0, x3, y3),
                       by = c("shotId", "playerId")) |>
    left_join(shots_tbl |> select(shotId = id, shooter_id), by = "shotId") |>
    transmute(shot = unname(ix[shotId]), pid = as.character(canon(playerId)),
              player = as.character(playerId),
              off = as.integer(coalesce(off_e, off_t)),
              shooter = as.integer(as.character(playerId) == shooter_id),
              across(c(x, y, x0, y0, x3, y3), \(v) round(v, 4))) |>
    arrange(shot, desc(off), desc(shooter))

  SIM_STEP <- "valuation grid"
  # ---- valuation grid, split by zone in d order ---------------------------
  g <- Vv$grid |> arrange(zone, d)
  val <- list(
    zones  = I_(names(Vv$family_map)),
    family = as.list(Vv$family_map), fgroup = as.list(Vv$foul_group_map),
    pts    = as.list(Vv$pts_val),
    foul   = setNames(lapply(seq_len(nrow(Vv$foul_rates)), \(i)
                       I_(c(Vv$foul_rates$ft_per_foul[i], Vv$foul_rates$fmiss_per_foul[i]))),
                      Vv$foul_rates$fgroup),
    oreb_rate = Vv$oreb_rate, cont_val = Vv$cont_val, dstep = Vv$dstep, dmax = Vv$dmax,
    shift = lapply(split(g$shift, g$zone), I_), fr = lapply(split(g$fr, g$zone), I_))

  SIM_STEP <- "model coefficients"
  # ---- coefficient-only models -------------------------------------------
  cs <- K$shoot$coef
  lv <- K$shoot$levels
  # m_shoot: zone, the shot's value, and openness, log(1 + def1)
  shoot <- list(b0 = unname(cs["(Intercept)"]), bv = unname(cs["v_shot"]),
                bo = if ("open" %in% names(cs)) unname(cs["open"]) else 0,
                bz = as.list(setNames(
                  map_dbl(lv[-1], \(l) unname(cs[paste0("zone_priced", l)]) %or% 0), lv[-1])))
  # Stage 5's support thresholds per family: def1 and mid-lane clearance at the
  # 10th percentile of real completed passes
  sup <- K$support
  support <- setNames(lapply(seq_len(nrow(sup)), \(i) I_(c(sup$def1_q10[i], sup$mid_q10[i]))),
                      sup$fam)

  pr <- app$prices
  sk <- app$skill

  SIM_STEP <- "calibration and season design"
  # ---- calibration catches and the season design --------------------------
  cal_src <- app$cal %or% tibble(zone_priced = character(), v_shot = numeric(),
                                 rest_pts = numeric())
  for (k in c("catch_clock", "def1")) if (!k %in% names(cal_src)) cal_src[[k]] <- NA_real_
  cal_tbl <- cal_src |>
    transmute(zone = zone_priced, v_shot, def1 = round(def1, 4), rest_pts, catch_clock) |>
    filter(!is.na(v_shot), !is.na(rest_pts))

  season_teams <- season_x |>
    transmute(id = slug(team), name = team, games = as.numeric(games), poss = as.numeric(poss),
              N, Paint, Mid, Corner3, AboveBreak3, c2, c3, od2, od3) |>
    pmap(function(id, name, games, poss, ...) {
      x <- c(...)
      list(id = id, name = name, games = games, poss = poss, X = I_(unname(as.numeric(x))))
    })

  SIM_STEP <- "game headers"
  # ---- games, for the film room's headers ---------------------------------
  gi <- (app$game_info %or% tibble(gameId = character(), date = as.Date(character()))) |>
    mutate(gameId = as.character(gameId))
  gs <- (app$games %or% tibble(gameId = character(), offTeamId = integer(), pts = numeric())) |>
    mutate(gameId = as.character(gameId))
  games_list <- gs |>
    group_by(gameId) |>
    summarise(a = team_name_of(offTeamId[1]), b = team_name_of(offTeamId[2]),
              ap = pts[1], bp = pts[2], .groups = "drop") |>
    left_join(gi, by = "gameId") |>
    pmap(function(gameId, a, b, ap, bp, date) {
      list(id = gameId, label = paste0(a, " vs ", b),
           score = paste0(a, " ", ap, " – ", bp, " ", b),
           date = if (is.na(date)) NULL else format(date))
    })

  SIM_STEP <- "assembling the simulator block"
  list(
    consts  = Cc, val = val, shoot = shoot,
    lane    = list(b = I_(unname(K$lane$coef)),
                   V = lapply(seq_len(nrow(K$lane$vcov)), \(i) I_(unname(K$lane$vcov[i, ])))),
    arr     = I_(unname(K$arr)), arr_int = I_(unname(K$arr_int)),
    arr_sigma = as.list(K$arr_sigma), support = support,
    price   = list(oos = named_list(paste0(pr$oos$pid, "|", pr$oos$zone), pr$oos$p),
                   ins = named_list(paste0(pr$ins$pid, "|", pr$ins$zone), pr$ins$p)),
    skill   = list(oos = named_list(paste0(sk$oos$pid, "|", sk$oos$fam_priced), sk$oos$cond_sd),
                   ins = named_list(paste0(sk$ins$pid, "|", sk$ins$fam_priced), sk$ins$cond_sd),
                   tau_oos = as.list(sk$tau_oos), tau_ins = as.list(sk$tau_ins)),
    names   = named_list(as.character(names_lookup$pid), names_lookup$player_name),
    shots   = columnar(shots_tbl |> select(-shooter_id)),
    alts    = columnar(alts_tbl),
    pos     = columnar(pos_tbl),
    cal     = columnar(cal_tbl),
    season  = list(teams = season_teams, scale_fm = scale_fm),
    games   = games_list)
}) else NULL
if (!length(sim_json)) sim_json <- NULL
if (!is.null(sim_json))
  cat("  simulator        ", length(sim_json$shots$id), " shots, ",
      length(sim_json$alts$shot), " alternatives, ",
      length(sim_json$pos$shot), " player positions\n", sep = "")

# ---- tracking-tier decision stats for Compare --------------------------------
if (!is.null(app) && !is.null(app$shots)) safe("compare", {
  s7a <- app$shots
  as_shooter <- s7a |>
    group_by(pid = as.character(pid)) |>
    summarise(shots = n(), flagged = sum(regime == "Misallocation", na.rm = TRUE),
              loss = sum(loss_c, na.rm = TRUE), .groups = "drop")
  as_option <- s7a |>
    filter(!is.na(best_pid), best_alt > v_taken) |>
    group_by(pid = as.character(best_pid)) |>
    summarise(best = n(), overlooked = sum(regime == "Misallocation", na.rm = TRUE),
              .groups = "drop")
  pt <- full_join(as_shooter, as_option, by = "pid") |>
    mutate(across(-pid, \(v) coalesce(v, 0)))
  for (i in seq_along(players_json)) {
    r <- pt[pt$pid == players_json[[i]]$pid, ]
    if (nrow(r)) players_json[[i]]$trk <- list(shots = r$shots, flagged = r$flagged,
                                               loss = r$loss, best = r$best,
                                               overlooked = r$overlooked)
  }
  tt <- s7a |>
    mutate(team = team_slug_of(offTeamId)) |>
    group_by(team) |>
    summarise(games = n_distinct(gameId), shots = n(),
              flagged = sum(regime == "Misallocation", na.rm = TRUE),
              loss = sum(loss_c, na.rm = TRUE), .groups = "drop")
  for (i in seq_along(teams_json)) {
    r <- tt[tt$team == teams_json[[i]]$id, ]
    if (nrow(r)) teams_json[[i]]$trk <- as.list(r[, c("games", "shots", "flagged", "loss")])
  }
  TRUE
})

# ---- Stage 7: design vs decision, and who gets overlooked ---------------------
# Both need the better option's identity, which only appendix.rds carries, so
# they are appended to the Stage 7 panels here rather than in PANELS above.
if (!is.null(app) && !is.null(app$shots) && length(stages_json)) safe("stage7_extra", {
  k7 <- which(map_chr(stages_json, "key") == "stage7")
  if (!length(k7)) stop("no stage7 in stages_text.json")
  extra <- list()
  s7a <- app$shots |>
    mutate(regime = recode(as.character(regime), "Forced" = "Forced resolution",
                           "Good" = "Good resolution"))

  if ("involve" %in% names(s7a)) {
    inv <- s7a |>
      filter(!is.na(involve), regime %in% c("Misallocation", "Good resolution")) |>
      count(regime, involve) |>
      group_by(regime) |> mutate(share = n / sum(n)) |> ungroup()
    mis <- inv |> filter(regime == "Misallocation")
    good <- inv |> filter(regime == "Good resolution")
    lv <- c("Never involved", "Touched it earlier", "Passed to the shooter")
    d <- tibble(label = lv) |>
      left_join(mis |> select(label = involve, value = n, sm = share), by = "label") |>
      left_join(good |> select(label = involve, sg = share), by = "label") |>
      mutate(value = coalesce(value, 0L),
             note = paste0(fmt_pct(coalesce(sm, 0)), " vs ", fmt_pct(coalesce(sg, 0)))) |>
      select(label, value, note)
    extra <- c(extra, list(p_bars(
      "Was the better option involved earlier?",
      "Misallocations, with the share among good resolutions after \"vs\". A much larger \"never involved\" share in misallocations points at play design; similar shares point at the final read.",
      "shots", d)))
  }

  if (!is.null(app$alts_oos)) {
    ovl <- full_join(
      app$alts_oos |> left_join(ptype |> select(pid, type), by = "pid") |>
        count(type, name = "all"),
      s7a |> filter(regime == "Misallocation", !is.na(best_pid)) |>
        left_join(ptype |> select(best_pid = pid, type), by = "best_pid") |>
        count(type, name = "overlooked"),
      by = "type") |>
      mutate(across(c(all, overlooked), \(v) coalesce(v, 0L)),
             type = coalesce(type, "Unclassified"),
             share_all = all / sum(all), share_ovl = overlooked / sum(overlooked),
             ratio = share_ovl / share_all) |>
      arrange(desc(ratio))
    extra <- c(extra, list(p_table(
      "Who gets overlooked",
      "Share of the better options left unused on misallocations, against that group's share of all feasible teammates. A ratio above 1 means the group is overlooked more than its presence on the floor would predict.",
      list(col("type", "Player type", align = "left"),
           col("share_all", "Of feasible teammates", fmt = "pct1"),
           col("share_ovl", "Of overlooked options", fmt = "pct1"),
           col("ratio", "Ratio", fmt = "2", em = TRUE)),
      ovl |> select(type, share_all, share_ovl, ratio))))
  }
  stages_json[[k7]]$panels <- c(stages_json[[k7]]$panels, extra)
  TRUE
})

# =============================================================================
# Model comparison  —  the Rmd's Stage 8B, reproduced
# =============================================================================
# Same data, formula, seeds and fold order as Stage 8B, so its numbers come out
# unchanged. na.omit() drops shots with a missing contest flag, as it does.

model_json <- if (RUN_MODEL) safe("model", {
  if (!requireNamespace("randomForest", quietly = TRUE))
    stop("package 'randomForest' is not installed")
  cat("fitting model comparison (random forest x 11, up to a minute) ... ")

  md <- sf |>
    select(shotId, gameId, offTeamId, loss_c, zone5, c2, c3, od2, od3) |>
    na.omit() |>
    mutate(loss_occurs = as.integer(loss_c > 0))
  fml <- loss_c ~ zone5 + c2 + c3 + od2 + od3

  lm_full <- lm(fml, data = md)
  cf <- summary(lm_full)$coefficients
  term_lab <- c("(Intercept)" = "(Intercept)", zone5Paint = "Paint", zone5Mid = "Mid-range",
                zone5Corner3 = "Corner 3", zone5AboveBreak3 = "Above break 3",
                c2 = "Contested 2", c3 = "Contested 3", od2 = "Off-dribble 2", od3 = "Off-dribble 3")

  set.seed(123)
  rf_full <- randomForest::randomForest(fml, data = md, ntree = 500, mtry = 2, importance = TRUE)
  imp <- randomForest::importance(rf_full)
  imp_lab <- c(zone5 = "Shot location", c2 = "Contested 2", c3 = "Contested 3",
               od2 = "Off-dribble 2", od3 = "Off-dribble 3")

  games_cv <- unique(md$gameId)
  set.seed(123)
  cv <- map_dfr(games_cv, \(g) {
    tr <- filter(md, gameId != g); te <- filter(md, gameId == g)
    p_lm <- predict(lm(fml, data = tr), newdata = te)
    rf   <- randomForest::randomForest(fml, data = tr, ntree = 500, mtry = 2)
    lg   <- glm(loss_occurs ~ zone5 + c2 + c3 + od2 + od3, data = tr, family = binomial)
    gm   <- glm(fml, data = filter(tr, loss_c > 0), family = Gamma(link = "log"))
    tibble(shotId = te$shotId, gameId = te$gameId, offTeamId = te$offTeamId,
           actual = te$loss_c,
           pred_naive = mean(tr$loss_c), pred_lm = p_lm, pred_lm_clipped = pmax(p_lm, 0),
           pred_rf = predict(rf, newdata = te),
           pred_twopart = predict(lg, newdata = te, type = "response") *
                          predict(gm, newdata = te, type = "response"))
  })
  cat("done\n")

  long <- cv |> pivot_longer(starts_with("pred_"), names_to = "model", values_to = "predicted")
  metr <- function(d, neg = TRUE) d |>
    summarise(MAE = mean(abs(actual - predicted)),
              RMSE = sqrt(mean((actual - predicted)^2)),
              Correlation = suppressWarnings(cor(actual, predicted)),
              R_squared = 1 - sum((actual - predicted)^2) / sum((actual - mean(actual))^2),
              Bias = mean(predicted - actual),
              Negative = if (neg) sum(predicted < 0) else NA_integer_, .groups = "drop") |>
    mutate(Correlation = coalesce(Correlation, 0)) |> arrange(RMSE)
  shot_m <- long |> group_by(model) |> metr()
  tg <- long |> group_by(gameId, offTeamId, model) |>
    summarise(actual = sum(actual), predicted = sum(predicted), .groups = "drop")
  team_m <- tg |> group_by(model) |> metr(neg = FALSE)

  # Training results: each model fit on all the games and scored on the same
  # games, for the train-vs-test table on the Slides tab. If anything here
  # fails, the table shows test results only and the rest of the export goes on.
  train_m <- tryCatch({
    lg_full <- glm(loss_occurs ~ zone5 + c2 + c3 + od2 + od3, data = md, family = binomial)
    gm_full <- glm(fml, data = filter(md, loss_c > 0), family = Gamma(link = "log"))
    p_lm_full <- predict(lm_full, newdata = md)
    tibble(actual = md$loss_c,
           pred_naive = mean(md$loss_c), pred_lm = p_lm_full,
           pred_lm_clipped = pmax(p_lm_full, 0),
           pred_rf = predict(rf_full, newdata = md),
           pred_twopart = predict(lg_full, newdata = md, type = "response") *
                          predict(gm_full, newdata = md, type = "response")) |>
      pivot_longer(starts_with("pred_"), names_to = "model", values_to = "predicted") |>
      group_by(model) |> metr()
  }, error = \(e) { message("training metrics skipped: ", conditionMessage(e)); NULL })
  tg_wide <- tg |> pivot_wider(names_from = model, values_from = predicted) |>
    transmute(game = as.character(gameId), team = team_slug_of(offTeamId),
              team_name = team_name_of(offTeamId), actual,
              pred_lm, pred_rf, pred_twopart)

  br <- c(0, 0.025, 0.05, 0.1, 0.2, 0.3, max(0.6, max(md$loss_c) + 1e-9))
  h <- cut(md$loss_c, br, include.lowest = TRUE, right = FALSE)

  list(
    fixture = FALSE,
    n_shots = nrow(md), n_games = length(games_cv), n_team_games = nrow(tg_wide),
    dropped_na = nrow(sf) - nrow(md),
    zero_share = mean(md$loss_c == 0), mean_loss = mean(md$loss_c), max_loss = max(md$loss_c),
    labels = list(pred_naive = "Naive baseline", pred_lm = "Linear regression",
                  pred_lm_clipped = "Clipped linear", pred_rf = "Random forest",
                  pred_twopart = "Two-part"),
    shot = pmap(shot_m, \(...) list(...)),
    team = pmap(team_m, \(...) list(...)),
    train = if (is.null(train_m)) NULL else pmap(train_m, \(...) list(...)),
    team_games = pmap(tg_wide, \(...) list(...)),
    coef = map(seq_len(nrow(cf)), \(i) list(term = unname(term_lab[rownames(cf)[i]] %or% rownames(cf)[i]),
                                            est = cf[i, 1], se = cf[i, 2], p = cf[i, 4])),
    r2 = summary(lm_full)$r.squared, adj_r2 = summary(lm_full)$adj.r.squared,
    importance = map(rownames(imp), \(r) list(term = unname(imp_lab[r] %or% r),
                                              v = unname(imp[r, "%IncMSE"]))) |>
                 (\(l) l[order(-map_dbl(l, "v"))])(),
    hist = map(seq_len(length(br) - 1), \(i)
               list(lo = br[i], hi = br[i + 1], n = sum(as.integer(h) == i))))
}) else NULL
if (!length(model_json)) model_json <- NULL

# =============================================================================
# Impact tab and Stages 7B / 7C  —  from cache/impact.rds
# =============================================================================
# Written by the Rmd's "Export for the interactive app". Without it the Impact
# tab is hidden and Stages 7B and 7C show their narrative only.

impact_json <- NULL
if (is.null(impx))
  message("NOTE: no cache/impact.rds - knit the Rmd through its Export section ",
          "to enable the Impact tab.")

scen_key <- function(x) case_when(str_detect(x, "^who")  ~ "who",
                                  str_detect(x, "^peer") ~ "peer",
                                  str_detect(x, "^free") ~ "free",
                                  TRUE ~ x)
rows_of <- function(df) if (is.null(df)) NULL else df   # tibble -> array of objects
first_row <- function(df) if (is.null(df)) NULL else as.list(df[1, , drop = FALSE])
fix_regime <- function(x) x |> str_replace("Forced$", "Forced resolution") |>
  str_replace("Good$", "Good resolution")

if (!is.null(impx) && !is.null(impx$opts)) impact_json <- tryCatch({
  opts  <- impx$opts
  gms   <- impx$games %or% (season_x |> transmute(team, games = as.numeric(games)))
  tlist <- lapply(unique(opts$team), \(tm) {
    d <- opts[opts$team == tm, , drop = FALSE]           # keeps R's row order
    list(id = slug(tm), name = tm, games = gms$games[match(tm, gms$team)],
         rows = columnar(d |> transmute(pid, zone, fam, att = attempts, value, value_mk)))
  })

  out <- list(
    consts = list(kappas = I(as.numeric(impx$consts$kappas)), usage_cap = impx$consts$usage_cap,
                  zone_mult = impx$consts$zone_mult, scale_fm = impx$consts$scale_fm,
                  example_team = slug(impx$consts$example_team %or% "Bilbao Basket")),
    teams  = tlist,
    names  = named_list(impx$names$pid, impx$names$player),
    usage  = if (!is.null(impx$usage)) named_list(impx$usage$pid, impx$usage$usage) else NULL,
    peer   = rows_of(impx$peer))

  if (!is.null(impx$equi)) out$equi <- list(
    vol       = rows_of(impx$equi$vol),
    within    = rows_of(impx$equi$within),
    rr        = columnar(impx$equi$rr |> mutate(team = slug(team))),
    rr_league = rows_of(impx$equi$rr_league))

  if (!is.null(impx$ranks)) out$ranks <- list(
    teams = rows_of(impx$ranks$teams |> mutate(id = slug(team), .before = 1) |> select(-team)),
    gap   = { g <- first_row(impx$ranks$gap); g$top <- slug(g$top); g$bottom <- slug(g$bottom); g },
    draws = impx$ranks$draws)

  if (!is.null(impx$scale)) out$scale <- first_row(impx$scale)
  if (!is.null(impx$scen))  out$scen  <- rows_of(impx$scen)

  # Standings and game margins are supplemental (not SkillCorner data), so they
  # follow SHOW_STANDINGS like the Teams tab.
  if (!is.null(impx$wins)) {
    w <- impx$wins
    out$wins <- list(wins_per_pt = w$wins_per_pt, r2 = w$r2, slope = w$slope,
                     intercept = w$intercept, cor_loss_scoring = w$cor_loss_scoring,
                     cor_loss_winpct = w$cor_loss_winpct, games = w$games)
    if (SHOW_STANDINGS) {
      st <- w$standings
      out$wins$standings <- rows_of(st |> transmute(pos, id = slug(team), name = team, W, L, ps, pa))
      # ACB: top 8 make the playoffs, 1-4 have home court in the quarterfinals,
      # the bottom two are relegated.
      out$wins$lines <- list(home = 4L, playoff = 8L, relegate = nrow(st) - 1L)
    }
  }
  if (!is.null(impx$close) && SHOW_STANDINGS) out$close <- list(
    tau = impx$close$tau,
    teams = lapply(unique(impx$close$games$team), \(tm) {
      g <- impx$close$games |> filter(team == tm)
      list(id = slug(tm), name = tm,
           games = rows_of(g |> transmute(date = as.character(date), opponent, margin)))
    }))

  # R's own optimizer results, for node scripts/check_data.mjs
  maybe <- function(x, f) if (is.null(x)) NULL else f(x)
  out$check <- list(
    res_team   = slug(impx$consts$example_team %or% "Bilbao Basket"),
    res        = maybe(impx$res, \(d) d |> mutate(scenario = scen_key(scenario))),
    league_opt = maybe(impx$league_opt, \(d) d |> transmute(id = slug(team), kappa, who_pg, peer_pg)),
    player_opt = maybe(impx$player_opt, \(d) columnar(d |> transmute(id = slug(team), pid, kappa, current, optimal))),
    proj       = maybe(impx$proj, \(d) d |> transmute(kappa, id = slug(team), W_alone, W_all)))
  out
}, error = function(e) {
  note_problem("impact: ", conditionMessage(e))
  warning("Impact tab skipped: ", conditionMessage(e), call. = FALSE)
  NULL
})

# ---- the ten-game sample ---------------------------------------------------------
# Written by the Rmd's "Sample size" section. Adds the "How much would more
# games change this?" section to the Impact tab.
sample_json <- NULL
if (!is.null(smpx)) {
  sample_json <- tryCatch({
    o <- list()
    if (!is.null(smpx$rep)) o$rep <- list(
      components = smpx$rep$components, ten_measured = smpx$rep$ten_measured,
      ten_model = smpx$rep$ten_model, season_rate = smpx$rep$season_rate,
      team_games = smpx$rep$team_games, shots = smpx$rep$shots)
    if (!is.null(smpx$coverage)) o$coverage <- list(
      teams = smpx$coverage$teams |> mutate(id = slug(team)),
      season_teams = smpx$coverage$season_teams,
      season_team_games = smpx$coverage$season_team_games)
    if (!is.null(smpx$logo)) o$logo <- list(
      full = first_row(smpx$logo$full), rows = smpx$logo$rows, summary = smpx$logo$summary)
    if (!is.null(smpx$curve)) o$curve <- smpx$curve
    if (!is.null(smpx$het)) o$het <- c(
      smpx$het[c("sd_tg_mom", "sd_tg_lmer", "lrt", "p", "sigma_e", "shots_pg", "sd_model")],
      list(team_games = smpx$het$team_games |> mutate(id = slug(team))))
    if (!is.null(smpx$need)) o$need <- smpx$need
    if (length(o)) o else NULL
  }, error = function(e) {
    note_problem("sample: ", conditionMessage(e))
    warning("Sample-size section skipped: ", conditionMessage(e), call. = FALSE)
    NULL
  })
}

# ---- Stage 8 / 7B / 7C evidence panels ---------------------------------------
add_panels <- function(key, panels) {
  k <- which(map_chr(stages_json, "key") == key)
  if (length(k) && length(panels))
    stages_json[[k]]$panels <<- c(stages_json[[k]]$panels %or% list(), panels)
}
lohi <- function(est, se) tibble(lo = est - 1.96 * se, hi = est + 1.96 * se)

if (!is.null(impx) && length(stages_json)) {
  safe("stage8_impact", {
    p <- list()
    if (!is.null(impx$equi$vol)) p <- c(p, list(p_table(
      "Do better options get more shots?",
      "Log attempts on shot value, with possessions, zone and team held fixed. Positive means volume follows value. Makes-only prices are fit on makes and misses alone, so a player's volume cannot set his own price.",
      list(col("prices", "Prices", align = "left"), col("interior", "Interior", fmt = "2", em = TRUE),
           col("interior_se", "SE", fmt = "2"), col("jump", "Jump shots", fmt = "2", em = TRUE),
           col("jump_se", "SE", fmt = "2")),
      impx$equi$vol |> mutate(prices = recode(prices, value = "Original", value_mk = "Makes only")))))
    if (!is.null(impx$equi$rr)) {
      z <- impx$equi$rr |> filter(prices == "value_mk") |> group_by(zone) |>
        summarise(team_zones = n(),
                  efficiency = (sum(actual) - sum(random)) / (sum(best) - sum(random)),
                  gap_pg = sum(best - actual) * impx$consts$scale_fm / sum(games), .groups = "drop") |>
        arrange(desc(gap_pg))
      p <- c(p, list(p_table(
        "How much of the within-zone gain teams capture",
        "Within each team and zone, the points from the actual pairing of shots and shooters, against a random pairing (0%) and the best possible one (100%). Gap: points per team-game left between actual and best. Makes-only prices.",
        list(col("zone", "Zone", align = "left"), col("team_zones", "Team-zones", fmt = "int"),
             col("efficiency", "Captured", fmt = "pct1", em = TRUE), col("gap_pg", "Gap / game", fmt = "3")),
        z)))
    }
    if (!is.null(impx$scen)) p <- c(p, list(p_table(
      "What it is worth over a season",
      "Sampling and modeling uncertainty kept separate (Stage 8, Step 8). Recoverable: half of the high-confidence misallocations fixed.",
      list(col("scenario", "Scenario", align = "left"), col("basis", "Basis", align = "left"),
           col("per_game", "Pts / game", fmt = "2", em = TRUE),
           col("season_points", "Pts / season", fmt = "1"), col("season_wins", "Wins", fmt = "2"),
           col("recoverable_wins", "Recoverable wins", fmt = "2")),
      impx$scen)))
    # where cutting a player's volume stops paying (Stage 8, Step 9)
    sb <- impx$s7b
    if (!is.null(sb$cut_third)) p <- c(p, list(p_table("Whose volume the optimizer cuts",
      "Who-shoots optimizer at the moderate decline (kappa 0.1), players with at least two shots a game. Cut: more than 0.1 shots a game fewer.",
      list(col("usage_third", "Usage third", fmt = "int"), col("players", "Players", fmt = "int"),
           col("usage", "Usage", fmt = "1"), col("share_cut", "Share cut", fmt = "pct1", em = TRUE),
           col("median_pct", "Median change", fmt = "pct1"), col("shots_moved_pg", "Shots moved / game", fmt = "1")),
      sb$cut_third |> filter(abs(kappa - 0.1) < 1e-9))))
    if (!is.null(sb$top_cuts)) p <- c(p, list(p_table("The largest cuts among regular shooters",
      "Kappa 0.1, players with at least five shots a game. The breakpoint is the optimal volume.",
      list(col("player", "Player", align = "left"), col("team", "Team", align = "left"),
           col("usage", "Usage", fmt = "1"), col("current", "Now / game", fmt = "1"),
           col("optimal", "Breakpoint", fmt = "1", em = TRUE), col("pct_change", "Change", fmt = "pct1"),
           col("value_per_shot", "Value / shot", fmt = "3")),
      sb$top_cuts)))
    add_panels("stage8", p)
  })

  safe("stage7b", {
    sb <- impx$s7b; p <- list()
    if (!is.null(sb$premium)) {
      pr <- bind_cols(sb$premium, lohi(sb$premium$premium, sb$premium$se))
      cl <- pr[2, ]
      p <- c(p, list(p_stat(
        item("Usage premium", sprintf("%+.3f", cl$premium), "points per SD of usage, clustered SEs"),
        item("95% interval", sprintf("%.3f to %.3f", cl$lo, cl$hi), "by decision maker"),
        item("Without the ten games", sprintf("%+.3f", pr$premium[3]), "usage measured out of sample"))))
      p <- c(p, list(p_table("The premium, three ways",
        "The extra value a player acts as if his own shot carries, per standard deviation of usage, from the conditional logit's usage and value coefficients (delta-method SEs).",
        list(col("version", "Version", align = "left"), col("premium", "Premium", fmt = "3", em = TRUE),
             col("se", "SE", fmt = "3"), col("lo", "Low", fmt = "3"), col("hi", "High", fmt = "3")),
        pr |> select(version, premium, se, lo, hi))))
    }
    if (!is.null(sb$first_look)) p <- c(p, list(p_table("First look: how often the chosen option was the best",
      "Every decision with the player's own option and at least one priced teammate. Own above best: the player's own option out-valued every teammate.",
      list(col("type", "Decision", align = "left"), col("decisions", "Decisions", fmt = "int"),
           col("share_chose_best", "Chose the best", fmt = "pct1", em = TRUE),
           col("own_above_best", "Own above best", fmt = "pct1"),
           col("own_minus_best", "Own − best mate", fmt = "3")),
      sb$first_look)))
    if (!is.null(sb$choice_cal)) p <- c(p, list(p_table("Choice model calibration",
      "Options grouped into tenths by predicted choice probability, against how often they were chosen.",
      list(col("bin", "Tenth", fmt = "int"), col("options", "Options", fmt = "int"),
           col("predicted", "Predicted", fmt = "3"), col("observed", "Observed", fmt = "3", em = TRUE)),
      sb$choice_cal)))
    if (!is.null(sb$underpricing)) p <- c(p, list(p_table("Selfishness or underpricing?",
      "Shots by usage third: modeled value of the shot taken against what the possession produced. A positive gap for high-usage players means the model underprices their shots, and part of the premium is not selfishness.",
      list(col("usage_third", "Usage third", fmt = "int"), col("shots", "Shots", fmt = "int"),
           col("usage", "Usage", fmt = "1"), col("predicted", "Modeled", fmt = "3"),
           col("realized", "Realized", fmt = "3"), col("gap", "Gap", fmt = "3", em = TRUE), col("se", "SE", fmt = "3")),
      sb$underpricing)))
    if (!is.null(sb$usage_term)) p <- c(p, list(p_table("Does the contest model need a usage term?",
      "Fit on nine games, scored on the tenth. Lower Brier and positive log-likelihood gain favour the usage term.",
      list(col("brier_base", "Brier, base", fmt = "3"), col("brier_usage", "Brier, usage", fmt = "3"),
           col("ll_gain", "Log-lik gain", fmt = "2", em = TRUE), col("games_better", "Games better", fmt = "int"),
           col("games", "Games", fmt = "int"), col("shots", "Shots", fmt = "int")),
      sb$usage_term)))
    add_panels("stage7b", p)
  })

  safe("stage7c", {
    c7 <- impx$s7c; p <- list()
    if (!is.null(c7$crunch)) p <- c(p, list(p_table("Test 1 — crunch time",
      "Fourth quarter or overtime, within the last minutes and points shown. If misallocation in these moments is mostly correct win-probability play, their share of the loss is the most it could explain.",
      list(col("last_minutes", "Last min", fmt = "int"), col("within_pts", "Within pts", fmt = "int"),
           col("crunch_shots", "Shots", fmt = "int"), col("mis_rate_crunch", "Mis. rate, crunch", fmt = "pct1"),
           col("mis_rate_other", "Mis. rate, other", fmt = "pct1"),
           col("share_of_loss", "Share of loss", fmt = "pct1", em = TRUE),
           col("share_of_mis", "Share of mis.", fmt = "pct1")),
      c7$crunch)))
    if (!is.null(c7$hot)) p <- c(p, list(p_table("Test 2 — after a make",
      "The player's previous shot in the same game. Heavy: plus or blocked contest.",
      list(col("prev_shot", "Previous shot", align = "left"), col("shots", "Shots", fmt = "int"),
           col("mis_rate", "Mis. rate", fmt = "pct1", em = TRUE), col("mean_loss", "Mean loss", fmt = "3"),
           col("shot_value", "Shot value", fmt = "3"), col("heavy_share", "Heavy contest", fmt = "pct1")),
      c7$hot)))
    if (!is.null(c7$hot_coef)) p <- c(p, list(p_table("Test 2 — controlling for zone and creation",
      "Effect of a make on the previous shot.",
      list(col("test", "Model", align = "left"), col("est", "Estimate", fmt = "3", em = TRUE),
           col("se", "SE", fmt = "3"), col("p", "p", fmt = "3")),
      c7$hot_coef)))
    if (!is.null(c7$clock)) p <- c(p, list(p_table("Test 3 — the shot clock",
      "Own-shot shift by clock bin, in points, relative to over 12 seconds, against how far the value of continuing actually falls (rational shift).",
      list(col("cbin", "Shot clock", align = "left"), col("shift", "Shift", fmt = "3", em = TRUE),
           col("se", "SE", fmt = "3"), col("continuation", "Continuation", fmt = "3"),
           col("rational_shift", "Rational shift", fmt = "3", em = TRUE)),
      c7$clock)))
    if (!is.null(c7$vis)) p <- c(p, list(p_table("Test 4 — was the option visible?",
      "Behind: more than 90 degrees from the shooter's line to the basket at release.",
      list(col("group", "Options", align = "left"), col("n", "n", fmt = "int"),
           col("behind", "Behind the shooter", fmt = "pct1", em = TRUE), col("median_angle", "Median angle", fmt = "1")),
      c7$vis |> mutate(group = fix_regime(group)))))
    if (!is.null(c7$vis_coef)) p <- c(p, list(p_table("Test 4 — does a hidden option raise the chance it was missed?",
      "Logit of misallocation among shots where a teammate was better, on whether the best option was behind the shooter and the size of the gap.",
      list(col("term", "Term", align = "left"), col("est", "Estimate", fmt = "3", em = TRUE),
           col("se", "SE", fmt = "3"), col("p", "p", fmt = "3")),
      c7$vis_coef)))
    if (!is.null(c7$cal$fits)) p <- c(p, list(p_table("Calibration: why the obvious valuation overstates the alternatives",
      "Points the possession produced regressed on the predicted value of the receiver's option. A calibrated valuation has slope near 1 and mean predicted near mean realized.",
      list(col("version", "Valuation", align = "left"), col("slope", "Slope", fmt = "3", em = TRUE),
           col("se", "SE", fmt = "3"), col("mean_pred", "Mean predicted", fmt = "3"),
           col("mean_real", "Mean realized", fmt = "3")),
      c7$cal$fits)))
    if (!is.null(c7$thresholds)) p <- c(p, list(p_table("How much rests on the 90% cutoff",
      "Shots flagged at each probability-better threshold, and their share of the total loss.",
      list(col("threshold", "p(better) above", fmt = "2"), col("flagged", "Shots", fmt = "int"),
           col("share_shots", "Share of shots", fmt = "pct1"),
           col("share_of_loss", "Share of loss", fmt = "pct1", em = TRUE)),
      c7$thresholds)))
    add_panels("stage7c", p)
  })
}

# ------------------------------------------------------------------ write ---
payload <- list(
  meta = c(META, list(
    fixture = FALSE, has_standings = SHOW_STANDINGS,
    built = format(Sys.Date()),
    tracking_games = n_distinct(s5_final$gameId))),
  zones = ZONES, teams = teams_json,
  league = league_json, players = players_json,
  stages = stages_json)
if (!is.null(sim_json))   payload$sim   <- sim_json
if (!is.null(model_json)) payload$model <- model_json
if (!is.null(sample_json)) payload$sample <- sample_json

out <- file.path(OUT_DIR, "data.js")
writeLines(paste0(
  "// Generated by export_bundle.R on ", Sys.time(), "\n",
  "window.APP_DATA = ",
  toJSON(payload, auto_unbox = TRUE, digits = 6, null = "null", na = "null"),
  ";\n",
  # full precision here: the optimizer compares option values to break ties, and
  # six decimals could flip a near-tie away from what R did
  if (!is.null(impact_json)) paste0(
    "window.APP_DATA.impact = ",
    toJSON(impact_json, auto_unbox = TRUE, digits = NA, null = "null", na = "null"),
    ";\n") else ""), out, useBytes = TRUE)

cat("\nwrote ", normalizePath(out), " (", round(file.size(out)/1024), " KB)\n", sep = "")
cat("  teams            ", length(teams_json), "\n")
cat("  players          ", length(players_json), "\n")
cat("  tracking games   ", n_distinct(s5_final$gameId), "\n")
cat("  league loss/game ", round(league_json$loss_pg_mean, 3), "\n")

# ---- do the caches come from the same run? ------------------------------------
# The export rebuilds Stage 8 from cache/stage5.rds; the Export and Sample size
# sections saved what was in memory when they ran. If Stage 5 was re-run after
# them (or a cache is from an older run), the same number comes out different.
same <- function(a, b) is.numeric(a) && is.numeric(b) && length(a) == 1 && length(b) == 1 &&
  !is.na(a) && !is.na(b) && abs(a - b) <= 1e-6 * max(1, abs(a))
fmtv <- function(v) if (is.numeric(v) && length(v) == 1 && !is.na(v)) format(round(v, 4)) else "-"
LINKS <- list()
link <- function(what, here, there, source) LINKS[[length(LINKS) + 1]] <<- list(
  what = what, here = here, there = there, source = source,
  ok = if (is.null(there)) NA else same(here, there))
tg_cache   <- n_distinct(paste(s5_final$gameId, s5_final$offTeamId))
rate_cache <- sum(s5_final$loss_c) / tg_cache
sea_cache  <- sum(season_x$exp_loss) / sum(season_x$games)
if (!is.null(app$shots) && "loss_c" %in% names(app$shots)) {
  link("tracked shots", nrow(s5_final), nrow(app$shots), "appendix.rds")
  link("ten-game rate", rate_cache, sum(app$shots$loss_c) / tg_cache, "appendix.rds")
}
if (!is.null(impx$scale)) {
  link("ten-game rate", rate_cache, impx$scale$ten_rate, "impact.rds")
  link("season rate",   sea_cache,  impx$scale$season_rate, "impact.rds")
}
if (!is.null(smpx$rep)) {
  link("ten-game rate", rate_cache, smpx$rep$ten_measured, "sample.rds")
  link("season rate",   sea_cache,  smpx$rep$season_rate, "sample.rds")
}
if (length(LINKS)) {
  cat("\nstage5.rds vs the other caches (should all be ok)\n")
  for (l in LINKS)
    cat(sprintf("  %-5s %-14s cache %-10s %-10s %s\n",
                if (isTRUE(l$ok)) "ok" else "DIFF", l$what, fmtv(l$here), fmtv(l$there), l$source))
  if (any(!vapply(LINKS, \(l) isTRUE(l$ok), logical(1))))
    note_problem("links: cache/stage5.rds and another cache come from different runs. ",
                 "Knit the Rmd from the top in a fresh session, then run this script.")
}

# ---- which tabs are on, and why not ----------------------------------------
reason <- function(on, ...) if (on) "on" else paste0("OFF - ", ...)
last_problem <- function(key) { p <- grep(paste0("^", key), PROBLEMS, value = TRUE)
  if (length(p)) sub(paste0("^", key, ":? *"), "", p[length(p)]) else "see warnings()" }
cat("\ntabs\n")
cat("  Teams           on\n")
cat("  Compare        ", reason(TRUE), if (is.null(app)) "(season stats only: no appendix.rds)" else "", "\n")
cat("  Model          ", reason(!is.null(model_json),
      if (!RUN_MODEL) "RUN_MODEL is FALSE" else last_problem("model")), "\n")
cat("  Simulator      ", reason(!is.null(sim_json),
      if (is.null(app)) "no cache/appendix.rds - knit the Rmd through its Export section"
      else last_problem("sim")), "\n")
cat("  Impact         ", reason(!is.null(impact_json),
      if (is.null(impx)) "no cache/impact.rds - knit the Rmd through its Export section"
      else if (is.null(impx$opts)) "impact.rds has no options - its 'opts' part failed (see its log)"
      else last_problem("impact")), "\n")
cat("    sample section", reason(!is.null(sample_json),
      if (is.null(smpx)) "no cache/sample.rds - knit the Rmd through its Sample size section" else last_problem("sample")), "\n")
cat("  How it works   ", length(stages_json), "stages,",
    sum(vapply(stages_json, \(s) length(s$panels %or% list()), integer(1))), "panels\n")
if (length(PROBLEMS)) {
  cat("\nproblems\n")
  cat(paste0("  - ", PROBLEMS), sep = "\n")
}

# ------------------------------------------------------------------ checks --
stopifnot(length(teams_json) == nrow(season_x))
bad <- tshare |> group_by(team) |> summarise(s = sum(share)) |> filter(abs(s-1) > 1e-6)
if (nrow(bad)) warning("zone shares != 1 for: ",
                       paste(bad$team, collapse = ", "), call. = FALSE)
orphan <- setdiff(map_chr(players_json, "team_id"), map_chr(teams_json, "id"))
if (length(orphan)) warning(length(unique(orphan)),
                            " player team_id(s) match no team.", call. = FALSE)

cat("\nDone. Reload index.html.\n")

# Everything this script built, for a look afterwards:
#   ex <- source("export_bundle.R")$value
#   ls(ex); ex$season_x; ex$teams_json[[1]]
invisible(environment())
})   # end local()
