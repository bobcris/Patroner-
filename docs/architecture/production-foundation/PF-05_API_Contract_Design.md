# PF-05 — VERSIONED API & DOMAIN CONTRACT DESIGN

- **Document ID:** `PF-05`
- **Program:** Patroner — Dataset Atelier Production Foundation (Phase 1)
- **Status:** Phase 1 Architecture & Security Baseline (Design Only — Pending Owner Authorization)
- **Date:** 03 December 2026
- **Implementation Authorization:** **NONE** (Phase 1 Design Only)

---

## 1. Contract Design Principles

1. **Preserve Existing Domain Semantics:** All 20 annotation taxonomy fields (`ANNOTATION_TAXONOMY`), E1/E2/E3 authority boundaries (`resolvePatternAuthority`, `E3_ORIGINAL_APPROVED` vs. `AI_RECONSTRUCTION_NON_GROUND_TRUTH`), garment ID format (`PGQ-001-DR-001`), dual blind review workflow, adjudication preservation of Reviewer A & B submissions, separate graph-layout persistence, and garment-level benchmark partitioning remain **unchanged in meaning**.
2. **Avoid Unnecessary Redesign:** Existing `/api/v1/dataset-atelier/*` resource shapes and Zod schemas are preserved and extended cleanly with explicit tenant/dataset scoping, server-derived actor identity, optimistic concurrency (`recordVersion`), and `Idempotency-Key` support.
3. **Structured Error Envelopes (RFC 9457-Aligned):** Every error returns `{ ok: false, apiVersion: "v1", requestId, errorCode, message, details?, retryable }` with exact HTTP status semantics (`400`, `401`, `403`, `404`, `409`, `413`, `415`, `422`, `429`, `500`).
4. **Honest `securityPosture` Contract:** `DatasetAtelierWorkspacePayload.securityPosture` reflects live verified state: in production mode `authenticationImplemented: true, tenantIsolationImplemented: true, secureMultiUserReviewerIsolation: true`; in local dev bypass mode all three remain `false` with explicit disclosure.

---

## 2. Standard Request Headers & Context Binding

| Header | Required On | Purpose |
| :--- | :--- | :--- |
| `Cookie` (`__Host-patroner_sid`) or `Authorization: Bearer <token>` | All non-public endpoints | Server-verified opaque session token (never trusted without DB hash lookup). |
| `X-Patroner-CSRF` | All `POST`, `PUT`, `PATCH`, `DELETE` | Session-bound CSRF token verified alongside `Origin`/`Host` allowlist. |
| `Idempotency-Key` | All `POST` mutations (recommended; mandatory for snapshots/adjudications) | UUIDv4 preventing duplicate creation on network retries (`DOS-02-R1`). |
| `If-Match` (or `expectedVersion` in body) | `PATCH /garments/:id`, `POST /garments/:id/lifecycle`, `PUT /graph-layout` | Optimistic concurrency guard returning `409 VERSION_CONFLICT` on stale edits (`DOS-02-R3`). |

*Removed in Authenticated Mode:* `req.query.viewerRole`, `body.actor`, `body.reviewerName`, `body.adjudicatorName`, `fields.uploadedBy`. Server derives all actor identity and blind-review visibility exclusively from the verified `AuthorizationContext`.

---

## 3. Versioned API Contract Catalog (`/api/v1`)

### 3.1 Authentication Contracts (`/api/v1/auth/*`)
| Method & Path | Access | Request Contract | Response Contract |
| :--- | :--- | :--- | :--- |
| `POST /api/v1/auth/login` | Public (rate-limited) | `{ email, password, totpCode? }` | `200`: `{ ok: true, user, activeOrganizationId, organizations, csrfToken, mfaRequired? }` + sets `HttpOnly` cookie. `401 INVALID_CREDENTIALS` (constant-time). |
| `POST /api/v1/auth/logout` | Authenticated | `{}` | `200`: `{ ok: true }` (revokes current session hash in DB, clears cookie). |
| `POST /api/v1/auth/logout-all` | Authenticated | `{}` | `200`: `{ ok: true, revokedCount }` (revokes all sessions for current user). |
| `GET /api/v1/auth/me` | Authenticated | — | `200`: `{ ok: true, user, isPlatformAdmin, activeOrganizationId, memberships, effectiveRoles, csrfToken, sessionExpiresAt }`. |
| `POST /api/v1/auth/active-org` | Authenticated | `{ organizationId }` | `200`: switches session's bound `active_organization_id` after verifying active membership; rotates CSRF token. |
| `POST /api/v1/auth/step-up` | Authenticated | `{ password, totpCode? }` | `200`: refreshes `mfa_verified_at` for 10-minute high-privilege window; rotates session ID. |
| `POST /api/v1/auth/mfa/enroll` & `/verify` | Authenticated | TOTP setup / 6-digit code | `200`: `{ ok: true, recoveryCodes }` (shown once; stored hashed). |
| `POST /api/v1/auth/recovery/request` & `/confirm` | Public (rate-limited) | `{ email }` / `{ token, newPassword }` | `202` (constant response, no enumeration) / `200` (revokes all sessions). |

### 3.2 Organization & Membership Contracts (`/api/v1/orgs/*`)
| Method & Path | Permission | Contract Summary |
| :--- | :--- | :--- |
| `GET /api/v1/orgs` | Authenticated | Lists ONLY organizations where caller holds an active membership (or all orgs for `platform_admin` metadata view). |
| `POST /api/v1/orgs` | `platform:orgs:manage` | Creates tenant `{ slug, displayName, initialOrgAdminEmail, storageQuotaBytes, garmentQuota }`. |
| `PATCH /api/v1/orgs/:orgId/status` | `platform:orgs:manage` (step-up) | Transitions lifecycle (`active` / `suspended` / `offboarding` / `pending_purge`). Suspends active sessions immediately on `suspended`. |
| `GET /api/v1/orgs/:orgId/members` | `org:members:manage` or `audit:org:read` | Paginated member list with active roles and membership status. |
| `POST /api/v1/orgs/:orgId/members/invite` | `org:members:manage` | `{ email, displayName, initialRoles: [{ roleCode, scopeType, datasetId? }] }` -> creates invited membership & sends out-of-band invite token. |
| `PATCH /api/v1/orgs/:orgId/members/:userId` | `org:members:manage` | Suspend, reactivate, or remove member (blocks removing last active `org_admin`; revokes sessions on suspend/remove). |
| `POST /api/v1/orgs/:orgId/members/:userId/revoke-sessions` | `org:sessions:revoke` | Immediately revokes all live sessions of target member inside org. |

### 3.3 Authorization & Break-Glass Contracts (`/api/v1/orgs/:orgId/roles/*`, `/api/v1/platform/break-glass`)
| Method & Path | Permission | Contract Summary |
| :--- | :--- | :--- |
| `POST /api/v1/orgs/:orgId/members/:userId/roles` | `org:roles:assign` | Grants `{ roleCode, scopeType, datasetId?, reason }`. Rejects `platform_admin` grant from `org_admin`; prevents self-escalation. |
| `DELETE /api/v1/orgs/:orgId/members/:userId/roles/:roleAssignmentId` | `org:roles:assign` | Revokes role assignment + revokes/refreshes target user sessions. |
| `GET /api/v1/orgs/:orgId/permissions/me` | Authenticated org member | Returns server-computed effective permission set for UI gating (advisory for UX only; server enforces independently). |
| `POST /api/v1/platform/break-glass` | `platform:break_glass:request` (step-up MFA) | `{ organizationId, ticketRef, reason, ttlMinutes (<= 240) }` -> creates time-bounded audited support grant. |

### 3.4 Dataset Records Contracts (`/api/v1/orgs/:orgId/datasets/:datasetId/*`)
*Note on Route Ergonomics:* All Dataset Atelier routes are canonically scoped under `/api/v1/orgs/:orgId/datasets/:datasetId/...`. To avoid breaking existing local-dev/test paths during incremental rollout (`PF-03`), `/api/v1/dataset-atelier/*` may remain as a thin compatibility alias resolving `orgId = session.activeOrganizationId` and `datasetId = defaultOrgDatasetId` (still enforcing full auth + RLS when `AUTH_MODE !== 'dev-local-bypass'`).

| Method & Path | Permission | Preserved Domain Semantics & Production Upgrades |
| :--- | :--- | :--- |
| `GET /datasets` | `dataset:read` | Lists datasets owned by `:orgId` (bootstrap org contains `PGQ-001`). |
| `POST /datasets` | `org_admin` / `dataset_admin` | Creates new versioned dataset under `:orgId` (`code`, `name`, `purpose`, `ownershipBasis`). |
| `GET /datasets/:datasetId/state` | `dataset:read` | Returns `DatasetAtelierWorkspacePayload` scoped strictly to `(orgId, datasetId)` with **server-enforced blind-review filtering** based on `ctx.userId` & roles (no `?viewerRole` param). |
| `POST /datasets/:datasetId/collections` | `dataset:collections:write` | Creates collection; server stamps `createdByUserId = ctx.userId`. |
| `DELETE /datasets/:datasetId/collections/:collectionId` | `dataset:collections:write` | Detaches member garments and deletes collection transactionally. |
| `POST /datasets/:datasetId/garments` | `garment:write` | Atomic category sequence ID (`PGQ-001-DR-001`), `Idempotency-Key`, quota check. |
| `PATCH /datasets/:datasetId/garments/:garmentId` | `garment:write` | Requires `expectedVersion` / `If-Match`; appends `garment_history_entries` atomically. |
| `POST /datasets/:datasetId/garments/:garmentId/lifecycle` | `garment:write` | Requires `expectedVersion`; enforces `active`/`archived`/`withdrawn` transitions & rights cascade on withdraw. |
| `DELETE /datasets/:datasetId/garments/:garmentId?confirm=true` | `garment:delete_empty` | Preserves `409 EVIDENCE_PROTECTED` when any E1/E2/E3 record exists. |
| `PUT /datasets/:datasetId/graph-layout` | `graph:layout:write_own` (or `_shared`) | Saves per-user or shared layout (`scope: 'user' | 'shared'`); NEVER mutates `garments.record_version`. |
| `POST /datasets/:datasetId/graph-edges` & `DELETE /graph-edges/:edgeId` | `graph:edges:write` | Enforces `validateGraphConnection` E1/E2/E3 authority crossing blocks. |
| `PUT /datasets/:datasetId/benchmark/partitions` | `benchmark:partitions:write` | Garment-level partition assignment (`development`/`qualification`/`holdout`/`unassigned`); zero image-level split leakage. |
| `POST /datasets/:datasetId/garments/:garmentId/ai-suggestions` | `ai_suggestion:generate` | Denied to reviewers/adjudicators; strictly labeled `AI_SUGGESTION_NON_AUTHORITATIVE`. |

### 3.5 Evidence & Object Reference Contracts
| Method & Path | Permission | Contract Summary |
| :--- | :--- | :--- |
| `POST /datasets/:datasetId/garments/:garmentId/evidence` | `evidence:e1:upload` | Multipart upload (max 5 files, 8 MiB / 16 MP each); magic-byte + CRC-32 validation; unmodified original + EXIF-stripped preview stored under tenant prefix; returns `EvidenceImageRecord[]` with `originalObjectId`, `previewObjectId`, `originalSha256`, `previewSha256`. |
| `PATCH /datasets/:datasetId/evidence/:evidenceId` | `evidence:e1:update` | Updates E1 metadata (`viewType`, `rightsDeclaration`, `sourceIdentity`, `captureDate`) without altering binary blobs. |
| `GET /datasets/:datasetId/media/:evidenceId/:variant` | `evidence:media:read` | Verifies tenant + assignment scope. Streams binary with `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` (for `original`), `Content-Disposition: attachment` (for `original`), OR returns `302` / JSON short-lived (`<= 60s`) pre-signed object URL (`?mode=signed-url`). |
| `POST /datasets/:datasetId/garments/:garmentId/patterns` | `pattern:e3:write` | Preserves `resolvePatternAuthority` (AI reconstruction coerced to `isE3GroundTruth: false`, `approvalState: 'not-applicable'`); non-raster signature validation (`%PDF-`, `<svg>`, DXF, `%!PS-Adobe`). |
| `GET /datasets/:datasetId/patterns/:patternId/file` | `pattern:e3:read` | Blocked for reviewers with unlocked E2 reviews on that garment. Non-raster files ALWAYS `application/octet-stream` + `Content-Disposition: attachment` + `nosniff`. |

### 3.6 Annotation Submission, Review Isolation & Adjudication Contracts
| Method & Path | Permission | Server-Enforced Isolation & Integrity Rules |
| :--- | :--- | :--- |
| `PUT /datasets/:datasetId/garments/:garmentId/review-assignment` | `review:assign` | Payload changes from free-text names to `{ reviewerAUserId: string | null, reviewerBUserId: string | null }`. Server verifies both users are active org members with matching reviewer roles and `reviewerAUserId !== reviewerBUserId`. |
| `PUT /datasets/:datasetId/garments/:garmentId/annotations/:slot` | `annotation:slot_a:write` / `slot_b:write` | Server verifies `ctx.userId` is assigned to `:slot` on `:garmentId`. Rejects locked revision overwrite (`409 SUBMISSION_LOCKED`) unless `action: 'create-revision'`. Auto-opens adjudication row when both A & B have submitted locked revisions. Response workspace payload is filtered strictly for `ctx.userId`'s blind visibility! |
| `GET /datasets/:datasetId/garments/:garmentId/review-comparison` | `adjudicator` / `dataset_admin` / `auditor` | Returns side-by-side `computeReviewComparison(subA, subB)` ONLY when both Reviewer A and Reviewer B have locked submissions; returns `409 DUAL_REVIEW_INCOMPLETE` otherwise. Never returns drafts. |
| `POST /datasets/:datasetId/garments/:garmentId/adjudication` | `adjudication:resolve` | Enforces SoD (`ctx.userId !== reviewerAUserId && ctx.userId !== reviewerBUserId`), verifies both locked submissions exist, persists `AdjudicationRecord` preserving A & B submissions intact, requires `Idempotency-Key`. |

### 3.7 Audit Events, Dataset Snapshots & Storage Operations Contracts
| Method & Path | Permission | Contract Summary |
| :--- | :--- | :--- |
| `GET /api/v1/orgs/:orgId/audit-events` | `audit:org:read` | Cursor-paginated query (`?datasetId=&eventType=&actorUserId=&entityType=&from=&to=&limit=100`); read-only; exposes `seqId`, `eventHash`, `prevHash`. |
| `POST /api/v1/orgs/:orgId/audit-events/verify-chain` | `audit:org:read` | Recomputes SHA-256 hash chain over specified range and returns `{ ok, checkedCount, intact: boolean, firstBrokenSeqId: number | null }`. |
| `GET /datasets/:datasetId/snapshots` & `POST /datasets/:datasetId/snapshots` | `dataset:read` / `benchmark:snapshots:create` | Creates immutable snapshot record + frozen RFC 8785 manifest object (`manifestSha256`, `qualificationClaimed: false`). |
| `GET /datasets/:datasetId/snapshots/:snapshotId/manifest` | `dataset:export` | Streams frozen manifest JSON directly from immutable snapshot object, verifying `SHA-256` matches DB record before sending. |
| `POST /datasets/:datasetId/integrity/verify` | `integrity:verify` | Verifies every `storage_objects` blob exists in Object Storage and matches recorded `sha256` + verifies org audit chain. |
| `GET /datasets/:datasetId/export` | `dataset:export` (step-up for full archive) | Exports tenant-scoped JSON manifest excluding unsubmitted drafts and withdrawn/restricted records; emits `DATASET_EXPORT_DOWNLOADED`. |
| `GET /api/v1/orgs/:orgId/storage/usage` | `org_admin` / `dataset_admin` / `auditor` | Reports bytes used by bucket (`originals`, `previews`, `patterns`, `snapshots`) vs `storage_quota_bytes`. |

---

## 4. Client Provider & Service Contract Evolution (`src/features/dataset-atelier/` & `src/services/dataset-atelier/client.ts`)

1. **New `AuthSessionContext` (`src/state/AuthSessionContext.tsx`):** Wraps `AdminDashboardShell` (and eventually the whole platform), holding `user`, `activeOrganizationId`, `memberships`, `effectivePermissions`, `csrfToken` (in React memory ONLY — never `localStorage`), and sign-in/switch-org/logout actions.
2. **`DatasetAtelierContext.tsx` Updates:**
   - Removes mutable client `viewerRole` switcher in authenticated mode; derives active UI mode (`reviewer-a`, `reviewer-b`, `adjudicator`, `dataset_admin`, `auditor`) strictly from server-returned `effectiveRoles`.
   - Passes `activeOrganizationId` and `activeDatasetId` (`PGQ-001` default) into `client.ts`.
   - Surfaces clean conflict recovery banners on `409 VERSION_CONFLICT` ("Record updated by another operator — reload latest revision").
3. **`client.ts` Updates:** Automatically attaches `credentials: 'include'`, `X-Patroner-CSRF`, `Idempotency-Key` (via `crypto.randomUUID()` on `POST`), and `If-Match` headers on `PATCH`/`PUT`. Preserves all 9 Dataset Atelier sub-module UI flows without visual regression.
