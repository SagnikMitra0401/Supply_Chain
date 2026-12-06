# ADR 0015: AI is an advisor, not an authority (deterministic-first ladder)

- Status: Accepted
- Date: 2026-12-06

## Context

The owner wants ML models and API-backed agents to be "the brain" where plain code
is not enough. Part of that instinct is well-founded (forecasting, ranking), but
the core fulfillment path — allocation, reservation, capacity, FEFO, replenishment
eligibility — must be reproducible, auditable and correct under concurrency. An
LLM gives plausible answers, not provable ones.

`AI_ML_ROADMAP.md` already states that AI extends a reliable platform and that a
model must never get unrestricted data access. `AGENT_RULES.md` §9 forbids enabling
paid services without approval; an external LLM API is such a service.

## Decision

Use a deterministic-first ladder. Each rung is used only when the one below cannot
do the job:

1. **Rules and thresholds** — FEFO, capacity, STP eligibility, spoilage alerts.
2. **Classical optimization** — OR-Tools for routing and allocation ranking.
3. **Statistical forecasting** — seasonal curves, then time-series models once
   history exists.
4. **ML model** — only when it measurably beats the baseline on held-out data.
5. **LLM agent** — only for explanation and reasoning that rules cannot produce.

Hard constraints:

- The LLM is **read-only or propose-only**. It never executes a mutation. It
  returns a recommendation that deterministic, tested code may accept.
- It reaches data only through **allowlisted, argument-validated tools**. Tenant
  and role scope are enforced outside the model, never inside it.
- It never receives raw database access, arbitrary query objects, or arbitrary
  code execution.
- It sits behind a **feature flag**, with a budget cap, a kill switch and graceful
  degradation: if the API is unavailable, the system still works.
- Sending operational or personal data to a third-party API is a data-processing
  decision that requires explicit sign-off, recorded in `SECURITY_COMPLIANCE.md`.

Where models are welcome:

- Demand and production-rate forecasting.
- Spoilage-risk prediction (which batches will expire before they sell).
- Ranking recommendations (best hub for an order) with explainable weights.
- The natural-language operations assistant (`AI_ML_ROADMAP.md` §5).

## Consequences

- The fulfillment release ships deterministic and auditable. Models are a later
  phase, gated on real movement history.
- Any proposed model must ship with a baseline comparison and a rollback.
- "The system recommends X" always carries a rule-based or model-based reason, and
  the deterministic path can override it.
