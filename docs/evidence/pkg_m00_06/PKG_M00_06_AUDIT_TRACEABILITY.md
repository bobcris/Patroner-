# PATRONER — `PKG-M00-06` AUDIT TRACEABILITY & ALLOWLIST COMPLIANCE REGISTER (`DEC-W1-03A`)

**Package:** `PKG-M00-06` (`OPP-1` — Option C / Alternative B Isolated M00 TypeScript Bridge)  
**Authorizing Decision:** `DEC-W1-03A` ONLY (`PSRA-3.6` exact `11`-path allowlist)  
**Date:** `2026-11-30`

---

## 1. Exact 11-Path Allowlist Compliance & SHA-256 Change Ledger

Every file created or modified under `DEC-W1-03A` is itemized below. **Zero (`0`) files outside this exact `11`-path allowlist were created, modified, renamed, or deleted** (excluding the gitignored runtime dependency directory `tools/m00-ts-bridge/node_modules/` installed via authorized `npm --prefix tools/m00-ts-bridge ci`).

| # | Exact Repository Path | Action | Frozen Classification (`NP2_PROTECTED_PATH_HASHES.json`) | Pre-Change SHA-256 (Bytes) | Post-Change SHA-256 (Bytes) |
| :- | :--- | :--- | :--- | :--- | :--- |
| 1 | `services/geometry-engine/patroner_geometry/provenance.py` | `MODIFY` | **FROZEN EXCEPTION #1** (`m00ProtectedPaths` + `allFrozenPaths`) | `3cb4483a82355a78587f508b696466eed9152b04795be226908cdcd06f057dc2` (`20,846`) | `d95ca25e6ddf207f1d2161b52946c91d2479707d4faf845595e00b2a80bb6b1d` (`31,424`) |
| 2 | `services/geometry-engine/tests/test_pkg_m00_06_remediation.py` | `CREATE` | **FROZEN EXCEPTION #2** (`m00ProtectedPaths` + `allFrozenPaths`) | *(absent)* | `1fbd0f584d6233ecd44373db6e59b1ccd417672c93cdcec045cf8487424ca36b` (`11,918`) |
| 3 | `scripts/m00_execute_all.py` | `MODIFY` | Unfrozen | `f9bf56665a1d70626ec6ca8c251640f4c810e1344655a47e779ddc27166c0411` (`65,607`) | `89df8d06f20427f2a1ef1ec31a7be341ee9c32a1bfb369ce0e26c3ce887074a3` (`67,056`) |
| 4 | `scripts/m00_verify_production_dxf_and_seams.py` | `MODIFY` | Unfrozen | `eff7e10c1921f910dac749d2fab33a2bc5c3ed389d1d5da437a0eabe780d8a48` (`14,519`) | `ba3960f11eae66f612c387c713a8c4f067c5c245559ec25f293c091fc87942e7` (`14,897`) |
| 5 | `scripts/verify_m00_manifest.py` | `MODIFY` | Unfrozen | `592972523c1fca291078f0a5f40803db0aa969c45158e327f8f81e34a6a36828` (`7,028`) | `64b39183c28ba59fad20b8b6928309f934744b13a8d5434597ea6fc57e27a4fd` (`7,421`) |
| 6 | `.github/workflows/m00-verification.yml` | `MODIFY` | Unfrozen | `702eaf658a480bfaae2c099e0a2aa205c860e6538d243669d501eaf4ef30b9d3` (`4,034`) | `c2037aea22f21633c009f9435319179d0de462167dc47fc74c703544610bae41` (`4,575`) |
| 7 | `tools/m00-ts-bridge/package.json` | `CREATE` | Unfrozen | *(absent)* | `2fbcf4e91fae845f625fe3ea2122531b0a41a5113d8094d71dc8ca254e7a46f3` (`540`) |
| 8 | `tools/m00-ts-bridge/package-lock.json` | `CREATE` | Unfrozen | *(absent)* | `892eb509588215ee3db25a8248d8686a27d44e86c450dc9448a87eb3ff0cb816` (`28,522`) |
| 9 | `tools/m00-ts-bridge/bridge-runner.mjs` | `CREATE` | Unfrozen | *(absent)* | `50a5c4b969de1d65343b05f1db4bf6571c49bf264420da4f257c911a2a394e48` (`18,880`) |
| 10 | `docs/evidence/pkg_m00_06/PKG_M00_06_REMEDIATION_REPORT.md` | `CREATE` | Unfrozen | *(absent)* | *(authored in finalization batch; audited on disk)* |
| 11 | `docs/evidence/pkg_m00_06/PKG_M00_06_AUDIT_TRACEABILITY.md` | `CREATE` | Unfrozen | *(absent)* | *(this file; self-hashing prohibited)* |

---

## 2. Frozen-Path Integrity Audit (`NP2_PROTECTED_PATH_HASHES.json`)

| Protected Set | Baseline File Count & Outer SHA-256 | Post-`DEC-W1-03A` File Count & Outer SHA-256 | Excluding ONLY Exceptions #1 & #2 Matches Baseline? |
| :--- | :--- | :--- | :--- |
| `m00ProtectedPaths` (`services/geometry-engine`, `packages/contracts`, `plan`) | `57` files — `df8cb4e81550951432ada8fa1641cc088d32950fcc06ba823689acc9a7ef17a2` | `58` files — `f6715ac71be0eb161ab79f616533d2f020462857dd4569d168e2e57fefd310c3` | **`TRUE` (100% invariant across all 56 non-exception files)** |
| `allFrozenPaths` (`m00ProtectedPaths` + 10 `src/` frozen roots) | `150` files — `30c7b3332e98ae1038143a8c8f8153f08e7d92da0dd297b7f6623ab87b2fef7a` | `151` files — `66422cd93caecaf56a3674858d38ba9570feae9859e6e1f02c1dc64457025d38` | **`TRUE` (100% invariant across all 149 non-exception files)** |

### Explicitly Barred / Untouched Protected Paths Confirmed
- `services/geometry-engine/tests/test_pkg_m00_06_closure.py`: **ABSENT (`exists=False`, barred)**
- `scripts/m00_capture_c0_legacy.ts`: **UNTOUCHED** (`sha256=7147643e03d75bd6352d498959fd098f0e54fe947e74b7bcf689c57a55fe50f3`, `6,077` bytes)
- `scripts/m00_export_canonical_63_contours.ts`: **UNTOUCHED** (`sha256=3effd2d8f9aed24fdad41bb911c17eb2ec1adc4b9c7b47c1eec940558b4516cc`, `10,425` bytes)
- `scripts/m00_export_canonical_pieces.ts`: **UNTOUCHED** (`sha256=be9de620e3c38fdeffe46f31ab5273b84e64d50ca915730083c7c84a7088af5a`, `3,891` bytes)
- `package.json`: **UNTOUCHED** (`sha256=328579587e5a3a93ee2117be2ee530a33cc529df26f0f2907a692c2b4a418e59`, `1,022` bytes)
- `tsconfig.json`: **UNTOUCHED** (`sha256=cbc914147cc208c35cb5f6d405f0f0bc3c1c76ae76bf45bbc4f588b924492d2a`, `561` bytes)
- `packages/contracts/**` (Payload v2/v3 & schemas): **UNTOUCHED**
- `src/engine/**`: **UNTOUCHED**

---

## 3. Requirement-to-Implementation Traceability Matrix

| Requirement / Risk (`PSRA-3.4`–`PSRA-3.6`) | Implemented In | Verification Proof |
| :--- | :--- | :--- |
| Eliminate `NODE_PATH` ESM resolution failure & silent root `node_modules/` escape | `tools/m00-ts-bridge/bridge-runner.mjs` (`module.registerHooks` fail-closed hook + `delete process.env.NODE_PATH`) | Test 2 (blocks `react` & `../../node_modules/react/index.js` even with `NODE_PATH` poisoned) + clean-checkout root-`node_modules`-absent proof (`rootNodeModulesPresentOnHost: false`) |
| Pin exact Node `22.23.5`, `tsx@4.23.15`, single-copy `esbuild@0.28.2`, `typescript@7.0.2`, `@noble/ed25519@3.2.0`, `@noble/hashes@2.4.0`, declaration-only `@types/node@22.20.5` | `tools/m00-ts-bridge/package.json`, `tools/m00-ts-bridge/package-lock.json`, `tools/m00-ts-bridge/bridge-runner.mjs`, `services/geometry-engine/patroner_geometry/provenance.py` | `npm --prefix tools/m00-ts-bridge ci` + `--probe-provenance` (`allPassed: true`, `esbuildCopyCount: 1`, `@types/node` `COMPILE_TIME_DECLARATION_ONLY`) + Test 1 |
| Preserve `ADR-009 §7.1` AST oracle independence (zero `subprocess` in `provenance.py`) | `services/geometry-engine/patroner_geometry/provenance.py` (pure Python) + `scripts/m00_execute_all.py` (`_run_ts_bridge_provenance_probe()`) | `python3 scripts/check_oracle_independence.py` (`allPassed: true`, `violationsCount: 0`) |
| Execute all `3` M00 TS entry points without modifying them | `scripts/m00_execute_all.py`, `scripts/m00_verify_production_dxf_and_seams.py`, `tools/m00-ts-bridge/bridge-runner.mjs` | Test 3 + clean-checkout byte-exact SHA-256 parity on `BaselineDivergenceRegistry.json` & `CanonicalGarmentContours63.json` + `m00_export_canonical_pieces.ts` pass |
| Resolve root `npm ci` defect in Job 2 (`typescript-frontend-checks`) without root `package-lock.json` | `.github/workflows/m00-verification.yml` (`oven-sh/setup-bun@v2` + `bun install --frozen-lockfile`) | `audit_ci_workflow_strict()` PASS (`verified: true`, `hasTypeScriptTypecheckAndTests: true`, `noRootNpmCiOrNpxTsxInPythonM00Job: true`) |
| Prevent `tools/m00-ts-bridge/node_modules/` leakage into deterministic manifests | `scripts/verify_m00_manifest.py` (`nodeModulesLeaked`), `provenance.py` (`excluded_parts`) | Test 4 (`verify_manifest_file` rejects synthetic `tools/m00-ts-bridge/node_modules/x.json` fail-closed) |

---

## 4. Recommended Next Independent Decision

- **`DEC-W1-03A` Code Scope:** **COMPLETE AND LOCALLY VERIFIED.**
- **Recommended Next Independent Owner Decision:** **`DEC-W1-03A-CI`** (subject to confirming the external canonical `Python 3.12.16` + `Node 22.23.5` GitHub Actions / CI runner route) to execute the full `pytest -v` suite, `scripts/m00_execute_all.py`, two-subprocess reproducibility replay (`verify_m00_reproducibility.py`), and deterministic List B manifest regeneration (`verify_m00_manifest.py`).
- **`DEC-W1-04-OPP1`**, **`DEC-W1-05A`**, **`DEC-W1-03B`**, and **`DEC-W1-03B-ENV`** remain strictly separate, non-inherited future decisions.
