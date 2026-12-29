# Forecast engine (Phases 3 and 4)

Python, in `packages/forecast`. Every number comes from the model below. No language model is involved.

    cd packages/forecast
    uv sync
    uv run pytest          # about 3 minutes

## Calling it

JSON in on stdin, JSON out on stdout: `uv run python -m regulars_forecast`.

| Request | Returns |
|---|---|
| `{"command":"calibrate","history":H,"as_of":"2026-12-28","seed":7,"draws":500}` | data state, calibration record, limitations, assumptions, parameter ranges, `weekly_sales`, `parameter_draws` |
| `{"command":"forecast","history":H,"calibration":<the above>,"weeks":12,"as_of":"2026-12-28"}` | P10/P50/P90 weekly sales, stops, orders, retention at 4 and 12 weeks, by group and location |
| `{"command":"plan","history":H,"changes":[...],"as_of":"2026-12-28"}` | the weekly pattern, what Learning still needs, simple averages; with `changes`, the pattern afterwards. Fits nothing |
| `plan` with `"card_visits":[{"stop_id","cards":[...]}]` and `"untyped_cards":[...]` | also `card_regulars` (below) |
| `{"command":"scenario","history":H,"calibration":C,"changes":[...],"weeks":12,"as_of":"2026-12-28"}` | baseline, scenario and paired differences, by location, confidence, assumptions |

`H` is `{"locations":[{id,type,name}],"trucks":[{id,capacity_per_hour}],"stops":[...]}`. Stops use the
API's field names, with `precip_mm` at the top level. Exit code 0 is success, 1 a bad request, 2 not enough
data. `as_of` is today's date and defaults to it. Rows after `as_of`, and rows with nothing logged and not
cancelled, are ignored. A figure nobody logged is `null` in the output: no order counts means no order
forecast, no sales figures means no money forecast. `by_location` figures are averages over the horizon,
so narrower than the typical-week range above them. In Python: `calibrate`, `forecast`, `Plan`, `simulate`, `compare`.

Store the whole calibrate result in `calibration_records.engine_output`.

## The model

As build prompt 5.4: a logit choice over the stops open that day, against not visiting. Terms: base,
location, weekday and daypart, price, rain over a threshold, event day, loyalty times habit. Habit is
per group and location, decays by half-life and rises with the chance of having visited.

Choices where the prompt left room:
- Loyalty is a fixed strength. What grows with repeat visits and fades with gaps is habit.
- Daily order counts are negative binomial. A sold-out stop counts as "at least this many".
- Priors are in `priors.yaml`. The posterior is sampled with 64 Metropolis chains.
- The fit, the backtest and the holdout use the newest 400 stops, in whole days (`MAX_FIT_STOPS`), so a run
  stays inside the host's time limit after years of logging. The record's `data_stops_used` and
  `data_locations_used` count that window, and an assumption on the result says how far back it goes. The data
  state and the weekly pattern still come from the whole history.
  A place or a time of day last served before the window is unseen to the model, and a what-if that uses it
  is marked low-confidence.
- Before the full test of whether the records hold customer groups, a short search looks for them. If it is
  far from finding any (three times past the limit), the long search is skipped.
- Order value and cancellation rates come straight from the history, outside the choice model.
- Future event days are drawn at each location's past rate. Future weather is drawn from past days.
- After a gap of more than 7 days with nothing logged, habit carries on from where it was left.
- "Regular visits" are all modelled orders. Records can't separate regulars from walk-ups.
- A "typical week" range covers one week. Scenario differences are averages over the horizon.
- Stops whose hours overlap on a weekday are alternatives in the forward plan. Others can both happen.
- Backtest scores skip weeks where a stop is missing that figure.
- Ranges are widened only when far too few holdout weeks fell inside them. Stop counts never are.
- The holdout is never more than half the stops, so there is something left to fit on at 8 to 15 weeks.
- `basic` was added to the calibration statuses (6.3 has it, 3.1 did not).

## What the data can and cannot tell

This matters for the screens and the copy.

**Recovered** on the fixtures, against the parameters that generated them: expected orders per stop
(mean error within 10%), the effect of 10 mm of rain (within 0.12), the ratio between two locations
(within 15%).

**Not recovered:** group sizes, the split into groups, and each group's own parameters. Daily totals do
not carry that information. Three checks in `tests/test_calibration.py`:
- doubling every group's size, with lower base utilities, moves the expected orders by about half
  the day-to-day noise or less;
- the Cramer-Rao bound at the true parameters puts the standard error of each group's share of visits
  above 10 points, so no unbiased method could do better;
- `test_recovers_the_true_segment_parameters` is the literal test of 10.4. It is marked as an expected
  failure, and will flag if it ever starts passing.

So the engine fits one group, `all_regulars`, and says why. The estimate of "how many regulars" rests
on the `size_multiplier` prior (a person comes to about 1 stop in 5), not on the records. The wording
"42 weekly regulars, 60 route followers, 120 occasional" in 5.2 is not available from daily totals.
Customer-level data (Part 9, V2) is what would change that.

**Price:** prices are flat in every history so far, so price sensitivity is the prior.

## Figures for charts
The calibrate result has `weekly_sales`: `past`, the backtest weeks with their unwidened ranges, and `next`, 64 weeks of the current schedule in calendar weeks (the API shows the 12 from today). The scenario result has `better_share` and `weekly_distribution`. Definitions are in `API.md`, "Chart figures".

## Backtest on the fixtures

See the table in `BUILD-LOG.md`. The office truck's error is high because of stops that were called off:
some weeks ran 2 or 3 of 5 planned stops, which nobody can know in advance, and the true parameters miss
by about as much. `diagnostics.mape_revenue_for_stops_that_ran` gives the error with the weather and the
called-off stops known. It is small. The record's `mape_revenue` is the honest forecasting error and is
what the screens should show.

## What-ifs (5.8)

`scenario.py` turns each change into an edit of the weekly pattern. Both sides are simulated with the same
random numbers, so a scenario with no changes equals the baseline exactly.

- A moved stop gets its own pull: a share of the old place plus the rest of the new one. The share is drawn
  per draw from 60% to 90%, because no history of stops can measure it. A place the truck already serves
  never draws less than it does now. That share of the old place's habit moves too, and builds with the
  other stops at the new place.
- New hours apply to the stop nearest that time of day, when a place has both lunch and evening stops.
- A rain rule is refused when no stop has weather recorded.
- A place with no record takes the typical effect of the others, with a wide spread, and marks the answer
  low-confidence. So do price changes and a weekday and daypart never served.
- Only lunch (before 15:00) and evening are told apart. New hours within one of them change only capacity.
- A stop that would overlap another of the same truck is refused.
- Menu changes are not modelled: the records hold no menu.

## Left for later
- The `regulars` table: nothing fills it. The one headcount figure is read from the calibration record.
- A weather forecast, when there is one, goes in `Plan.forecast_precip_mm`.

## Card visits

`cards.py`. Regulars and repeat visits measured from the card codes an owner chose to keep. It is apart from the choice model: nothing is fitted to it and no forecast changes. The API sends each code as a number that means nothing outside that request.

**The problem.** A code is a card type and 4 digits. Each type has only 10,000, so different people share codes, and passers-by who share one look like a regular. In a made-up town with 150 regulars and 90 one-time customers a day, counting codes gives about 200.

**The correction.** People land on codes at random, so how many codes are in use says how many people there are and how often codes are shared. From that, and the codes seen on exactly one and two days, come the number of people who came once and twice. The rest came 3 or more times: the regulars.

**What is assumed** (`priors.yaml`, `cards`), because the data can't show it:
- The mix of card types. It isn't stored, so each draw takes a usual one. Codes with no type are marked and get their own 10,000.
- People who use two cards, and cards two people use: the number of people is multiplied by 0.9 to 1.2.
- Customers without a code come back somewhere between never and as often as card payers. This is the whole gap between `paying_by_card` and `all_customers`.

**When there is no figure:** still learning; under 80% of the stops in the last 8 weeks have codes, or under 8 stops, or under 200 card sales; or so many codes are shared that the range would be wider than it is useful.

**How well it does,** on made-up towns where the truth is known (`tests/test_cards.py`): the P10 to P90 range held the true number of card-paying regulars in at least 15 of every 20, and the middle value was within 15% of it. That tests the arithmetic on towns that follow its assumptions. No real card data has been seen.

**Not modelled:** regulars who tend to come on the same day, households sharing a card, and a change over time in how many people pay by card (which the change figure can't tell apart from regulars coming or going among card payers).

