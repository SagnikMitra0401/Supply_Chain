# Product Definition — Supply Chain Control Tower

## 1. Product summary

Build a map-first, real-time shipment visibility and operations platform for a logistics organization. Operators monitor shipments, carriers, vehicles, warehouses, routes, delays and exceptions from a geographic control-tower interface.

The platform must support both:
- **Live mode:** events from real carrier APIs, GPS/telematics devices or authorized operator updates.
- **Simulation mode:** synthetic shipments and event streams for development, demonstrations, QA and load/failure testing.

The two modes must be explicitly labelled and isolated. Simulated events must never be mistaken for real-world data or trigger real carrier/device actions.

## 2. Product vision

Move beyond a passive parcel-tracking page. The control tower should help operators answer:
- Where is each shipment now?
- Where should it be next?
- Is it on schedule?
- What has changed?
- Which shipments need attention?
- What is the likely delivery time?
- Which carrier, route, hub or region is causing operational friction?

## 3. Users and roles

Initial role model (organization-scoped):
- **Platform administrator:** manages platform-level configuration and organizations; access is tightly restricted.
- **Organization administrator:** manages users, carriers, hubs and organization settings.
- **Operations manager:** monitors network performance, assigns/reassigns work and handles exceptions.
- **Dispatcher:** creates and updates shipments, assigns carriers and manages route/stop operations.
- **Viewer/customer-service:** reads authorized shipment status and history; cannot mutate operational data.
- **Integration identity:** machine credential used by a carrier/device integration, scoped to approved endpoints and organization.

Do not assume all roles need every screen. Enforce authorization on the server for every object and action.

## 4. Map-first product principle

The map is the primary operational workspace, not a decorative widget.

Every shipment-related operation must be map-contextual:
- Create a shipment by selecting or confirming origin and destination on the map.
- Inspect a shipment by selecting its marker, route or list/map-linked result.
- Assign or change a carrier from a map-selected shipment context.
- Reroute only after showing the current route and proposed route geographically.
- Handle an exception from its map marker/route segment or a linked exception panel that focuses the map.
- View event history alongside the selected shipment's geographic context.
- Simulation controls must show the simulated entities and their movement on the map.
- Geofence and hub operations must be represented spatially.

Non-shipment administration (profile, user management, security settings, integration credentials) may use conventional forms. Such screens must still provide map context where they change operational geography.

## 5. Core product capabilities

### MVP
1. Authentication and organization-scoped access.
2. Shipment creation and lifecycle management.
3. Carrier and warehouse/hub records.
4. Map with shipment markers, routes, origin/destination and status styling.
5. Shipment detail panel with event timeline.
6. Live updates through WebSockets.
7. Search, filters and map/list synchronized selection.
8. Dashboard charts powered by MongoDB aggregation pipelines.
9. Simulation mode with configurable scenarios and controllable playback.
10. Operational exception states (late, stalled, route deviation, failed delivery).
11. Audit trail for sensitive and operational mutations.
12. Deployable Vercel frontend, Render Node backend and MongoDB Atlas.

### Later capabilities
- Real carrier integrations through adapters.
- GPS/telematics ingestion.
- Geocoding, route calculation and traffic data provider adapters.
- Predictive ETA and risk scoring.
- Anomaly detection.
- Natural-language analytics assistant with tightly constrained tools.
- Multi-region, multi-instance and higher-availability deployment.

## 6. Out of scope for the first release

- Full transportation-management-system replacement.
- Invoicing, payments, customs brokerage or warehouse-management-system replacement.
- Unrestricted public shipment tracking links.
- Driver surveillance beyond a documented, necessary shipment-operation purpose.
- Autonomous route changes or carrier actions without human approval.
- Kubernetes, Kafka, service mesh or microservices as initial requirements.
- Claims of ISO 27001, SOC 2, GDPR or DPDP certification/compliance.

## 7. Success criteria

The MVP is successful when:
- An authorized operator can create and manage a shipment using map context.
- A shipment's event history is durable and auditable.
- Duplicate event submissions do not create duplicate logical events.
- A newer valid event cannot be overwritten by an older/stale event.
- Connected authorized clients receive updates without refreshing.
- Disconnected clients can recover missed updates using a cursor/sequence.
- Map and dashboard filters remain consistent.
- Simulation can create, pause, resume, speed up, slow down and stop a scenario.
- Simulation data is clearly marked and excluded from live reporting by default.
- Analytics use documented MongoDB aggregation pipelines.
- Core security and failure tests pass.
- Deployment and known free-tier limitations are documented.

## 8. Product language

Use "shipment" for the tracked consignment, "tracking event" for an observed lifecycle/location update, "carrier" for the organization transporting it, "vehicle" only when an actual vehicle/device identity is available, "hub" for a warehouse/distribution facility, and "exception" for an operational condition requiring attention.

Do not call every shipment marker a live vehicle. A shipment may only have a last-known scan location.
