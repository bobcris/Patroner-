# PF-02 POSTGRESQL TEST ENVIRONMENT RECOVERY DIAGNOSTIC

- **Document ID:** `PF-02R-DIAG-01`
- **Checkpoint:** `PF-02R` — Read-Only Environment Diagnostics (No Application Changes)
- **Diagnostic Date (UTC):** `2026-12-06` (`14:30 UTC`)
- **Execution Mode:** `READ-ONLY ENVIRONMENT DIAGNOSTICS`
- **Application Implementation:** `NOT AUTHORIZED` (0 application files modified)
- **Infrastructure Provisioning:** `NOT AUTHORIZED` (0 packages installed, 0 cloud services provisioned, 0 migrations executed)
- **PF-03 Authorization:** `NOT AUTHORIZED` (Hard stop enforced)

### Preserved Acceptance Evidence (Verified Unchanged)

| Preserved Artifact | Expected SHA-256 | Observed SHA-256 | Status |
| :--- | :--- | :--- | :---: |
| `docs/architecture/production-foundation/acceptance/PF-02_Post_Implementation_Integrity_Audit.md` | `f7a69c50f98f74c4d61d6f260aa4b521c55374805773275285c01fb62b630390` | `f7a69c50f98f74c4d61d6f260aa4b521c55374805773275285c01fb62b630390` | `VERIFIED` |
| `docs/architecture/production-foundation/acceptance/PF-02_Post-Startup-Repair_Regression_Report.md` | `4990f092657a6c1a0f7716bd8ccc32354896d3849fe973911b025b22542bed7d` | `4990f092657a6c1a0f7716bd8ccc32354896d3849fe973911b025b22542bed7d` | `VERIFIED` |

---

## 1. Environment Inventory

Direct read-only inspection of the active Google AI Studio container on `2026-12-06 14:30 UTC`:

| Dimension | Verified State |
| :--- | :--- |
| **Operating System** | `Debian GNU/Linux 12 (bookworm)` (`VERSION_CODENAME=bookworm`) |
| **Kernel / Sandbox** | `Linux localhost 4.19.0-gvisor #1 SMP Sun Jan 10 15:06:54 PST 2016 x86_64 GNU/Linux` (gVisor sandbox) |
| **Filesystem Mounts** | `/` (`overlay`, `283G` total, `295M` used), `/app/applet` (same `overlay`), `/tmp` (`overlay`, `764K` used) |
| **Why PG 16.16 Disappeared After Reset** | Google AI Studio containers run on an ephemeral `overlay` root filesystem. When the container instance recycles/resets (most recently `2026-12-06 14:19 UTC`), only the applet workspace files under `/app/applet` are restored from the AI Studio snapshot; OS-level directories (`/usr/lib/postgresql/`, `/etc/apt/sources.list.d/`, `/usr/share/postgresql-common/pgdg/`, `/var/cache/apt/archives/`) revert cleanly to the base Debian 12 image (`debian.sources` dated `Nov 23`). |
| **Installed Runtimes / Tools** | `node` (`v22.23.5`), `bun` (`1.4.5`), `git` (`/usr/bin/git`), `apt-get` (`/usr/bin/apt-get`), `dpkg` (`/usr/bin/dpkg`) |
| **Unavailable Container / Pkg Tools** | `docker`: `NOT_FOUND`, `podman`: `NOT_FOUND`, `nerdctl`: `NOT_FOUND`, `containerd`: `NOT_FOUND`, `nix`: `NOT_FOUND`, `brew`: `NOT_FOUND`, `gh`: `NOT_FOUND` |
| **Listening Network Ports** | `0.0.0.0:3000` (`node` dev server), `0.0.0.0:8080` (`nginx`), `*:8000` (`control-plane-api`). Zero database ports listening. |
| **PostgreSQL / GitHub Env Vars** | `PATRONER_DATABASE_URL`, `PATRONER_MIGRATOR_DATABASE_URL`, `PG*`, `POSTGRES_*`, `DATABASE_*`, `GITHUB_*`, `GIT_*`, `GH_*`, `CLOUDSQL_*`, `DOCKER_*`: all **unset** in shell environment (no secret values inspected or printed). |

---

## 2. PostgreSQL Binary and Service Discovery Results

Every check below was performed strictly read-only without installing packages or modifying system state:

| Discovery Check | Observed Result | Status |
| :--- | :--- | :---: |
| **`postgres`, `initdb`, `pg_ctl`, `pg_config`, `psql` in `PATH`** | All five returned `NOT_IN_PATH`. | `NOT AVAILABLE` |
| **Filesystem search across `/usr`, `/opt`, `/var`, `/root`, `/home`, `/app` (`maxdepth 5`)** | Zero PostgreSQL binaries found anywhere in the container. | `NOT AVAILABLE` |
| **Installed `dpkg` packages (`*postgres*`, `*libpq*`)** | Zero installed packages (only virtual/uninstalled entry `un postgresql-pgmp`). | `NOT AVAILABLE` |
| **APT PGDG Repository & Package Cache** | `/etc/apt/sources.list.d/` contains only `debian.sources`; `/usr/share/postgresql-common/pgdg/` does not exist; `/var/cache/apt/archives/*postgres*` has zero cached `.deb` files. | `NOT AVAILABLE` |
| **Running PostgreSQL Service / Reachable Test DB** | `ps aux` shows zero `postgres`/`postmaster` processes; `ss -tlnp` shows no port `5432` or other PostgreSQL listener. No existing test database is reachable. | `NOT AVAILABLE` |
| **Docker / Podman / Isolated Local Runtime** | `docker`, `podman`, `nerdctl`, `containerd`, `nix`, `brew` are all absent (`NOT_FOUND`). | `NOT AVAILABLE` |
| **External PostgreSQL 16.16 Support in Existing Scripts** | **Not supported by the test suites.** `server/__tests__/helpers/pg-test-cluster.ts` unconditionally launches a local cluster from hardcoded `/usr/lib/postgresql/16/bin` and does **not** read `PATRONER_DATABASE_URL` or any external test-DB URL. (`server.ts` and `scripts/migrate-local-to-pg.ts` read `PATRONER_DATABASE_URL` for runtime/migration, not for the automated RLS test harness.) | `VERIFIED (LIMITATION)` |
| **Existing Project Documentation on Test DB Provisioning** | `docs/architecture/production-foundation/PF-04_Data_Persistence_Architecture.md`, `PF-06_Migration_and_Recovery_Plan.md`, `PF-07_Implementation_Roadmap.md`, and `PF-02_Post_Implementation_Integrity_Audit.md` (`§3`, `§15 OBS-06`) document ephemeral PostgreSQL 16.16 testing and explicitly note that PG 16 binaries are not pre-baked into the container image. `.github/workflows/m00-verification.yml` (`typescript-frontend-checks` on `ubuntu-24.04`) currently runs `npm test` without installing PostgreSQL 16. | `VERIFIED` |

*Version Specificity Note:* PostgreSQL 15, 17, or other major/minor versions are **not** treated as interchangeable with **PostgreSQL 16.16**. Default Debian 12 (`bookworm`) `apt` ships PostgreSQL 15, which fails `assertAppRoleLeastPrivilege` (`server_version_num >= 160000` in `server/db/pool.ts:87`). Exact **PostgreSQL 16.16** (`bookworm-pgdg`) is required to match the accepted PF-02 baseline.

---

## 3. Integration Test Prerequisites

Direct inspection of `server/__tests__/helpers/pg-test-cluster.ts`, `server/__tests__/postgres-rls-isolation.test.ts` (9 tests), `server/__tests__/multi-tenant-api.test.ts` (7 tests), `server/db/pool.ts`, `server/db/migrations/0001`–`0004`, `package.json`, and `scripts/test-runner.ts`:

### 3.1 Exact Runtime & Binary Prerequisites

1. **Test Runner & Scripts (`package.json` + `scripts/test-runner.ts`):**
   - `bun run test` executes `tsx scripts/test-runner.ts`, which discovers all `*.test.ts` files recursively under `src/` and `server/` (83 files total), including both PostgreSQL 16.16 suites.
   - Standalone execution command for the 16 blocked tests:
     ```bash
     npx --yes tsx --test server/__tests__/postgres-rls-isolation.test.ts server/__tests__/multi-tenant-api.test.ts
     ```
2. **Binary Path Requirement (`server/__tests__/helpers/pg-test-cluster.ts:20, 82`):**
   - Hardcoded directory: `PG_BIN_DIR = '/usr/lib/postgresql/16/bin'`
   - Required executables: `/usr/lib/postgresql/16/bin/initdb`, `/usr/lib/postgresql/16/bin/pg_ctl`, `/usr/lib/postgresql/16/bin/postgres`.
   - Non-root OS user requirement (`lines 54–73`): When executed as `root`, `pg-test-cluster.ts` invokes `initdb` and `pg_ctl` via `su -s /bin/sh appuser -c ...` and `chown -R appuser:appuser <tempDir>`.
3. **Database Name, Roles, Extensions & Initialization Sequence (`pg-test-cluster.ts:86–157`):**
   - **Database Name:** `patroner_test` (owned by `patroner_migrator`, `public` schema ownership transferred to `patroner_migrator`).
   - **Three Required Roles:**
     - `postgres` — bootstrap superuser (used only for cluster/role/DB creation and negative verification in `assertAppRoleLeastPrivilege(cluster.superuserPool)` → must reject with `UnsafeDatabaseRoleError`).
     - `patroner_migrator` — `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS` (DDL owner executing `0001`–`0004` and granting DML privileges).
     - `patroner_app` — `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS` (runtime least-privilege role verified by `assertAppRoleLeastPrivilege(appPool)`).
   - **PostgreSQL Extensions Required:** **NONE** (`0` `CREATE EXTENSION` statements exist across `0001`–`0004`; pure PostgreSQL 16 core SQL and PL/pgSQL).
   - **Cluster Binding & Isolation:** `127.0.0.1` on an OS-allocated ephemeral port (`allocateFreePort()`), isolated temp directories under `/tmp/patroner-pg16-<random>/data` and `/sock`, `--auth=trust --encoding=UTF8 --locale=C`, fully stopped and deleted in `after()`.
   - **Initialization Sequence:** `initdb` → `pg_ctl start` → create roles & `patroner_test` → `ALTER SCHEMA public OWNER TO patroner_migrator` → `runMigrationsUp(migratorPool)` (`0001`–`0004`) → `grantLeastPrivilegeAppPermissions(migratorPool, 'patroner_app')` → `assertAppRoleLeastPrivilege(appPool)`.
4. **Destructive Round-Trip Safety Warning:**
   - `server/__tests__/postgres-rls-isolation.test.ts` test #4 (`lines 117–129`) executes `runMigrationsDown(cluster.migratorPool)` (`0004` → `0001`, dropping all 25 domain/auth tables) followed by `runMigrationsUp(cluster.migratorPool)`.
   - Therefore, these suites **must never** be pointed at any shared, staging, or persistent database — they require a dedicated, disposable ephemeral cluster or isolated disposable database.
5. **Environment Variables Used by Repository:**
   - Automated PG16 test suites (`postgres-rls-isolation.test.ts`, `multi-tenant-api.test.ts`): **none** (self-contained ephemeral cluster URLs generated in `pg-test-cluster.ts`).
   - Application server & migration CLI (separate from test harness): `PATRONER_DATABASE_URL`, `PATRONER_MIGRATOR_DATABASE_URL`, `PATRONER_AUTH_ENCRYPTION_KEY`, `PATRONER_EMBEDDED_PREVIEW_MODE`, `PATRONER_TRUSTED_ORIGINS`.

---

## 4. Git Metadata and Lineage Findings

| Lineage Check | Verified Finding | Classification |
| :--- | :--- | :---: |
| **Local `.git` Directory** | Absent in `/app/applet/.git` and `/app/.git`. Workspace is a containerized source snapshot without local Git object history. | `UNAVAILABLE` |
| **Connected GitHub Integration Inside Container** | No `gh` CLI (`NOT_FOUND`), no `~/.gitconfig`, no `~/.config/gh`, and zero `GITHUB_*` / `GIT_*` credentials or integration metadata exposed inside the container. | `UNAVAILABLE` |
| **Recorded Upstream Baseline Anchor (TR-01 Ledger)** | `scripts/tr01-baseline-ledger-ec5ff977.json` (verified intact by `node scripts/verify-tr01-protected-paths.mjs`: `200/200` checked files, `0` violations) records: `sourceRemoteRepository: https://github.com/bobcris/Patroner-`, `sourceRemoteBranch: main`, `sourceRemoteCommitSha: ec5ff977be16262d91861364c35216da4505992e`, `ledgerSha256: 71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45`. | `VERIFIED` |
| **File-Level Comparison Capability (Protected / Frozen Set)** | All **200** protected/frozen files (`58` M00 protected, `151` frozen, `45` M00 infra, `4` preserved individual files) are cryptographically verified byte-for-byte against baseline `ec5ff977` via outer and per-file SHA-256 digests (`0` drift). | `VERIFIED` |
| **File-Level Comparison Capability (Post-Baseline PF-01/PF-02/Repair Files)** | Non-protected files added or edited after `ec5ff977` (`server.ts`, `server/auth/*`, `server/db/*`, `server/dataset-atelier/*`, `docs/architecture/production-foundation/*`) **cannot** be diffed via `git diff` or attributed to a local commit SHA inside this container; only their current SHA-256 digests and preserved audit report hashes can be verified locally. | `PARTIAL (SHA-256 ONLY)` |

**Clear Distinction Summary:**
- **Verified:** Upstream repository (`https://github.com/bobcris/Patroner-`), baseline branch (`main`), baseline commit (`ec5ff977be16262d91861364c35216da4505992e`), exact byte-for-byte integrity of all 200 TR-01 protected/frozen paths, and exact SHA-256 digests of the accepted PF-02 audit and regression report.
- **Unavailable inside container:** Current local Git branch name, HEAD commit SHA after `ec5ff977`, working-tree `git status`, and commit-level diff history. Full Git lineage can only be inspected from an actual Git clone (e.g., local developer workstation or GitHub repository/CI runner).

---

## 5. Safe Recovery Options (Ordered by Safety)

### Option A — Use an Existing PostgreSQL 16.16 Installation or Service

- **Feasibility in Current Container:** **`NOT FEASIBLE`** (zero PostgreSQL binaries, zero running services, zero existing test databases found anywhere in the container).
- **Additional Structural Constraint:** Even if an external PostgreSQL 16.16 service existed, `server/__tests__/helpers/pg-test-cluster.ts` currently hardcodes local `/usr/lib/postgresql/16/bin` and does not accept external DSNs. Supporting an external service would require authorized application/test-harness code changes plus a dedicated disposable test database (never a shared database, due to `runMigrationsDown` in test #4).
- **Prerequisites (if ever pursued externally):** Pre-existing dedicated disposable PostgreSQL 16.16 instance with three separate roles (`superuser`, `patroner_migrator`, `patroner_app`) AND explicit owner authorization to modify `pg-test-cluster.ts`.
- **Commands Required:** None executable in current environment.
- **Risks:** High risk if pointed at a non-disposable DB (`runMigrationsDown` drops tables); requires modifying test harness code.
- **Impact on Application Files / Persistent Data:** Would require modifying `server/__tests__/helpers/pg-test-cluster.ts` (not authorized).

---

### Option B — Use an Already Available Isolated PostgreSQL 16.16 Runtime

- **Feasibility in Current Container:** **`NOT FEASIBLE`** inside Google AI Studio (`docker`, `podman`, `nerdctl`, `containerd`, `nix`, and `brew` are all absent in this gVisor sandbox).
- **Feasibility Outside Container (Local Workstation or GitHub Actions CI):** **`FEASIBLE`** on a host with Docker/Podman or a GitHub Actions `ubuntu-24.04` runner (which also has full `.git` history!).
- **Prerequisites (External Workstation / CI):** Clean Git clone of `https://github.com/bobcris/Patroner-` (checked out to the exact reviewed commit) + Linux x86_64 host with official `postgresql-16` (`16.16`) binaries at `/usr/lib/postgresql/16/bin` (e.g., inside a disposable Docker image `debian:bookworm` + PGDG `postgresql-16=16.16-1.pgdg12+1` or Ubuntu 24.04 runner with PGDG `postgresql-16`).
- **Exact Commands That Would Be Required (on an External Linux Host / CI Runner):**
  ```bash
  git rev-parse --abbrev-ref HEAD && git rev-parse HEAD && git status --short
  /usr/lib/postgresql/16/bin/postgres --version
  npx --yes tsx --test server/__tests__/postgres-rls-isolation.test.ts server/__tests__/multi-tenant-api.test.ts
  bun run test
  node scripts/verify-tr01-protected-paths.mjs
  ```
- **Risks:** Low; fully isolated from AI Studio preview and local data. Note: GitHub Actions `ubuntu-24.04` default apt provides PostgreSQL 16 (verify exact `16.16` minor version via PGDG repo if strict minor-version parity is required).
- **Impact on Application Files / Persistent Data:** **Zero** modifications to application files or persistent user data. Resolves **both** the PostgreSQL 16.16 blocker AND Git branch/HEAD/diff lineage simultaneously.

---

### Option C — Request Explicit Project Owner Authorization to Provision an Ephemeral Local PostgreSQL 16.16 Test Runtime Inside This Container

- **Feasibility in Current Container:** **`FEASIBLE`** (proven during the PF-02 Integrity Audit on `2026-12-05`; `/usr/bin/apt-get` and `/usr/bin/dpkg` are available, and outbound access to the official signed PGDG Debian 12 repository succeeded previously).
- **Prerequisites:** Explicit Project Owner authorization to install signed Debian 12 PGDG PostgreSQL 16.16 packages (`postgresql-16`, `postgresql-client-16`) locally inside the ephemeral container overlay for test execution only (zero external cloud provisioning).
- **Exact Commands That Would Be Required (DO NOT RUN WITHOUT AUTHORIZATION):**
  ```bash
  # 1. Add official signed PGDG key and verify exact RSA-4096 fingerprint
  install -d /usr/share/postgresql-common/pgdg
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  gpg --show-keys --with-fingerprint /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  # Expected fingerprint: B97B 0AFC AA1A 47F0 44F2 44A0 7FCC 7D46 ACCC 4CF8

  # 2. Configure bookworm-pgdg repo and install exact PostgreSQL 16.16 binaries
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
    > /etc/apt/sources.list.d/pgdg.list
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql-16=16.16-1.pgdg12+1 postgresql-client-16=16.16-1.pgdg12+1 || true

  # 3. Verify exact binary version (must report PostgreSQL 16.16)
  /usr/lib/postgresql/16/bin/postgres --version

  # 4. Run the 16 blocked PostgreSQL 16.16 integration tests and full suite
  npx --yes tsx --test server/__tests__/postgres-rls-isolation.test.ts server/__tests__/multi-tenant-api.test.ts
  bun run test
  node scripts/verify-tr01-protected-paths.mjs
  ```
- **Expected Risks:**
  1. **Ephemerality across container resets:** Installed binaries live on the container's ephemeral `overlay` filesystem and will vanish again whenever AI Studio recycles the container (`OBS-06`).
  2. **Known gVisor `/var/log` `dpkg` warning:** During `apt-get install`, `postgresql-common` post-install may return non-zero on `/var/log/postgresql` (`Operation not permitted` in sandbox), while `/usr/lib/postgresql/16/bin/{postgres,initdb,pg_ctl}` unpack cleanly and run isolated temp clusters under `/tmp/patroner-pg16-*` bound solely to `127.0.0.1`.
  3. **No Git lineage resolution:** Because `/app/applet` lacks `.git`, Option C resolves the 16 blocked PostgreSQL 16.16 tests only; Git branch/HEAD/working-tree metadata remains unavailable inside the container (lineage remains anchored by `tr01-baseline-ledger-ec5ff977.json` + report SHA-256s).
- **Impact on Application Files / Persistent Data:**
  - **Application files (`/app/applet`):** **ZERO** modifications (0 source files, 0 migrations, 0 RLS policies, 0 protected paths touched).
  - **Persistent local data (`.patroner-local-data/`):** **ZERO** modifications (`pg-test-cluster.ts` uses isolated `/tmp/patroner-pg16-*` and `multi-tenant-api.test.ts` uses isolated `/tmp/patroner-mt-api-blobs-*` and tears both down in `after()`).
  - **External cloud services / spend:** **ZERO** (100% local loopback `127.0.0.1` ephemeral clusters).

---

## 6. Recommended Next Action

1. **To close the PF-02R PostgreSQL 16.16 gate immediately inside this workspace (zero code changes, zero cloud spend):**
   Authorize **Option C** — approve a controlled, read-only-application rerun permitting local installation of official signed PGDG **PostgreSQL 16.16** (`16.16-1.pgdg12+1`) inside the ephemeral container, execution of all 16 blocked tests plus full `bun run test`, and issuance of an addendum/superseding qualification verdict (`PASS` / `PASS WITH OBSERVATIONS` if 16/16 pass).
2. **For full Git commit/branch/working-tree lineage verification alongside PostgreSQL 16.16 (recommended for permanent audit record):**
   Run **Option B** on an external Git clone of `https://github.com/bobcris/Patroner-` (or an authorized CI workflow job with PostgreSQL 16.16) so both exact `git rev-parse HEAD` / `git diff` lineage and the 16 PostgreSQL 16.16 tests are captured together in a non-ephemeral environment.

---

## 7. Explicit Non-Modification & Non-Provisioning Statement

During this `PF-02R` diagnostic checkpoint:
- **No application source code** (`src/`, `server/`, `server.ts`, `scripts/`, `package.json`, `vite.config.ts`) was modified.
- **No database migrations, RLS policies, roles, or records** were altered or executed.
- **No PostgreSQL packages, Docker containers, Cloud SQL instances, Cloud Storage buckets, credentials, or secrets** were installed, created, or provisioned.
- **No Git repository initialization, clone, reset, stash, or commit** was performed.
- **No governance states or acceptance reports** (`PF-02_Post_Implementation_Integrity_Audit.md`, `PF-02_Post-Startup-Repair_Regression_Report.md`) were modified.
- **PF-03 was NOT started and remains NOT AUTHORIZED.**

Only this single read-only diagnostic report (`docs/architecture/production-foundation/acceptance/PF-02_PostgreSQL_Recovery_Diagnostic.md`) was created.

---

## 8. SHA-256 of This Report

Because a file cannot cryptographically embed its own SHA-256 digest without changing the resulting hash, the authoritative SHA-256 of `docs/architecture/production-foundation/acceptance/PF-02_PostgreSQL_Recovery_Diagnostic.md` is computed immediately after creation via:

```bash
sha256sum docs/architecture/production-foundation/acceptance/PF-02_PostgreSQL_Recovery_Diagnostic.md
```

and reported verbatim alongside its exact byte length in the accompanying response to the Project Owner.

---

**STOP CONDITION ENFORCED:** Execution halts here. Awaiting explicit Project Owner authorization before any PostgreSQL installation, test re-execution, code change, or PF-03 work.
