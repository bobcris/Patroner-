# PF-02 — IDENTITY, SESSION & SERVER-ENFORCED AUTHORIZATION MODEL

- **Document ID:** `PF-02`
- **Program:** Patroner — Dataset Atelier Production Foundation (Phase 1)
- **Status:** Phase 1 Architecture & Security Baseline (Design Only — Pending Owner Authorization)
- **Date:** 03 December 2026
- **Implementation Authorization:** **NONE** (Phase 1 Design Only)

---

## 1. Core Security Mandate

Inspection of the current repository (`server/dataset-atelier/router.ts`, `src/features/dataset-atelier/DatasetAtelierContext.tsx`, `src/features/dataset-atelier/review/ReviewPipelineView.tsx`) confirms that:
1. All 23 Dataset Atelier endpoints execute **without authentication**.
2. Blind dual-review isolation (`applyViewerRoleIsolation`) currently reads `?viewerRole=` from an untrusted query string (defaulting to `'operator'`, which reveals all unsubmitted drafts).
3. Actor attribution (`actor`, `reviewerName`, `adjudicatorName`, `uploadedBy`) is accepted verbatim from client JSON/multipart payloads.

**Non-Negotiable Production Rule:** In production mode, the server MUST NEVER trust client-supplied roles, reviewer slots, reviewer names, tenant IDs, actor identifiers, or permission claims. Every identity attribute, tenant membership, role grant, and blind-review visibility filter MUST be derived strictly from a server-verified authenticated session and authoritative database records.

---

## 2. Canonical Role Taxonomy (7 Required Initial Roles)

| Role Code | Display Name | Scope Level | Core Purpose | Blind-Review Isolation Rule |
| :--- | :--- | :--- | :--- | :--- |
| `platform_admin` | **Platform Administrator** | Platform (Global) | Provision/suspend organizations, manage platform configuration, review global security telemetry, authorize break-glass support. | **No default access** to tenant E1/E2/E3 data or reviewer drafts without an explicit audited break-glass grant. |
| `org_admin` | **Organization Administrator** | Organization | Manage organization settings, invite/deactivate members, assign org & dataset roles, revoke member sessions, authorize org exports. | May view review completion status (`assigned`/`in-progress`/`submitted`), **NEVER** raw unsubmitted drafts of another user. |
| `dataset_admin` | **Dataset Administrator** | Organization or Dataset | Manage collections, garment registry, E1 evidence uploads, E3 pattern vault, reviewer assignments, benchmark partitions, snapshots, and manifests. | May assign Reviewer A/B and track status, **NEVER** inspect unsubmitted blind drafts; cannot overwrite locked submissions. |
| `reviewer_a` | **Reviewer A** | Dataset / Assigned Garments | Author independent E2 structured garment annotations and region pins strictly in slot `reviewer-a` for assigned garments. | **Server-enforced blind filter:** Sees ONLY own `reviewer-a` drafts/submissions. Cannot see `reviewer-b` drafts ever; cannot see `reviewer-b` submissions for a garment until own `reviewer-a` submission is locked (`status = 'submitted'`). Denied bulk export and adjudication endpoints. |
| `reviewer_b` | **Reviewer B** | Dataset / Assigned Garments | Author independent E2 structured garment annotations and region pins strictly in slot `reviewer-b` for assigned garments. | **Symmetric server-enforced blind filter:** Sees ONLY own `reviewer-b` drafts/submissions. Cannot see `reviewer-a` drafts ever; cannot see `reviewer-a` submissions for a garment until own `reviewer-b` submission is locked. Denied bulk export and adjudication endpoints. |
| `adjudicator` | **Adjudicator** | Dataset / Assigned Garments | Compare locked Reviewer A and Reviewer B submissions side-by-side and record consensus E2 ground-truth adjudication decisions with justification. | Sees locked submitted A & B records ONLY once **both** are submitted; NEVER sees unsubmitted drafts. Cannot be the same `user_id` as `reviewer_a` or `reviewer_b` on the same garment (strict separation of duties). |
| `auditor` | **Read-only Auditor** | Organization or Dataset | Inspect garment catalog, evidence integrity, locked E2 ground truth, adjudications, snapshots, export manifests, and immutable audit logs. | Strictly read-only (`GET`/`HEAD` only); zero write/mutation endpoints permitted; unsubmitted drafts masked by default. |

### 2.1 Reviewer A & Reviewer B Independence Guarantee
- Reviewer A and Reviewer B are **separate user accounts** (`users.id`) with separate credentials, separate sessions, and separate `role_assignments`.
- Slot assignment is bound to **`user_id`** (`review_assignments.reviewer_a_user_id`, `review_assignments.reviewer_b_user_id`), NOT free-text display names.
- A database constraint enforces `reviewer_a_user_id IS DISTINCT FROM reviewer_b_user_id` on every garment.
- When `PUT /api/v1/orgs/:orgId/datasets/:datasetId/garments/:garmentId/annotations/:slot` is called:
  1. Server verifies the authenticated `ctx.userId` is actively assigned to `:slot` on `:garmentId` (and holds the matching `reviewer_a` or `reviewer_b` role).
  2. Server derives `author_user_id = ctx.userId` and `author_display_name` from `users` table — ignoring any client-supplied `reviewerName`.
  3. If a user assigned to `reviewer-a` attempts to write to `reviewer-b` (or read `reviewer-b`'s unsubmitted draft), the server returns `403 FORBIDDEN` and emits a `REVIEW_ISOLATION_VIOLATION_ATTEMPT` audit event.
- The existing client-side `setViewerRole(...)` switcher in `ReviewPipelineView.tsx` and `DatasetAtelierContext.tsx` MUST be **removed/disabled in authenticated production mode** (retained solely behind an explicit `AUTH_MODE=dev-local-bypass` guard that refuses to start when `NODE_ENV=production`).

---

## 3. Authentication Mechanism

### 3.1 Primary Recommendation: Server-Managed Opaque Session + Password/MFA Core (OIDC-Ready)
Designed to work cleanly in **both** standalone controlled deployment and the AI Studio iframe/Cloud Run preview environment without requiring external paid SaaS accounts in Phase 1:

1. **Identity Store (`users` + `user_credentials` + `user_identities`):**
   - Local email + password authentication using **Argon2id** (preferred, `m=65536 KiB, t=3, p=1`, or Node built-in `crypto.scrypt` `N=32768, r=8, p=1` with 16-byte random salt if native Argon2 binary is avoided) verified with `crypto.timingSafeEqual`.
   - Pluggable **OIDC / SSO Federation table** (`user_identities`: `provider`, `subject`, `email_verified`) so Google Workspace / Okta / Azure AD / Firebase Auth can be attached without altering downstream RBAC or domain tables.
   - **MFA (TOTP RFC 6238 + hashed recovery codes):** Mandatory for `platform_admin` and `org_admin`; strongly recommended (org-policy enforceable) for `dataset_admin` and `adjudicator`.
2. **First-Run Bootstrap Control (Zero Hardcoded Credentials):**
   - No hardcoded default passwords, no seed credentials in source code, and no unreachable random boot passwords written to disk.
   - Initial `platform_admin` provisioning occurs via either (a) a one-time CLI bootstrap command (`npm run bootstrap:admin`) reading an ephemeral environment secret or interactive prompt, OR (b) an atomic one-time first-run claim endpoint that locks permanently (`system_bootstrap.claimed_at IS NOT NULL`) the instant the first admin account is created.
3. **Brute-Force & Credential-Stuffing Controls:**
   - Per-IP and per-account sliding-window rate limits on `/api/v1/auth/login` (e.g., 5 failures / 15 min per account + exponential backoff delay + temporary lockout after 10 failures with audit event `AUTH_LOCKOUT_TRIGGERED`).
   - Constant-time response shaping (`401 INVALID_CREDENTIALS`) regardless of whether email exists or password failed (zero account enumeration).

---

## 4. Session Lifecycle & Transport Architecture

### 4.1 Server-Side Opaque Sessions (Not Stateless Long-Lived JWTs)
Long-lived stateless JWTs cannot be revoked immediately upon user offboarding, role downgrade, or device compromise. Therefore, Patroner adopts **server-side opaque session records** stored in PostgreSQL (`auth_sessions`) with optional short-TTL in-memory/Redis read caching:

- **Token Generation:** 32 bytes (`256 bits`) from `crypto.randomBytes(32)`, base64url-encoded.
- **Storage Rule:** The database stores ONLY `token_hash = SHA-256(raw_token)` — NEVER the raw session token. A database read compromise cannot hijack live sessions.
- **Transport Binding:**
  - **Standard Deployment (Primary):** `HttpOnly; Secure; SameSite=Lax; Path=/` cookie (`__Host-patroner_sid`), paired with strict CSRF protection (`Origin`/`Host` verification + `X-Patroner-CSRF` synchronizer token or double-submit header on all state-mutating requests).
  - **Embedded Preview / Cross-Site Iframe Compatibility (Controlled Config):** When explicitly running inside an embedded cross-origin iframe preview (such as AI Studio preview), either:
    1. Cookie configured with `HttpOnly; Secure; SameSite=None; Partitioned` + mandatory `Origin` allowlist + `X-Requested-With` / CSRF header verification (with `app.set('trust proxy', 1)`, already present in `server.ts` line 76), OR
    2. Short-lived (`15 min`) server-verified opaque `Authorization: Bearer <token>` held strictly in React/JS memory (NEVER in `localStorage` or `sessionStorage`), paired with `HttpOnly` refresh/session cookie.
- **Session Expiration & Rotation:**
  - Idle timeout: **30 minutes** (configurable per org, max 60 min for privileged roles).
  - Absolute lifetime: **12 hours** (4 hours for `platform_admin` sessions).
  - **Mandatory Session ID Rotation** on login, MFA elevation, password reset, and privilege escalation (prevents session fixation).
  - **Step-Up Re-Authentication:** Required within last 10 minutes before destructive/high-privilege operations (role grant to `org_admin`/`platform_admin`, tenant suspension, export of full dataset, MFA disablement, API token creation).

### 4.2 Session Revocation
- Single-session logout (`POST /api/v1/auth/logout`) sets `auth_sessions.revoked_at = NOW()`.
- Global user revocation (`POST /api/v1/auth/logout-all` or admin `POST /api/v1/orgs/:orgId/members/:userId/revoke-sessions`) immediately invalidates all active sessions for that user.
- **Automatic Mandatory Revocation Triggers:**
  1. Password change or recovery reset.
  2. Role downgrade or membership suspension/removal.
  3. Organization status transition to `suspended` or `offboarding`.
  4. Suspicious anomaly detection (e.g., repeated cross-tenant probing).

---

## 5. Authorization Middleware Pipeline & Permission Matrix

### 5.1 Deterministic Express Middleware Chain
Every protected route under `/api/v1/*` executes a fail-closed middleware pipeline in strict order:

```
Request
  1. requestIdMiddleware        -> Assigns opaque X-Request-Id + structured request start
  2. securityHeadersMiddleware  -> nosniff, Referrer-Policy, Permissions-Policy, Cache-Control: no-store
  3. rateLimitMiddleware        -> IP + authenticated userId/orgId aware throttling
  4. csrfOriginMiddleware       -> Enforces Origin/Referer allowlist + custom header on POST/PUT/PATCH/DELETE
  5. authenticateSession        -> Validates opaque token hash in DB, checks expiry/revocation/user active -> populates req.auth
  6. resolveTenantContext       -> Extracts :orgId, verifies active membership (or audited break-glass), binds DB RLS context -> populates req.ctx
  7. requirePermission(perm)    -> Checks fine-grained permission matrix against ctx.effectiveRoles + resource ownership
  8. validateRequestSchema      -> Strict Zod validation (rejects unknown fields where appropriate, sanitizes strings)
  9. routeHandler (Tx + RLS)    -> Executes within PostgreSQL transaction (`SET LOCAL app.current_org_id`, `app.current_user_id`)
 10. auditMiddleware            -> Persists immutable audit event inside the same transaction (or on denied security events)
```

**Fail-Closed Default:** Any route registered without an explicit `@public` allowlist declaration (restricted solely to `GET /api/v1/health`, `POST /api/v1/auth/login`, `POST /api/v1/auth/recovery/request`, `POST /api/v1/auth/recovery/confirm`) is automatically rejected with `401 UNAUTHORIZED` if `req.auth` is absent, and `403 FORBIDDEN` if `requirePermission` has not executed.

### 5.2 Fine-Grained Permission Matrix

| Permission Code | `platform_admin` | `org_admin` | `dataset_admin` | `reviewer_a` | `reviewer_b` | `adjudicator` | `auditor` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `platform:orgs:manage` | ALLOW | DENY | DENY | DENY | DENY | DENY | DENY |
| `platform:break_glass:request` | ALLOW* | DENY | DENY | DENY | DENY | DENY | DENY |
| `org:members:manage` | BG-ONLY | ALLOW | DENY | DENY | DENY | DENY | DENY |
| `org:roles:assign` | BG-ONLY | ALLOW† | DENY | DENY | DENY | DENY | DENY |
| `org:sessions:revoke` | ALLOW | ALLOW (org) | DENY | SELF | SELF | SELF | SELF |
| `dataset:read` | BG-ONLY | ALLOW | ALLOW | ALLOW (blind) | ALLOW (blind) | ALLOW (no drafts) | ALLOW (no drafts) |
| `dataset:collections:write` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `garment:write` / `lifecycle` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `garment:delete_empty` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `evidence:e1:upload` / `update` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `evidence:media:read` | BG-ONLY | ALLOW | ALLOW | ALLOW (assigned) | ALLOW (assigned) | ALLOW (assigned) | ALLOW |
| `pattern:e3:write` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `pattern:e3:read` | BG-ONLY | ALLOW | ALLOW | DENY‡ | DENY‡ | ALLOW | ALLOW |
| `review:assign` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `annotation:slot_a:write` | DENY | DENY | DENY | ALLOW (assigned) | DENY | DENY | DENY |
| `annotation:slot_b:write` | DENY | DENY | DENY | DENY | ALLOW (assigned) | DENY | DENY |
| `adjudication:resolve` | DENY | DENY | DENY | DENY | DENY | ALLOW (SoD) | DENY |
| `graph:layout:write_own` | BG-ONLY | ALLOW | ALLOW | ALLOW | ALLOW | ALLOW | DENY |
| `graph:layout:write_shared` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `graph:edges:write` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `benchmark:partitions:write` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `benchmark:snapshots:create` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | DENY |
| `integrity:verify` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | ALLOW |
| `dataset:export` | BG-ONLY | ALLOW | ALLOW | DENY | DENY | DENY | ALLOW |
| `ai_suggestion:generate` | BG-ONLY | ALLOW | ALLOW | DENY§ | DENY§ | DENY§ | DENY |
| `audit:org:read` | ALLOW | ALLOW | READ-DATASET | DENY | DENY | DENY | ALLOW |
| `audit:platform:read` | ALLOW | DENY | DENY | DENY | DENY | DENY | DENY |

*Notes:*
- `BG-ONLY`: Denied by default; accessible only with an active, ticketed, time-bounded `break_glass_grants` record.
- `ALLOW†`: `org_admin` may assign `org_admin`, `dataset_admin`, `reviewer_a`, `reviewer_b`, `adjudicator`, `auditor` ONLY within their own organization, NEVER `platform_admin`. Cannot demote the last active `org_admin` of an organization.
- `DENY‡`: Reviewers evaluating E1 photographs are **by default denied E3 pattern downloads** for garments where their E2 review is not yet locked, preventing pattern-to-visual label contamination!
- `DENY§`: Non-authoritative AI suggestions are blocked for Reviewers A/B and Adjudicators during active review to uphold the `Human Annotations vs. Model Output` isolation invariant (`admin-registry.ts`).
- `ALLOW (SoD)`: Server verifies `ctx.userId !== assignment.reviewerAUserId && ctx.userId !== assignment.reviewerBUserId`.

---

## 6. Role Assignment Authority, Privileged Controls & Account Recovery

### 6.1 Role Assignment Authority Matrix
- Only `platform_admin` (with step-up MFA) may grant/revoke `platform_admin` or appoint the initial `org_admin` of a newly provisioned organization.
- Only `org_admin` (or `platform_admin` via break-glass) may invite users into an organization or assign/revoke roles within that organization.
- `dataset_admin` may assign existing org members holding `reviewer_a` / `reviewer_b` roles to specific garments (`review_assignments`), but cannot mint new roles or elevate privileges.
- **Anti-Self-Escalation:** No user can expand their own role scope; every role mutation writes an immutable `ROLE_ASSIGNED` / `ROLE_REVOKED` audit event containing `actor_user_id`, `target_user_id`, `role_code`, `scope`, and `reason`.

### 6.2 Mandatory Security & Domain Audit Events
Every event below MUST be recorded synchronously to the append-only `audit_events` table with `event_hash = SHA-256(prev_hash || canonical_event_json)`:
- **Authentication:** `AUTH_LOGIN_SUCCEEDED`, `AUTH_LOGIN_FAILED`, `AUTH_LOCKOUT_TRIGGERED`, `AUTH_MFA_CHALLENGE_FAILED`, `AUTH_LOGOUT`, `AUTH_SESSION_REVOKED`, `AUTH_PASSWORD_CHANGED`, `AUTH_RECOVERY_REQUESTED`, `AUTH_RECOVERY_COMPLETED`.
- **Identity & Access:** `ORG_CREATED`, `ORG_STATUS_CHANGED`, `MEMBER_INVITED`, `MEMBER_ACTIVATED`, `MEMBER_SUSPENDED`, `MEMBER_REMOVED`, `ROLE_ASSIGNED`, `ROLE_REVOKED`, `PLATFORM_BREAK_GLASS_GRANTED`, `PLATFORM_BREAK_GLASS_ACCESSED`.
- **Authorization Denials:** `AUTHZ_PERMISSION_DENIED`, `CROSS_TENANT_ACCESS_DENIED`, `REVIEW_ISOLATION_VIOLATION_ATTEMPT`, `SOD_ADJUDICATION_BLOCKED`, `CSRF_VALIDATION_FAILED`.
- **Domain & Data Integrity:** All existing Dataset Atelier events (`COLLECTION_*`, `GARMENT_*`, `E1_*`, `E3_*`, `REVIEW_ASSIGNED`, `E2_ANNOTATION_*`, `E2_ADJUDICATION_RESOLVED`, `GRAPH_EDGE_*`, `BENCHMARK_PARTITIONS_UPDATED`, `DATASET_SNAPSHOT_CREATED`, `INTEGRITY_DISK_VERIFIED`, `DATASET_EXPORT_DOWNLOADED`).

### 6.3 Account Recovery Considerations
1. **Standard User Recovery:** Time-limited (`15 minutes`), single-use, 256-bit cryptographically random token stored hashed (`SHA-256`) in `password_reset_tokens`, delivered out-of-band (email/verified channel). Completing recovery immediately revokes ALL active sessions for the user.
2. **MFA Device Loss Recovery:** Users receive 8 one-time hashed recovery codes upon MFA enrollment. If all recovery codes are lost, recovery requires out-of-band identity verification by `org_admin` (for org members) or dual-control `platform_admin` approval (for `org_admin` / `platform_admin`), logged as `MFA_RESET_APPROVED`.
3. **Last-Admin Lockout Prevention:** System prohibits deactivating or removing the sole active `platform_admin` or sole active `org_admin` of an active organization.
4. **No Secret-Question Recovery:** Security questions are explicitly prohibited due to low entropy and social-engineering vulnerability.
