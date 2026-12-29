# Synthetic vendors

All invented. No real business or customer data. Made by Claude Haiku 5.5, checked by Claude Sonnet 5.6.

| Folder | Shape | Data state it exercises |
|---|---|---|
| office-lunch | 2 office stops, weekdays, 26 weeks, rain-sensitive | Basic (only 2 locations) |
| brewery-event | 4 breweries and events, Thu to Sun, 26 weeks | Enough for Ready, if the backtest passes |
| route-rotating | 6 locations, 6 weeks, 18 stops | Learning |

`truth.json` holds the parameters that produced `stops.csv`. The rules are those of Part 5.4 as written in `generate.py`:

- Each segment's visits are a binomial draw with `P = 1 / (1 + exp(-utility))`. There is one stop per day, so no choice between locations.
- Habit decays by half every `habit_half_life_days`, then moves toward 1 by `P` after a stop that ran. Loyalty is constant.
- `price_change` is 0 throughout and drive time is left out.

    python3 fixtures/generate.py          # rewrite
    python3 fixtures/generate.py --check  # fail if the files are out of date
