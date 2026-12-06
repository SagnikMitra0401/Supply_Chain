# Security, Privacy and Compliance Worklist

> This is an engineering planning baseline, not legal advice, a certification, or a claim of compliance. Applicability depends on the actual operator, customers, data subjects, processing purposes and jurisdictions. Obtain qualified legal/security review before production use.

## 1. Data classification

Classify at minimum:
- Public: marketing and public product information.
- Internal: operational metrics not identifying individuals.
- Confidential: shipment references, business routes, carrier contracts and operational events; **stock levels, production rates, supplier and hub network topology, allocation decisions and write-off data.**
- Personal data: names, phone numbers, email addresses, delivery addresses, driver identifiers and location data linked to a person; **customer order destinations and recipient details are the first personal data introduced by fulfillment.**
- Secrets: passwords, tokens, API keys, signing keys and encryption keys.

Do not collect precise driver location unless necessary for a defined operational purpose. Explain collection and access. Avoid retaining location trails longer than needed.

### 1a. Customer order data (fulfillment)

A `customerOrders.destination` contains a delivery address, which is personal data.

- Collect only what is needed to deliver: a delivery point and the minimum recipient
  contact for the carrier.
- The inventory movement ledger, analytics and the AI tool layer must never carry
  customer identifiers. They key on `orderId`, not on a person.
- When an order is closed and its retention period ends, or on a valid deletion
  request, scrub the destination address and recipient while keeping the
  non-identifying fulfillment facts the ledger and analytics need.
- A return (RMA) may hold a pickup address; apply the same minimization and retention.
- An external AI service must not receive raw customer addresses; pass aggregates or
  pseudonymous references (ADR 0015, `AI_ML_ROADMAP.md` §5).

## 2. Authentication and authorization

- Use a well-maintained authentication implementation.
- Hash passwords with Argon2id (or a justified modern alternative); never encrypt passwords reversibly.
- Use short-lived access credentials and a secure refresh/session strategy.
- Store browser credentials in Secure, HttpOnly, SameSite cookies when using cookie-based auth; implement CSRF protection.
- Enforce RBAC and organization-scoped object-level authorization on every API and WebSocket subscription.
- Use least privilege for service identities and database users.
- Support session revocation and account disablement.
- Require stronger authentication for privileged administration when feasible.

## 3. Encryption and secrets

- TLS for all deployed client/API/provider communication.
- Use provider-managed encryption at rest where available.
- Consider application-level envelope encryption only for fields whose threat model warrants it; do not invent custom cryptography.
- Keep keys separate from encrypted data.
- Plan key rotation, access logging and recovery.
- Store secrets in deployment secret stores, not Git or Vite-exposed environment variables.
- Rotate any credential that has been exposed.
- Do not claim customer-managed key management on tiers that do not provide it.

## 4. Application/API controls

Use OWASP ASVS as a verification checklist and OWASP API Security Top 10 as a threat catalogue.

Controls:
- Server-side input validation.
- No raw client-controlled MongoDB query objects.
- Object-level and function-level authorization.
- Rate limits and abuse detection.
- CORS allowlist.
- CSRF protection where cookies are used.
- Secure headers.
- Request body and upload size limits.
- Safe error handling.
- Dependency and secret scanning.
- Audit logging for privileged changes.
- Webhook signature validation and replay protection where supported.
- SSRF protections for any URL-fetching integration.
- Explicit outbound network allowlists for provider integrations where practical.

## 5. WebSocket-specific controls

- Authenticate the handshake.
- Validate Origin.
- Authorize every subscription and action.
- Limit message size, rate and connection count.
- Validate payload schema.
- Avoid trusting client-supplied organization/resource IDs.
- Re-check authorization for long-lived sessions or disconnect on revocation.
- Use minimal event payloads.
- Log connection/auth failures without logging tokens or sensitive content.

## 6. Audit and incident response

Audit at least:
- Login failures and privileged authentication events.
- Role and membership changes.
- Active-organization switches (`organization.active_changed`, resource type `organization`).
- Shipment creation, reassignment, rerouting and exception resolution.
- **Order placement, allocation, split decisions (with the ranking reason), and cancellation.**
- **Every inventory movement: receipt, adjustment, reservation, dispatch, transfer and write-off, with actor and reason.**
- **Return authorisation, inspection outcome and final disposition; a denial closes the RMA permanently.**
- **Replenishment approval/rejection and automatic approvals that fall in the review sample.**
- Integration credential changes.
- Simulation start/stop and destructive reset.
- Data export and deletion requests.
- Administrative replay/rebuild operations.

Define incident severity, owner, escalation path, evidence preservation, containment, recovery and notification decision process. Keep security logs protected from ordinary application users.

## 7. India and international regulatory review

### India: DPDP Act and Rules
Review the Digital Personal Data Protection Act, 2023, the DPDP Rules, 2025 and applicable commencement notifications/corrigenda. The Rules were notified in November 2025 with phased commencement. Do not assume every provision is effective on the same date. Re-check official Gazette notifications before production launch.

Engineering worklist:
- Identify Data Fiduciary/processor roles for each deployment/customer arrangement.
- Map personal-data categories and purposes.
- Provide clear notices and lawful processing basis as applicable.
- Minimize data collection.
- Implement reasonable security safeguards.
- Define retention/deletion and grievance/rights workflows as applicable.
- Assess breach reporting obligations and timelines.
- Review processor contracts and sub-processors.
- Assess cross-border transfers and restrictions applicable at the time.
- Keep evidence of security controls and incident handling.

### CERT-In
Review the CERT-In Directions dated 28 April 2022 and current clarifications/applicability. Assess incident reporting, time synchronization, log retention and point-of-contact obligations with qualified counsel/security staff. Do not assume every hobby/demo deployment is subject to identical obligations; determine applicability.

### GDPR
If the service processes personal data within GDPR's territorial scope, assess controller/processor roles, lawful basis, transparency, data-subject rights, minimization, retention, security, breach response, international transfers and DPIA requirements where applicable.

### Standards and assurance frameworks
- ISO/IEC 27001: information security management system; organizational scope and audit are required.
- SOC 2: independent assurance over defined service criteria and operating controls; not a code-library feature.
- OWASP ASVS: practical application-security verification checklist.
- OWASP API Security Top 10: API threat catalogue.

Do not put certification logos or claim certification without an actual valid certification/attestation.

## 8. Compliance evidence register

Maintain a separate evidence register before production:
- Requirement/control.
- Applicability rationale.
- Implementation location.
- Test/evidence link.
- Owner.
- Review date.
- Exception/remediation.
- Legal/security reviewer.

## 9. Free-tier caveats

Free hosting/database plans may lack features needed for production security and availability, such as private networking, configurable backups, audit capabilities, multiple instances, durable worker compute or customer-managed keys. Verify current plan documentation before promising a control. If a control is unavailable, record the limitation and deployment upgrade required.
