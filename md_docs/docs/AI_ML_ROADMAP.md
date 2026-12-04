# AI and Machine Learning Roadmap

## Principle

AI/ML is an extension of a reliable tracking platform, not a substitute for accurate source data, event correctness or operational rules. Do not add an AI feature until the underlying data is sufficiently complete and trustworthy.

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

## 6. Data readiness gates

Do not train until:
- Event definitions are stable.
- Timestamps and timezone semantics are consistent.
- Carrier/status normalization is reliable.
- Location freshness and missingness are measured.
- Ground-truth delivery outcomes are available.
- Training data is legally usable and appropriately minimized.
- Train/test split prevents temporal leakage.
- Baseline and error analysis are documented.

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
