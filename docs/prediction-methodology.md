# Prediction methodology

Everything here is implemented in `src/lib/engine` and exercised by `bun run check:engine`.

## 1. Recency-weighted form

Matches are weighted by `w_i = exp(-lambda * d_i)` where `d_i` is the age of the match in days. The
implementation is parameterised by a half-life instead:

```
lambda = ln(2) / halfLifeDays        # default half-life: 180 days for strength, 90 for form
w_i    = 0.5 ^ (d_i / halfLifeDays)
```

The half-life is a configuration value (`ENGINE_HALF_LIFE_DAYS`), not a magic constant that looked
good. It should be tuned by out-of-sample validation once real data is available.

## 2. Attack and defence

Weighted iterative proportional fitting on historical goals:

```
lambda_home = exp(mu + homeAdvantage + attack_home - defence_away)
lambda_away = exp(mu + attack_away - defence_home)
```

- Updates are damped (0.7) for stability on small samples.
- `mu` and `homeAdvantage` are re-estimated each iteration against realised weighted goals.
- Attack and defence are centred at zero so `mu` is the league baseline.
- Small samples are shrunk toward the league average: `shrink = n_eff / (n_eff + 4)`.

## 3. Poisson and Dixon-Coles

```
P(X = k) = exp(-mu) * mu^k / k!
```

Independent goal counts underestimate draws and the 0-0 / 1-1 cells, so the Dixon-Coles correction is
applied to the four low scorelines:

```
tau(0,0) = 1 - lambda_home * lambda_away * rho
tau(0,1) = 1 + lambda_home * rho
tau(1,0) = 1 + lambda_away * rho
tau(1,1) = 1 - rho
```

`rho` is fitted by grid search (step 0.01, range [-0.18, 0.18]) maximising the weighted log-likelihood
of observed scorelines at the fitted expected goals. It is refitted per competition and per point in
time.

**Deliberate deviation from the reference sheet:** the formula sheet attached to the brief lists the
0-1 and 1-0 cells with the home and away means transposed. This implementation follows Dixon & Coles
(1997), which is the version the likelihood fit is consistent with. The difference is small but it is
recorded here rather than silently copied.

The scoreline matrix is built for 0..8 goals per side and then normalised; the retained mass is stored
on the matrix. Truncation tail adjustment is a documented follow-up.

## 4. Derived markets

All supported markets read from the same matrix, so they are internally consistent:

| Market | Source |
| --- | --- |
| 1X2 | sum over `h > a`, `h = a`, `h < a` |
| Double chance | sums of 1X2 legs |
| Totals | sum where `h + a > line` |
| BTTS | sum where `h >= 1 and a >= 1` |
| Team totals | goal marginals per side |
| Correct score | cell probabilities |
| Asian handicap | `h - a + line` with an explicit push bucket |
| European handicap | same, with an adjusted draw outcome |

Asian handicap value is settlement-aware: `EV = p_win * (odds - 1) - p_lose`, so a push neither wins
nor loses.

Not modelled: first-half markets, corners, cards and player props. They need their own training data
and models. The UI lists them as unsupported with the reason.

## 5. Elo

```
E_home = 1 / (1 + 10 ^ ((R_away - (R_home + 65)) / 400))
R'     = R + K * G * (S - E)          # K = 20, G = goal-difference multiplier
```

Elo is a strength indicator and an input to interpretation, not a direct probability for every market.
Competition strength and neutral venues are not yet applied; that is calibration work, not a footnote.

## 6. Pricing and value

```
fair odds = 1 / p
EV        = p * decimal_odds - 1
edge      = p - p_no_vig
```

The overround is removed proportionally when the full price set for a market and line is captured for a
bookmaker. Single-sided quotes (common for Asian handicap) cannot be de-vigged; the raw implied
probability is used and the row says so.

Probabilities are blended toward the no-vig market probability:

```
p_final = p_model * (1 - 0.15) + p_market * 0.15
```

This is a deliberate, documented calibration step: it dampens model overconfidence where the market is
efficient. It can be configured or disabled with `ENGINE_MARKET_BLEND`. Isotonic regression and Platt
scaling are the correct next steps once a settled sample exists; they are not implemented rather than
faked.

## 7. Publication gate

A recommendation is only published when every condition holds:

| Status | Condition |
| --- | --- |
| `SUSPENDED` | bookmaker suspended the market |
| `INSUFFICIENT_DATA` | data quality < 0.55, or confidence < 0.40 |
| `NEUTRAL` | no price, or no meaningful advantage |
| `EXPIRED` | price older than 180 minutes |
| `STRONG_VALUE` | EV >= 5%, confidence >= 55%, edge >= 1.5 standard errors and >= 3.5 points |
| `POTENTIAL_VALUE` | EV >= 2%, edge >= 1 standard error and >= 2 points |
| `AVOID` | EV <= -2% |

A positive expected value whose edge sits inside the model's uncertainty margin is reported as
`NEUTRAL`, not as value. The uncertainty is the standard error of the model probability,
`sqrt(p * (1 - p) / n_eff)`, where `n_eff` is the smaller of the two teams' time-decayed match counts.
With roughly 30 effective matches per team that is 8-11 points for a typical selection, so most
"value" disappears — which is the correct result, not a bug. Without the gate a noisy feed flags half
the card, which is a false claim about how often a real edge exists. The multiplier is configurable
through `EngineConfig.uncertaintyMultiplier`.

Data quality combines coverage level (A/B/C), the smaller of the two teams' effective sample sizes,
availability of historical results, and whether the fixture is priced.

Confidence combines sample size, coverage and agreement between the model and the no-vig market, scaled
per market (correct score is deliberately discounted). Probability and confidence are different
quantities and are reported separately.

## 8. Bet builder

```
combined odds        = product(odds_i)
combined probability = product(p_i)     # only when independent
```

Selections inside one fixture are correlated (Over 2.5 and BTTS, for example). When two legs share a
fixture the coupon withholds the combined probability and reports the correlation instead of pretending
to a number it cannot defend.

## 9. Measurement

The performance centre runs a chronological walk-forward backtest:

- For each evaluated fixture the model is refitted using only matches with an earlier kickoff.
- Minimum training window: 60 matches.
- Independent Poisson and fitted Dixon–Coles are scored on the same fixtures, using accuracy,
  multiclass Brier score and log loss. The comparison is informational and does not automatically
  switch the production model.
- Reported: 1X2 accuracy, multiclass Brier score, log loss, five calibration bins, flat-stake ROI on
  selections the engine classified as value, draw share predicted vs observed.
- Breaking performance down by market and competition is mandatory; a pooled headline hides failures.

Production metrics are calculated only from real stored results; they remain unavailable when no
walk-forward sample exists. Offline engine checks may use generated fixtures, but those values are
never loaded by the application. Tree-based models remain deferred until a sufficiently large,
point-in-time real feature set is available.
