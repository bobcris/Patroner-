# PATRONER — `PKG-M00-06` IMPLEMENTATION & VERIFICATION REPORT (`OPP-1` / `DEC-W1-03A`)

**Package:** `PKG-M00-06` — Option C / Alternative B Isolated M00 TypeScript Execution Bridge & CI Remediation  
**Authorizing Decision:** `DEC-W1-03A` ONLY (`OPP-1` Code Implementation — strictly limited to the `PSRA-3.6` `11`-path allowlist)  
**Workspace:** `/app/applet`  
**Date:** `2026-11-30`  
**Implementation Runtime Verified Locally:** Node `v22.23.5`, npm `10.9.9`, host `/usr/bin/python3` (`Python 3.11.2`; canonical `Python 3.12.16` / `uv` CI runner NOT present locally — gated separately under `DEC-W1-03A-CI`)

---

## 1. Immutable Governance & Non-Authorized Scope Preserved

| Governance / Decision Control | Preserved State |
| :--- | :--- |
| `DEC-W1-01` / `DEC-W1-02` | `OWNER APPROVED` |
| `DEC-W1-03A` (`OPP-1` Code Implementation) | `OWNER AUTHORIZED` (executed within exact `11`-path allowlist) |
| `DEC-W1-03A-CI` (Canonical Python `3.12.16` CI & Artifact Regeneration) | **`NOT AUTHORIZED`** (List B artifacts NOT regenerated) |
| `DEC-W1-04-OPP1` (Independent `OPP-1` Acceptance) | **`PENDING`** |
| `DEC-W1-05A` (M00 / Gate Auth-2 Governance Acceptance) | **`PENDING`** |
| `DEC-W1-03B` / `DEC-W1-03B-ENV` / `DEC-W1-04-OPP2A` (`OPP-2A`) | **`NOT AUTHORIZED` / `PENDING`** (100% untouched) |
| `M00` Formal Acceptance | **`NOT ACCEPTED`** |
| `Gate Auth-2` / `Gate Auth-3` / `Gate Auth-4` / `DEC-13 Stage 2` | **`CLOSED`** |
| `P1-3` / `M02` / `AC-09` | **`NOT AUTHORIZED` / `BLOCKED ON GATE AUTH-2` / `PENDING`** |
| `isProductionReady` / `isCertified` / `externalCadInteroperabilityVerified` / `cutOffsetSynthesizedInTs` | **`false`** |
| `WP-D` | **`NOT AUTHORIZED / NOT PREPARED / NOT STARTED`** |

---

## 2. Architecture Implemented (Option C / Alternative B)

1. **Isolated Bridge Manifest & Lockfile (`tools/m00-ts-bridge/package.json`, `tools/m00-ts-bridge/package-lock.json`):**
   - Declares `"type": "module"`, `"private": true`, `"engines": { "node": "22.23.5" }`, exact runtime pins (`@noble/ed25519: "3.2.0"`, `@noble/hashes: "2.4.0"`, `esbuild: "0.28.2"`, `tsx: "4.23.15"`, `typescript: "7.0.2"`), compile-time declaration pin (`devDependencies["@types/node"]: "22.20.5"`), and `"overrides": { "esbuild": "0.28.2" }`.
   - Lockfile v3 (`54` resolved package entries including all `26` `@esbuild/*` and `20` `@typescript/*` cross-platform optional packages, including `@esbuild/linux-x64` and Linux x64 TypeScript native binaries) installs cleanly via `npm --prefix tools/m00-ts-bridge ci` (`0` vulnerabilities).
2. **Fail-Closed ESM Bridge Runner (`tools/m00-ts-bridge/bridge-runner.mjs`):**
   - Strips `process.env.NODE_PATH` unconditionally; zero reliance on `NODE_PATH`.
   - Registers `tsx@4.23.15` ESM loader strictly from `tools/m00-ts-bridge/node_modules/tsx/dist/esm/api/index.mjs` and attaches a synchronous Node `22.23.5` `node:module` `registerHooks({ resolve })` resolver on top.
   - Maps **only** the `2` allowlisted bare external npm specifiers (`@noble/ed25519`, `@noble/hashes/sha2.js`) strictly into `tools/m00-ts-bridge/node_modules/` via `createRequire(tools/m00-ts-bridge/package.json)` + `fs.realpathSync` containment checks.
   - **Fails closed** on: (a) any unallowlisted bare specifier, (b) any resolved `file://` URL inside `<REPO_ROOT>/node_modules/`, and (c) any unallowlisted entry script outside the `3` normative M00 TS entry points (`scripts/m00_capture_c0_legacy.ts`, `scripts/m00_export_canonical_63_contours.ts`, `scripts/m00_export_canonical_pieces.ts`).
   - Provides `--probe-provenance` (implementing all 6 fail-closed `PSRA-3.5 §6` checks, including exports-restricted `@noble/hashes` resolution via exported entrypoint + enclosing `package.json`, `tsx`-context single-copy `esbuild@0.28.2` check, and `@types/node` `COMPILE_TIME_DECLARATION_ONLY` check) and `--probe-specifier <spec>` for negative isolation tests.
3. **Orchestrator, Provenance & Manifest Integration:**
   - `services/geometry-engine/patroner_geometry/provenance.py` (Frozen Exception #1): Pure-Python (zero `subprocess` imports — preserves `scripts/check_oracle_independence.py` Tier-2 compliance) bridge manifest/lockfile + runtime probe verifier `verify_ts_bridge_manifest_and_probe()`, updated `discover_m00_source_inputs()` (adds the `3` bridge source files; excludes `node_modules/`), and updated `audit_ci_workflow_strict()` enforcing `npm --prefix tools/m00-ts-bridge ci`, `bridge-runner.mjs` execution, and prohibition of root `npm ci` / `npx tsx` in `geometry-python312-verification`.
   - `scripts/m00_execute_all.py` & `scripts/m00_verify_production_dxf_and_seams.py`: Route all `3` M00 TS entry points and `--probe-provenance` through `node tools/m00-ts-bridge/bridge-runner.mjs` with `NODE_PATH` stripped; register `pkg_m00_06` docs and bridge config files for future `DEC-W1-03A-CI` manifest generation.
   - `scripts/verify_m00_manifest.py`: Rejects any `node_modules/` path segment leaking into `allAuditedFiles` fail-closed.
   - `.github/workflows/m00-verification.yml`: Pins Node `22.23.5`, installs isolated bridge via `npm --prefix tools/m00-ts-bridge ci`, runs `--probe-provenance` and `bridge-runner.mjs` in Job 1, and resolves the root `npm ci` defect in Job 2 (`typescript-frontend-checks`) by using `oven-sh/setup-bun@v2` + `bun install --frozen-lockfile` against the committed root `bun.lock` (while keeping `npx tsc --noEmit`, `npm run build`, and `npm test` intact).

---

## 3. Empirical Verification Results (Executed Locally Under `DEC-W1-03A`)

1. **Isolated Bridge Installation:**
   - `npm --prefix tools/m00-ts-bridge ci` — **PASS** (`added 9 packages, audited 10 packages, 0 vulnerabilities`).
2. **Live Six-Point Provenance Probe:**
   - `node tools/m00-ts-bridge/bridge-runner.mjs --probe-provenance` — **PASS (`allPassed: true`, `errors: []`)**:
     - `nodeVersion: "v22.23.5"`, `lockfileVersion: 3`, `runnerContainedInBridge: true`, `nodePathEnvIgnored: true`
     - All `5` runtime packages (`tsx@4.23.15`, `typescript@7.0.2`, `esbuild@0.28.2`, `@noble/ed25519@3.2.0`, `@noble/hashes@2.4.0`) verified strictly under `tools/m00-ts-bridge/node_modules/` (`escapedToRoot: false`)
     - `esbuildIntegrity`: `esbuildCopyCount: 1`, `esbuildSingleCopyVerified: true`, `tsxResolvedVersion: "0.28.2"`, `@esbuild/linux-x64@0.28.2`, `cliVersion: "0.28.2"`
     - `declarationPackages["@types/node"]`: `22.20.5`, `packageRole: "COMPILE_TIME_DECLARATION_ONLY"`, `runtimeImported: false`
3. **`PKG-M00-06` Test Suite (`services/geometry-engine/tests/test_pkg_m00_06_remediation.py`):**
   - **4/4 test groups PASS** (executed via host Python `3.11.2` stdlib harness against live `provenance.py`, `bridge-runner.mjs`, `verify_m00_manifest.py`, and `check_oracle_independence.py`):
     - Test 1 (`manifest + lockfile + live probe + tamper rejection`): **PASS**
     - Test 2 (`fail-closed hooks + allowlisted specifiers + blocked bare react + blocked root node_modules escape + blocked unallowlisted script` with `NODE_PATH` poisoned to root `node_modules/`): **PASS**
     - Test 3 (`all 3 M00 TS entry points deterministic across 2 runs via bridge-runner.mjs`): **PASS**
     - Test 4 (`source-input discovery + CI workflow audit + regression check + manifest node_modules leak guard + oracle independence`): **PASS**
4. **Genuine Clean-Checkout Root-`node_modules`-Absent Isolation Proof (`/tmp/patroner_clean_checkout_*`):**
   - Copied `package.json`, `tsconfig.json`, `src/`, `scripts/m00_*.ts`, and `tools/m00-ts-bridge/{package.json,package-lock.json,bridge-runner.mjs}` into a clean temp repo with **ZERO root `node_modules/` anywhere in its ancestor tree**.
   - `npm --prefix <clean>/tools/m00-ts-bridge ci` — **PASS**
   - `bridge-runner.mjs --probe-provenance` — **PASS** (`allPassed: true`, `rootNodeModulesPresentOnHost: false`, `esbuildCopyCount: 1`)
   - `m00_capture_c0_legacy.ts` -> **BYTE-FOR-BYTE MATCH** to `artifacts/m00/BaselineDivergenceRegistry.json` (`sha256=7028b951d41cbc5f0c75ec13769118e4132d5278be19027fa7abc42d6da7d29d`)
   - `m00_export_canonical_63_contours.ts` -> **BYTE-FOR-BYTE MATCH** to `artifacts/m00/CanonicalGarmentContours63.json` (`sha256=c349969702d4b8a3072e2b821e35742a47982489abab06ae33ef83e26ff5ef04`)
   - `m00_export_canonical_pieces.ts` (full `@noble/ed25519` + `@noble/hashes/sha2.js` import chain) -> **PASS** (`3` size bundles, `sha256=20c90195fec963f4634e92fddb31fa723488ee53b5708595d4efc2b97d149070`)
5. **Oracle-Independence AST Audit & Python Syntax Check:**
   - `python3 scripts/check_oracle_independence.py` — **PASS (`allPassed: true`, `violationsCount: 0`)**
   - Python AST syntax check (`ast.parse`) across all `5` modified/created `.py` files — **5/5 PASS**
6. **Pre-Regeneration Manifest Status (Expected Under `DEC-W1-03A` Without `DEC-W1-03A-CI`):**
   - `python3 scripts/verify_m00_manifest.py` verified `43/44` existing audited entries byte-for-byte (`0` `nodeModulesLeaked`, `0` duplicates, `0` self-hashes, `0` volatile leaks) and reported the single expected hash delta on `.github/workflows/m00-verification.yml` (modified under `DEC-W1-03A`, while `M00_ARTIFACT_HASH_VERIFICATION.json` regeneration is strictly gated under `DEC-W1-03A-CI`).

---

## 4. Remaining Limitations (Honest Scope Boundary)

1. **No Canonical Python `3.12.16` / `uv` / `pytest` Execution Locally:** The `/app/applet` container provides Python `3.11.2` without `uv`, `pytest`, `mpmath`, `python-flint`, or `pydantic`. Therefore, full `pytest -v` across all `7` test files (including `test_pkg_m00_03_remediation.py`, `test_pkg_m00_04_closure.py`, `test_pkg_m00_05_checkpoint_k_remediation.py`, and `test_pkg_m00_06_remediation.py`), `scripts/m00_execute_all.py`, and `scripts/verify_m00_reproducibility.py` have **not** been executed under Python `3.12.16` yet and remain gated on **`DEC-W1-03A-CI`**.
2. **List B Deterministic M00 Artifacts Not Regenerated:** Per `DEC-W1-03A` boundary, `artifacts/m00/*`, root `M00_*.json`, `ReproducibleEnvironmentManifest.json`, and `M00_ARTIFACT_HASH_VERIFICATION.json` were intentionally left untouched until `DEC-W1-03A-CI` is authorized.
3. **GitHub Actions Runner Execution Pending:** Live GitHub Actions execution of `.github/workflows/m00-verification.yml` (verifying `actions/setup-node@v4` with `22.23.5`, `oven-sh/setup-bun@v2` + `bun install --frozen-lockfile`, and `uv sync --locked --python 3.12.16`) remains pending `DEC-W1-03A-CI`.
