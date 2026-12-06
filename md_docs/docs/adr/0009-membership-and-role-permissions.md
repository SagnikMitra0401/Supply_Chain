# ADR 0009: Multi-organization membership with one active organization per session

- Status: Accepted
- Date: 2026-12-03

## Context

`FR-ID-02` allows a user to belong to one or more organizations without fixing the model.
`FR-ID-03`, `FR-ID-04` and `NFR-SEC-03` require server-side, object-level, organization-scoped
authorization. Allowing several organization contexts at once makes cross-tenant mistakes in
queries, caches and broadcasts far easier.

## Decision

- `memberships` documents hold `{organizationId, userId, role, status}` with the unique index
  `{organizationId: 1, userId: 1}`. A user may hold memberships in several organizations.
- A session carries exactly one active organization. It is set only by
  `POST /auth/session/active-organization` after a membership check, and is never read from a
  request body, header or token claim.
- Repositories that touch organization-owned data take an organization id argument that the
  server context supplies; no handler forwards a client-provided value.
- Roles are `org_admin`, `ops_manager`, `dispatcher` and `viewer`. `platform_admin` and the
  integration identity are reserved names with no Phase 1 accounts.
- Permission constants are enforced in server middleware. The frontend may hide controls but is
  never the authorization boundary.

| Permission                           | org_admin | ops_manager | dispatcher | viewer |
| ------------------------------------ | --------- | ----------- | ---------- | ------ |
| shipment.read                        | yes       | yes         | yes        | yes    |
| shipment.create, shipment.update     | yes       | yes         | yes        | no     |
| shipment.assignCarrier               | yes       | yes         | yes        | no     |
| shipment.reroute (reason required)   | yes       | yes         | yes        | no     |
| exception.acknowledge                | yes       | yes         | yes        | no     |
| exception.resolve                    | yes       | yes         | no         | no     |
| carrier.write, hub.write             | yes       | yes         | no         | no     |
| member.manage, organization settings | yes       | no          | no         | no     |
| analytics.read                       | yes       | yes         | yes        | yes    |
| audit.read                           | yes       | yes         | no         | no     |

### Fulfillment permissions (added 2026-12-06, ADR 0011/0012/0015)

| Permission                    | org_admin | ops_manager | dispatcher | viewer |
| ----------------------------- | --------- | ----------- | ---------- | ------ |
| catalog.read, inventory.read   | yes       | yes         | yes        | yes    |
| order.create                  | yes       | yes         | yes        | no     |
| allocation.execute            | yes       | yes         | yes        | no     |
| allocation.override           | yes       | yes         | no         | no     |
| transfer.approve              | yes       | yes         | no         | no     |
| inventory.receive, inventory.adjust | yes  | yes         | yes        | no     |
| inventory.write_off           | yes       | yes         | no         | no     |
| return.authorise              | yes       | yes         | yes        | no     |
| return.inspect                | yes       | yes         | yes        | no     |
| catalog.write, production.write | yes     | yes         | no         | no     |
| policy.write (STP thresholds) | yes       | no          | no         | no     |

Notes:
- `dispatcher` may allocate within an organization's straight-through policy but cannot override a
  threshold; `allocation.override` is what routes a beyond-threshold decision to an ops manager.
- The AI advisor holds no permission; it proposes through the same permission-checked path as a
  human and never commits.

- The last active `org_admin` of an organization cannot be removed or demoted.
- Phase 1 has no email delivery. An administrator provisions a member through a one-time
  set-password token displayed once; no invitation email is sent.

## Consequences

- Every query is tenant-scoped by construction, and switching organizations is an explicit,
  auditable session action.
- Cross-organization access tests can assert one predictable rule per endpoint.
- A user who belongs to several organizations switches context rather than seeing them merged.
- Phase 1 provisioning is manual; automated invitations need an email provider and a later
  decision.
