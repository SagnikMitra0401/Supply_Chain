# ADR 0013: Region-based production, seasonal rates, and one accelerated clock

- Status: Accepted
- Date: 2026-12-06

## Context

Regions produce different goods at different rates: rice charges quickly in West
Bengal and slowly in Tamil Nadu; textiles charge quickly in Rajasthan and slowly
in Mumbai. Rates are seasonal and can be disrupted by harvest, festival demand, a
strike or a plant breakdown. The system must be able to show a supply network
"charging up" in a demo, where 1.2 weeks has to elapse in minutes.

Building separate live and simulated clocks would fork the codebase for no
benefit: every record already carries `mode`, and the same processing path serves
both.

Heavy factory modelling — work centres, machines, setup times, finite-capacity
scheduling — is an APS/ERP-scale problem the literature treats as NP-hard and that
`PROJECT.md` §6 excludes. It must not block fulfillment.

## Decision

- Model a `productionSite` as a real entity with a `region`, and a per-product
  `weeklyCapacity` and `leadTimeWeeks`. No machines, shifts or work centres.
- Production is **time-varying**:
  `effectiveRate(week) = weeklyCapacity × seasonalFactor(region, product, week)`,
  where `seasonalFactor` comes from a per-region calendar. A disruption is an
  explicit event that temporarily scales the rate with a severity and a recovery
  time.
- Every rate change is recorded in `productionRateChanges` with a `reason`
  (`seasonal`, `disruption`, `manual`, `recovery`) and an optional source event id,
  so a rate is always explainable after the fact.
- There is **one clock** used by the replenishment engine, with an acceleration
  factor. Real time is factor 1; a scenario runs at factor N. The engine reads the
  clock and never calls `Date.now()` directly.
- Replenishment is a policy: a hub × product reorder point and target. The system
  proposes transfers or production, and an operator approves unless the request is
  "simple" under the straight-through rules in ADR 0015.

## Consequences

- Demos can accelerate time without a second code path.
- Rates are modelled numbers, not predictions. Documentation must never call a
  modelled ETA "predictive" until a model is trained (`AI_ML_ROADMAP.md`).
- Machine-level scheduling stays deferred; the entity shape leaves room to grow
  into it without a rename.
- If the acceleration factor is non-1, all time-derived values must be stamped
  with the effective time and the factor, so results are reproducible.
