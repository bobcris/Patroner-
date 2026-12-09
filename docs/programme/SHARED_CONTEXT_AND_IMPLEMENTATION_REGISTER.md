# PATRONER — Shared Project Context, Design Exploration & Programme Implementation Register

**Programme Authority:** `AGENT 00 — PRINCIPAL ORCHESTRATOR`  
**Execution Model:** Coordinated Multi-Agent Workstream Architecture using **actual parallel tool batches** (concurrent reads, concurrent non-overlapping file edits, concurrent compilation/lint/test verification).  
**Environment Capability Disclosure:** Native subagent spawning is not available in this Google AI Studio runtime. Rather than simulating subagents or producing unbacked text reports, `AGENT 00` executes specialist work packages (`WP-01` through `WP-06`) across clean file-ownership boundaries with mandatory build, unit-test, TR-01 integrity, and live headless Chromium verification gates.

---

## 1. Authoritative Shared Project Context

### 1.1 Product & Architecture Topology
Patroner is a unified Fashion Design, Pattern Engineering, and Operational Governance web platform served by a single Express + Vite/React application (`server.ts`, port `3000`):
- **Four Canonical Authoring Workspaces** (`src/components/studio-shell/VisualStudioShell.tsx`): Creative Studio, Technical Pattern Studio, 3D Drape & Fit Studio, and Production Export — preserving all **3 independent authoring history stacks**.
- **Unified Administration Dashboard (`/admin/*`)** (`src/features/admin/`): Orthogonal administrative surface with PF-01/PF-02 server-side authentication (`Argon2id` + `TOTP MFA` + opaque HttpOnly cookies + CSRF header), multi-tenant organization context (`Cloud SQL PostgreSQL` + `patroner_app` least-privilege role + `19/19 FORCE RLS` tables), RBAC, break-glass grants, and operational consoles:
  1. `platform-overview` (`/admin`) — Executive Overview & Live Platform Status
  2. `dataset-atelier` (`/admin/dataset-atelier/*`) — 9-module PGQ-001 Ground-Truth Dataset Operational Hub
  3. `user-access` (`/admin/user-access`) — Identity, RBAC, Multi-Tenant Organizations, MFA & Break-Glass
  4. `ai-system-ops` (`/admin/ai-system-ops`) — Live AI Gateway Capabilities, Vision Limits & Runtime System Operations
  5. `governance-audit` (`/admin/governance-audit`) — Immutable Governance Gate Ledger & Live Security/Dataset Audit Stream
  6. `platform-config` (`/admin/platform-config`) — Active Organization Policies, Upload/Security Posture & Workspace Preferences
- **Dataset Atelier (`/admin/dataset-atelier/*`)**: 9 live operational sub-modules backed by `/api/v1/dataset-atelier/*` and PostgreSQL `FORCE RLS`:
  `graph-workspace` (default), `dataset-gallery`, `garment-registry`, `visual-capture-studio`, `technical-pattern-vault`, `annotation-workspace`, `review-adjudication`, `dataset-dashboard` (Overview, Intelligence & Integrity), and `benchmark-laboratory`.

### 1.2 Immutable Governance Invariants & Protected Boundaries
Every work package MUST preserve:
- `M00: NOT ACCEPTED` | `Gate Auth-2/3/4: CLOSED` | `DEC-13 Stage 2: CLOSED` | `P1-3: NOT AUTHORIZED`
- `M02: BLOCKED ON GATE AUTH-2` | `AC-09: PENDING` | `M04a: ACCEPTED` | `M04b: BLOCKED` | `WP-D: NOT AUTHORIZED / NOT STARTED`
- `isProductionReady: false` | `isCertified: false` | `externalCadInteroperabilityVerified: false` | `cutOffsetSynthesizedInTs: false`
- `Payload v2 / v3: FROZEN` | `3 Independent Authoring History Stacks: PRESERVED` | `OPP-2A: UNTOUCHED`
- **TR-01 Protected Paths:** `node scripts/verify-tr01-protected-paths.mjs` MUST pass with `200/200` (`violations: []`). Zero files created or modified inside frozen roots (`services/geometry-engine`, `packages/contracts`, `plan`, `src/engine/*`, `src/features/pattern-workspace/contracts`, `tools/m00-ts-bridge`, `artifacts/m00`).
- **Preserved CI & Documentation Files (Untouched):** `.github/workflows/m00-verification.yml`, `.github/workflows/pf02-postgresql-qualification.yml`, `bun.lock` (sole lockfile; never create `package-lock.json`), `OD-09`, `GE-06`, `PF-09`, and all three accepted PF-02 acceptance reports.
- **Zero-Fabrication Rule:** Never fabricate dataset counts, garment records, accuracy scores, CAD interoperability claims, or synthetic telemetry tickers. All operational metrics must come from live server endpoints or truthful empty-state calculations.

---

## 2. Three-Direction Visual & Interaction Exploration (`AGENT 02` & `AGENT 03`)

Before modifying visual styling or shared workspace primitives, three materially distinct design directions were evaluated for Patroner's Administration Dashboard and Dataset Atelier:

### Direction A — *Atelier Precision* (Warm Archival Light + Crisp Technical Graphite Dark)
- **Visual Language:** Warm archival parchment canvas (`#F5F4F0`) with pure paper surfaces (`#FFFFFF`), 1px architectural hairlines (`#D4D4D4`), deep charcoal navigation rail (`#151619`), paired with `studio-dark` calibrated neutral graphite (`#18191E` / `#23252B`).
- **Typography:** `Cormorant Garamond` for editorial workspace titles, `Plus Jakarta Sans` (replacing generic `Inter`) for high-legibility operational UI, `JetBrains Mono` with `tabular-nums` for IDs, SHA-256 digests, and counts.
- **Interaction Model:** 240–260px persistent sidebar + compact breadcrumb/command bar (`Cmd/Ctrl+K` quick jump across modules, garments, collections), zero static metadata pills (inline `·` dot-separated descriptors), paired `comfortable` / `compact` density modes, and non-blocking slide-over dossiers.
- **Strengths:** Honors Patroner's couture atelier heritage while delivering clinical precision for long technical review sessions and high-density tables; seamless continuity with `VisualStudioShell`.

### Direction B — *Clinical Lab Monochrome* (Ultra-High-Density Cold Slate)
- **Visual Language:** Cool blue-grey clinical surfaces (`#F1F5F9`), heavy data-grid lines, monospace-first headings, dark navy header bar.
- **Strengths:** Very high row density for large spreadsheets.
- **Trade-offs:** Feels detached from Patroner's garment/fashion domain; visually harsher during prolonged photography inspection in Evidence Studio and Dataset Gallery.

### Direction C — *Editorial Magazine Canvas* (Oversized Cards & Floating Sheets)
- **Visual Language:** Large generous card margins, drop-shadowed floating modules, oversized hero banners above tables, icon-heavy tiles.
- **Strengths:** Striking marketing-style first impression.
- **Trade-offs:** Wastes vertical viewport height above the fold, introduces nested-card clutter, degrades scan speed for dual-reviewer adjudication and audit log inspection.

### Comparative Evaluation Matrix (10 Dimensions)
| Dimension | Direction A (*Atelier Precision*) | Direction B (*Clinical Lab*) | Direction C (*Editorial Canvas*) |
|---|---|---|---|
| 1. Aesthetic Quality & Domain Fit | **9.5/10** — Authentic fashion engineering + archival authority | 7.5/10 — Generic lab feel | 8.0/10 — Editorial but low technical rigor |
| 2. Visual Hierarchy | **9.5/10** — Typographic scale + clean 1px hairlines | 8.5/10 — Uniform grid | 7.0/10 — Card noise |
| 3. Usability & Information Density | **9.5/10** — Comfortable + Compact toggle, full viewport use | 9.0/10 — Dense only | 6.0/10 — Excessive scroll |
| 4. Visual Craft & Zero-Pill Discipline | **9.5/10** — Inline dot metadata, tabular numerals | 8.5/10 — Clean | 6.5/10 — Heavy badge clutter |
| 5. Interactive Fluency | **9.5/10** — Command bar (`⌘K`), slide-over dossier, 1-click taxonomy | 8.0/10 — Keyboard heavy | 7.0/10 — Modal interruptions |
| 6. Accessibility (WCAG AA) | **9.5/10** — High contrast ink, visible focus rings, reduced motion | 9.0/10 — High contrast | 7.5/10 — Low contrast muted copy |
| 7. Technical Feasibility | **9.5/10** — Directly extends existing CSS tokens & shell | 8.5/10 — Requires theme fork | 7.0/10 — Layout rewrites |
| 8. Performance | **9.5/10** — Flat CSS borders, zero heavy blur/shadow stacks | 9.5/10 — Minimal CSS | 7.5/10 — Heavy shadow/repaint |
| 9. Maintainability | **9.5/10** — Shared `src/design-system/` primitives | 8.5/10 — Rigid | 7.0/10 — Bespoke cards |
| 10. Long-Term Scalability | **9.5/10** — Extensible registry + workspace tokens | 8.5/10 — Scales tables well | 6.5/10 — Breaks at high record counts |

**Selected Direction:** **Direction A — *Atelier Precision***, implemented across `src/index.css`, `index.html`, `src/design-system/`, `src/features/admin/`, and `src/features/dataset-atelier/`.

---

## 3. Programme Work Packages & Implementation Register

| WP | Lead Specialist Focus | Owned Files | Status | Verification Gate |
|---|---|---|---|---|
| **WP-01** | Core Stability, Design System & Shared Workspace Framework (`AGENT 03`, `AGENT 12`) | `index.html`, `src/index.css`, `src/state/interaction-contract.ts`, `src/components/studio-shell/VisualStudioShell.tsx`, `src/features/creative-studio/StudioVisualCanvas.tsx`, `src/features/pattern-workspace/PatternCadCanvas.tsx`, `src/features/pattern-workspace/PatternWorkspace.tsx`, `src/features/pattern-workspace/PatternLayerVisibilityPopover.tsx`, `src/design-system/workspace-primitives.tsx`, `src/design-system/workspace-preferences.ts`, `src/design-system/__tests__/workspace-and-shortcuts.test.ts` | **Verified** | Build + Lint + `node:test` + Live Browser (`keydown` crash-free) |
| **WP-02** | Backend System Operations API & Dev-Only Auth Bypass (`AGENT 04`, `AGENT 11`) | `server/admin/ops-router.ts`, `server.ts`, `server/auth/middleware.ts`, `server/auth/router.ts`, `src/services/admin/ops-client.ts`, `src/services/auth/client.ts`, `src/state/AuthSessionContext.tsx` | **Verified** | Live Cloud SQL PG 16 `FORCE RLS` + `41/41` server tests + fail-closed `production`/`test` guard verified |
| **WP-03** | Unified Administration Dashboard Expansion (`AGENT 04`, `AGENT 02`) | `src/features/admin/AiSystemOpsPage.tsx`, `src/features/admin/GovernanceAuditPage.tsx`, `src/features/admin/PlatformConfigPage.tsx`, `src/features/admin/AdminCommandBar.tsx`, `src/features/admin/admin-registry.ts`, `src/features/admin/AdminDashboardShell.tsx`, `src/features/admin/PlatformOverviewPage.tsx`, `src/features/admin/__tests__/admin-foundation.test.ts` | **Verified** | Build + Lint + `18/18` client tests + Live Chromium (`1440x900` Light/Dark + `390x844` Mobile) |
| **WP-04** | Dataset Atelier Graph Workspace, Gallery & Garment Registry Upgrades (`AGENT 05`, `AGENT 06`) | `src/features/dataset-atelier/graph/DatasetGraphWorkspace.tsx`, `src/features/dataset-atelier/gallery/DatasetGalleryView.tsx`, `src/features/dataset-atelier/registry/GarmentModalsAndRegistry.tsx` | **Verified** | Build + Lint + Live Chromium desktop & mobile responsive inspector verified |
| **WP-05** | Evidence Studio, Pattern Vault, Annotation, Adjudication & Dataset Intelligence (`AGENT 07`, `AGENT 08`, `AGENT 09`, `AGENT 10`) | `src/features/dataset-atelier/domain/intelligence.ts`, `src/features/dataset-atelier/__tests__/dataset-intelligence.test.ts`, `src/features/dataset-atelier/evidence/EvidenceStudioView.tsx`, `src/features/dataset-atelier/review/ReviewPipelineView.tsx`, `src/features/dataset-atelier/overview/DatasetOverviewAndLabView.tsx` | **Verified** | Build + Lint + `node:test` + Live Chromium `Overview & Integrity` verified |
| **WP-06** | Verification, TR-01 Integrity, Live Browser QA & Independent Review (`AGENT 12`, `AGENT 13`, `AGENT 14`) | Live verification via `compile_applet`, `lint_applet`, `node:test`, `verify-tr01-protected-paths.mjs`, `playwright-cli` | **Verified** | `200/200` TR-01 protected paths intact, `0` app console errors, `0` HTTP 4xx/5xx on admin flows |
| **WP-07** | Benchmark Stratification & Snapshot Diff Domain (`AGENT 10`, `AGENT 13`) | `src/features/dataset-atelier/domain/benchmark-ops.ts`, `src/features/dataset-atelier/__tests__/benchmark-ops.test.ts` | **Verified** | `21/21` client domain tests passing (`computeCategorySplitMatrix`, `proposeStratifiedPartitions`, `compareDatasetSnapshots`) |
| **WP-08** | 360° Garment Detail Dossier Slide-Over Drawer (`AGENT 05`, `AGENT 02`) | `src/features/dataset-atelier/registry/GarmentDossierDrawer.tsx`, `src/features/dataset-atelier/DatasetAtelierContext.tsx`, `src/features/dataset-atelier/DatasetAtelierWorkspace.tsx` | **Verified** | Live Chromium `1440x900` 5-tab inspection (`Overview`, `E1`, `E2`, `E3`, `History`), deep-links, inline split assignment |
| **WP-09** | Executive Overview Live Operational Activity Stream (`AGENT 04`, `AGENT 11`) | `src/features/admin/AdminDashboardShell.tsx`, `src/features/admin/PlatformOverviewPage.tsx` | **Verified** | Live PostgreSQL `SECURITY` + `DATASET` merged audit feed verified in Chromium alongside `Platform Governance Invariants` |
| **WP-10** | Garment Registry Collections, Multi-Select Batch Ops, Zero-Pill Gallery & PostgreSQL Append-Only Delete Guard (`AGENT 05`, `AGENT 06`, `AGENT 11`) | `src/features/dataset-atelier/registry/GarmentModalsAndRegistry.tsx`, `src/features/dataset-atelier/gallery/DatasetGalleryView.tsx`, `src/features/dataset-atelier/graph/DatasetGraphWorkspace.tsx`, `server/dataset-atelier/router.ts`, `server/dataset-atelier/postgres-repository.ts` | **Verified** | Collections strip, multi-select batch split/CSV bar, zero-pill E1/E2/E3 gallery cards, Graph Dossier button, PG `409 HISTORY_IMMUTABLE` guard |
| **WP-11** | Benchmark Laboratory Matrix & Evidence Studio Keyboard Lightbox (`AGENT 10`, `AGENT 07`) | `src/features/dataset-atelier/overview/DatasetOverviewAndLabView.tsx`, `src/features/dataset-atelier/evidence/EvidenceStudioView.tsx` | **Verified** | Live Chromium Category × Split Matrix, Stratified 60/20/20 proposal preview/apply, Snapshot Diff comparator, keyboard E1 Lightbox |
| **WP-12** | Workflow Ops Pure Domain & Unit Tests (`AGENT 09`, `AGENT 10`, `AGENT 13`) | `src/features/dataset-atelier/domain/workflow-ops.ts`, `src/features/dataset-atelier/__tests__/workflow-ops.test.ts` | **Verified** | `25/25` client domain tests passing (`computeReviewQueue`, `buildAcceptAllAgreedDecisions`, `computeGraphVisibilityFilter`, `computePatternVaultSummary`) |
| **WP-13** | Deep Semantic Graph Layer Filtering & Shortcuts (`AGENT 06`) | `src/features/dataset-atelier/graph/DatasetGraphWorkspace.tsx`, `src/features/dataset-atelier/DatasetAtelierContext.tsx` | **Verified** | Semantic layer filter strip (`Collections`, `E1`, `E2`, `E3`, `Adjudication`, `Governance`), double-click Garment → Dossier, `F`/`I` shortcuts, active-garment layout alignment |
| **WP-14** | Deep E2 Annotation & Adjudication Pipeline (`AGENT 09`) | `src/features/dataset-atelier/review/ReviewPipelineView.tsx` | **Verified** | Review Queue triage filters (`All`/`Ready`/`Awaiting`/`Unassigned`/`Locked`), `Accept All Agreed`, inline `Synthesize`, region pin manager & taxonomy field linking |
| **WP-15** | Deep Technical Pattern Vault Summary & Quick Search (`AGENT 08`) | `src/features/dataset-atelier/evidence/EvidenceStudioView.tsx` | **Verified** | 4-metric Authority & Integrity Summary Strip, live pattern search, SHA-256 copy & Dossier quick-peek |
| **WP-16** | Cross-Module Command Palette Quick Actions (`AGENT 02`, `AGENT 04`) | `src/features/admin/AdminCommandBar.tsx`, `src/features/admin/AdminDashboardShell.tsx` | **Verified** | Quick Actions (`Register Garment`, `Create Collection`, `Refresh AI Gateway`) & direct garment Dossier launch via `⌘K` |
| **WP-17** | Visual-First Couture Atelier UI/UX Transformation (`AGENT 03`, `AGENT 04`, `AGENT 05`) | `src/design-system/atelier-media.ts`, `src/design-system/atelier-visuals.tsx`, `src/assets/images/atelier_*.jpg`, `src/features/admin/PlatformOverviewPage.tsx`, `src/features/dataset-atelier/overview/DatasetOverviewAndLabView.tsx`, `src/features/dataset-atelier/graph/DatasetGraphNodes.tsx`, `src/features/dataset-atelier/gallery/DatasetGalleryView.tsx`, `src/features/dataset-atelier/evidence/EvidenceStudioView.tsx`, `src/features/dataset-atelier/review/ReviewPipelineView.tsx` | **Verified** | 4 generated Parisian couture studio visuals, architectural `RadialArcGauge`, 7 bespoke garment flat-sketch SVGs, `EvidenceTriadRing`, `PipelineFlowVisual`, `SplitDistributionBar`, zero-overlap live Chromium QA (`200/200` TR-01 protected paths intact) |

*All work packages (Wave 1 `WP-01..WP-06`, Wave 2 `WP-07..WP-11`, Wave 3 `WP-12..WP-16`, and Visual Atelier UI/UX `WP-17`) verified with `devAuthBypass` strictly locked to `false` in `production` and `test` modes (reversible in development via `PATRONER_DEV_DISABLE_AUTH=false`).*



