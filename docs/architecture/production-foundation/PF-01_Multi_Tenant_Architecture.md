# PF-01 — MULTI-TENANT ARCHITECTURE & ISOLATION BASELINE

- **Document ID:** `PF-01`
- **Program:** Patroner — Dataset Atelier Production Foundation (Phase 1)
- **Status:** Phase 1 Architecture & Security Baseline (Design Only — Pending Owner Authorization)
- **Architecture Strategy:** Multi-Tenant by Design · Single Controlled Initial Patroner Deployment
- **Date:** 03 December 2026
- **Implementation Authorization:** **NONE** (Read-Only Inspection & Phase 1 Architecture Design Only)
- **Aligned Authorities:** `Patroner Living Project Monograph R5.17` (`ACCEPTED WITH MINOR OBSERVATIONS`, 49/50), `ADR-001` through `ADR-009` (`Architecture Correction Addendum v4.1` reconciliation), `PATRONER-DA-MASTER-01`, `AD-01`

---

## 1. Purpose & Deployment Philosophy

This document establishes the multi-tenant architectural foundation for transitioning **Dataset Atelier**—an active module within the central **Patroner Administration Dashboard** (`AD-01`)—from its current single-workspace local-file prototype (`.patroner-local-data/dataset-atelier/`) to a secure, persistent, multi-user production architecture.

### 1.1 Multi-Tenant by Design vs. Single Controlled Initial Deployment

A deliberate architectural distinction governs Phase 1 and Phases `PF-01`–`PF-07`:

1. **Multi-Tenant by Design (Structural Invariant):** Every persistent record, authorization check, database table, Row-Level Security (RLS) policy, object-storage key prefix, audit event, export manifest, and API contract carries an explicit, non-nullable `organization_id` (tenant identifier) from Day 1. Retrofitting tenant isolation after data ingestion is a high-risk rewrite; enforcing it structurally now avoids technical debt and data-leakage classes.
2. **Single Controlled Initial Deployment (Operational Posture):** Initial production rollout runs as **one controlled Patroner deployment** (single modular backend application, single PostgreSQL database cluster with RLS enabled, single S3-compatible object-storage bucket with strict tenant key prefixes) hosting one bootstrap organization (`org_patroner_atelier` — Patroner Workshop / PGQ-001) with the structural capacity to onboard independent partner ateliers, brands, or enterprise organizations without schema redesign or service re-architecture.
3. **Explicit Non-Goal:** Phase 1 does **not** authorize distributed microservices, multi-region active-active sharding, automated self-service SaaS billing, or separate standalone Dataset Atelier deployment. All nine Dataset Atelier sub-modules remain hosted inside `AdminDashboardShell` within the unified Patroner platform (`ADR-001` Modular Monolith First).

---

## 2. Verified Current Repository Baseline (As-Is State)

Direct read-only inspection of `/app/applet` on `03 December 2026` confirmed the exact baseline from which this architecture transitions:

| Component | Verified Current State in `/app/applet` | Multi-Tenant / Production Gap |
| :--- | :--- | :--- |
| **Application Shell & Module Registry** | `src/features/admin/AdminDashboardShell.tsx` & `admin-registry.ts`: 6 registered admin modules (`platform-overview`, `dataset-atelier` active; `user-access`, `ai-system-ops`, `governance-audit`, `platform-config` planned). Dataset Atelier hosts 9 active sub-modules defaulting to `graph-workspace`. | `user-access` and `governance-audit` are inactive placeholders (`authenticationImplemented: false`); no org/tenant switcher or authenticated operator session context exists. |
| **Domain Contract (`types.ts`)** | `DatasetRecord.id` is hardcoded as literal `'PGQ-001'`; `DatasetAtelierStoreData` contains 13 record collections with zero `organizationId` / `tenantId` or `userId` foreign keys. | Single implicit dataset; cannot represent multiple organizations, multiple datasets per organization, or user-owned identities. |
| **API Layer (`server/dataset-atelier/router.ts`)** | 23 Express route handlers mounted at `/api/v1/dataset-atelier/*`. Strict Zod validation, magic-byte image verification, EXIF stripping, `nosniff`, and attachment-only non-raster downloads exist. | Zero authentication, zero RBAC, zero tenant scoping; `viewerRole` is read from untrusted `req.query.viewerRole`; `actor`/`reviewerName`/`adjudicatorName` are untrusted client strings. |
| **Persistence (`storage-adapter.ts`)** | Synchronous `DatasetAtelierStorageAdapter` implemented by `LocalFileDatasetStorageAdapter` reading/writing monolithic `store.json` + `graph-layout.json` and global `blobs/{originals,previews,patterns}/{sha256}.{ext}`. | Synchronous whole-file I/O; lost-update race conditions under concurrency; global content-addressed blobs lack tenant namespace isolation; `auditEvents` truncated to last 500 entries in mutable JSON. |
| **Client Provider (`DatasetAtelierContext.tsx`)** | Holds `workspace`, `viewerRole` (mutable client state), `selectedGarmentId`, `selectedNodeId`, and modal flags; fetches `/api/v1/dataset-atelier/state?viewerRole=...`. | No auth session state, no organization context, no optimistic concurrency conflict handling, and client-controlled role switching. |
| **Addendum v4.1 / `ADR-001` Boundary** | Prototype runs on React 19 / Vite 8 / TypeScript / Express 4. Target production computational authority (`M01`–`M08`) belongs to Python (`services/fashion-engine`, FastAPI) + Next.js (`apps/web`). | Dataset Atelier persistence schema and OpenAPI/JSON contracts must remain PostgreSQL-native and language-neutral so both the Express BFF/API today and future Python `services/fashion-engine` consumers share the exact relational schema and contract semantics (`DOS-02-R1`–`R7`). |

---

## 3. Canonical Multi-Tenant Resource Hierarchy

Every entity in Dataset Atelier belongs to a strict, acyclic ownership tree. No tenant-owned resource may exist without a verifiable ancestor chain terminating at a single `Organization`.

```
Platform (Patroner Control Plane — Global Governance & System Operators)
 └── Organization / Tenant (`organizations`: id, slug, status, retention_policy, kms_key_ref)
      ├── Organization Memberships (`organization_memberships`: user_id <-> organization_id, status)
      │    └── Role Assignments (`role_assignments`: membership_id, role_code, scope_type, scope_id)
      ├── Datasets (`datasets`: id, organization_id, code [e.g., PGQ-001], version, status)
      │    ├── Dataset Collections (`collections`: id, organization_id, dataset_id, code, name)
      │    ├── Garments (`garments`: id, organization_id, dataset_id, collection_id, garment_code, record_version)
      │    │    ├── Garment Revision History (`garment_history_entries` — append-only)
      │    │    ├── E1 Visual Evidence (`evidence_images`: id, organization_id, dataset_id, garment_id, original_object_id, preview_object_id)
      │    │    ├── E3 / Derived Technical Patterns (`technical_patterns`: id, organization_id, dataset_id, garment_id, classification, is_e3_ground_truth, object_id)
      │    │    ├── Review Assignments (`review_assignments`: id, organization_id, dataset_id, garment_id, reviewer_a_user_id, reviewer_b_user_id)
      │    │    ├── E2 Human Annotations (`annotations`: id, organization_id, dataset_id, garment_id, author_user_id, reviewer_slot, revision, locked)
      │    │    ├── E2 Adjudications (`adjudications`: id, organization_id, dataset_id, garment_id, adjudicator_user_id, reviewer_a_annotation_id, reviewer_b_annotation_id)
      │    │    └── Non-Authoritative AI Suggestions (`ai_suggestions`: id, organization_id, dataset_id, garment_id)
      │    ├── Semantic Graph Custom Edges (`graph_custom_edges`: id, organization_id, dataset_id)
      │    ├── Graph Layouts (`graph_layouts`: organization_id, dataset_id, user_id [or shared default], layout_version)
      │    ├── Benchmark Partitions (`benchmark_partitions`: organization_id, dataset_id, garment_id, split_name)
      │    ├── Immutable Benchmark Snapshots (`dataset_snapshots`: id, organization_id, dataset_id, manifest_sha256, snapshot_object_id)
      │    └── Benchmark Runs (`benchmark_runs`: id, organization_id, dataset_id, snapshot_id)
      ├── Stored Objects Ledger (`storage_objects`: id, organization_id, bucket_category, object_key, sha256, size_bytes)
      └── Append-Only Audit Events (`audit_events`: id, organization_id [nullable ONLY for platform-level events], actor_user_id, prev_hash, event_hash)
```

### 3.1 Explicit Authorization Context Invariant

Every tenant-owned resource request MUST execute inside a server-constructed, immutable **`AuthorizationContext`** resolved strictly from the verified session and database membership records—never from unverified headers, query strings, or request bodies:

```typescript
export interface AuthorizationContext {
  readonly requestId: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly userEmail: string;
  readonly isPlatformAdmin: boolean;
  readonly organizationId: string | null;       // Resolved from route / org membership; verified in DB
  readonly membershipId: string | null;
  readonly effectiveRoles: readonly RoleCode[]; // Derived strictly from active DB role_assignments
  readonly scopedDatasetRoles: Readonly<Record<string, readonly RoleCode[]>>;
  readonly breakGlassGrantId?: string;          // Required for audited platform-admin tenant access
}
```

**Mandatory Rule:** All repository/storage queries for tenant-owned tables MUST require `ctx.organizationId` as a mandatory parameter AND execute inside a PostgreSQL transaction where `SET LOCAL app.current_org_id = <ctx.organizationId>` and `SET LOCAL app.current_user_id = <ctx.userId>` are set, providing **two independent enforcement layers** (application query predicate + PostgreSQL Row-Level Security).

---

## 4. Ownership, Administration, Membership & Isolation Rules

### 4.1 Tenant Ownership
- Every dataset, collection, garment, evidence image, technical pattern, review assignment, annotation, adjudication, AI suggestion, graph edge, graph layout, partition, snapshot, benchmark run, and binary object is owned by **exactly one `Organization`**.
- `organization_id` is **immutable** once a record is created; moving data between organizations is strictly prohibited by database `BEFORE UPDATE` triggers (cross-tenant migration requires an explicit, owner-approved offline export/re-import procedure with re-cleared legal rights).
- `PGQ-001` (`PATRONER OWNED GARMENT BENCHMARK`) is owned by Patroner's bootstrap organization (`org_patroner_atelier`). Future partner workshops or enterprise customers receive isolated organizations with their own dataset codes (e.g., `ATELIER-X-001`).

### 4.2 Platform-Level Administration vs. Organization-Level Administration
| Dimension | Platform Administration (`platform_admin`) | Organization Administration (`org_admin`) |
| :--- | :--- | :--- |
| **Scope** | Global platform plane: tenant provisioning, tenant suspension/offboarding, global security configuration, system health, platform-wide audit review. | Single organization plane: inviting/removing org members, assigning org/dataset roles (`dataset_admin`, `reviewer_a`, `reviewer_b`, `adjudicator`, `auditor`), managing org datasets and retention settings. |
| **Default Access to Tenant Data** | **DENIED BY DEFAULT** for tenant-private E1/E2/E3 content and blind reviewer drafts. | Full administrative visibility into org metadata; **DENIED** from viewing unsubmitted blind drafts of other reviewers to preserve E2 benchmark integrity. |
| **Break-Glass Support Access** | Permitted **only** via time-bounded (`<= 4 hours`), ticket-referenced, explicitly granted `break_glass_grants` record that emits mandatory high-severity immutable audit events (`PLATFORM_BREAK_GLASS_GRANTED`, `PLATFORM_BREAK_GLASS_ACCESSED`). | Cannot grant themselves `platform_admin` or access any other organization. |
| **Governance Invariant Lock** | Cannot flip `isProductionReady`, `isCertified`, `M00`, or `Gate Auth-2/3/4` flags via UI or API; those flags remain code- and governance-locked. | Same — zero access to platform governance flags. |

### 4.3 User Membership & Role Assignment
- A **User** (`users` table) is a platform-level identity (unique normalized email + Argon2id/scrypt credential hash or federated OIDC subject).
- A user has **zero access** to any organization until an active `organization_memberships` record (`status = 'active'`) exists.
- A user may hold memberships in multiple organizations (e.g., an independent textile adjudicator invited by two ateliers), **but every API request is bound to exactly one active `organization_id` context**; cross-org queries or merged listings across organizations are forbidden.
- **Separation of Duties Constraint (Enforced in DB & Service Layer):**
  - On any given `garment_id`, `reviewer_a_user_id` MUST NOT equal `reviewer_b_user_id` (`CHECK (reviewer_a_user_id IS NULL OR reviewer_b_user_id IS NULL OR reviewer_a_user_id <> reviewer_b_user_id)`).
  - The user acting as `adjudicator` on a garment SHOULD NOT be either `reviewer_a_user_id` or `reviewer_b_user_id` (configurable per org policy; default **enforced strict separation** in `PGQ-001` qualification datasets).

### 4.4 Cross-Tenant Access Restrictions
1. **Opaque Resource Rejection (Anti-Enumeration):** Any request targeting a `datasetId`, `garmentId`, `evidenceId`, `patternId`, `snapshotId`, or `organizationId` outside the caller's authorized `organization_id` returns **`HTTP 404 NOT_FOUND`** (never `403` revealing resource existence) and logs a `CROSS_TENANT_ACCESS_DENIED` security audit event.
2. **Composite Foreign Key Integrity:** All child tables include `organization_id` and enforce composite foreign keys—e.g. `(organization_id, garment_id) REFERENCES garments(organization_id, id)`—making it **physically impossible at the database level** to link an evidence image or annotation from Organization A to a garment in Organization B.
3. **Storage Key & Binary Isolation:** Binary objects are stored under `tenants/{organization_id}/datasets/{dataset_id}/{bucket}/{sha256}.{ext}`. Media streaming endpoints (`/media/:evidenceId/:variant`, `/patterns/:patternId/file`) ALWAYS verify session auth + tenant ownership + dataset permission before streaming or issuing short-lived (`<= 60s`) pre-signed URLs bound to that exact object key.
4. **Graph Layout Isolation:** Graph canvas layouts (`graph_layouts`) are scoped to `(organization_id, dataset_id, user_id)` with an optional org-shared default layout (`user_id IS NULL`) writable only by `dataset_admin` / `org_admin`. Updating layout coordinates NEVER mutates `garments.record_version` or authoritative E1/E2/E3 tables.
5. **AI Gateway Isolation:** When AI suggestions or vision evaluations run on a garment, prompts and reference images are scoped strictly to the owning organization's garment, never cached in shared cross-tenant state, and never fed back into model training without explicit separate legal authorization.

### 4.5 Data Export Boundaries
- **Tenant-Scoped Exports Only:** `GET /api/v1/orgs/:orgId/datasets/:datasetId/export` and snapshot downloads export **only** records belonging to `(organization_id, dataset_id)`.
- **Role Gate:** Export requires `dataset_admin`, `org_admin`, or `auditor` (read-only metadata/manifest export); `reviewer_a` and `reviewer_b` are **denied export** while blind reviews are active so they cannot bypass UI/API blind isolation via bulk export!
- **Pre-Export Scrubbing:** Export manifests strip all internal filesystem paths, internal storage bucket names, session IDs, IP addresses, and unsubmitted blind drafts (`status = 'draft'` excluded from canonical benchmark exports).
- **Mandatory Audit Record:** Every export generates a synchronous `DATASET_EXPORT_DOWNLOADED` audit event capturing `actor_user_id`, `organization_id`, `dataset_id`, `manifest_sha256`, and `request_id`.

### 4.6 Tenant Lifecycle & Deletion Policies
| State | Description | API & Access Behavior | Data & Binary Retention |
| :--- | :--- | :--- | :--- |
| **`provisioning`** | Org record created; default roles & storage prefix initialized. | Only `platform_admin` can inspect. | Empty. |
| **`active`** | Normal operational state. | Full role-authorized access. | Standard retention + automated encrypted backups. |
| **`suspended`** | Administrative hold (security incident, billing/contract dispute). | All org member sessions immediately revoked; API returns `403 TENANT_SUSPENDED`. | Data frozen and preserved intact; no writes or exports permitted. |
| **`offboarding`** | Scheduled termination requested by `org_admin` + confirmed by `platform_admin`. | Read-only export window (default 30 days) for `org_admin` & `auditor`; all mutations blocked. | Final signed archive manifest generated; immutable snapshot hashes preserved in platform compliance ledger. |
| **`pending_purge`** | Legal hold check passed; offboarding window closed. | All access denied (`404`). | Cryptographic erasure of org-specific data encryption key (if per-tenant KMS/DEK enabled) + scheduled purge job deleting object-storage prefix `tenants/{org_id}/` and cascading DB rows (except anonymized legal-compliance tombstones in platform audit log). |
| **`purged`** | Deletion completed and verified. | Tombstone record only (`organizations.status = 'purged'`, slug reserved to prevent re-registration spoofing). | Zero tenant PII, E1 media, E2 annotations, or E3 patterns remain in live storage; backup retention expires automatically per RPO/retention window (max 30–90 days). |

---

## 5. Preservation of Existing Patroner Architecture & Nine Dataset Atelier Modules

This multi-tenant design introduces **zero structural fragmentation**:
- All 9 Dataset Atelier views (`Graph Workspace`, `Dataset Gallery`, `Garment Registry`, `Visual Capture & Evidence`, `Technical Pattern Vault`, `Annotation Workspace`, `Review & Adjudication`, `Overview & Integrity`, `Benchmark Laboratory`) remain inside `AdminDashboardShell` (`src/features/admin/AdminDashboardShell.tsx`).
- The planned `User & Access Management` (`/admin/user-access`) and `Governance & Audit` (`/admin/governance-audit`) modules already registered in `ADMIN_MODULE_REGISTRY` become the natural administrative UI homes for organization membership management, role assignment, session revocation, and append-only audit inspection in `PF-01`/`PF-02`/`PF-06`.
- Local development and automated unit/integration tests continue using `LocalFileDatasetStorageAdapter` (upgraded to async interface + tenant-keyed subdirectories in `PF-03`/`PF-04`) with zero external database requirement during local offline unit testing.
- All 15 immutable governance invariants (`M00: NOT ACCEPTED`, `Gate Auth-2/3/4: CLOSED`, `isProductionReady: false`, `isCertified: false`, `externalCadInteroperabilityVerified: false`, `Payload v2/v3: FROZEN`, three independent authoring history stacks, `OPP-2A: UNTOUCHED`, etc.) remain strictly untouched.
