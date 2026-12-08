# GE-02 — FIREBASE-ONLY ARCHITECTURE FEASIBILITY ASSESSMENT

- **Document ID:** `GE-02`
- **Program:** Patroner — Google Ecosystem Infrastructure Strategy
- **Alternative Evaluated:** Alternative A — Firebase-Only (Cloud Firestore, Firebase Authentication, Firebase Storage, Cloud Functions, App Check, Firebase Hosting, Emulator Suite, Firebase AI Logic)
- **Date (UTC):** `2026-12-06`
- **Authorization Status:** Read-Only Research & Architecture Assessment — **NO IMPLEMENTATION / NO PROVISIONING**

---

## 1. Feasibility Verdict

> **VERDICT: NOT RECOMMENDED (`42.5 / 100`) — Architecturally Unsuitable as Patroner's Primary Persistence & Identity Authority.**

Migrating Patroner to a Firebase-only architecture does **not** simplify Patroner; instead, it dismantles Patroner's verified database-kernel security guarantees (`FORCE ROW LEVEL SECURITY`, composite foreign keys, database triggers for append-only audit and 3-person SoD), forces a high-risk redesign of PF-01 and PF-02, introduces severe relational-to-NoSQL friction across Fashion Projects and Python computational workflows, and creates deep proprietary vendor lock-in.

---

## 2. Official Firebase Capabilities & Hard Limits (Verified `2026-12-06`)

| Firebase Service | Verified Capabilities | Verified Hard Limits & Operational Constraints | Relevance to Patroner |
| :--- | :--- | :--- | :--- |
| **Cloud Firestore** | Document/subcollection NoSQL store, real-time listeners, offline client sync, ACID transactions | **1 MiB max document size**; **500 operations max** per transaction/batch; **1,500-byte indexed field** truncation; **~500 writes/s soft limit** on monotonic/sequential indexed fields; **no foreign keys**, **no `CHECK` constraints**, **no DB triggers**, **no SQL joins**, **no PostgreSQL RLS**. Free tier: 1 GiB storage, 50k reads/day, 20k writes/day, 20k deletes/day, 10 GiB egress/mo. | **Incompatible** with Patroner's 26-table relational model, 58 FKs, `FORCE RLS`, append-only triggers, and deterministic revision graphs. |
| **Firebase Security Rules** | Declarative path-based authorization evaluated on **client SDK** requests | Max **10 `get()`/`exists()` calls** per single-doc request, **20** per multi-doc/transaction; max **10 nested `match`** blocks; max **256 KiB source / 250 KiB compiled** ruleset; **COMPLETELY BYPASSED by Firebase Admin SDK** (used by Express and Python backends). | **Does NOT replicate PostgreSQL `FORCE RLS`** for backend/Python workloads; cannot enforce cross-collection SoD or append-only hash chains against server code. |
| **Firebase Authentication** | Managed Email/Password, Google/OIDC/SAML, Anonymous, Phone SMS, custom claims (1,000-byte JWT limit) | Free up to 50k MAUs for standard providers; **TOTP MFA and multi-tenancy require Identity Platform (Blaze billing)**; ID tokens are stateless 1-hour JWTs (instant revocation requires `checkRevoked=true` Admin API calls or Firebase Session Cookies); no native 27-permission org-scoped RBAC matrix or time-bounded ticketed `break_glass_grants`. | Replacing PF-01 custom auth loses Argon2id portability (`argon2-cffi`), custom AES-256-GCM TOTP step anti-replay, and instant DB-backed session revocation without Identity Platform coupling. |
| **Cloud Storage for Firebase** | Managed GCS buckets with Firebase Storage Security Rules & client SDK uploads | Free tier (5 GB storage) applies **only to select US regions** (`us-central1`, `us-east1`, `us-west1`); other regions bill standard GCS rates immediately; egress billed after quota (`~$0.12/GB`). | Underlying GCS buckets are useful (matching `OD-03`), but direct client-to-bucket access conflicts with Patroner's authenticated media proxy (`OD-05`), EXIF stripping, SHA-256 verification, and upload quarantine (`OD-06`). |
| **Cloud Functions (v1 / v2)** | Event-driven & HTTPS serverless functions (Node.js / Python) built on Cloud Run (v2) | **Unavailable on Spark plan** (requires Blaze billing); 2M invocations/mo free on Blaze then `~$0.40/M` + compute; cold starts and heavy native binary packaging (`python-flint`, `scipy`, `numpy`) are cleaner on dedicated Cloud Run containers than fragmented per-route functions. | Fragmenting Express `/api/v1` and Python `services/geometry-engine` into Cloud Functions increases cold-start latency and operational sprawl. |
| **Firebase App Check** | Client attestation via reCAPTCHA Enterprise (Web), Play Integrity, App Attest | Protects Firebase/custom endpoints from automated abuse/scraping; does not replace user authentication or CSRF. | **Potentially useful optional add-on** for public auth endpoints, independent of Firestore. |
| **Firebase Hosting / App Hosting** | Global CDN static hosting (Hosting) or managed SSR container hosting (App Hosting) | Hosting has a free tier (10 GB storage / 360 MB/day transfer); App Hosting requires Blaze (5 GB storage, 10 GiB/mo free egress, overage `$0.15–$0.20/GiB` + underlying Cloud Run/Build). | Static Hosting is optional for SPA assets, though Cloud Run already serves `dist/` cleanly. |
| **Firebase Local Emulator Suite** | Local offline emulators for Firestore, Auth, Functions, Storage, Hosting | Emulates Firestore Rules and Auth locally, but **cannot test PostgreSQL 16.16 `FORCE RLS`, composite FKs, SQL triggers, or `pg_advisory_xact_lock`**. | Does not provide relational integrity parity; requires complete rewrite of `server/__tests__`. |
| **Firebase AI Logic** | Client/server SDK wrappers for Gemini & Vertex AI with App Check integration | Useful only for non-authoritative AI UX helpers; **must NEVER** become authoritative for geometry, measurements, validation, or production approval. | Patroner already has a clean server-side `/api` AI Gateway (`server/ai-gateway.ts`) keeping API keys off clients. |

---

## 3. Domain-by-Domain Patroner Representation in Firestore & Failure Modes

Mapping all 11 Patroner domains to Firestore exposes structural mismatches that grow worse as Patroner advances from Dataset Atelier (`PGQ-001`) into Fashion Projects, Manufacturing, and Commerce:

| Patroner Domain | Hypothetical Firestore Structure | Concrete Technical Limitations & Failure Modes |
| :--- | :--- | :--- |
| **1. Organizations** | `/organizations/{orgId}` | No DB-enforced unique slug constraint (`organizations.slug UNIQUE`) without an auxiliary `/org_slugs/{slug}` lock document updated inside a transaction. Status transitions (`suspended`, `purged`) cannot atomically invalidate subcollection queries without extra `get()` calls in Security Rules (eating into the 10-`get()` cap). |
| **2. Users & Memberships** | `/users/{userId}` + `/organizations/{orgId}/memberships/{userId}` | Cross-org user lookups (`listMembershipsForUser`) require a Collection Group query (indexing cost + no composite FK guaranteeing membership matches active org). Multi-role assignment history (`membership_role_assignments` with `revoked_at` audit trail and partial unique index) must be emulated manually. |
| **3. Garment Records & Revisions** | `/organizations/{orgId}/datasets/{dsId}/garments/{garmentId}` + `/history/{revId}` | No atomic `SELECT ... FOR UPDATE` category counter (`dataset_category_counters`) without contended single-document transactions (`PGQ-001-DR-001`). Optimistic locking (`record_version`) and append-only `garment_history_entries` cannot be guaranteed against Admin SDK bugs (no `BEFORE UPDATE OR DELETE` trigger). |
| **4. Evidence & Provenance** | `/.../garments/{garmentId}/evidence/{evidenceId}` | Cannot enforce composite FK `(organization_id, garment_id)` or prevent orphan metadata when a garment or dataset changes. Integrity verification (`verifyBlobsOnDisk`) across 1,000 garments × 8 views triggers thousands of billed document reads per scan. |
| **5. Reviewer Assignments** | `/.../garments/{garmentId}/review_assignment` | Cannot enforce DB `CHECK (reviewer_a_user_id <> reviewer_b_user_id)` or guarantee strict blind-review isolation at the storage engine layer. Server bugs using Admin SDK bypass Security Rules entirely. |
| **6. Adjudication** | `/.../garments/{garmentId}/adjudication` | **Critical Regression:** Cannot enforce `OD-04` 3-person Separation of Duties (`enforce_adjudicator_three_person_sod()`) or composite FKs to `reviewer_a_submission_id` and `reviewer_b_submission_id` at the database layer. Locked E2 annotation immutability (`prevent_locked_annotation_update()`) has no DB trigger enforcement. |
| **7. Audit Records** | `/organizations/{orgId}/audit_events/{eventId}` + `/platform_audit/{eventId}` | **Critical Contention & Integrity Bottleneck:** Patroner's hash-chained audit ledger (`prev_hash` → `event_hash`, `seq_id BIGSERIAL`) requires serializing writes against the chain head. In Firestore, a single chain-head document hits the **1 write/sec sustained hot-document limit** under concurrent tenant activity, and Firestore has **no `REVOKE UPDATE, DELETE`** or append-only trigger against Admin SDK writes. |
| **8. Fashion Projects** | `/organizations/{orgId}/projects/{projectId}` + subcollections | Traceable revisions, guarded baseline commits (`executeGuardedBaselineCommit`), cross-entity dependency DAGs, measurement provenance (`MeasurementProvenanceEvidence`), and BOMs require multi-entity atomic transactions and arbitrary joins. Large revision bundles risk breaching the **1 MiB document size limit** or **500-write transaction limit** during revision branching/snapshots. |
| **9. Technical Patterns** | `/.../patterns/{patternId}` + GCS blob | Cannot enforce DB `CHECK (NOT (classification = 'ai-generated-reconstruction' AND is_e3_ground_truth = TRUE))` at storage layer. Python geometry oracle outputs (`c1_cert_oracle.py`, deterministic provenance manifests) require rigid relational schemas and versioned artifact foreign keys. |
| **10. Production Records** | `/.../production_packages/{pkgId}` + `/bom_items/{id}` | Manufacturing tech packs, size-grade runs, factory revisions, sample sign-offs, and QC evidence require complex multi-table queries (e.g., "all garments in Season X with approved E3 patterns and unresolved factory sample defects") that Firestore cannot express without heavy denormalization and index explosion. |
| **11. Commerce & Marketplace** | `/catalog/{id}`, `/orders/{id}`, `/ledger/{id}` | Financial ledgers, inventory reservations, multi-tenant payouts, and tax/invoice integrity strongly require ACID relational constraints, unique constraints, and analytical SQL reporting—areas where Firestore is structurally weak. |

---

## 4. Deep Assessment of Critical Risks

1. **Transaction & Concurrency Limits:** Firestore's 500-operation transaction ceiling breaks bulk operations (e.g., dataset snapshot creation, tenant offboarding/purge, multi-garment batch updates, or Fashion Project revision cloning). Optimistic transaction retries under contention on `dataset_category_counters` and `audit_events` hash-chain heads degrade throughput and latency.
2. **Referential Integrity & Data Consistency:** Firestore provides **zero** referential integrity. Every composite foreign key Patroner relies on to make cross-tenant object linking mathematically impossible (`58` FKs across `26` tables) vanishes, shifting 100% of relational correctness onto fallible application code.
3. **Multi-Tenant Security Regression (Admin SDK Bypass):** Because Patroner's Express API and Python `services/geometry-engine` must run server-side (for Argon2id, EXIF stripping, SHA-256 verification, media proxying, and deterministic CAD math), they would connect to Firestore using the **Firebase Admin SDK**—which **completely bypasses Firestore Security Rules**. Thus, a single missing `where('organizationId', '==', orgId)` filter in TypeScript or Python causes immediate cross-tenant data leakage, destroying the defense-in-depth `FORCE RLS` guarantee audited in PF-02.
4. **Query Complexity & Cost Unpredictability:** Dataset Atelier's `readStore()` + Graph View + integrity reports + exports scan multiple collections. In Firestore, every document read is billed (`$0.06 / 100k` reads beyond 50k/day free tier), and composite indexes multiply storage and write amplification. An accidental unbounded query or large graph/audit dashboard can trigger runaway billing on Blaze.
5. **Test Reproducibility:** Replacing `startEphemeralPg16Cluster()` with Firebase Emulator Suite discards real SQL/RLS/FK/trigger testing and forces maintaining a separate Java-based emulator runtime for a weaker persistence model.
6. **Vendor Lock-In & Migration Cost:** Moving out of Firestore later requires rewriting every repository, query, transaction, and security rule back to SQL—whereas staying on PostgreSQL 16+ allows running on Cloud SQL, local Docker, AWS RDS, or on-premise enterprise deployments with zero application rewrite.

---

## 5. Existing PF-01 / PF-02 Controls Requiring Full Redesign Under Firebase-Only

Every item below is **already implemented and verified** in Patroner and would require breaking redesign under Alternative A:

| Existing Verified Control | Source Reference | Impact Under Firebase-Only |
| :--- | :--- | :--- |
| **`FORCE ROW LEVEL SECURITY` on 19 tables + 22 policies** | `server/db/migrations/0003_pf02_rls_policies_and_triggers.up.sql` | **LOST** — Cannot be replicated for Admin SDK server traffic in Firestore. |
| **Least-privilege DB role verification (`assertAppRoleLeastPrivilege`)** | `server/db/pool.ts:49–103` | **LOST** — Firestore uses project-wide IAM service accounts, not per-table SQL DML role grants (`SELECT, INSERT` only). |
| **Transaction-local tenant context (`withTenantTransaction`)** | `server/db/tenant-context.ts:40–88` | **REDESIGN REQUIRED** — Replaced by application-level path prefixing without DB-kernel enforcement. |
| **Append-only DB triggers & grants (`audit_events`, `garment_history_entries`, `dataset_snapshots`)** | `0003_pf02_rls_policies_and_triggers.up.sql:50–125`, `pool.ts:152–157` | **LOST** — Admin SDK can overwrite/delete any Firestore document; no DB trigger protection. |
| **OD-04 3-person Adjudicator SoD DB trigger + locked E2 annotation trigger** | `0003_pf02_rls_policies_and_triggers.up.sql:59–135` | **DOWNGRADED** — Application code only; zero DB-layer enforcement. |
| **Argon2id + AES-256-GCM TOTP + step anti-replay + opaque `auth_sessions`** | `server/auth/{crypto,middleware,postgres-repository}.ts` | **FULL REDESIGN** if adopting Firebase Auth (requires Identity Platform for TOTP, loses `argon2-cffi` Python parity, changes session revocation & embedded preview cookie architecture). |
| **Deterministic SHA-256 SQL migrations (`0001`–`0004`) + 16 PG 16.16 tests** | `server/db/migrator.ts`, `server/__tests__/{postgres-rls-isolation,multi-tenant-api}.test.ts` | **DISCARDED** — Entire schema/migration/test harness invalidated. |

---

## 6. Official Documentation References (Accessed `2026-12-06`)

1. Cloud Firestore Quotas & Limits: `https://firebase.google.com/docs/firestore/quotas` (Accessed `2026-12-06`)
2. Cloud Firestore Security Rules Limits & Admin SDK Bypass: `https://firebase.google.com/docs/firestore/security/get-started` & `https://firebase.google.com/docs/rules/rules-and-auth` (Accessed `2026-12-06`)
3. Firebase Authentication Pricing & Identity Platform MFA: `https://firebase.google.com/pricing` & `https://cloud.google.com/identity-platform/docs/web/mfa` (Accessed `2026-12-06`)
4. Cloud Storage for Firebase Pricing & Regional Free Tier: `https://firebase.google.com/docs/storage/pricing` (Accessed `2026-12-06`)
5. Cloud Functions for Firebase Pricing (Blaze Requirement): `https://firebase.google.com/docs/functions/pricing` (Accessed `2026-12-06`)
6. Firebase Local Emulator Suite: `https://firebase.google.com/docs/emulator-suite` (Accessed `2026-12-06`)
7. Firebase App Check: `https://firebase.google.com/docs/app-check` (Accessed `2026-12-06`)
