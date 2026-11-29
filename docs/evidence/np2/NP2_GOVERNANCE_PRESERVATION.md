# NP-2 Governance & Freeze Preservation Evidence

**Program:** NP-2 (`NP2-W0` – `NP2-W5`)  
**Verification Basis:** Cryptographic SHA-256 manifest verification + static code invariant tests (`np2-shell-integration.test.ts`, `ux1-dual-experience.test.ts`, `ux2-1-studio-shell.test.ts`) + live browser inspection.

---

## 1. Governance Posture Before & After NP-2

| Governance Control / Gate | Pre-NP-2 Baseline | Post-NP-2 Actual | Status |
|---|---|---|---|
| `M00` Geometry Authority | `NOT ACCEPTED` | `NOT ACCEPTED` | Preserved verbatim |
| `Gate Auth-2` | `CLOSED` | `CLOSED` | Preserved verbatim |
| `Gate Auth-3` | `CLOSED` | `CLOSED` | Preserved verbatim |
| `Gate Auth-4` | `CLOSED` | `CLOSED` | Preserved verbatim |
| `DEC-13 Stage 2` | `CLOSED` | `CLOSED` | Preserved verbatim |
| `P1-3` | `NOT AUTHORIZED` | `NOT AUTHORIZED` | Preserved verbatim |
| `M02` | `BLOCKED ON GATE AUTH-2` | `BLOCKED ON GATE AUTH-2` | Preserved verbatim |
| `AC-09` Physical Toile Validation | `PENDING` | `PENDING` | Preserved verbatim |
| `isProductionReady` | `false` | `false` | Preserved verbatim |
| `isCertified` | `false` | `false` | Preserved verbatim |
| `externalCadInteroperabilityVerified` | `false` | `false` | Preserved verbatim |
| `cutOffsetSynthesizedInTs` | `false` | `false` | Preserved verbatim |
| Payload v2 & Payload v3 schemas | Frozen (byte-for-byte) | Frozen (byte-for-byte) | Preserved verbatim |
| `WP-D` | Not authorized / Not started | Not authorized / Not started | Preserved verbatim |

---

## 2. Architectural & Compliance Invariants Verified

1. **Frozen Engineering & Governance Trees Unmodified:**
   - All 13 frozen roots (150 files) match pre-NP-2 baseline SHA-256 `30c7b3332e98ae1038143a8c8f8153f08e7d92da0dd297b7f6623ab87b2fef7a` identically.
   - M00 protected roots (`services/geometry-engine`, `packages/contracts`, `plan` — 57 files) match accepted baseline SHA-256 `df8cb4e81550951432ada8fa1641cc088d32950fcc06ba823689acc9a7ef17a2` identically.
2. **Legacy & Authoritative Shell Components Preserved Untouched:**
   - `src/features/fashion-studio/FashionStudio.tsx`: `40fcee5d2471dbe129febf93d7f82833e313c28120a5ce15001e0996e2cc4fa3` (unchanged)
   - `src/components/layout/PlatformTopBar.tsx`: `d5f4796fb3099cf44b873c75a31514703a6a5e573e28a0fd58a9a9c34aade22` (unchanged)
   - `src/components/layout/Header.tsx`: `8e0cfac5d8d679bd52634e702acf1b4851092387b813c92547eb7f347d158ced` (unchanged)
   - `src/features/production/ProductionOverview.tsx`: `4a4079a40ddfc3606cdc7e5c958cec544fe8d870f8314b4e2edd3e89284f60ca` (unchanged)
3. **Single Authoritative `ProductionPackagePanel` Mount:** Verified by both `ux1-dual-experience.test.ts` and `np2-shell-integration.test.ts` — mounted strictly inside `ProductionOverview.tsx`, never duplicated in `ProductionWorkspace.tsx`, `ProductionNavigatorDrawer.tsx`, `ProductionInspectorSection.tsx`, `VisualStudioShell.tsx`, `ContextualInspector.tsx`, or `CollapsibleBottomDock.tsx`.
4. **Designer Inspector Cleanliness:** `ContextualInspector.tsx` contains zero runtime references to `canonicalContentDigest`, `sha256`, or `SHA-256`.
5. **3D Proposal Preview Isolation:** Opt-in `Proposal Preview` in `Simulation3DWorkspace` is strictly advisory, displays an explicit provenance card + stale detection warning, never mutates canonical baseline geometry or `AC-09` state, and provides one-click deterministic `Return to Baseline`.
6. **Zero `SharedArrayBuffer` / COOP-COEP Dependency:** Verified via static code inspection test (`np2-shell-integration.test.ts`); Web Worker simulation transfers positions and telemetry via transferable `ArrayBuffer`s only.
