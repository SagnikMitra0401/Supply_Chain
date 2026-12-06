# Research References

Checked during initial planning on 2026-12-03. Re-check platform docs and legal sources before implementation/deployment because product capabilities, pricing, plan limits and commencement notifications can change.

## Architecture and documentation
- C4 model: https://c4model.com/
- Architecture Decision Records (Michael Nygard): https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions
- arc42 architecture template: https://arc42.org/
- OpenTelemetry documentation: https://opentelemetry.io/docs/
- Twelve-Factor App: https://12factor.net/

## Security
- OWASP ASVS: https://owasp.org/www-project-application-security-verification-standard/
- OWASP API Security Top 10: https://owasp.org/www-project-api-security/
- OWASP Cheat Sheet Series: https://cheatsheetseries.owasp.org/
- OWASP WebSocket Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html
- NIST Cybersecurity Framework: https://www.nist.gov/cyberframework

## India privacy and cybersecurity
- DPDP Act and Rules official source portal: https://www.meity.gov.in/data-protection-framework
- DPDP Rules, 2025 Gazette PDF (India Code-hosted): https://upload.indiacode.nic.in/showfile?actid=AC_CEN_45_0_00003_2023-22_1763464807080&filename=dpdprules2025.pdf&type=rule
- CERT-In: https://www.cert-in.org.in/
- CERT-In Directions dated 28 April 2022: https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf

The DPDP Rules were notified in November 2025 with phased commencement. Review the Act, Rules, commencement notifications, amendments/corrigenda and current legal interpretation. This document is not a legal determination of applicability.

## Core technology
- React: https://react.dev/
- Vite: https://vite.dev/guide/
- Express: https://expressjs.com/
- Socket.IO: https://socket.io/docs/v4/
- Socket.IO multiple nodes: https://socket.io/docs/v4/using-multiple-nodes/
- MongoDB schema design: https://www.mongodb.com/docs/manual/data-modeling/
- MongoDB aggregation: https://www.mongodb.com/docs/manual/aggregation/
- MongoDB transactions: https://www.mongodb.com/docs/manual/core/transactions/
- MongoDB change streams: https://www.mongodb.com/docs/manual/changeStreams/
- MongoDB Atlas Free limitations: https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/
- MongoDB Atlas Free backups: https://www.mongodb.com/docs/atlas/backup/cloud-backup/free-cluster-backup/
- BullMQ: https://docs.bullmq.io/
- Redis: https://redis.io/docs/latest/
- Leaflet: https://leafletjs.com/reference.html
- OpenStreetMap tile usage policy: https://operations.osmfoundation.org/policies/tiles/
- OpenTelemetry: https://opentelemetry.io/docs/
- Prometheus: https://prometheus.io/docs/
- Grafana: https://grafana.com/docs/

## Deployment
- Vercel WebSocket support announcement/docs: https://vercel.com/changelog/websocket-support-is-now-in-public-beta
- Render free services and limitations: https://render.com/docs/free
- Render background workers: https://render.com/docs/background-workers
- MongoDB Atlas: https://www.mongodb.com/atlas/database

Render's free-service documentation states that free web services spin down after inactivity, have ephemeral filesystems and do not support scaling beyond one instance. Atlas Free has significant feature limits; review the current official page. Vercel announced WebSocket support in public beta in June 2026; confirm current availability, limits and billing before deciding to host persistent sockets there. This project initially keeps the API/Socket.IO server on Render to preserve a simple deployment boundary.

## Comparable supply-chain products/projects
- project44: https://www.project44.com/
- FourKites: https://www.fourkites.com/
- AfterShip: https://www.aftership.com/
- OpenBoxes: https://github.com/openboxes/openboxes

Study their product concepts and open-source workflows. Do not copy proprietary UI, code or branding.

## Returns, reverse logistics and fulfillment modelling (checked 2026-12-06)

- India Consumer Protection (E-Commerce) Rules, 2020 — seller obligations on returns, refunds, grievance officer (Rule 4, 6, 7): summary review at
  https://lexfolio.in/ecommerce-rules-2020-seller-obligations-returns-refund/
  Key points relied on: no statutory return window (merchant sets and must disclose it); cannot refuse
  returns for defective, spurious, not-as-described or late goods; complaints acknowledged within 48h
  and resolved within one month; refunds for defective goods within the stated period or 30 days
  (Consumer Protection Act §2(47)(viii)). This is a planning reference, not legal advice.
- Return windows by category in practice: https://zlash.ai/guides/post-purchase-intelligence/return-windows-explained
  Category norms used for policy defaults: grocery/perishables damage-only 24–48h; apparel 7–30 days;
  electronics 7–10 days; perishables non-returnable except defect.
- GS1 US, best practice for saleable returns (RMA/RGA, quarantine, disposition): https://documents.gs1us.org/adobe/assets/deliver/urn:aaid:aem:3d6c454f-5826-4b95-9e2a-7c290ba91975/GS1-US-Best-Practice-Guidance-for-the-Handling-of-Saleable-Return-Transactions.pdf
- Reverse logistics / RMA process (authorise → receive to quarantine → inspect → dispose): https://www.returnpro.com/resources/blog/reverse-logistics-process-step-by-step
- FEFO/FIFO and shelf-life handling for perishables, contamination controls on returns: https://sgsystemsglobal.com/glossary/returns-rma-reverse-logistics-quality
  Design consequences: returns land in quarantine, never directly available; FEFO drives dispatch;
  spoilage is a write-off movement with a reason.

## Straight-through processing and change classification (checked 2026-12-06)

- ITIL standard change (low-risk, pre-authorised, routine) vs normal change: https://www.atlassian.com/itsm/change-management/types
- Straight-through processing (auto-approve eligible cases, route exceptions with reason codes, sample auto-approved work): https://zephior.com/glossary/straight-through-processing
- STP exception routing and late-review sampling: https://docs.appian.com/suite/help/26.10/aidc-4.3/risk-tolerance.html
  Design consequence: "simple" is an up-front eligibility rule, not a post-hoc judgement; every exception
  carries a reason code; a fraction of auto-approvals is sampled for review (ADR 0015).

## Production and capacity modelling (checked 2026-12-06)

- Theory of constraints — system throughput is set by the bottleneck: https://hpc-portal.eu/sites/default/files/content-document/Capacity-and-resource-planning-and-scheduling-in-manufacturing-processes_0.pdf
- MRP/APS: finite-capacity scheduling is complex and NP-hard; number of modelled bottlenecks is not critical for useful planning: https://easychair.org/publications/preprint/tr7j/open
- Planned lead times as a control mechanism in MRP/DRP: https://lgoreview.mit.edu/how-to-think-about-planned-lead-times
  Design consequence: model a production site as regional capacity + lead time, not machines; leave room
  to grow into bottleneck modelling later (ADR 0013).
