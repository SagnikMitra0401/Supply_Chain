# AI and Machine Learning Roadmap

## Principle

AI/ML is an extension of a reliable platform, not a substitute for accurate source data, event correctness or operational rules. Do not add an AI feature until the underlying data is sufficiently complete and trustworthy.

**AI is an advisor, not an authority (ADR 0015).** Fulfillment state — allocation, reservation, capacity, FEFO dispatch, replenishment eligibility — is decided by deterministic, tested code. Models forecast, rank and explain; they never mutate.

## 0. Deterministic-first ladder

Use the lowest rung that solves the problem. Climb only when it demonstrably cannot.

1. **Rules and thresholds** — capacity checks, FEFO, spoilage buffers, straight-through eligibility, reorder points.
2. **Classical optimization** — OR-Tools for routing, allocation ranking under constraints.
3. **Statistical forecasting** — seasonal curves; time-series once there is history.
4. **ML model** — only when it beats the baseline on a chronological hold-out.
5. **LLM agent** — only for explanation and reasoning that rules cannot produce.

Most of the "intelligent" behaviour this product needs — pooled capacity, expiry priority, wastage signals, seasonal production, split allocation — is rung 1 and 2, and it must not wait for a model.

## 1. Predictive ETA — first ML candidate

### Objective
Estimate arrival time or remaining transit duration using historical and current shipment context.

### Candidate features
- Origin/destination region or geospatial features.
- Route distance where available.
- Carrier.
- Shipment class/service level.
- Dispatch time and day of week.
- Current route progress.
- Time since last valid event.
- Historical carrier/route performance.
- Hub dwell time.
- Known external conditions only when a reliable licensed source exists.

Avoid personal data unless necessary and justified.

### Initial method
- Establish a simple baseline (historical median by route/carrier or regression).
- Compare with Scikit-learn models such as Random Forest or Gradient Boosting.
- Evaluate using chronological train/test splits to avoid future-data leakage.
- Metrics: MAE and error distribution; report segment-level performance.
- Return prediction timestamp, model version and uncertainty/confidence range where calibrated.
- Show the prediction as an estimate, never as a guaranteed delivery time.

## 2. Anomaly detection

Start with transparent rules:
- No location update beyond threshold.
- Unusually long hub dwell.
- Route deviation beyond configured tolerance.
- Repeated failed delivery attempts.
- Invalid/impossible location jump.
- Unexpected event sequence.

Later evaluate Isolation Forest or other methods against labelled/validated incidents. Avoid opaque alerts that operators cannot investigate.

## 3. Delay risk scoring

Estimate probability of missing delivery window. Calibrate probabilities and evaluate precision/recall, false-alert burden and performance by carrier/region. Keep human decision-making in control.

## 4. Route optimization

Use operations research/optimization first (for example, OR-Tools) when the problem is routing under constraints. ML may forecast travel times or demand, but it should not be forced to replace deterministic optimization.

## 5. Natural-language operations assistant

Possible questions:
- Which carrier had the highest late-delivery rate this week?
- Show shipments at risk of missing today's delivery window.
- Which hub has the longest average dwell time?

Safety design:
- Use an allowlisted set of analytics tools/queries.
- Enforce tenant and role scope outside the model.
- Never give the model unrestricted MongoDB access or arbitrary code execution.
- Validate tool arguments and cap result sizes.
- Return source metrics, filters and time window with each answer.
- Do not expose personal data unnecessarily.
- Require confirmation before any mutating operation.
- Log tool calls without storing sensitive prompts unnecessarily.

### External LLM API obligations (ADR 0015)

Using a hosted model changes the risk profile. Before enabling one:

- **Data processing** — sending operational or personal data (customer order addresses, shipment references) to a third party is a data-processing decision. Record it in `SECURITY_COMPLIANCE.md` and obtain explicit owner sign-off. Minimize what is sent; prefer aggregates over raw rows.
- **Cost** — an LLM API is a paid service. `AGENT_RULES.md` §9 requires approval and a budget cap before enabling it, plus usage monitoring.
- **Tenant isolation** — the model must never be the authorization boundary. Scope is enforced by the tool layer before any data is returned to the model.
- **Availability** — the feature is flag-gated and degrades gracefully; a provider outage must not break fulfillment.
- **Propose, never dispose** — the agent may recommend an allocation, transfer or resolution; a deterministic path validates and a human action commits it. The agent holds no permission of its own.

## 6. Data readiness gates

Do not train until:
- Event definitions are stable.
- Timestamps and timezone semantics are consistent.
- Carrier/status normalization is reliable.
- Location freshness and missingness are measured.
- Ground-truth delivery outcomes are available.
- **Fulfillment history exists: at least several months of orders, allocations and
  movement so demand and spoilage have a signal to learn from.**
- Training data is legally usable and appropriately minimized.
- Train/test split prevents temporal leakage.
- Baseline and error analysis are documented.

## 6a. Fulfillment forecasting candidates (later phases)

Only after Phase 3–4 produce real movement history:

- **Demand and production-rate forecasting** — extend the seasonal curve with a
  learned model when the curve is measurably worse than a baseline.
- **Spoilage-risk prediction** — which batches will expire before they sell, so they
  can be transferred to a hub with demand instead of written off.
- **Allocation ranking** — learn the weights that combine distance, availability,
  pooled capacity and freshness; keep the deterministic weights as the fallback.
- **Hub capacity planning** — project storage-area utilisation from order flow.

Each must report a baseline comparison, carry a model version, and be disableable.

## 7. Model lifecycle

If the feature proves valuable:
- Version datasets and features.
- Track experiments with MLflow or a comparable tool.
- Store model artifact and metadata securely.
- Monitor drift and prediction error.
- Define retraining approval.
- Keep a fallback baseline.
- Provide a way to disable model output.
- Record model version with predictions.
