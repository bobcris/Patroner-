# NP-2 Automated Test & Verification Evidence

**Program:** NP-2 (`NP2-W0` – `NP2-W5`)  
**Execution Date:** 2026-11-29  
**Test Runner:** `npm test` (`tsx --test`) + `tsc --noEmit` (`lint_applet`) + Vite Production Build (`compile_applet`)

---

## 1. Full Regression Suite Summary

| Metric | Pre-NP-2 Baseline | Post-NP-2 Final | Delta |
|---|---|---|---|
| Total Tests | `1,075` | **`1,091`** | `+16` new NP-2 tests |
| Total Suites | `194` | **`194`** | Preserved |
| Passing | `1,075` | **`1,091`** | `100%` pass rate |
| Failing | `0` | **`0`** | Zero regressions |
| Cancelled / Skipped / Todo | `0` | **`0`** | Zero skipped |
| Full Suite Duration | — | `174,304.57 ms` (~`174.3 s`) | — |

---

## 2. New NP-2 Test Suites (`16` New Tests, All Passing)

### `src/state/__tests__/np2-interaction-contract.test.ts` (`6` tests — `NP2-W0`)
1. `NP2-W0: Four first-class canonical environments + backward-compatible legacy alias routing` — PASS (`3.47 ms`)
2. `NP2-W0: Unified entity model defines all 12 canonical kinds and safely reconciles stale IDs` — PASS (`2.74 ms`)
3. `NP2-W0: Independent 3-stack authoring history router never merges stacks` — PASS (`0.73 ms`)
4. `NP2-W0: Single authoritative responsive breakpoint policy across 1440 / 1280 / 1024 / 768` — PASS (`1.24 ms`)
5. `NP2-W0: Global shortcuts and text-input focus protection` — PASS (`0.53 ms`)
6. `NP2-W0: Command palette multi-token filter and honest tool availability disclosures` — PASS (`1.37 ms`)

### `src/features/pattern-workspace/__tests__/np2-pattern-ergonomics.test.ts` (`2` tests — `NP2-W2`)
7. `NP2-W2: Precision Numeric HUD unit conversion round-trips accurately for cm, mm, and in` — PASS (`1.50 ms`)
8. `NP2-W2: Pattern Atelier canvas-space priority budget meets >=72% (1440), >=65% (1024), >=87% (768)` — PASS (`0.65 ms`)

### `src/features/simulation-3d/__tests__/np2-simulation-ports.test.ts` (`5` tests — `NP2-W3`)
9. `NP2-W3: evaluateAvatarRadiusAtY produces smooth positive elliptical tailoring radii` — PASS (`1.25 ms`)
10. `NP2-W3: ClothSimKernel is deterministic and stable across steps` — PASS (`109.30 ms`)
11. `NP2-W3: Unified six-fabric catalog differentiates drape behavior (silk vs selvedge denim + ponte-roma)` — PASS (`116.56 ms`)
12. `NP2-W3: ClothPin strictly immobilizes pinned vertex across simulation steps` — PASS (`50.37 ms`)
13. `NP2-W3: WorkerClothSolverAdapter rejects stale revision steps and supports deterministic baseline vs proposal-preview isolation` — PASS (`22.02 ms`)

### `src/components/studio-shell/__tests__/np2-shell-integration.test.ts` (`3` tests — `NP2-W4/W5`)
14. `NP2-W4/W5: ProductionPackagePanel keeps its single authoritative mount strictly inside ProductionOverview.tsx` — PASS (`3.67 ms`)
15. `NP2-W3: 3D simulation avoids SharedArrayBuffer and avoids backdrop-blur over WebGL canvas` — PASS (`2.11 ms`)
16. `NP2-W5: ContextualInspector excludes raw digest terms and VisualStudioShell preserves authority disclosures` — PASS (`2.50 ms`)

---

## 3. Critical Preserved Regression Suites Confirmed Passing
- **WP-C4-R1** Manufacturing Advisory SA Disclosure & Conflict Separation: **PASS**
- **WP-C5-R1** `PatternMeasurementSvgOverlay` Extraction Parity: **PASS**
- **WP-B2 / WP-B6** Assembly Uncertainty & Dense Diagnostic Culling: **PASS**
- **UX-1 (`ux1-dual-experience.test.ts`)**: All 12 tests including single `ProductionPackagePanel` mount & Bodice Dart Style normalization — **PASS**
- **UX-2.1 (`ux2-1-studio-shell.test.ts`)**: All 5 tests including ephemeral viewport hash invariance & designer inspector digest exclusion — **PASS**
