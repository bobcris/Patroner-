# PATRONER — LIVING PROJECT MONOGRAPH R5.17 — DEEPLY AUDITED, EXPANDED AND CONSOLIDATED MASTER

> **Document Classification:** Canonical Project Master Monograph — Living Reference Edition  
> **Edition:** `R5.17` (Superseding `v5.16 — Consolidated Master`, 05 November 2026, without overwriting or altering the immutable `v5.16` archive)  
> **Publication Date:** `02 December 2026`  
> **Task Authority:** `PATRONER-MONOGRAPH-AUDIT-R5.17-01`  
> **Governing Technical Authority:** `Patroner Architecture Correction Addendum v4.1` (as codified in Owner Mandate §1.2 and `plan/decisions/ADR-001` through `ADR-009`)  
> **Baseline Provenance:** `Patroner_v5.16_Master.pdf` (`42` pages, `652,516` bytes, SHA-256 `6e238c03b750dea230b80f7612342af1a6957e18fda3bfbd9d6183f20ddcdaf3`)

---

## Document Control & Evidence Governance

| Control Field | Canonical Record |
| :--- | :--- |
| **Document ID** | `PATRONER-MONOGRAPH-R5.17-MASTER` |
| **Edition Status** | `R5.17 — Deeply Audited, Expanded & Consolidated Master` (`VERIFIED SOURCE FACT`) |
| **Supersedes** | `Patroner_v5.16_Master.pdf` (05 November 2026; retained byte-for-byte in root archive) |
| **Parent Audit Package** | `docs/monograph/r5.17/audit/` (Forensic Audit Report, Content Inventory, Source Reconciliation Register, Expansion Blueprint) |
| **Architecture Authority** | `Patroner Architecture Correction Addendum v4.1` & `plan/decisions/ADR-001`–`ADR-009` (`ARCHITECTURE DECISION`) |
| **Program Governance Posture** | `M00: NOT ACCEPTED`; `Gate Auth-2/3/4: CLOSED`; `DEC-13 Stage 2: CLOSED`; `P1-3: NOT AUTHORIZED`; `M02: BLOCKED ON GATE AUTH-2`; `M04a: ACCEPTED`; `M04b: BLOCKED` (`VERIFIED SOURCE FACT`) |
| **Engineering Readiness Flags** | `isProductionReady: false`; `isCertified: false`; `externalCadInteroperabilityVerified: false`; `cutOffsetSynthesizedInTs: false` (`VERIFIED SOURCE FACT`) |
| **External Research Baseline** | 7 retained regulatory/platform citations (`[R1]`–`[R7]`) + 16 new dated primary technical/regulatory sources (`[R8]`–`[R23]`) (`EXTERNAL RESEARCH FINDING`) |
| **Visual Architecture Suite** | 11 status-coded inline architecture & system diagrams (`D01`–`D11`), also published in full-scale companion `Patroner_R5.17_Architecture_and_System_Map.pdf` |
| **Unresolved Source Gaps** | 7 documented source gaps (including v5.16 Dossier 02/04 gap, 3-way repository dossier numbering divergence, absent standalone PDFs, `PGQ-001` at `0/70` real images, missing `package-lock.json`) — zero fabricated content |

### Standardized 9-Class Evidence Taxonomy

Every consequential technical, commercial, operational, and governance statement in `R5.17` is governed by a strict nine-class evidentiary taxonomy. Readers, investors, enterprise partners, and engineers must interpret every claim strictly within its declared class:

| Evidence Label | Operational Meaning & Evidentiary Standard |
| :--- | :--- |
| **`VERIFIED SOURCE FACT`** | Directly confirmed in `Patroner_v5.16_Master.pdf`, repository artifacts (`plan/`, `M00_EVIDENCE_RECONCILIATION_REPORT.md`, `TR-01-INC-06`), or immutable governance invariants. |
| **`PROJECT-REPORTED RESULT`** | Reported from internal Patroner engineering cycles (e.g., `PATRONER-DA-MASTER-01` Dataset Atelier implementation and test counts) that has NOT yet undergone independent third-party audit or physical qualification. |
| **`INDEPENDENTLY VERIFIED RESULT`** | Mechanically re-verified during this audit cycle (e.g., `Patroner_v5.16_Master.pdf` SHA-256, `200/200` protected-path verification, file integrity checks). |
| **`EXTERNAL RESEARCH FINDING`** | Grounded in dated primary peer-reviewed literature, ISO/ASTM standards, enacted EU legislation, or primary industry disclosures (`[R1]`–`[R23]`). |
| **`ARCHITECTURE DECISION`** | Binding design rule established by `Patroner Architecture Correction Addendum v4.1`, `ADR-001`–`ADR-009`, or canonical `v5.16` governance policies. |
| **`PROPOSED ARCHITECTURE`** | Detailed R5.17 technical, operational, or product specification designed for future phased execution; NOT yet built or authorized unless explicitly gated. |
| **`STRATEGIC HYPOTHESIS`** | Logical commercial, competitive, or network-effect thesis that requires real-world market validation before being cited as proven economics. |
| **`OPEN DECISION`** | Unresolved strategic, architectural, legal, or commercial choice formally logged in Chapter 19 (`DEC-01`–`DEC-13`, `v5.16` open items, Dataset Atelier items). |
| **`IMPLEMENTATION STATUS`** | Explicit factual statement distinguishing what exists in the current workspace prototype from what exists only as target architecture. |

---

## Executive Synthesis: What Changed in R5.17 and Why It Matters

`Patroner_v5.16_Master.pdf` (42 pages, 05 November 2026) established an unusually disciplined strategic constitution for Patroner: Platform Neutrality, prohibited-claim honesty, eight non-combinable financial definitions, and gate-controlled progression (`VERIFIED SOURCE FACT`). However, a forensic audit of all 42 pages identified six structural limitations that prevented `v5.16` from serving as a complete engineering, investment, and operational master reference: (1) zero architectural or operational diagrams across 42 pages; (2) an unnumbered table of contents; (3) incomplete reconciliation with `Patroner Architecture Correction Addendum v4.1` and `ADR-001`–`ADR-009` (the authoritative Python vs. Next.js system split); (4) an acutely compressed 19-line Chapter 11 omitting Dataset Atelier (`PATRONER-DA-MASTER-01`) and `TR-01-INC-06`; (5) absence of primary technical literature (`[R8]`–`[R23]`) covering parametric CAD, 3D cloth mechanics, EU ESPR/DPP, and EU AI Act Article 50; and (6) condensed treatments of the 12 Revenue Families, Network Effects, Capital Architecture, Phases A–G, and the 3-way repository dossier numbering divergence.

`R5.17` resolves all six limitations while preserving **100% of `v5.16`'s core policies, role boundaries, financial discipline, prohibited-claim guardrails, unresolved gap disclosures, and all 18 Immutable Governance Invariants without modification or dilution.**

---

# PART I — STRATEGIC FOUNDATION

## Chapter 01 — Executive Overview & Company Identity

### 1.1 Why Patroner Exists: The Structural Fracture of Global Fashion

Global apparel is one of the world's largest manufacturing and consumer industries, yet its digital infrastructure remains fractured across incompatible silos (`VERIFIED SOURCE FACT`; `EXTERNAL RESEARCH FINDING` `[R23]`):

1. **Ideation is disconnected from manufacturability.** Generative visual AI tools produce alluring garment imagery that cannot be parsed into valid seam topology, grainlines, fabric drape mechanics, or ASTM D6673-compliant 2D sewing patterns (`EXTERNAL RESEARCH FINDING` `[R8]`, `[R9]`, `[R11]`).
2. **Engineering is trapped inside legacy desktop silos.** Industrial 2D CAD systems (Gerber AccuMark, Lectra Modaris, Optitex) and 3D drape suites (CLO 3D, Browzwear VStitcher) require specialized technical operators and rarely connect directly to consumer personalization, brand venture workflows, or multi-factory digital traceability (`VERIFIED SOURCE FACT`; `EXTERNAL RESEARCH FINDING` `[R17]`).
3. **Fit uncertainty drives structural economic and environmental waste.** Industry reporting notes e-commerce fashion return rates exceeding 24% across major markets, overwhelmingly driven by sizing inconsistency and fit uncertainty, while fragmented enterprise data architectures prevent roughly 90% of corporate fashion AI pilots from scaling beyond isolated proofs of concept (`EXTERNAL RESEARCH FINDING` `[R23]` — strictly contextual industry signal, never extrapolated into Patroner forecasts).
4. **Regulatory transparency is becoming mandatory.** Under EU Regulation 2024/1781 (ESPR), large-enterprise destruction of unsold consumer apparel and footwear becomes prohibited from 19 July 2026 and the central EU Digital Product Passport (DPP) Registry goes live on 20 July 2026, ahead of the Textiles Delegated Act (`EXTERNAL RESEARCH FINDING` `[R21]`). Fashion brands increasingly need structured, revision-controlled digital product records from concept through shop floor.

Patroner exists to bridge this divide by building a unified **fashion technology, garment engineering, brand creation, manufacturing coordination, and commerce ecosystem** anchored on one principle: **visual imagination and deterministic garment engineering must operate inside the same structured Fashion World Model, without ever confusing visual plausibility for manufacturing proof** (`ARCHITECTURE DECISION`; `VERIFIED SOURCE FACT`).

### 1.2 Dual Mission & Canonical Company Identity

Patroner is neither a standalone AI image generator, nor a pure CAD plugin, nor an uncurated print-on-demand marketplace (`VERIFIED SOURCE FACT`). It is structured around a dual long-term mission:

- **For Consumers, Creators, and Emerging Brands:** Lower the barrier from fashion inspiration to personalized visualization, structured brand creation, and—only once engineering and manufacturing gates are passed—real physical garments (`VERIFIED SOURCE FACT`).
- **For Professional Designers, Patternmakers, Brands, and Factories:** Provide an auditable, deterministic, revision-controlled garment engineering and realization spine that connects parametric geometry, physical material mechanics, fit evidence, and production release without sacrificing industrial precision (`ARCHITECTURE DECISION`; `PROPOSED ARCHITECTURE`).

### 1.3 The 11 Integrated Domains of the Patroner Fashion Economy

To make Patroner's full long-term ambition legible without collapsing build sequence, `R5.17` organizes the ecosystem into **11 interconnected operational domains** governed by strict neutrality and qualification boundaries (`VERIFIED SOURCE FACT` expanded in `R5.17` as `PROPOSED ARCHITECTURE`):

| # | Ecosystem Domain | Primary Participants | Core Capability Scope | Current Status (`02 Dec 2026`) |
| :---: | :--- | :--- | :--- | :--- |
| **01** | **Consumer Fashion Studio** | Consumers, Style Explorers | Interactive moodboards, style exploration, guided wardrobe concepts, visual editing | Prototype UI (`IMPLEMENTATION STATUS`) |
| **02** | **AI Fashion Creation** | Consumers, Creators, Designers | Multimodal garment interpretation, text/sketch/reference ideation, structured proposal drafting | Early prototype; `M04a ACCEPTED`, `M04b BLOCKED` (`VERIFIED SOURCE FACT`) |
| **03** | **Personalization & Virtual Try-On** | Consumers, Brand Shoppers | Body-aware fit visualization, styling adaptation, explicitly gated fit-confidence disclosures | Target / `PROPOSED ARCHITECTURE` |
| **04** | **Professional Design & Engineering** | Technical Designers, Patternmakers | Parametric 2D pattern architecture, seam/notch/allowance integrity, ASTM D6673 DXF-AAMA, grading | Protected baseline + target Python engine (`ARCHITECTURE DECISION`) |
| **05** | **3D Garment & Physical Simulation** | Patternmakers, 3D Artists, QA | Physics-informed drape, strain/pressure visualization, calibrated KES-F/FAST fabric parameters | Target / `PROPOSED ARCHITECTURE` (`isCertified: false`) |
| **06** | **Brand Studio** | Emerging & Established Brands | 15-stage venture workflow from brand identity and capsule architecture to commercialization | Target / `PROPOSED ARCHITECTURE` |
| **07** | **Creator & Celebrity Ventures** | Creators, Talent, Agencies | Structured co-branded capsules, authenticity-compliant launches, licensing & royalty splits | Target / `PROPOSED ARCHITECTURE` |
| **08** | **Patroner-Owned Label** | Patroner Merchandising Team | Reference house brand testing full stack end-to-end under strict Neutrality Firewall isolation | Target / `PROPOSED ARCHITECTURE` (strictly isolated) |
| **09** | **Manufacturing Network** | Sampling Ateliers, Micro-Factories, Cut-Make-Trim (CMT) Partners | Qualified sampling, short-run & batch manufacturing, shop-floor QR/DPP traceability | Target / `PROPOSED ARCHITECTURE` (zero confirmed factory contracts) |
| **10** | **Marketplace & Commerce** | Shoppers, Brands, Creators | Multi-model commerce (direct, managed, marketplace, bespoke) with non-combinable financial ledgers | Target / `PROPOSED ARCHITECTURE` |
| **11** | **Professional & Enterprise Services** | Fashion Houses, PLM Teams, Research Partners | Enterprise API access, private data governance, Dataset Atelier licensing, managed migration | Target / `PROPOSED ARCHITECTURE`; Dataset Atelier internal module reported (`PROJECT-REPORTED RESULT`) |

<!-- DIAGRAM:D01 -->

### 1.4 Strategic Scope Boundaries (What Patroner Refuses to Become)

Preserving `v5.16`'s discipline (`VERIFIED SOURCE FACT`), Patroner explicitly rejects four value-destroying shortcuts:
1. **No "AI-generated CAD" misrepresentation:** Unvalidated neural outputs are never emitted as factory-ready patterns (`ARCHITECTURE DECISION`; `ADR-004`).
2. **No spam-driven creator marketing:** Patroner refuses undisclosed synthetic endorsements or automated content farms (`VERIFIED SOURCE FACT` `[R1]`–`[R4]`, `[R22]`).
3. **No predatory private-label data harvesting:** Patroner Own Label is structurally barred from inspecting non-public third-party brand data (`ARCHITECTURE DECISION`).
4. **No premature multi-domain launch:** Having an 11-domain north star does NOT authorize building all 11 simultaneously; execution remains strictly gated by Phases A–G and engineering milestones `M00`–`M10` (`VERIFIED SOURCE FACT`).

---

## Chapter 02 — Core Platform Philosophy, Role Boundaries & Platform Neutrality

### 2.1 First-Principles Philosophy

Five institutional principles govern every product, architectural, and commercial decision (`VERIFIED SOURCE FACT`):

1. **Deterministic Authority Over Probabilistic Creativity:** AI accelerates exploration and structured proposal generation; deterministic mathematical engines and physical evidence own geometry, tolerances, and release authority (`ARCHITECTURE DECISION`).
2. **Explicit Uncertainty Over False Precision:** Whenever a measurement, fiber composition, fit score, or manufacturing tolerance cannot be proven from evidence, the interface must state that boundary explicitly (`VERIFIED SOURCE FACT`).
3. **Revision Integrity Over Ephemeral Files:** Every design decision, pattern edit, material swap, and sample fitting is tracked inside a versioned, auditable revision graph rather than scattered desktop files (`ARCHITECTURE DECISION`; `ADR-002`).
4. **Evidence-Gated Commercial Claims:** Marketing copy, investor materials, and product badges may never outrun technical gate closure (`VERIFIED SOURCE FACT`).
5. **Institutional Platform Neutrality:** Third-party creators, brands, and manufacturers will only trust Patroner's engineering and commerce rails if their intellectual property and commercial telemetry are verifiably isolated from Patroner's own merchandising activities (`ARCHITECTURE DECISION`).

### 2.2 The 10-Role Ecosystem & IP Ownership Boundary Matrix

Expanding `v5.16`'s role model (`VERIFIED SOURCE FACT`), `R5.17` specifies explicit creation rights, IP ownership, data visibility, and platform neutrality obligations across all 10 ecosystem roles (`ARCHITECTURE DECISION` / `PROPOSED ARCHITECTURE`):

| # | Ecosystem Role | Primary Platform Scope | IP Ownership Default | Confidential Data Protection | Neutrality Constraint |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | **Consumer / Shopper** | Consumer Studio, Try-On, Marketplace | Retains personal measurements & private custom style prompts | Body measurements & photos strictly private, consent-scoped (`[R5]`) | Zero unauthorized cross-brand behavioral resale |
| **2** | **Independent Creator / Stylist** | AI Studio, Creator Ventures, Capsule Merchandising | Owns original creative direction & brand marks per venture agreement | Draft collections & audience conversion metrics isolated | Protected from Own Label trend-copying |
| **3** | **Fashion Designer** | Professional Studio, Technical Briefs | Designer/Client owns garment design & colorway IP | Unreleased sketches, tech packs, & BOMs tenant-isolated | Zero training reuse without explicit opt-in contract |
| **4** | **Patternmaker / Technical Engineer** | Deterministic CAD, Grading, Simulation QA | Client/Employer owns bespoke pattern IP; Patroner owns base parametric kernel | Proprietary block libraries & grading rules strictly tenant-scoped | Cannot be leaked to competing brands or Own Label |
| **5** | **Brand Owner (SMB / Emerging / Enterprise)** | Brand Studio, Supply Coordination, Marketplace | Brand owns trademarks, collections, customer lists, & approved patterns | SKU margin, sell-through, supplier pricing, & return telemetry sealed | **Hard Neutrality Firewall** against Patroner Own Label |
| **6** | **Celebrity / Talent Partner** | Managed Creator & Celebrity Ventures | Governed by bespoke licensing/co-ownership contract | Audience analytics & royalty ledgers isolated | Mandatory commercial & synthetic disclosure (`[R1]`, `[R22]`) |
| **7** | **Sampling Atelier / Pattern Bureau** | Physical Proto-Sampling, Fit Verification | Retains atelier process know-how; delivers physical/evidence artifacts to Brand | Capacity schedules & quote rates isolated per tender | Fair non-discriminatory order routing |
| **8** | **Manufacturing Partner (Micro-Factory / CMT)** | Qualified Production, QA, Traceability | Factory owns shop-floor tooling; Brand owns garment spec | Cost sheets, machine capacity, & defect logs confidential | Standardized SLA & evidence-based scorecards |
| **9** | **Patroner Own Label (House Brand)** | Reference Apparel Line (Strictly Ring-Fenced) | Patroner owns Own Label IP | Operates strictly on its own tenant partition & public market data | **ZERO access** to third-party tenant designs, patterns, BOMs, or sales |
| **10** | **Patroner Platform Operator & Governance Admin** | Central Admin Dashboard (`AD-01`), Dataset Atelier, Trust & Safety | Patroner owns core software, World Model schema, & rights-cleared `PGQ` datasets | Least-privilege RBAC & immutable audit logs (Target; not yet built) | Subject to independent neutrality & security audit prior to Phase D |

### 2.3 Platform Neutrality Firewall Enforcement Architecture

Platform Neutrality is a structural contract, not a slogan (`ARCHITECTURE DECISION`). Before Patroner Own Label launches commercially alongside third-party brands (Appendix F Gate 9), Patroner must enforce four technical and organizational controls (`PROPOSED ARCHITECTURE`):
1. **Logical & Cryptographic Tenant Isolation:** Own Label executes inside a standard tenant namespace with zero elevated database or analytics read permissions across third-party brand schemas (`DEC-01`, `DEC-04`).
2. **Training-Data Opt-In Segregation:** Third-party tenant designs, pattern blocks, BOMs, and factory defect records are excluded by default from shared AI model training unless governed by an explicit, separate, revocable licensing agreement.
3. **Organizational Reporting Firewall:** Own Label merchandising personnel hold no administrative access to Central Administration Dashboard (`AD-01`) tenant telemetry or Dataset Atelier private client partitions.
4. **Immutable Audit Trail:** Every cross-tenant administrative support read requires explicit tenant ticket authorization and writes to an append-only audit log reviewed quarterly.

---

## Chapter 03 — Strategic Pillars & Competitive Moat Thesis

### 3.1 The Nine Strategic Pillars

`R5.17` preserves all nine strategic pillars established in `v5.16` (`VERIFIED SOURCE FACT`), while explicitly distinguishing architectural commitments from unverified competitive moat hypotheses:

| Pillar | Core Mandate | Evidence Classification | Dependency / Qualification Gate |
| :---: | :--- | :--- | :--- |
| **P1 — Unified Fashion World Model** | Represent garment intent, pattern topology, materials, body semantics, simulation, and production states in one versioned object graph. | `ARCHITECTURE DECISION` (`ADR-002`) | Vertical slice proof (`M00`–`M02`) |
| **P2 — AI-to-Deterministic Compilation** | Route multimodal/generative AI into typed, schema-validated parametric programs compiled by deterministic geometry engines—never raw unvalidated vectors. | `ARCHITECTURE DECISION` (`ADR-004`, `[R8]`, `[R13]`) | `M04a` done; `M04b` & CAD proof pending |
| **P3 — Evidence-Gated Realization** | Enforce an 8-state realization lifecycle backed by an 8-layer technical evidence matrix before any garment enters commercial production. | `ARCHITECTURE DECISION` | Gates 3, 4, 6 (App. F) |
| **P4 — Calibrated Physical & Fit Credibility** | Ground cloth simulation and fit guidance in measurable textile physics (KES-F/FAST `[R17]`) and honest uncertainty bounds rather than synthetic visual gloss. | `PROPOSED ARCHITECTURE` (`[R15]`, `[R17]`) | Gate 5 (Physical correlation proof) |
| **P5 — Structured Rights-Cleared Datasets** | Build proprietary, human-reviewed, provenance-tracked garment benchmarks (`PGQ-001` via Dataset Atelier) enforcing strict `E1`/`E2`/`E3` separation. | `PROJECT-REPORTED RESULT` (tooling) / `OPEN DECISION` (data acquisition) | `M04b` (`PGQ-001` 70/70 garments) |
| **P6 — End-to-End Brand Studio Rails** | Compress brand venture execution from concept through sampling, merchandising, and commerce via a 15-stage structured operating system. | `PROPOSED ARCHITECTURE` | Phase C–D readiness |
| **P7 — Neutral Multi-Model Commerce** | Support Direct, Managed, Marketplace, and Bespoke merchant flows with non-combinable financial accounting and strict Platform Neutrality. | `ARCHITECTURE DECISION` | Gates 8, 9, 10 (App. F) |
| **P8 — Qualified Manufacturing & Traceability** | Connect digital release packages to vetted ateliers/factories with shop-floor scan events ready for EU ESPR Digital Product Passports (`[R21]`). | `PROPOSED ARCHITECTURE` | Gate 6 & Phase E |
| **P9 — Institutional Trust & Regulatory Readiness** | Embed GDPR (`[R5]`), NIST SP 800-63-4 (`[R6]`), EU DSA (`[R7]`), ESPR (`[R21]`), and EU AI Act Art. 50 (`[R22]`) into platform architecture early. | `ARCHITECTURE DECISION` / `EXTERNAL RESEARCH FINDING` | Gate 11 & pre-commercial security audit |

### 3.2 Competitive Moat Thesis (Explicitly Hypothesis-Labeled)

Patroner's long-term defensibility thesis rests on **compounding vertical integration between deterministic engineering truth and closed-loop physical production evidence** (`STRATEGIC HYPOTHESIS`). Specifically:

- **Hypothesis M1 (Engineering-Grounded Data Moat):** Standalone visual AI apps collect likes and image prompts, whereas legacy CAD tools rarely observe downstream consumer fit returns. If Patroner connects parametric patterns (`E3`), physical textile specs, atelier sample adjustments, and real garment returns inside a rights-cleared feedback loop, it could accumulate a structured dataset no pure-AI or pure-CAD competitor possesses (`STRATEGIC HYPOTHESIS` — currently **0% proven**, as `PGQ-001` stands at `0/70` garments).
- **Hypothesis M2 (Workflow Switching Cost via Revision Graph):** Once a brand manages its canonical garment recipes, graded block libraries, factory BOMs, and DPP compliance records inside Patroner's revision graph, migrating away incurs substantial operational re-validation cost (`STRATEGIC HYPOTHESIS`).
- **Hypothesis M3 (Trust Advantage Under Regulation):** Brands facing EU ESPR DPP compliance (2026–2029 `[R21]`) and EU AI Act synthetic-content marking (`[R22]`) will prefer auditable infrastructure over opaque generative tools (`STRATEGIC HYPOTHESIS`).

*Critical Discipline:* None of M1, M2, or M3 may be represented to investors or customers as already achieved. They are testable hypotheses that only materialize after Phases B–E produce verified physical garments and longitudinal evidence.

---

## Chapter 04 — Market Context & Competitive Landscape

### 4.1 Macro-Structural Shifts Shaping Fashion Technology (2025–2029)

Primary peer-reviewed research and enacted legislation establish four concrete structural shifts relevant to Patroner (`EXTERNAL RESEARCH FINDING`):

1. **Shift from Pixel Generation to Programmatic Pattern Synthesis:** Academic breakthroughs between 2023 and 2025 confirm that raw neural coordinate generation struggles with topological consistency and sewing seam integrity. `GarmentCode` (`[R8]`, SIGGRAPH Asia 2023) introduced a component-oriented Python DSL (`PyGarment`) for parametric sewing patterns; `SewFormer` (`[R11]`, SIGGRAPH Asia 2023) and `DressCode` (`[R12]`, SIGGRAPH/CVPR 2024) demonstrated multimodal neural pattern generation with limited topology generalization; and `Design2GarmentCode` (`[R13]`, CVPR 2025), `ChatGarment` (`[R14]`, CVPR 2025), and `AIpparel` (`[R14]`, CVPR 2025 Highlight) decisively pivoted toward **Large Multimodal Models emitting structured DSL/JSON programs compiled into deterministic sewing patterns**. This independent academic trajectory strongly validates Patroner's `ADR-004` architectural decision (`EXTERNAL RESEARCH FINDING`; `ARCHITECTURE DECISION`).
2. **High-Fidelity Physics & Body Modeling Maturation:** Codimensional Incremental Potential Contact (`C-IPC`, `[R15]`, SIGGRAPH 2021) established thickness-aware, penetration-free anisotropic cloth simulation, while `SMPL-X` (`[R16]`, CVPR 2019) standardized expressive parametric human bodies and `ISO 8559-1/-2` (`[R10]`) governs anthropometric size definitions. Yet translating physical textiles into simulation parameters still requires calibrated testing via `Kawabata KES-F` or `CSIRO FAST` (`[R17]`)—a bottleneck most consumer apps ignore.
3. **Dataset Provenance vs. Synthetic-Only Limits:** Public benchmarks like `DeepFashion2` (`[R18]`, CVPR 2019; ~491K images) provide visual detection labels without CAD engineering truth, whereas `GarmentCodeData` (`[R19]`, ECCV 2024; ~115K synthetic 3D garments) provides synthetic patterns without physical fabric wear/construction verification. Following `Datasheets for Datasets` (`[R20]`, CACM 2021), defensible AI fashion evaluation requires explicit real-vs-synthetic separation—precisely the architecture Patroner is building in Dataset Atelier (`Ch. 11`).
4. **Binding Regulatory Enforcement Window (2025–2029):** Enacted EU regulations—ESPR (`[R21]`: unsold apparel destruction ban 19 Jul 2026; DPP Registry live 20 Jul 2026; Textiles Delegated Act indicative Q4 2027) and the EU AI Act (`[R22]`: GPAI 2 Aug 2025; Article 50 machine-readable synthetic-content disclosure 2 Aug 2026 / transitional deadline 2 Dec 2026; Annex III high-risk 2 Dec 2027)—create concrete compliance demand for provenance-first fashion platforms (`EXTERNAL RESEARCH FINDING`).

### 4.2 The 14-Category Competitive Landscape

Preserving and deepening `v5.16`'s 14-category taxonomy (`VERIFIED SOURCE FACT`), Patroner competes across—and seeks to bridge—fourteen distinct market categories:

| # | Competitive Category | Representative Archetypes | Core Strength | Structural Gap Patroner Targets |
| :---: | :--- | :--- | :--- | :--- |
| **01** | **General Generative Image AI** | Midjourney, Adobe Firefly, Flux | Rapid visual inspiration & moodboards | Zero garment topology, seam continuity, or pattern geometry (`[R13]`) |
| **02** | **Fashion-Specific Visual AI Apps** | Cala, NewArc, Raspberry AI | Fashion-tuned ideation & colorway rendering | Outputs pixels, not deterministic graded CAD or physical simulation |
| **03** | **Legacy Industrial 2D Apparel CAD** | Gerber AccuMark, Lectra Modaris, Optitex | Factory-proven ASTM D6673 (`[R9]`) cutting & marker workflows | Desktop-bound, steep specialist learning curve, disconnected from AI/commerce |
| **04** | **3D Garment & Drape Suites** | CLO 3D, Browzwear VStitcher, Style3D | High-craft 3D visualization & fabric library tuning | Specialist operator bottleneck; not consumer commerce or brand-venture OS |
| **05** | **Parametric & Academic Pattern Systems** | GarmentCode (`[R8]`), Seamly2D | Open/programmatic parametric pattern logic | Research or hobbyist tooling; lacks commercial PLM, QC, and manufacturing network |
| **06** | **Virtual Try-On (VTO) Point Solutions** | Pixel-warping VTO & avatar overlays | Fast e-commerce preview overlays | Visually deceptive fit claims lacking pattern-level tension/ease mechanics |
| **07** | **Apparel PLM & Tech-Pack Platforms** | Centric PLM, Backbone, Techpacker | Enterprise workflow & BOM documentation | Passive document containers; no integrated parametric CAD/AI engine |
| **08** | **Print-on-Demand (POD) & Blank Merch** | Printful, Printify, Gelato | Instant creator fulfillment on stock blanks | Limited to surface graphics on commodity blanks; zero bespoke cut-and-sew |
| **09** | **On-Demand & Micro-Factory Platforms** | Resonance, Unspun, specialized CMT networks | Physical short-run apparel manufacturing | Narrow product silhouettes or closed proprietary ecosystems |
| **10** | **Digital Fashion & Avatar Marketplaces** | DressX, Roblox/Unreal garment stores | Purely digital collectibles & gaming skins | Unmanufacturable meshes disconnected from physical apparel supply chains |
| **11** | **B2B Sourcing & Factory Marketplaces** | Alibaba, Maker's Row, Pietra | Supplier discovery & contract manufacturing quotes | Unstandardized tech packs lead to high sampling iteration and defect rates |
| **12** | **Creator Commerce & Storefront Tools** | Shopify, Fourthwall, Spring | Polished storefront & checkout infrastructure | Zero product engineering, pattern drafting, or cut-and-sew realization spine |
| **13** | **Luxury & Multi-Brand Marketplaces** | Farfetch, SSENSE, Zalando | High consumer demand & editorial curation | Zero upstream design-to-production infrastructure; high fit-return burden (`[R23]`) |
| **14** | **Direct-to-Consumer (DTC) House Brands** | Vertically integrated digital apparel labels | Brand storytelling & tight merchandising | Single-brand operating model; cannot scale neutral multi-brand software rails |

*Market-Sizing Discipline:* Consistent with Patroner's zero-fabrication rule, `R5.17` deliberately omits unverified TAM/SAM/SOM estimates or projected market share figures until primary bottom-up customer discovery and pricing experiments are executed (Chapter 19 Research Track R-11).

---

## Chapter 05 — Brand Positioning, Messaging Architecture & Prohibited Claims

### 5.1 Core Brand Positioning

Patroner positions itself with quiet, industrial-luxury authority: **serious fashion engineering meets elevated creative clarity** (`VERIFIED SOURCE FACT`). Its voice is precise, transparent, and craft-respectful—never hyperbolic "AI magic" marketing.

### 5.2 Seven-Audience Positioning Architecture

Preserving `v5.16`'s seven audience tracks (`VERIFIED SOURCE FACT`) and mapping each to permissible current claims vs. gated future claims:

| # | Target Audience | Core Value Proposition (Target State) | Permissible Claim Today (`02 Dec 2026`) | Strictly Gated Until Closure |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Consumers & Style Explorers** | Explore fashion concepts interactively with transparent guidance from vision to real garment options | Interactive visual concept studio & structured garment interpretation prototype | Personalized fit guarantees, certified virtual try-on, direct bespoke fulfillment |
| **2** | **Independent Designers & Patternmakers** | Structured revision control linking creative intent to deterministic CAD and technical evidence | Architectural vision & protected deterministic geometry baseline under qualification | "Production-ready CAD export", "verified Gerber/Lectra DXF interoperability" |
| **3** | **Emerging & Independent Brands** | End-to-end Brand Studio rails reducing sampling friction and preserving full IP sovereignty | Structured platform blueprint with binding Platform Neutrality commitment | Live 15-stage Brand Studio production execution & guaranteed sampling lead times |
| **4** | **Creators & Talent Partners** | Co-create authentic, cut-and-sew collections rather than disposable blank merch | Planned venture framework governed by strict commercial & AI disclosure rules | Live creator venture onboarding, revenue-share payouts, or automated fulfillment |
| **5** | **Sampling Ateliers & Factories** | Cleaner, ambiguity-free technical release packages and auditable shop-floor traceability | Proposed realization evidence framework & manufacturing network specification | Active factory routing volume, automated CAM integration, or guaranteed order flow |
| **6** | **Enterprise Fashion Houses & PLM Teams** | Auditable World Model, rights-cleared benchmark governance (Dataset Atelier), and ESPR/DPP readiness | Internal Dataset Atelier tooling (`PROJECT-REPORTED RESULT`) & Addendum v4.1 architecture | Enterprise SLA, SOC 2 / ISO 27001 certification, multi-tenant production API |
| **7** | **Institutional Investors & Strategic Partners** | Disciplined, evidence-gated platform tackling fashion's ideation-to-manufacturing structural fracture | Transparent architecture, verified governance invariants, honest gap & risk disclosure | Proven unit economics, GMV/ARR run-rates, or confirmed commercial partnerships |

### 5.3 Mandatory Prohibited Claims Guardrail & Lifting Gates

The following claims remain **strictly prohibited** across all external decks, websites, product UIs, sales collateral, and public statements until the exact corresponding Appendix F gate closes (`VERIFIED SOURCE FACT` — preserved verbatim in spirit and expanded with explicit gate triggers):

| Prohibited Claim | Why Currently Prohibited (`02 Dec 2026`) | Mandatory Lifting Gate (Appendix F) |
| :--- | :--- | :--- |
| **"Production-ready CAD" / "Factory-ready patterns"** | `isProductionReady: false`; `cutOffsetSynthesizedInTs: false`; `M00: NOT ACCEPTED` | Gate 3 (Deterministic CAD Kernel) + Gate 4 (External CAD Interop) |
| **"Verified Gerber / Lectra / Optitex / CLO DXF interoperability"** | `externalCadInteroperabilityVerified: false`; zero multi-vendor physical cut verification | Gate 4 (`externalCadInteroperabilityVerified: true` via external bench test) |
| **"Certified physical fit" / "Scientifically validated cloth simulation"** | `isCertified: false`; zero KES-F/FAST physical garment correlation studies completed | Gate 5 (Physical Sample Correlation & Fit Error Bound Verification) |
| **"Benchmark-proven / SOTA Fashion Vision AI"** | `M04b: BLOCKED`; `PGQ-001` has `0/70` real authorized garments; zero live benchmark scores | Gate 2 (`M04b` closure on human-reviewed `PGQ-001` real garment corpus) |
| **"Enterprise-grade security / multi-tenant isolation live today"** | Current workspace prototype has no live authentication, RBAC, or production DB (`Ch. 16`) | Gate 11 (Auth/RBAC/Tenant Isolation implementation + external penetration test) |
| **"Active global manufacturing network / confirmed factory partners"** | Zero binding production factory contracts exist (`Ch. 09`, `Ch. 17`) | Gate 6 (Signed pilot atelier/factory agreements + successful trial runs) |
| **"Proven marketplace GMV / commercial traction / confirmed investors"** | Pre-commercial architecture and R&D stage; zero fabricated revenue or traction figures | Gate 8 / Gate 10 (Audited commercial transaction ledger) |

---

## Chapter 06 — Target Segments, Initial Entry Wedge & Expansion Sequence

### 6.1 Nine-Segment Long-Term Addressable Universe

Preserving `v5.16`'s nine-segment architecture (`VERIFIED SOURCE FACT`), Patroner maps nine distinct customer groups across consumer, creative, industrial, and enterprise tiers:

1. **S1 — Style-Engaged Individual Consumers** (visual fashion exploration & personalized garment discovery).
2. **S2 — Independent Fashion Designers & Technical Freelancers** (structured ideation-to-pattern workflows).
3. **S3 — Independent Patternmakers & Sampling Bureaus** (parametric block acceleration & technical QA).
4. **S4 — Emerging Direct-to-Consumer (DTC) Apparel Brands** (Brand Studio venture orchestration).
5. **S5 — Fashion Creators, Stylists & Talent Ventures** (bespoke cut-and-sew capsules beyond blank merch).
6. **S6 — Established Mid-Market Apparel Labels** (faster development cycles, fit-return reduction, ESPR/DPP readiness).
7. **S7 — Small-Batch Ateliers & Agile Micro-Factories** (standardized digital tech packs & structured order flow).
8. **S8 — Enterprise Fashion Groups & Luxury Houses** (private World Model deployments, Dataset Atelier curation, API integration).
9. **S9 — Apparel Education, Research & Textile Institutions** (open-evidence parametric & vision benchmark collaboration).

### 6.2 Disciplined Entry Wedge vs. Premature Multi-Segment Sprawl

Attempting to serve S1 through S9 simultaneously would exhaust engineering capital and violate quality gates (`VERIFIED SOURCE FACT`). Patroner enforces a **narrow, evidence-compounding entry wedge** (`ARCHITECTURE DECISION`; `STRATEGIC HYPOTHESIS`):

| Expansion Wave | Target Segments | Core Product Surface | Mandatory Entry Gate | Explicit Non-Goal in This Wave |
| :---: | :--- | :--- | :--- | :--- |
| **Wave 0 (Current R&D Foundation)** | Internal QA, Founding Fashion Experts, Controlled Pilot Evaluators | Creative Vision Studio + Dataset Atelier (`PGQ-001`) + Python Deterministic Engine Vertical Slice | `M00`–`M02` closure + `M04b` (`PGQ-001` real images) | No public commercial launch; no paid factory production promises |
| **Wave 1 (Design & Technical Wedge)** | **S2** (Independent Designers) + **S3** (Technical Patternmakers / Bureaus) + Controlled **S4** Early Brands | AI-assisted structured garment interpretation + verified parametric 2D patterns (narrow core garment families: e.g., woven tops, trousers, structured jackets) + verified DXF-AAMA | Gates 1, 2, 3, 4 (App. F) | No open consumer marketplace; no unverified all-category apparel support |
| **Wave 2 (Sampling & Brand Studio Wedge)** | **S4** (Emerging Brands) + **S7** (Pilot Sampling Ateliers) + Selective **S5** Creators | 3D calibrated drape preview + 15-stage Brand Studio + qualified atelier sampling & 8-layer release gate | Gates 5, 6, 7, 11 (App. F) | No Patroner Own Label until Gate 9 Neutrality Audit passes |
| **Wave 3 (Commerce & Consumer Expansion)** | **S1** (Consumers) + **S5** (Creator Ventures) + **S6** (Mid-Market Brands) + **Own Label** | Consumer Fashion Studio, gated Virtual Try-On, Multi-Model Marketplace, Own Label reference line | Gates 8, 9, 10, 12 (App. F) | No unvetted drop-shipping or blank-merch dilution |
| **Wave 4 (Enterprise & Ecosystem Scale)** | **S8** (Enterprise Houses) + **S9** (Research/Education) + Global **S7** Network | Enterprise APIs, private Dataset Atelier partitions, automated ESPR Digital Product Passports | Gate 13 (Enterprise Compliance & SRE) | Never compromise tenant isolation or deterministic rigor for scale |


---

# PART II — PRODUCT & TECHNICAL SYSTEM

## Chapter 07 — Product Architecture, Creative Studios & Engineering Spine

### 7.1 Dual-Surface Experience Model: Creative Exploration vs. Engineering Authority

Patroner avoids forcing consumers into industrial CAD interfaces while preventing visual AI tools from masquerading as technical pattern engines (`VERIFIED SOURCE FACT`; `ARCHITECTURE DECISION`). Instead, all product surfaces converge on one **Canonical Fashion Project** anchored in the Fashion World Model (`Ch. 10`), exposing tailored workflows by user intent:

#### A. Consumer Fashion Studio (`IMPLEMENTATION STATUS`: early visual studio prototype; full consumer commerce `PROPOSED ARCHITECTURE`)
- Provides guided style exploration, visual moodboard curation, silhouette variation, colorway exploration, and structured wardrobe collection saving.
- Separates **aspirational inspiration** ("concept visual") from **realizable garment candidate** ("linked to parametric block & fabric spec") via persistent status badges.

#### B. AI Fashion Creation Modalities (`IMPLEMENTATION STATUS`: multimodal vision prototype active under `TR-01-INC-04`/`INC-06`; generative CAD compilation `PROPOSED ARCHITECTURE`)
Patroner organizes AI creation into five explicitly bounded modalities rather than an undifferentiated chatbot (`ARCHITECTURE DECISION`; `EXTERNAL RESEARCH FINDING` `[R11]`–`[R14]`):

| Modality | Input Artifact | Structured Output | Authoritative Verification Layer | Current Status (`02 Dec 2026`) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Visual Garment Analysis** | Up to 4 garment images + optional designer context | Schema-validated JSON distinguishing *visible* vs. *inferred* vs. *unavailable* attributes | Model-aware capability state + `PGQ-001` human benchmark (`TR-01-INC-06`) | Prototype live (`M04a ACCEPTED`, `M04b BLOCKED`) |
| **2. Concept & Reference Synthesis** | Text brief, sketch, or visual moodboard | Structured design intent graph & visual reference concepts | Content authenticity watermark & EU AI Act Art. 50 disclosure (`[R22]`) | Prototype ideation (`PROJECT-REPORTED RESULT`) |
| **3. Structured Garment Compilation** | Approved design intent + target body/size profile | Typed parametric GarmentCode-like program / recipe parameters (`[R8]`, `[R13]`) | Deterministic Python geometry compiler (`ADR-004`, `ADR-009`) | Target (`PROPOSED ARCHITECTURE`) |
| **4. Conversational Technical Editing** | Iterative natural-language adjustment requests (`[R14]`) | Explicit parameter diff proposals (never silent geometry mutation) | Deterministic recomputation + dependency invalidation check | Target (`PROPOSED ARCHITECTURE`) |
| **5. Material & Construction Proposal** | Visual texture + garment function | Candidate fabric family & seam construction suggestions (never unsupported fiber claims) | Physical material library (KES-F/FAST calibrated specs `[R17]`) | Target (`PROPOSED ARCHITECTURE`) |

#### C. Personalization & Virtual Try-On (VTO) Boundaries (`PROPOSED ARCHITECTURE`)
Virtual Try-On is one of fashion technology's highest-trust-risk domains. Patroner enforces a strict three-tier honesty hierarchy (`ARCHITECTURE DECISION`):
1. **Tier 1 — Stylistic Preview (Visual Only):** Illustrative garment drape or lookbook preview; explicitly labeled *"Visual Inspiration Only — Not a Fit Guarantee."*
2. **Tier 2 — Parametric Size & Ease Guidance:** Compares user-provided or ISO 8559-compliant anthropometric measurements (`[R10]`) against deterministic pattern garment measurements and ease allowances, stating explicit confidence bounds.
3. **Tier 3 — Physics-Informed Fit Visualization:** Uses calibrated fabric mechanics (`[R17]`) and parametric avatars (`SMPL-X` `[R16]` or ISO landmarked bodies) to visualize strain/pressure maps—strictly prohibited from claiming *"certified physical fit"* until Appendix F Gate 5 passes (`isCertified: false`).

#### D. Professional Design & Deterministic Pattern Engineering (`ARCHITECTURE DECISION` + protected baseline)
- Supports parametric 2D pattern drafting, dart/pleat/gathering semantics, seam-length matching, notch/drill-hole alignment, grainline orientation, seam-allowance offset curves with cusp/miter resolution, and multi-size grading rules anchored to `ISO 8559-1/-2` (`[R10]`).
- Targets full `ASTM D6673` (`DXF-AAMA`) interchange (`[R9]`) preserving canonical layers (Layer 1 boundary/cut, Layer 2/3 turn points, Layer 4 notches, Layer 7 grainline, Layer 8/11 internal lines/text, Layer 13 drill holes, Layer 14 sew line, Layer 15 piece metadata).
- **Mandatory Current Disclosure (`VERIFIED SOURCE FACT`):** `isProductionReady: false`, `externalCadInteroperabilityVerified: false`, `cutOffsetSynthesizedInTs: false`. Production cut-offset and industrial DXF verification belong to the target Python deterministic kernel (`ADR-001`, `ADR-009`).

#### E. 3D Garment & Physical Simulation (`PROPOSED ARCHITECTURE`)
- Grounded in penetration-free codimensional contact physics (`C-IPC` `[R15]`: $C^2$ anisotropic strain-limiting barriers, thickness-aware contact, Additive Continuous Collision Detection) paired with physically measured warp/weft/bias tensile, shear, and bending properties (`Kawabata KES-F` and `CSIRO FAST` `[R17]`).
- Simulation outputs serve as **diagnostic engineering aids** (identifying excess tension, collar gapping, or hem distortion), never as substitutes for physical atelier proto-sampling prior to Gate 5 certification (`ARCHITECTURE DECISION`).

### 7.2 Canonical Fashion Project Lifecycle & Dependency Invalidation

A core engineering failure of legacy fashion tools is **silent drift**: a patternmaker alters an armhole curve in 2D CAD while the tech pack BOM, 3D drape render, and factory marker remain stale (`VERIFIED SOURCE FACT`). Patroner solves this through a **Canonical Fashion Project** governed by an explicit dependency-invalidation graph (`ARCHITECTURE DECISION`; `ADR-002`):

- Every Fashion Project links seven typed artifact planes: **(1) Concept & Visual Intent → (2) Garment Recipe & Structural Spec → (3) Material & Trim BOM → (4) 2D Parametric Pattern & Grading → (5) 3D Physical Simulation → (6) Physical Sample & Fit Evidence → (7) Manufacturing Release Package**.
- Modifying any upstream node (e.g., substituting a woven twill for a bias-cut silk, or revising sleeve cap ease) **automatically marks all downstream derived artifacts `STALE_RECOMPUTE_REQUIRED`** and blocks manufacturing release until deterministic recomputation and required verification checks succeed.
- **Protected Authoring Invariant (`VERIFIED SOURCE FACT`):** The current workspace preserves **Three Independent Authoring History Stacks** (Visual Studio, Pattern Authoring, and Simulation/Inspection) to prevent cross-stack corruption during incremental qualification.

<!-- DIAGRAM:D02 -->

---

## Chapter 08 — Brand Studio, Creator Ventures, Own Label & Marketplace

### 8.1 Brand Studio: The 15-Stage Venture Creation Operating System (`PROPOSED ARCHITECTURE`)

Expanding `v5.16`'s Brand Studio overview (`VERIFIED SOURCE FACT`), Patroner defines a structured **15-stage Brand Studio lifecycle** that guides emerging brands, creators, and enterprise capsules from initial thesis to post-launch learning without skipping engineering or compliance gates:

| Stage | Phase Group | Operational Deliverable | Mandatory Evidence / Gate |
| :---: | :--- | :--- | :--- |
| **01** | **Strategy & Identity** | Brand positioning brief, target audience, price-tier architecture | Commercial brief approval |
| **02** | **Strategy & Identity** | Collection architecture (SKU count, silhouette mix, seasonal calendar) | Merchandising line sheet |
| **03** | **Creative Ideation** | Visual moodboards, AI concept exploration, colorway palettes | Creative lock + IP originality check |
| **04** | **Technical Definition** | Garment Recipe selection, silhouette spec, target measurement chart (`[R10]`) | Design-to-Recipe mapping |
| **05** | **Material Sourcing** | Fabric & trim nomination, swatch testing, preliminary BOM & cost envelope | Swatch availability & KES-F/FAST tier |
| **06** | **Pattern Engineering** | Deterministic 2D base-size pattern drafting, seam/notch validation | Gate 3 geometry check (`isProductionReady` req.) |
| **07** | **3D Fit & Review** | Calibrated 3D drape review, tension/ease inspection, visual colorway render | Internal technical design review |
| **08** | **Proto-Sampling** | Physical proto-sample cut & sew at qualified sampling atelier | Physical sample received & photographed |
| **09** | **Fit & Construction QA** | Live model/mannequin fitting, measurement deviation log, redline revision | Fit revision loop closed (`E2`/`E3` evidence) |
| **10** | **Grading & Size Set** | Multi-size grading (`ISO 8559`), size-set fit verification, marker efficiency | Graded DXF-AAMA + yield validation (`[R9]`) |
| **11** | **Pre-Production Lock** | Pre-Production (PP) sample sign-off, finalized BOM, care/fiber/ESPR DPP metadata | 8-Layer Evidence Matrix signed (`Ch. 09`) |
| **12** | **Production Execution** | Qualified micro-factory/CMT cutting, sewing, in-line QC, serialized unit tagging | AQL inspection pass & shop-floor events |
| **13** | **Commercial Readiness** | E-commerce assets, EU AI Act Art. 50 disclosure labels (`[R22]`), pricing/tax setup | Content compliance & Gate 8/10 check |
| **14** | **Launch & Fulfillment** | Drop/preorder/inventory launch via Brand Storefront or Patroner Marketplace | Settlement & Merchant-of-Record active |
| **15** | **Post-Launch Loop** | Return-reason capture (fit vs. quality vs. preference), reorder & block refinement | Closed-loop revision update (opt-in) |

**Three Tier Escalation Paths (`PROPOSED ARCHITECTURE`):**
- *Tier 1 — Self-Serve Brand Workspace:* Brands operate Stages 01–07 and 13–15 using Patroner software with their own external factories.
- *Tier 2 — Guided Technical & Sampling Acceleration:* Adds Patroner-vetted technical patternmakers and qualified sampling ateliers (Stages 06–11).
- *Tier 3 — Full Managed Brand Venture:* End-to-end orchestration across Stages 01–15 under bespoke service/co-venture agreements (subject to explicit Gate 6, 8, and 10 closure).

<!-- DIAGRAM:D03 -->

### 8.2 Creator & Celebrity Ventures (`PROPOSED ARCHITECTURE`)

Creator and celebrity apparel lines routinely fail because they rely on low-quality blank print-on-demand merch (`Ch. 04`, Category 08) or collapse under unmanaged cut-and-sew production complexity (`VERIFIED SOURCE FACT`). Patroner's Creator & Celebrity Venture track combines Brand Studio Stages 01–15 with three non-negotiable rules:
1. **Cut-and-Sew Authenticity:** Focuses on genuine patterned garments rather than commodity blank-shirt dropshipping.
2. **Transparent Economic Waterfall:** Separates gross sales, manufacturing cost of goods, platform service fee, fulfillment, returns reserve, and creator royalty share using Chapter 12's non-combinable financial ledger.
3. **Mandatory Disclosure Compliance:** Every creator promotion adheres strictly to TikTok/YouTube commercial disclosure rules (`[R1]`–`[R4]`) and EU AI Act Article 50 synthetic-media marking (`[R22]`).

### 8.3 Patroner-Owned Label (`PROPOSED ARCHITECTURE` — Strictly Ring-Fenced)

Patroner-Owned Label serves two disciplined institutional roles (`VERIFIED SOURCE FACT`): (1) an internal **dogfooding proving ground** that stress-tests Patroner's CAD, simulation, sampling, manufacturing traceability, and commerce rails before third-party brands bear operational risk; and (2) a showcase reference brand demonstrating garment quality.
- **Hard Governance Constraint:** Patroner Own Label cannot launch alongside third-party Marketplace brands until Appendix F Gate 9 (Platform Neutrality Firewall Audit) passes, guaranteeing zero read access to non-public third-party tenant designs, BOMs, supplier rates, or sales data (`Ch. 02`).

### 8.4 Marketplace & Commerce Transaction Architecture (`ARCHITECTURE DECISION` / `PROPOSED ARCHITECTURE`)

Preserving `v5.16`'s four merchant models (`VERIFIED SOURCE FACT`), Patroner's Marketplace explicitly partitions **Merchant-of-Record (MoR)**, tax/VAT liability, inventory ownership, fulfillment, return-risk bearing, and revenue recognition across four non-conflatable transaction flows:

| Model | Merchant of Record | Inventory Owner | Fulfillment & Returns Owner | Patroner Revenue Recognition (Ch. 12) |
| :--- | :--- | :--- | :--- | :--- |
| **M1 — Third-Party Marketplace (Agency)** | Third-Party Brand | Third-Party Brand | Brand (or contracted 3PL) | **Net Commission / Take Rate ONLY** (never book GMV as revenue) |
| **M2 — Managed Brand Studio / Co-Venture** | Contract-specified (Brand or Patroner SPV) | Brand / Co-Venture | Managed Patroner Fulfillment Rail | **Service Fee + Contracted Margin Share** (segregated ledger) |
| **M3 — Patroner Own Label (Principal)** | Patroner Legal Entity | Patroner | Patroner | **Gross Product Sales less Returns/Discounts** (Principal accounting) |
| **M4 — Made-to-Order / Bespoke Realization** | Brand or Patroner (per SKU contract) | Zero finished-goods stock (WIP only) | Qualified Micro-Factory Direct-to-Consumer | Explicitly governed by preorder escrow, refund rules, & customs compliance |

<!-- DIAGRAM:D04 -->

### 8.5 Professional & Enterprise Services (`PROPOSED ARCHITECTURE`)

For mid-market and enterprise fashion houses (`S6`, `S8`), Patroner targets modular B2B adoption without requiring a disruptive rip-and-replace of legacy PLM systems:
- **Deterministic Engineering & DXF APIs** (post-Gate 4).
- **Private Dataset Atelier & AI Evaluation Partitions** enabling fashion houses to benchmark vision models against their own proprietary, rights-cleared archival garment photography without leaking data to public models (`Ch. 11`).
- **ESPR Digital Product Passport (DPP) Structured Data Export** aligned with Regulation (EU) 2024/1781 (`[R21]`).

---

## Chapter 09 — Design-to-Production Realization & Manufacturing Network

### 9.1 The 8-State Design-to-Production Realization Lifecycle (`ARCHITECTURE DECISION`)

No digital concept may jump directly to factory cutting (`VERIFIED SOURCE FACT`). Every garment inside Patroner traverses an auditable **8-state realization state machine** with explicit rollback triggers whenever upstream geometry or fabric parameters change:

1. **`R0 — Visual Concept`:** Moodboard, AI imagery, or sketch only. Zero engineering authority.
2. **`R1 — Structured Garment Spec`:** Typed Garment Recipe, silhouette class, target size range, preliminary BOM.
3. **`R2 — Parametric Pattern Draft`:** Deterministic 2D panels, seam graph, notches, grainlines, and allowances computed by Python engine (`ADR-001`, `ADR-009`).
4. **`R3 — Simulated & Evaluated`:** 3D drape check with calibrated fabric class (`[R15]`, `[R17]`) and automated geometry/manufacturability rules pass.
5. **`R4 — Proto-Sampled`:** First physical garment cut and sewn at a qualified atelier; real measurements & fit photos logged.
6. **`R5 — Graded & Fit-Approved`:** Multi-size grading (`[R10]`), size-set verification, and Pre-Production (PP) sample signed off by brand/technical lead.
7. **`R6 — Production-Released`:** Frozen revision hash, verified `ASTM D6673` DXF-AAMA (`[R9]`), finalized BOM, AQL QC protocol, and ESPR DPP payload (`[R21]`).
8. **`R7 — Manufactured & Traced`:** Physical units produced, passed in-line & final AQL inspection, serialized with shop-floor traceability events, and cleared for shipment.

### 9.2 The 8-Layer Technical Evidence Matrix (`PROPOSED ARCHITECTURE`)

Advancing from `R2` through `R7` requires closing **eight distinct layers of technical evidence**, ensuring that Patroner's manufacturing release package is verifiable rather than aspirational:

| Layer | Evidence Domain | Required Verification Artifacts | Blocking State Transition |
| :---: | :--- | :--- | :--- |
| **L1** | **Topological & Geometric Integrity** | Closed curves, zero self-intersections, matched sewing seam lengths within tolerance, valid notch pairing | Blocks `R2 → R3` |
| **L2** | **Seam Allowance & Cut-Offset Proof** | Exact deterministic miter/bevel/cusp-resolved cut offsets computed in Python (`cutOffsetSynthesizedInTs: false`) | Blocks `R2 → R4` |
| **L3** | **External CAD Interchange Proof** | Verified round-trip `ASTM D6673` DXF-AAMA import/plot check (`[R9]`) with zero dropped notches or scale drift | Blocks `R5 → R6` (Gate 4) |
| **L4** | **Material & Trim Specification** | Fabric weight (GSM), weave/knit structure, shrinkage allowance (`FAST-4` `[R17]`), trim BOM & colorfastness spec | Blocks `R3 → R4` |
| **L5** | **Physical Simulation & Ease Diagnostic** | Calibrated drape tension/ease envelope with explicit uncertainty range (diagnostic aid, not sole approval) | Informs `R3 → R4` |
| **L6** | **Physical Sample & Fit Sign-Off** | Dated physical measurements vs. spec tolerance table, live-fit photography, redline correction log | Blocks `R4 → R5` |
| **L7** | **Grading, Marker & Yield Verification** | Size-curve proportion checks (`ISO 8559` `[R10]`), marker utilization efficiency, fabric consumption lock | Blocks `R5 → R6` |
| **L8** | **Quality Control & ESPR/DPP Traceability** | In-line & final AQL inspection report, batch/unit provenance ID, material/care/origin schema (`[R21]`) | Blocks `R6 → R7` |

<!-- DIAGRAM:D05 -->

### 9.3 Manufacturing Network Qualification & Shop-Floor Traceability (`PROPOSED ARCHITECTURE`)

*Honest Current Status (`VERIFIED SOURCE FACT`):* As of `02 December 2026`, Patroner has **zero signed commercial manufacturing contracts** and **zero live automated CAM integrations**. The network architecture below defines the target operating model governed by Appendix F Gate 6:

- **Three-Tier Supplier Architecture:**
  1. *Tier A — Specialized Sampling Ateliers:* High-craft patternmakers and sample rooms focused on rapid `R4`/`R5` proto and PP iteration.
  2. *Tier B — Agile Micro-Factories (Short-Run / MTO):* Digital cutting tables and modular sewing lines supporting 1–250 unit drops and made-to-order replenishment.
  3. *Tier C — Certified Batch CMT & Full-Package Manufacturers:* Audited factories supporting 250–10,000+ unit repeat collections with formal labor/environmental certifications.
- **Qualification & Continuous Scorecard Loop:** Every partner undergoes capability profiling (machine park, fabric specialties, MOQ, lead times, CAD format verification), test-garment bench validation, and continuous post-production scoring across measurement adherence, defect rate (AQL), and on-time delivery.
- **Shop-Floor Traceability & ESPR DPP Readiness (`EXTERNAL RESEARCH FINDING` `[R21]`):** Because EU Regulation 2024/1781 opens the central EU DPP Registry on 20 July 2026 ahead of the Textiles Delegated Act (~Q4 2027), Patroner's target manufacturing loop captures lightweight scan milestones (fabric lot receipt → cut bundle → sewing line completion → final QC pass → pack/ship) bound cryptographically to the frozen `R6` Revision ID.

<!-- DIAGRAM:D06 -->

---

## Chapter 10 — Technical Platform Architecture & Authoritative System Boundary

### 10.1 Governing Authority: Addendum v4.1 & ADR-001 through ADR-009

A primary finding of the Stage I Forensic Audit was that `Patroner_v5.16_Master.pdf` preceded full written reconciliation with `Patroner Architecture Correction Addendum v4.1` and repository Architecture Decision Records `ADR-001` through `ADR-009` (`VERIFIED SOURCE FACT`). `R5.17` permanently resolves this drift by establishing the **Hybrid Python + Next.js Authoritative System Boundary** as canonical (`ARCHITECTURE DECISION`):

| Architectural Plane | Authoritative Stack (Target) | Owned Responsibilities (Non-Transferable) | Explicitly Prohibited Responsibilities |
| :--- | :--- | :--- | :--- |
| **Authoritative Computational & AI System of Systems** | **Python (`services/fashion-engine`)** | Fashion World Model (`ADR-002`); AI orchestration & multimodal evaluation (`ADR-004`); deterministic geometry, offset, grading, & nesting engines (`ADR-009`); cloth physics & fit engines; independent validation & revision integrity; DXF-AAMA / tech-pack / DPP artifact production; Dataset Atelier authoritative pipelines. | Never embeds UI presentation state or browser DOM logic. |
| **Typed Versioned Contract Layer** | **Schema Contracts (`packages/contracts`)** | Versioned JSON Schema / OpenAPI / Pydantic ↔ TypeScript contracts; immutable payload freeze rules (`Payload v2` and `v3` FROZEN); explicit error & capability-state envelopes. | Never allows undocumented ad-hoc payload mutation across boundaries. |
| **User-Facing Interaction & Presentation Plane** | **Next.js (`apps/web`)** | Interactive Creative Studio, Garment Vision UI, Brand Studio workspace, 2D/3D viewport rendering, Marketplace storefront, Central Administration Dashboard (`AD-01`) & Dataset Atelier UI. | **NEVER** owns authoritative garment geometry, cut-offset synthesis (`cutOffsetSynthesizedInTs: false`), fit certification, or silent AI-to-CAD mutation. |

### 10.2 Honest Current Workspace vs. Target Architecture Disclosure

To uphold Patroner's zero-misrepresentation mandate, `R5.17` explicitly distinguishes what runs in `/app/applet` today from the `Addendum v4.1` target architecture (`IMPLEMENTATION STATUS`; `VERIFIED SOURCE FACT`):

| Subsystem | Current `/app/applet` Prototype (`02 Dec 2026`) | Target Production Architecture (`Addendum v4.1` / `ADR-001`–`009`) |
| :--- | :--- | :--- |
| **Web Frontend** | React 19 + Vite 8 + TypeScript + Tailwind CSS 4 SPA | Next.js (`apps/web`) consuming typed versioned contracts |
| **Application Server** | Express TypeScript server (`server.ts`) with local JSON/file persistence & Gemini API proxy routes | Thin BFF / API gateway routing authoritative work to Python `services/fashion-engine` |
| **Deterministic Engine** | Protected TS geometry baseline (`200/200` paths untouched; `cutOffsetSynthesizedInTs: false`) | Authoritative Python deterministic geometry, grading, nesting, & physics engine (`ADR-001`, `ADR-009`) |
| **Persistence & Queue** | Local filesystem / JSON manifests (`data/datasets/...`); **NOT a production database** | Relational system-of-record DB (`DEC-04` OPEN), async job queue (`DEC-05` OPEN), immutable object storage |
| **Auth / RBAC / Multi-Tenancy** | **NOT implemented** (single-environment dev/admin workspace) | NIST SP 800-63-4 auth (`[R6]`), least-privilege RBAC, cryptographic tenant isolation (`Ch. 16`) |
| **Deployment Topology** | Single-container dev server (port 3000) | **Modular monolith first** (`ARCHITECTURE DECISION`); microservices deferred until proven scaling need |

**Modular Monolith First & Provisional Runtime Topology (`ARCHITECTURE DECISION`; `OPEN DECISION`):**
Logical separation of capabilities (World Model, Geometry Kernel, Simulation, AI Orchestration, Commerce Ledger, Dataset Atelier) does **not** automatically mandate distributed microservices. Patroner adopts a **modular monolith** architecture inside `services/fashion-engine` with strict internal module boundaries so teams iterate with transactional integrity and deterministic replay before introducing distributed network failure modes. Final runtime hosting, relational database engine (`DEC-04`), job queue (`DEC-05`), and object-storage vendor remain explicitly provisional pending vertical-slice proof (`M00`–`M02`).

<!-- DIAGRAM:D07 -->

### 10.3 AI-to-Deterministic Compilation & Independent Validation Workflow (`ADR-004` / `ADR-009`)

Directly corroborated by 2023–2025 peer-reviewed fashion engineering literature (`GarmentCode` `[R8]`, `Design2GarmentCode` `[R13]`, `ChatGarment` `[R14]`), Patroner enforces a strict **four-stage controlled compilation firewall** between probabilistic AI and deterministic engineering (`ARCHITECTURE DECISION`):

1. **Stage 1 — Bounded AI Proposal:** Multimodal vision or generative language models emit a strictly schema-constrained proposal (garment class, visible/inferred construction attributes, or candidate parametric DSL tokens)—never unvalidated SVG/DXF splines.
2. **Stage 2 — Schema & Capability Gate:** Strict structural validation (Zod/Pydantic) checks field bounds, model-specific verification state, and explicit `unavailable` uncertainty flags (remediated for Gemini schema state complexity under `TR-01-INC-04`).
3. **Stage 3 — Deterministic Compilation (`services/fashion-engine`):** The Python parametric kernel compiles typed recipe parameters into exact mathematical curves, seam graphs, dart equations, notches, and cusp-safe seam allowances.
4. **Stage 4 — Independent Verification & Revision Commit:** A separate deterministic validator verifies curve closure, zero self-intersection, seam-length parity, and tolerance compliance before committing an immutable Revision Node—or rejecting the proposal with structured diagnostic errors.

<!-- DIAGRAM:D08 -->

### 10.4 The Fashion World Model (`ADR-002`)

The **Fashion World Model** is Patroner's canonical domain ontology and revision Directed Acyclic Graph (DAG) (`ARCHITECTURE DECISION`; `PROPOSED ARCHITECTURE`). Rather than storing disconnected files, it models twelve first-class versioned entities with cryptographic content hashes and parent-revision pointers:

- **Core Creative & Structural Entities:** `Project`, `DesignIntent`, `GarmentRecipe` (parametric topology & construction logic), `MaterialSpec` (fabric physics + supplier BOM), `TrimSpec`.
- **Engineering & Anthropometric Entities:** `BodyProfile` (`ISO 8559` / `SMPL-X` landmarks `[R10]`, `[R16]`), `PatternGraph` (2D panels, edges, seams, notches, grainlines), `GradingRuleSet`, `SimulationRun` (solver version + material hash + boundary conditions).
- **Realization & Provenance Entities:** `PhysicalSampleRecord` (atelier fit photos & measurement deltas), `ManufacturingReleasePackage` (frozen `R6` bundle + DXF-AAMA + DPP schema `[R9]`, `[R21]`), and `EvidenceAssertion` (linking every state transition to verifiable proof).

Every edit produces a new immutable revision node pointing to its parent hash, enabling deterministic replay, diff auditing, rollback, and automatic downstream staleness invalidation (`Ch. 07.2`).

<!-- DIAGRAM:D09 -->

### 10.5 Central Administration Dashboard (`AD-01`) Architectural Placement

Under Implementation Authorization `AD-01` (`PROJECT-REPORTED RESULT`), Patroner established the **Central Administration Dashboard** inside the main platform web shell—explicitly *not* as a detached standalone micro-site. Its architectural role is to serve as the unified operational governance console for Patroner platform operators (`Role 10`), hosting modular administrative workspaces:
- **Active Module 1:** **Dataset Atelier** (detailed in `Ch. 11`).
- **Planned Future Modules (`PROPOSED ARCHITECTURE`):** Model Capability & Verification Console, Manufacturing Partner Qualification Console, Trust & Safety / EU AI Act Disclosure Audit Console, Neutrality Firewall Audit Console, and Financial Settlement Reconciliation Console.
- **Security Caveat (`IMPLEMENTATION STATUS`):** In the current workspace prototype, `AD-01` runs without production authentication or RBAC; live production deployment is strictly gated by Appendix F Gate 11.

---

## Chapter 11 — Fashion Intelligence, Evaluation Governance & Dataset Atelier

> **Editorial Note (`R5.17` Major Expansion):** In `Patroner_v5.16_Master.pdf`, Chapter 11 occupied only 19 lines on page 19 (`VERIFIED SOURCE FACT`). Following post-v5.16 execution of `TR-01-INC-03` (`LQ-01`–`LQ-03`), `TR-01-INC-04`, `TR-01-INC-05`, `TR-01-INC-06`, and `PATRONER-DA-MASTER-01`, `R5.17` elevates Chapter 11 into a full institutional specification of Patroner's fashion AI intelligence, benchmark qualification discipline, and Dataset Atelier platform.

### 11.1 Empirical Evolution of Patroner's Multimodal Vision Pathway (Post-v5.16 Evidence)

Post-v5.16 engineering work established hard empirical boundaries on live multimodal AI reliability (`VERIFIED SOURCE FACT`):
1. **External Readiness & Schema Remediation (`LQ-03` → `INC-04`):** Live qualification revealed upstream HTTP 503 instability and an HTTP 400 `INVALID_ARGUMENT` schema state-complexity failure on `gemini-3.1-flash-lite` caused by repeatedly nesting complex nullable/enum finding schemas. Schema remediation restored valid structured multimodal responses without relaxing Patroner's engineering boundaries.
2. **Model-Aware Capability Semantics (`INC-05`):** Replaced misleading global AI badges with independent, per-model verification records (`gemini-3.1-flash-lite` vs. `gemini-4-hydrogen`), explicitly distinguishing *configured*, *historically verified*, *stale*, *quota-exhausted*, and *unverified* states with zero cross-model contamination.
3. **Human-Reviewed Fashion Benchmark Framework (`TR-01-INC-06`):** Established a defensible 10-question fashion-understanding evaluation framework (garment category, silhouette, visible construction, visible-vs-inferred separation, closures/details, material appearance without unsupported fiber claims, explicit unavailability recognition, structured validity, hallucination rate, and controlled cross-model comparison).
   - **`M04a: ACCEPTED`** (`VERIFIED SOURCE FACT`): Benchmark schema, provenance rules, blind evaluation protocol, and zero-fabrication guardrails are established.
   - **`M04b: BLOCKED`** (`VERIFIED SOURCE FACT`): Live benchmark scoring remains **strictly blocked** because the original `LQ-01` six-image set is unavailable and **zero authorized real human-photographed garment images** have been ingested into `PGQ-001`.

### 11.2 Dataset Atelier (`PATRONER-DA-MASTER-01`): Purpose, Architecture & Honest Status

**Dataset Atelier** is the first operational administrative module inside Patroner's Central Administration Dashboard (`AD-01`), engineered to build, curate, govern, and audit Patroner's proprietary, rights-cleared fashion datasets—starting with **`PGQ-001 — PATRONER OWNED GARMENT BENCHMARK`** (`PROJECT-REPORTED RESULT`).

#### Reported Capabilities (`PROJECT-REPORTED RESULT` — Requires Independent Audit)
Prior workspace execution (`PATRONER-DA-MASTER-01`) reported implementation of **9 integrated Dataset Atelier sub-modules** backed by `1,148/1,148` automated tests and `200/200` protected-path verification (`INDEPENDENTLY VERIFIED RESULT` on protected paths):
1. **Dataset Registry & Program Dashboard:** Tracks dataset readiness, target quota (`PGQ-001` target: `70` garments), evidence-class counts, and qualification blockers.
2. **Intake, Licensing & Provenance Vault:** Captures photo origin, copyright/ownership proof, capture conditions, garment metadata, and cryptographic SHA-256 asset hashing.
3. **Visual Garment Workspace & Node-Based Annotation Canvas:** Supports multi-view garment inspection (front/back/detail/flat-lay), structured attribute tagging, and visual feature pinning.
4. **Visible vs. Inferred vs. Unavailable Epistemic Tagging:** Enforces strict separation between directly visible image features and non-observable properties (e.g., hidden lining or unverified fiber composition).
5. **Blind Dual-Review & Inter-Annotator Adjudication:** Supports independent dual human fashion-expert review and senior adjudicator conflict resolution before any garment can reach gold-standard status.
6. **Garment-Level Split & Partitioning Engine:** Enforces strict **garment-level** train/validation/test/benchmark partitioning so multiple views of the same physical garment can never leak across evaluation splits.
7. **Deterministic Export & Datasheet Generator:** Produces immutable versioned dataset manifests aligned with *Datasheets for Datasets* (`[R20]`).
8. **Model Evaluation Harness Bridge:** Connects frozen `PGQ-001` splits to `TR-01-INC-06` model-comparison runs without allowing benchmark contamination.
9. **Audit Trail & Governance Guardrails:** Prevents fictional score entry, rejects unhashed assets, and surfaces explicit qualification blockers.

#### Mandatory Limitations & Anti-Overclaiming Disclosure (`VERIFIED SOURCE FACT`)
Every internal and external reference to Dataset Atelier MUST carry these five mandatory disclaimers:
1. **Tooling Delivery ≠ Dataset Qualification:** Completing `PATRONER-DA-MASTER-01` software modules does **not** qualify any AI model or dataset.
2. **`PGQ-001` Currently Holds `0 / 70` Real Garments:** Zero authorized, human-photographed physical garments have been ingested, dual-reviewed, or adjudicated.
3. **Zero Live Benchmark Scores Exist:** No accuracy, precision, recall, F1, or hallucination rate may be cited for any Gemini or third-party model on `PGQ-001`.
4. **Local File Persistence & No Auth/RBAC:** The current workspace implementation persists data locally without production database, authentication, RBAC, or tenant isolation (`Ch. 16`).
5. **Fashion Understanding ≠ Engineering Authority:** Even after `PGQ-001` reaches `70/70` and `M04b` closes, passing a vision benchmark validates *visual garment comprehension*—never pattern-drafting accuracy, physical fit, or manufacturing readiness (`isProductionReady: false`, `isCertified: false`).

### 11.3 Rigorous Evidence Taxonomy: `E1` / `E2` / `E3` vs. Non-Ground-Truth Isolation

External datasets illustrate why Patroner enforces strict evidence separation (`EXTERNAL RESEARCH FINDING`): `DeepFashion2` (`[R18]`, ~491K images) captures consumer/commercial visual variety without CAD ground truth, while `GarmentCodeData` (`[R19]`, ~115K synthetic garments) captures clean parametric geometry without real physical fabric imperfections or studio photography. Mixing real, synthetic, AI-generated, and CAD artifacts silently corrupts evaluation metrics (`[R20]`).

Dataset Atelier enforces a hard **six-class asset isolation model** (`ARCHITECTURE DECISION`):

| Asset Class | Definition & Ground-Truth Authority | Permitted Use | Strictly Prohibited Use |
| :---: | :--- | :--- | :--- |
| **`E1` — Authorized Real Garment Observation** | Rights-cleared, SHA-256 hashed photography of real physical garments with verified provenance | Primary human-reviewed benchmark (`PGQ-001`) & real-world vision evaluation | Mixing unverified web scrapes or AI renders into `E1` |
| **`E2` — Verified Physical Measurement & Fit Record** | Dated garment flat measurements, textile test values (`[R17]`), and physical sample fitting logs | Fit-prediction calibration & physical-vs-simulation error auditing | Extrapolating without measurement tolerance metadata |
| **`E3` — Deterministic CAD & Pattern Truth** | Verified parametric pattern graphs (`[R8]`), seam topologies, and `ASTM D6673` DXF-AAMA specs (`[R9]`) | Engineering compilation verification & paired image-to-pattern supervision | Labeling neural approximations as `E3` ground truth |
| **`S1` — Synthetic / Rendered Simulation Data** | Controlled synthetic 3D renders & parametric variations (analogous to `GarmentCodeData` `[R19]`) | Pre-training augmentation & stress-testing edge topologies | **NEVER** admitted as `E1` real-world qualification proof |
| **`A1` — AI-Generated / Model Outputs** | Outputs emitted by Gemini or generative models during ideation or evaluation | Error analysis, red-teaming, & human-in-the-loop critique | **NEVER** fed back recursively as ground truth (prevents model collapse) |
| **`P1` — Production & Post-Launch Telemetry** | Anonymized, opt-in shop-floor QC defects & garment fit-return signals (future Phase E) | Longitudinal quality & sizing refinement under tenant consent | Unauthorized cross-tenant training or Own Label access (`Ch. 02`) |

<!-- DIAGRAM:D10 -->

### 11.4 Provenance, Blind Dual-Review, Garment-Level Partitioning & Evaluation Pipeline

To ensure `PGQ-001` withstands institutional, academic, and enterprise scrutiny, every benchmark release follows a five-gate pipeline aligned with `TR-01-INC-06` and *Datasheets for Datasets* (`[R20]`):
1. **Rights & Provenance Verification:** Documented ownership/release + multi-angle capture completeness + SHA-256 asset lock.
2. **Independent Blind Dual Annotation:** Two qualified fashion reviewers independently annotate garment category, silhouette, visible construction, closures, material appearance, and explicit `unavailable` flags without seeing each other's labels or any AI output.
3. **Adjudication & Agreement Audit:** Discrepancies are resolved by a senior fashion adjudicator; inter-annotator agreement (Cohen's $\kappa$ / Krippendorff's $\alpha$) is recorded in the dataset datasheet.
4. **Garment-Level Split Freeze:** All views of a physical garment are assigned atomically to a single split (`dev`, `eval`, or sealed `holdout`), producing a frozen manifest checksum.
5. **Controlled Cross-Model Evaluation:** Candidate models execute under identical prompt schemas and temperature controls, reporting per-dimension accuracy, calibration on `unavailable` fields, schema-failure rate, and explicit hallucination rate—never a single opaque composite vanity score.

<!-- DIAGRAM:D11 -->

### 11.5 Non-Authorizing Future Dataset Expansion Roadmap (`PROPOSED ARCHITECTURE`)

> **Governance Notice:** The dataset programs below are **planning horizons only** (`PROPOSED ARCHITECTURE`). None is authorized for execution until `PGQ-001` (`70/70`) closes `M04b` and explicit funding/governance gates open.

| Future Dataset Program | Target Evidence Tier | Purpose | Dependency Gate |
| :--- | :--- | :--- | :--- |
| **`PGQ-001` (Active Target)** | `E1` (70 real garments) | Human-reviewed multimodal fashion vision benchmark (`M04b`) | Authorized physical photography & blind dual review |
| **`PGQ-002` — Construction & Detail Corpus** | `E1` + `E2` | Fine-grained seam, dart, closure, interfacing, & defect visual comprehension | `PGQ-001` closure + atelier partner intake |
| **`PGQ-003` — Paired Real-Garment to Pattern Corpus** | `E1` + `E2` + `E3` | Supervised evaluation of image/spec → deterministic parametric pattern compilation (`ADR-004`) | Gate 3 deterministic Python kernel + `E3` verified blocks |
| **`PGQ-004` — Textile Physics & Drape Correlation** | `E2` + `S1` | Paired `KES-F`/`FAST` fabric metrics (`[R17]`) vs. physical & simulated 3D drape error bounds | Gate 5 physical textile lab partnership |
| **`PGQ-005` — Longitudinal Fit & Production Feedback** | `E2` + `E3` + `P1` | Opt-in post-launch sizing & manufacturing quality refinement | Phase E live production + Gate 11 tenant consent controls |


---

# PART III — COMMERCIAL & GROWTH SYSTEM

## Chapter 12 — Business Model, Revenue Architecture, Network Effects & Capital Strategy

> **Commercial Honesty Mandate (`VERIFIED SOURCE FACT`):** Consistent with `v5.16` and Patroner's zero-fabrication rule, Chapter 12 defines commercial structures, accounting boundaries, and capital architecture **without** inventing unverified TAM/SAM/SOM figures, fictional pricing tables, speculative ARR curves, or company valuations. All monetization and flywheel claims remain explicitly classified as `ARCHITECTURE DECISION`, `PROPOSED ARCHITECTURE`, or `STRATEGIC HYPOTHESIS`.

### 12.1 The 12 Revenue Families Expanded Across 11 Operational Dimensions (`PROPOSED ARCHITECTURE`)

Preserving all twelve revenue families defined in `v5.16` (`VERIFIED SOURCE FACT`), `R5.17` expands every family across **11 institutional dimensions** so finance, legal, engineering, and investor diligence share one operational blueprint:

#### Part A — Commercial & Accounting Architecture (`RF-01` to `RF-12`: Dimensions 1–6)

| ID & Revenue Family | 1. Payer | 2. Value Delivered | 3. Pricing Mechanism | 4. Merchant / Accounting Role | 5. Primary Cost / COGS Drivers | 6. Margin Profile (`STRATEGIC HYPOTHESIS`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RF-01 — Consumer Studio Subscription** | Style-engaged consumers (`S1`) | Advanced visual studio, wardrobe archive, higher AI quotas, style collections | Tiered monthly/annual SaaS | Patroner Direct SaaS (Principal) | Cloud inference APIs, GPU/storage, payment processing | High gross margin once inference quotas are capped |
| **RF-02 — Professional CAD & Engineering SaaS** | Designers, patternmakers, studios (`S2`, `S3`, `S4`) | Parametric pattern kernel, grading, DXF-AAMA export, revision DAG | Per-seat + compute tier SaaS | Patroner Direct SaaS (Principal) | Python compute clusters, CAD QA support, storage | High software gross margin; low churn if embedded |
| **RF-03 — 3D Simulation & Fit Compute Credits** | Studios, brands, enterprise teams (`S3`–`S8`) | High-fidelity C-IPC cloth drape runs, multi-size stress checks, high-res renders | Metered usage credits / bundles | Patroner Usage Revenue | Elastic CPU/GPU physics compute, solver licensing | Variable-margin infrastructure pass-through + software markup |
| **RF-04 — Brand Studio Workspace & Guided Services** | Emerging & mid-market brands (`S4`, `S6`) | 15-stage Brand Studio OS, technical pattern QA, guided sampling orchestration | SaaS tier + milestone service retainers | Direct SaaS + Managed Service Fee (segregated) | Technical designers, QA patternmakers, account ops | Hybrid: high margin on OS, service-level margin on human QA |
| **RF-05 — Creator & Celebrity Venture Co-Creation** | Creators, talent agencies (`S5`) | Cut-and-sew capsule engineering, production management, storefront & fulfillment | Setup/retainer + contracted revenue/margin share | Managed Venture (`M2`) — segregated ledger | Sampling, dedicated venture ops, production coordination | Moderate-to-high blended margin; concentrated launch risk |
| **RF-06 — Sampling & Proto-Production Coordination** | Brands & creators (`S4`, `S5`, `S6`) | Curated atelier routing, standardized `R4`/`R5` tech packs, fit evidence capture | Per-sample coordination fee / transparent markup | Agency fee or Principal pass-through (disclosed) | Atelier payouts, shipping/customs, fit inspection QA | Low-to-moderate margin; strategic acquisition wedge |
| **RF-07 — Production & Micro-Factory Orchestration** | Brands (`S4`–`S6`) & vetted factories (`S7`) | Qualified `R6` release packages, batch/MTO routing, AQL QC, shop-floor traceability | Order orchestration take rate / per-unit traceability fee | Agency fee (never book factory COGS as SaaS) | QC inspection, traceability tooling, dispute resolution | Moderate net take-rate margin; high retention |
| **RF-08 — Third-Party Marketplace Commission** | Third-party brands (`S4`–`S6`) | Curated discovery, checkout, gated fit guidance, buyer trust | Percentage commission + payment rail fee | **Agency (`M1`) — Net Take Rate ONLY** | Customer acquisition, payment fees, buyer support, fraud | High net-revenue margin; sensitive to return rates |
| **RF-09 — Patroner Own Label Direct Sales** | End consumers (`S1`) | Showcase cut-and-sew garments proving full engineering stack | Direct retail unit price | **Principal (`M3`) — Gross Sales less Returns** | Fabric, CMT manufacturing, shipping, returns, inventory risk | Standard DTC apparel gross margin; high working-capital need |
| **RF-10 — Made-to-Order / Bespoke Realization** | Consumers (`S1`) & participating brands | Personalized size/style garments cut on demand without finished-goods stock | Premium unit price + customization fee | Bespoke (`M4`) — escrow-governed | Unit-1 digital cutting, custom pattern recompute, express logistics | Zero inventory markdown risk; higher per-unit CMT cost |
| **RF-11 — Enterprise API, Private World Model & DPP** | Enterprise houses & PLM teams (`S8`) | Dedicated Python engine APIs, private Dataset Atelier, automated ESPR DPP feeds | Annual enterprise license + volume SLA | Enterprise B2B License | Dedicated cloud tenancy, security audits, solution engineering | High enterprise margin; long sales & procurement cycles |
| **RF-12 — Rights-Cleared Data, Benchmark & Research Licensing** | Enterprise AI teams, institutions (`S8`, `S9`) | Audited `E1`/`E2`/`E3` benchmark suites (`PGQ` series) & evaluation harnesses | Annual evaluation license (strictly rights-cleared) | IP / Data Licensing Revenue | Physical garment procurement, studio photography, blind dual review | High incremental margin after initial corpus amortization |

#### Part B — Operational Sequencing, Gates & Risk Governance (`RF-01` to `RF-12`: Dimensions 7–11)

| ID | 7. Core Dependencies & Prerequisites | 8. Activation Phase | 9. Mandatory Release Gate (App. F) | 10. Primary Risks & Failure Modes | 11. Current Evidence Status (`02 Dec 2026`) |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **RF-01** | Reliable multimodal API economics + clear non-fit visual disclaimers | Phase B | Gate 1, Gate 2 | High API inference cost vs. low consumer willingness to pay; churn | `PROPOSED ARCHITECTURE` (prototype UI only) |
| **RF-02** | Authoritative Python CAD kernel + verified `ASTM D6673` DXF export | Phase B–C | Gate 3, Gate 4 | Patternmaker distrust if even 1% of notches/allowances fail | `PROPOSED ARCHITECTURE` (`isProductionReady: false`) |
| **RF-03** | Calibrated `C-IPC` solver + `KES-F`/`FAST` fabric database | Phase C | Gate 5 | Unpredictable GPU cost spikes; overclaiming fit accuracy | `PROPOSED ARCHITECTURE` (`isCertified: false`) |
| **RF-04** | Working CAD/3D spine + qualified pilot ateliers + QA staffing | Phase C–D | Gate 4, Gate 6, Gate 7 | Human service bottlenecks eroding software scalability | `PROPOSED ARCHITECTURE` |
| **RF-05** | Brand Studio rails + disclosure compliance (`[R1]`, `[R22]`) | Phase D | Gate 6, Gate 8, Gate 12 | Reputational fallout from creator controversy or delayed drops | `PROPOSED ARCHITECTURE` |
| **RF-06** | Signed pilot atelier SLAs + `R4`/`R5` evidence tooling | Phase C | Gate 6 | Sampling defects blamed on Patroner software; customs delays | `PROPOSED ARCHITECTURE` (0 signed ateliers) |
| **RF-07** | Proven `R6` release packages + factory QA scorecards | Phase E | Gate 6, Gate 11 | Factory capacity bottlenecks, AQL failures, payment disputes | `PROPOSED ARCHITECTURE` (0 signed factories) |
| **RF-08** | Consumer traffic + multi-brand catalog + Neutrality Firewall | Phase E–F | Gate 8, Gate 9, Gate 10 | Cold-start liquidity failure; high fit-driven return costs (`[R23]`) | `PROPOSED ARCHITECTURE` |
| **RF-09** | Completed Gate 9 Neutrality Audit + proven internal `R6`/`R7` stack | Phase D–E | Gate 6, Gate 9, Gate 10 | Perceived conflict with third-party brands; inventory write-offs | `PROPOSED ARCHITECTURE` |
| **RF-10** | Automated unit-1 pattern recomputation + micro-factory SLA | Phase F | Gate 3, Gate 5, Gate 6 | Prohibitive unit-1 logistics/sewing cost; non-returnable legal friction | `PROPOSED ARCHITECTURE` |
| **RF-11** | Multi-tenant security, RBAC, SOC 2/ISO path, ESPR schema lock | Phase F–G | Gate 11, Gate 13 | Lengthy enterprise procurement; bespoke PLM integration drag | `PROPOSED ARCHITECTURE` (no auth/RBAC today) |
| **RF-12** | Completed `PGQ-001` (`70/70`) + rigorous rights/provenance audit | Phase D–F | Gate 2 (`M04b`), Gate 11 | Insufficient garment scale; licensing/IP disputes if intake lax | `PROJECT-REPORTED RESULT` (tooling) / `0/70` data |

### 12.2 Preserved Accounting Discipline: 4 Merchant Models & 8 Non-Combinable Financial Definitions

Retaining `v5.16`'s financial governance verbatim (`ARCHITECTURE DECISION`; `VERIFIED SOURCE FACT`), Patroner forbids blending agency gross volume with principal product sales or software revenue. All internal reporting, investor decks, and statutory accounts must maintain **eight strictly non-combinable financial metrics**:

1. **Gross Merchandise Value (GMV):** Total checkout value of third-party brand goods transacted on Marketplace (`M1`). *Never reported as Patroner revenue.*
2. **Net Marketplace Commission Revenue:** Patroner's earned agency take rate on `M1` transactions after buyer incentives/refund adjustments.
3. **SaaS & Compute Subscription Revenue:** Recurring seat licenses (`RF-01`, `RF-02`, `RF-11`) and metered simulation credits (`RF-03`).
4. **Managed Brand Studio & Venture Service Fees:** Explicit contract retainers, sampling coordination fees, and venture orchestration fees (`RF-04`, `RF-05`, `RF-06`, `RF-07`).
5. **Principal Product Revenue (Own Label):** Gross retail sales of Patroner Own Label (`M3` / `RF-09`) net of returns, discounts, and VAT/sales tax—paired transparently with full physical COGS.
6. **Bespoke / Made-to-Order Contract Revenue:** Unit-1 custom garment revenue (`M4` / `RF-10`) segregated by whether Patroner acts as Principal or Agent.
7. **Pass-Through Manufacturing & Logistics Settlements:** Funds collected from brands specifically to pay third-party ateliers, factories, mills, or carriers (`RF-06`, `RF-07`). *Recognized as balance-sheet pass-through liabilities, never top-line revenue.*
8. **Escrow & Held Third-Party Balances:** Preorder deposits, creator royalty reserves, and dispute holds segregated from operating cash.

### 12.3 Network Effects Analysis (`STRATEGIC HYPOTHESIS` — Unproven)

Investors frequently ask whether Patroner exhibits genuine network effects or linear SaaS/agency economics. `R5.17` provides a candid, hypothesis-labeled four-mechanism assessment (`STRATEGIC HYPOTHESIS`):

| Network Effect Mechanism | Structural Logic | Strength Potential | Cold-Start & Failure Vulnerability |
| :--- | :--- | :--- | :--- |
| **1. Cross-Side Supply ↔ Demand (Brands ↔ Qualified Ateliers/Factories)** | More brands using standardized `R6` packages lower factory onboarding friction; more vetted ateliers/factories reduce sampling lead times for brands. | Moderate-to-Strong (regional clusters) | Severe initial chicken-and-egg problem; factories resist new software unless order volume is tangible; risk of disintermediation after first intro. |
| **2. Cross-Side Commerce (Curated Brands/Creators ↔ Consumers)** | Unique cut-and-sew drops attract style-engaged shoppers; engaged shoppers improve conversion for emerging brands. | Moderate (category-dependent) | High consumer acquisition cost (CAC); requires strict quality curation so poor garments do not poison marketplace trust. |
| **3. Proprietary Data & Engineering Learning Loop (`E1`–`E3` + Opt-In `P1`)** | Verified patterns, physical sample fit corrections, and opt-in return telemetry improve parametric defaults and fit-error calibration over time. | Potentially Highest Defensibility | **Strictly gated by tenant consent & Neutrality Firewall** (`Ch. 02`); currently at `0` physical garments—zero compounding exists today. |
| **4. Ecosystem Standards & Tooling Lock-In** | Standardized Fashion World Model recipes, graded block libraries, and ESPR DPP exports raise switching costs for technical teams. | Moderate-to-Strong (B2B retention) | Fails completely if `ASTM D6673` DXF export or pattern precision lags Gerber/Lectra/CLO (`Gate 4`). |

*Anti-Disintermediation Rule:* Patroner must earn repeat factory and brand participation through **continuous workflow value** (automated revision invalidation, grading/marker speed, escrow/AQL assurance, ESPR DPP compliance) rather than coercive lock-in (`STRATEGIC HYPOTHESIS`).

### 12.4 Investment & Capital Architecture (`PROPOSED ARCHITECTURE` — Zero Fabricated Valuations)

Because Patroner spans deep computational geometry, multimodal AI, physical apparel sampling, and regulated multi-party commerce, capital must be sequenced strictly to **evidence de-risking milestones** rather than premature consumer marketing burn (`ARCHITECTURE DECISION`; `STRATEGIC HYPOTHESIS`):

| Capital Stage (Illustrative Logic) | Primary Capability Build Funded | Mandatory Exit / Proof Gate Before Next Capital Deployment | Natural Investor / Partner Archetypes (Illustrative — **ZERO Confirmed Commitments**) |
| :--- | :--- | :--- | :--- |
| **Stage 1 — Technical Proof & Seed Foundation** | Python `services/fashion-engine` vertical slice (`M00`–`M02`); `PGQ-001` (`70/70`) authorized garment photography & blind review (`M04b`); `ASTM D6673` DXF bench test (`Gate 4`). | `M00`–`M02` accepted; `M04b` real-garment vision qualification complete; first verified external CAD round-trip (`externalCadInteroperabilityVerified: true`). | Deep-tech / industrial software pre-seed & seed funds; fashion-tech angels; non-dilutive European/industrial R&D grants. |
| **Stage 2 — Physical Realization & Pilot Expansion** | Calibrated 3D drape & `KES-F`/`FAST` textile lab validation (`Gate 5`); Auth/RBAC/multi-tenant DB (`Gate 11`); pilot atelier & Brand Studio cohort (`Gate 6`, `Gate 7`). | Verified physical proto-to-PP garment runs with measured fit/tolerance logs; repeatable paid `RF-02`/`RF-04` pilot cohorts; clean security audit. | Vertical SaaS & industrial AI Series A investors; strategic textile/apparel supply-chain partners (under strict neutrality terms). |
| **Stage 3 — Commercial Scaling & Regulated Infrastructure** | Qualified multi-region micro-factory network (`RF-07`); Marketplace & Own Label post-Gate 9 Neutrality Audit (`RF-08`, `RF-09`); Enterprise API & ESPR DPP (`RF-11`). | Audited unit economics across non-combinable financial ledgers; verified return-rate reduction vs. control; enterprise SLA readiness (`Gate 13`). | Growth equity, strategic luxury/apparel innovation arms (with hard IP/neutrality firewalls), supply-chain finance partners. |

*Strict Capital Disclosure (`VERIFIED SOURCE FACT`):* As of `02 December 2026`, Patroner records **zero confirmed institutional funding rounds, zero signed term sheets, zero revenue projections, and zero company valuations** inside this monograph.

---

## Chapter 13 — Go-To-Market, Supply-Side Acquisition & Content Authenticity Governance

### 13.1 Sequenced Demand-Side GTM (`PROPOSED ARCHITECTURE`)

Patroner rejects broad paid consumer acquisition prior to engineering and fulfillment proof (`VERIFIED SOURCE FACT`). Demand-side GTM follows three disciplined waves aligned with Chapter 06:
1. **Craft-Led Technical Credibility (Wave 1):** Direct partnerships with respected independent patternmakers, technical designers, and boutique design schools who test parametric block speed and `ASTM D6673` fidelity transparently—publishing real bench results rather than hype videos.
2. **Cohort-Based Brand Studio Launches (Wave 2):** Curated cohorts of emerging cut-and-sew brands (`S4`) and high-integrity fashion creators (`S5`) where Patroner proves measurable reductions in proto-sampling iterations and tech-pack errors.
3. **Editorial & Provenance-Led Consumer Discovery (Wave 3):** Consumer entry driven by real, physical, traceable drops—showcasing the exact craft, textile origin, and maker story behind every garment rather than disposable fast-fashion ads.

### 13.2 Supply-Side GTM: Acquiring Ateliers, Patternmakers & Micro-Factories (`PROPOSED ARCHITECTURE`)

A key audit finding on `v5.16` was the lack of explicit **supply-side GTM mechanics** (`VERIFIED SOURCE FACT`). Factories and sampling ateliers are skeptical of tech startups because poorly specified digital tech packs waste expensive sample-room hours. Patroner wins supply-side partners by solving their three highest-cost pain points:
1. **Zero-Ambiguity Tech Packs:** Guaranteeing that every `R4` sampling brief arriving at a partner atelier has passed `L1`–`L4` automated geometric and BOM completeness checks—eliminating unpaid back-and-forth clarification.
2. **Protected Escrow & Predictable Payment:** Standardizing milestone-based sampling and production payment rails so small ateliers never chase delinquent emerging-brand invoices.
3. **Digital Modernization Without Forced ERP Replacement:** Providing lightweight web/QR shop-floor scan apps and standard `ASTM D6673` DXF downloads (`[R9]`) that work alongside existing Lectra/Gerber plotters and cutting tables, while automatically generating EU ESPR DPP compliance records (`[R21]`) that help small European/Mediterranean factories win enterprise clients.

### 13.3 Content Authenticity, Anti-Spam & Regulatory Disclosure Governance (`ARCHITECTURE DECISION`; `EXTERNAL RESEARCH FINDING`)

Preserving `v5.16`'s strict content governance (`[R1]`–`[R4]`) and integrating enacted EU AI Act Article 50 mandates (`[R22]`):

1. **Zero Inauthentic Content / Anti-Spam Mandate (`[R3]`, `[R4]`):** Patroner prohibits mass-produced, repetitive, templated AI lookbook spam across YouTube, TikTok, Instagram, or storefront pages. All marketing and creator channels must adhere to YouTube's July 2025 Inauthentic Content & Channel Monetization Policy (`[R4]`) and Spam Policy (`[R3]`).
2. **Mandatory Commercial & Sponsorship Disclosure (`[R1]`, `[R2]`):** Every creator, stylist, or affiliate promoting a Patroner Brand Studio capsule or Marketplace garment must activate native platform commercial-content disclosures (TikTok Branded Content / Promoting a Brand `[R1]`, `[R2]`) and clear human-readable sponsorship labels.
3. **EU AI Act Article 50 Synthetic-Media Marking (`[R22]`):** Under Regulation (EU) 2024/1689 (as adjusted by Digital Omnibus Reg. (EU) 2026/1744), Article 50 transparency obligations took effect **2 August 2026** (with a transitional compliance deadline of **2 December 2026** for generative systems placed on the market prior to August 2026). Accordingly, **every AI-generated or AI-manipulated garment image, virtual try-on render, or synthetic model visual emitted by Patroner** must carry:
   - Machine-readable provenance metadata (e.g., C2PA / cryptographic content credentials where supported) marking the output as artificially generated or manipulated; and
   - Clear, persistent human-visible UI labeling distinguishing synthetic concept renders from real physical garment photography (`E1`).
4. **Honest Physical vs. Digital Representation:** Product listing pages may never pass off 3D cloth renders or AI concept visuals as photographs of physical garments already sewn in fabric (`Ch. 05.3`).


---

# PART IV — OPERATING GOVERNANCE

## Chapter 14 — Phased Roadmap, Engineering Gates & Immutable Governance Invariants

### 14.1 Expanded Phases A–G Architecture (13 Operational Dimensions)

Patroner operates strictly by **evidence-gated phases**, never calendar promises (`VERIFIED SOURCE FACT`). Preserving `v5.16`'s seven-phase progression (`Phases A–G`), `R5.17` specifies every phase across **13 operational dimensions** (`PROPOSED ARCHITECTURE` except Phase A `IMPLEMENTATION STATUS`):

#### Part A — Phase Scope, Users, Surface, Architecture & Evidence (Dimensions 1–7)

| Phase | 1. Core Objective | 2. Scope Boundary | 3. Primary Users | 4. Product Surface | 5. Required Architecture | 6. Required Evidence | 7. Commercial Model Active |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Phase A — Foundation & Qualification** | Prove core vision schema, Dataset Atelier governance, & Python deterministic vertical slice | Internal R&D & controlled evaluation only | Internal engineers, fashion reviewers, founding QA | Creative Vision UI, Central Admin (`AD-01`), Dataset Atelier (`PGQ-001`) | Current Vite/Express prototype transitioning to Python `services/fashion-engine` (`ADR-001`) | `M00`–`M02` closure; `PGQ-001` (`70/70` `E1`) closing `M04b` | None (pre-commercial R&D) |
| **Phase B — Deterministic CAD Wedge** | Deliver verified parametric 2D patterns & `ASTM D6673` DXF-AAMA for narrow core silhouettes | Woven tops, trousers, structured jackets (no full apparel catalog) | Independent designers (`S2`), patternmakers (`S3`) | AI Concept → Parametric 2D CAD → DXF-AAMA workbench | Authoritative Python geometry/offset kernel + Next.js contract boundary | Gate 3 geometry proof + Gate 4 external Gerber/Lectra/CLO round-trip | Paid beta `RF-01`, `RF-02` |
| **Phase C — Calibrated Simulation & Pilot Sampling** | Connect 2D blocks to calibrated 3D drape & physical proto-sampling ateliers | Controlled pilot brands & 3–5 vetted sampling ateliers | Early DTC brands (`S4`), pattern bureaus (`S3`), ateliers (`S7`) | 3D drape diagnostics (`C-IPC`), Brand Studio Stages 01–11, `R4`/`R5` tracking | `C-IPC` solver, `KES-F`/`FAST` fabric DB (`[R17]`), Auth/RBAC/DB (`Gate 11`) | Gate 5 physical fit correlation + Gate 6 pilot atelier proto/PP sign-off | `RF-02`, `RF-03`, `RF-04`, `RF-06` |
| **Phase D — Brand Studio & Controlled Ventures** | Scale repeatable 15-stage Brand Studio & selective Creator Ventures; audit Neutrality | Cut-and-sew capsules under strict content & financial governance | Emerging brands (`S4`), curated creators (`S5`), Own Label prep | Full Brand Studio OS (Stages 01–15), disclosure compliance (`[R22]`) | Segregated multi-party financial ledger (`Ch. 12.2`), Neutrality Firewall | Gate 7 Brand Studio repeatability + Gate 9 Neutrality Audit + Gate 12 disclosure | `RF-04`, `RF-05`, `RF-06`, pilot `RF-09` |
| **Phase E — Manufacturing Network & Marketplace Launch** | Activate multi-brand Marketplace & qualified micro-factory batch production | Curated third-party brands + Patroner Own Label (ring-fenced) | Consumers (`S1`), brands (`S4`–`S6`), micro-factories (`S7`) | Consumer Studio, Marketplace (`M1`–`M3`), Shop-Floor QR/ESPR DPP (`[R21]`) | Multi-tenant production DB, escrow/MoR engine, AQL traceability loop | Gate 8 Marketplace accounting + Gate 10 MoR/tax compliance | `RF-07`, `RF-08`, `RF-09` + prior SaaS |
| **Phase F — Bespoke / MTO & Enterprise APIs** | Enable unit-1 Made-to-Order micro-factory realization & private Enterprise World Model | Automated unit-1 cutting & regulated B2B enterprise deployments | Consumers (`S1`), enterprise houses (`S8`) | Gated VTO + MTO checkout (`M4`), Enterprise APIs, Private Dataset Atelier | Automated unit-1 grading/nesting, SOC 2/ISO 27001 controls, dedicated tenancy | Gate 13 enterprise SRE & compliance + unit-1 economics proof | `RF-10`, `RF-11`, `RF-12` |
| **Phase G — Global Integrated Fashion Operating System** | Scale multi-region manufacturing, longitudinal fit intelligence, & global ESPR DPP rails | Mature multi-domain ecosystem across S1–S9 | Full 10-role ecosystem (`Ch. 02.2`) | Unified global creative, engineering, manufacturing, & commerce OS | Multi-region modular services (extracted only where proven necessary) | Audited unit economics, longitudinal return reduction, annual neutrality audit | All 12 Revenue Families (`RF-01`–`RF-12`) |

#### Part B — GTM, Risks, Gates, Non-Goals & Status (Dimensions 8–13)

| Phase | 8. GTM Motion | 9. Primary Execution Risks | 10. Mandatory Entry Gate | 11. Mandatory Exit Gate | 12. Explicit Non-Goals | 13. Current Status (`02 Dec 2026`) |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| **Phase A** | Zero public GTM; internal R&D & expert evaluation | `PGQ-001` photography bottleneck; upstream AI instability | Program charter (`Gate Auth-1` partial) | `M00`–`M02` accepted; `M04b` (`70/70` `E1`) closed | No paid customers, no CAD claims, no marketplace | **ACTIVE (INCOMPLETE)** — `M00 NOT ACCEPTED`, `M04b BLOCKED` |
| **Phase B** | Craft-led patternmaker & technical studio seeding | Any notch/offset defect destroys technical trust | Gate 1, Gate 2, Gate 3 | Gate 4 (`externalCadInteroperabilityVerified: true`) | No consumer marketplace; no unverified fabric physics claims | **NOT STARTED / BLOCKED** |
| **Phase C** | Atelier-first supply GTM + curated emerging brand pilots | Simulation-to-fabric error; atelier QA inconsistency | Gate 4 + Gate 11 (Auth/RBAC/DB) | Gate 5 (Physical correlation) + Gate 6 (Atelier SLA) | No Patroner Own Label; no open creator signups | **NOT STARTED** |
| **Phase D** | Cohort-based Brand Studio & vetted creator onboarding | Human service drag; creator disclosure violations | Gate 5, Gate 6, Gate 11 | Gate 7, Gate 9 (Neutrality Audit), Gate 12 | No uncurated third-party marketplace listings | **NOT STARTED** |
| **Phase E** | Editorial, provenance-led consumer & brand drops | Marketplace cold-start CAC; fit-return erosion (`[R23]`) | Gate 8, Gate 9, Gate 10 | Audited non-combinable unit economics + AQL pass | No blank POD merch; no Own Label cross-tenant reads | **NOT STARTED** |
| **Phase F** | Enterprise B2B direct sales & textile/PLM alliances | Long procurement cycles; unit-1 logistics cost | Gate 11, Gate 13 | Signed enterprise SLAs + profitable MTO cohort | Never weaken tenant isolation for custom client hacks | **NOT STARTED** |
| **Phase G** | Global partner & ecosystem expansion | Multi-jurisdiction regulatory/customs complexity | Audited Phase F performance | Continuous annual governance & neutrality recertification | Never abandon deterministic proof for growth hacks | **LONG-HORIZON VISION** |

### 14.2 Non-Authorizing Cross-Map: Strategic Phases A–G ↔ Engineering Milestones (`M00`–`M10` & `Gate Auth-1`–`4`)

> **CRITICAL GOVERNANCE RULE (`VERIFIED SOURCE FACT`):** Mapping strategic phases (`Phases A–G`) to repository engineering milestones (`plan/05_WORKLOAD_DEPENDENCY_GRAPH.md`) is provided strictly for architectural alignment. **This table grants ZERO authorization to open any closed gate or start any blocked milestone.**

| Strategic Phase | Aligned Engineering Milestones | Governing Authorization Gate | Current Repository Status (`02 Dec 2026`) |
| :--- | :--- | :--- | :--- |
| **Phase A** | `M00` (Foundation & Reconciliation), `M01` (Authoritative Python Engine Spine), `M04a`/`M04b` (Vision Benchmark) | `Gate Auth-1` (limited foundation); `Gate Auth-2` (CLOSED) | `M00: NOT ACCEPTED` (Section 13A NOT READY); `M04a: ACCEPTED`; `M04b: BLOCKED` |
| **Phase B** | `M02` (Deterministic Geometry & Offset Proof), `M03` (External CAD / DXF-AAMA Interoperability) | `Gate Auth-2` (**CLOSED**) | `M02: BLOCKED ON GATE AUTH-2`; `isProductionReady: false`; `externalCadInteroperabilityVerified: false` |
| **Phase C** | `M05` (Calibrated 3D Physics & Material Mechanics), `M06` (Auth/RBAC/Multi-Tenant Persistence & Sampling Loop) | `Gate Auth-3` (**CLOSED**) | Blocked on `Gate Auth-2` & `Gate Auth-3`; `isCertified: false`; `DEC-13 Stage 2: CLOSED` |
| **Phase D–E** | `M07` (Brand Studio OS & Segregated Commerce Ledger), `M08` (Manufacturing Traceability & Neutrality Audit) | `Gate Auth-3` / `Gate Auth-4` (**CLOSED**) | Blocked; `P1-3: NOT AUTHORIZED`; `WP-D: NOT AUTHORIZED, NOT PREPARED, NOT STARTED` |
| **Phase F–G** | `M09` (Enterprise APIs, MTO & ESPR DPP Automation), `M10` (Global Scale & SRE Certification) | `Gate Auth-4` (**CLOSED**) | Future horizon; `AC-09: PENDING` |

### 14.3 The 18 Immutable Governance Invariants (Preserved Verbatim)

Every engineering sprint, investor document, product UI badge, and future monograph edition MUST preserve the following **18 Immutable Governance Invariants** exactly as recorded on `02 December 2026` until formally superseded by signed governance release evidence (`VERIFIED SOURCE FACT`):

1. **`M00: NOT ACCEPTED`**
2. **`Gate Auth-2: CLOSED`**
3. **`Gate Auth-3: CLOSED`**
4. **`Gate Auth-4: CLOSED`**
5. **`DEC-13 Stage 2: CLOSED`**
6. **`P1-3: NOT AUTHORIZED`**
7. **`M02: BLOCKED ON GATE AUTH-2`**
8. **`AC-09: PENDING`**
9. **`isProductionReady: false`**
10. **`isCertified: false`**
11. **`externalCadInteroperabilityVerified: false`**
12. **`cutOffsetSynthesizedInTs: false`**
13. **`Payload v2 and v3: FROZEN`**
14. **`Three Independent Authoring History Stacks: PRESERVED`**
15. **`OPP-2A: INDEPENDENT AND UNTOUCHED`**
16. **`WP-D: NOT AUTHORIZED, NOT PREPARED, NOT STARTED`**
17. **`M04a: ACCEPTED`**
18. **`M04b: BLOCKED`**

---

## Chapter 15 — Metrics, KPI Architecture & Operational Telemetry

### 15.1 The 12-Layer Patroner KPI Tree (`PROPOSED ARCHITECTURE`)

Patroner rejects vanity metrics (e.g., raw image generations or conflated GMV) in favor of a **12-layer operational KPI tree** directly tied to engineering proof, manufacturing reality, and non-combinable financial accounting:

| Layer | KPI Domain | Core Measurable Indicators | Governance Purpose |
| :---: | :--- | :--- | :--- |
| **01** | **Multimodal Vision Quality (`TR-01-INC-06`)** | Category/silhouette accuracy, visible-vs-inferred separation precision, `unavailable` calibration score, hallucination rate, JSON schema validity | Gates `M04b` & model selection (currently `0` live scores) |
| **02** | **Dataset Atelier & Benchmark Integrity** | Rights-cleared `E1` garment count (`PGQ-001` target `70/70`), inter-annotator agreement ($\kappa/\alpha$), zero garment-split leakage, SHA-256 verification rate | Prevents biased or legally tainted AI evaluation |
| **03** | **Deterministic Geometry & CAD Fidelity** | Curve closure pass rate, seam-length parity error (mm), cusp-safe offset pass rate, `ASTM D6673` round-trip fidelity across Gerber/Lectra/CLO | Gates `M02`, Gate 3, Gate 4 (`isProductionReady`) |
| **04** | **3D Simulation & Fit Calibration** | Simulated-vs-physical garment measurement delta (mm), strain-zone correlation vs. live fitting logs, `KES-F`/`FAST` fabric coverage (`[R17]`) | Gates Gate 5 (`isCertified`) |
| **05** | **Sampling & Technical Efficiency** | Average proto-to-PP sample iterations per SKU, tech-pack clarification tickets per atelier order, sample turnaround days | Proves Brand Studio operational value (`RF-04`/`RF-06`) |
| **06** | **Manufacturing Quality & SLA** | First-pass AQL inspection rate, defect rate by factory & garment class, on-time ex-factory delivery %, unit measurement compliance | Governs Manufacturing Network scorecards (`Ch. 09.3`) |
| **07** | **Traceability & ESPR DPP Completeness** | % of `R7` units with complete scan chain, valid ESPR DPP payload schema compliance (`[R21]`), material provenance verification rate | Ensures EU regulatory readiness (2026–2029) |
| **08** | **Product Engagement & Technical Retention** | Monthly active patternmakers/brands, revision-DAG depth per project, `R2 → R6` conversion rate, seat net dollar retention (NDR) | Tracks real workflow stickiness (`RF-01`–`RF-04`) |
| **09** | **Commerce & Fit-Return Performance** | Conversion rate by garment tier, **fit-related return rate vs. industry baseline** (`[R23]`), repeat buyer rate, NPS by audience | Tests core consumer & marketplace value thesis |
| **10** | **Non-Combinable Financial Accounting** | Separate tracking of GMV, Net Commission Revenue, SaaS ARR, Managed Fees, Own-Label Gross Margin, Escrow float, Cash runway (`Ch. 12.2`) | Prevents accounting distortion & enforces capital discipline |
| **11** | **Trust, Safety & Disclosure Compliance** | % of synthetic renders with EU AI Act Art. 50 metadata (`[R22]`), creator disclosure audit pass rate (`[R1]`–`[R4]`), prohibited-claim violations (target `0`) | Protects brand reputation & legal standing |
| **12** | **Security, Reliability & Neutrality Audit** | Protected-path integrity (`200/200`), zero unauthorized cross-tenant reads, zero Own-Label neutrality breaches, API uptime & deterministic replay pass rate | Enforces Gate 9, Gate 11, & Gate 13 |

---

## Chapter 16 — Legal, Regulatory, Privacy, IP & Platform Security Governance

### 16.1 Integrated Regulatory Horizon (2025–2029) (`EXTERNAL RESEARCH FINDING`; `ARCHITECTURE DECISION`)

Preserving `v5.16`'s legal foundations (`[R5]`–`[R7]`) and integrating enacted EU sustainability and AI legislation (`[R21]`, `[R22]`), Patroner designs for five primary regulatory regimes:

| Regulatory Instrument | Key Effective Dates (`EXTERNAL RESEARCH FINDING`) | Direct Patroner Architectural Requirement |
| :--- | :--- | :--- |
| **GDPR — Regulation (EU) 2016/679 (`[R5]`)** | Active since 2018 (Arts. 5, 25, 32) | Privacy-by-design for consumer body measurements, fit photos, & account telemetry; explicit purpose-bound consent; right to erasure without corrupting anonymized revision integrity. |
| **NIST SP 800-63-4 (`[R6]`)** | Finalized `31 July 2025` | Phishing-resistant multi-factor authentication (MFA), identity assurance tiers for administrative/brand accounts, and strict session lifecycle controls (target `Gate 11`). |
| **EU Digital Services Act — DSA (`[R7]`)** | Active (2024+) | Notice-and-action IP takedown mechanisms, trader traceability ("Know Your Business Customer") for Marketplace sellers (`M1`), transparent ranking & ad disclosures. |
| **EU ESPR — Regulation (EU) 2024/1781 (`[R21]`)** | In force `18 Jul 2024`; Large-enterprise ban on unsold apparel/footwear destruction `19 Jul 2026`; Central EU DPP Registry live `20 Jul 2026`; Textiles Delegated Act indicative `Q4 2027` (enforcement ~`2028–2029`) | Structured `R6`/`R7` Digital Product Passport schema capturing fiber composition, origin, repair/care instructions, & lifecycle traceability; supports zero-overproduction MTO workflows. |
| **EU AI Act — Reg. (EU) 2024/1689 & Digital Omnibus 2026/1744 (`[R22]`)** | GPAI rules `2 Aug 2025`; **Article 50 transparency & synthetic-content marking `2 Aug 2026` (transitional deadline `2 Dec 2026`)**; Annex III high-risk `2 Dec 2027` | Mandatory machine-readable marking (e.g., C2PA/metadata) & visible user disclosure on all AI-generated/manipulated garment imagery and synthetic try-on renders; full technical documentation of model limitations. |

### 16.2 Intellectual Property, Licensing & Dataset Rights Governance (`ARCHITECTURE DECISION`)

- **Customer & Brand IP Sovereignty:** Brands and designers retain 100% ownership of original designs, proprietary blocks, trademarks, and collection data (`Ch. 02.2`). Patroner receives only the narrow technical license required to host, compute, simulate, and render artifacts inside the tenant's workspace.
- **Zero-Unlicensed-Scraping Rule for Dataset Atelier:** Every garment photo entering `PGQ-001` (`E1`) must carry documented ownership, photography release, and brand/trademark clearance stored in the Intake & Provenance Vault (`Ch. 11.2`).
- **Open-Source & Dependency Hygiene:** Third-party geometry, physics, and AI libraries must undergo license compatibility review (GPL/AGPL contamination check) prior to commercial release.

### 16.3 Transparent Current Prototype vs. Target Security Posture Disclosure (`IMPLEMENTATION STATUS`)

In strict adherence to Patroner's engineering candor, `R5.17` explicitly contrasts what exists in `/app/applet` today against mandatory pre-commercial security requirements (`Gate 11`):

| Security Control Domain | Current `/app/applet` Prototype (`02 Dec 2026`) | Mandatory Target Posture Before Phase C / Commercial Data (`Gate 11`) |
| :--- | :--- | :--- |
| **Authentication & MFA** | **NOT IMPLEMENTED** (unauthenticated single-environment dev server) | NIST SP 800-63-4 compliant identity provider (`[R6]`), phishing-resistant MFA for Admin (`AD-01`) & Brand accounts |
| **Authorization & RBAC** | **NOT IMPLEMENTED** | Server-side least-privilege RBAC across all 10 ecosystem roles (`Ch. 02.2`), zero client-trusted role flags |
| **Multi-Tenant Isolation** | **NOT IMPLEMENTED** | Logical + row-level / schema-level tenant isolation + cryptographic Own-Label Neutrality Firewall (`Gate 9`) |
| **Database & Persistence** | Local JSON/filesystem manifests (`data/datasets/...`) | Hardened relational DB (`DEC-04`), encrypted-at-rest object storage, point-in-time recovery, append-only audit log |
| **Secrets & API Key Handling** | Server-side `process.env` Gemini proxy routes (`VERIFIED SOURCE FACT`) | Managed cloud KMS / secret manager with automated key rotation & scoped service accounts |
| **Dependency & Supply-Chain Audit** | **`package-lock.json` ABSENT** (`npm audit` fails with `ENOLOCK` — `GAP-07`) | Committed lockfile, automated SBOM generation, CI vulnerability scanning, & external penetration testing |

---

## Chapter 17 — Organization Design, Talent & Strategic Partner Architecture

### 17.1 The 12-Function Multidisciplinary Operating Model (`PROPOSED ARCHITECTURE`)

Building Patroner requires rare structural synthesis across industrial apparel craft, computational mathematics, AI evaluation, and regulated commerce (`VERIFIED SOURCE FACT`). `R5.17` defines a **12-function organizational blueprint** phased strictly to capital stages (`Ch. 12.4`):

| # | Organizational Function | Core Mandate | Activation Phase |
| :---: | :--- | :--- | :--- |
| **01** | **Executive Architecture & Governance** | Upholds Addendum v4.1, Platform Neutrality, gate discipline, and capital allocation | Phase A |
| **02** | **Computational Geometry & CAD Kernel Eng.** | Owns Python `services/fashion-engine`, Bezier/offset math, grading, `ASTM D6673` (`[R9]`) | Phase A–B |
| **03** | **3D Physics, Textile Mechanics & Avatar Eng.** | Owns `C-IPC` solver integration (`[R15]`), `KES-F`/`FAST` calibration (`[R17]`), `SMPL-X`/`ISO 8559` | Phase B–C |
| **04** | **AI Systems & Multimodal Evaluation Eng.** | Owns bounded AI-to-DSL compilation (`ADR-004`), model capability telemetry, evaluation harnesses | Phase A |
| **05** | **Fashion Technical Design & Master Patternmaking** | Provides human domain truth, blind `PGQ-001` dual review, CAD bench auditing, atelier redlining | Phase A |
| **06** | **Dataset Atelier & Provenance Operations** | Manages physical garment photography, rights clearance, adjudication, & datasheet publishing (`[R20]`) | Phase A–B |
| **07** | **Web Platform & Interactive Studio Eng.** | Owns Next.js (`apps/web`), typed contracts (`packages/contracts`), Central Admin (`AD-01`) | Phase A–B |
| **08** | **Security, Cloud Infrastructure & SRE** | Owns Auth/RBAC, multi-tenant DB, deterministic replay, SBOM/pen-testing (`Gate 11`, `Gate 13`) | Phase B–C |
| **09** | **Brand Studio & Creator Venture Operations** | Executes Stages 01–15 guided brand launches, capsule merchandising, & creator disclosure QA | Phase C–D |
| **10** | **Manufacturing Network & Quality Assurance** | Onboards ateliers/micro-factories, audits AQL compliance, deploys shop-floor QR/DPP traceability | Phase C–E |
| **11** | **Commerce, Marketplace & FinTech Operations** | Manages non-combinable financial ledgers, Merchant-of-Record compliance, escrow, returns | Phase D–E |
| **12** | **Legal, Regulatory, IP & Neutrality Audit** | Oversees GDPR, DSA, ESPR/DPP (`[R21]`), EU AI Act (`[R22]`), IP licensing, & Neutrality Firewall audits | Phase B–G |

### 17.2 Strategic Partner Categories & Zero-Fabrication Disclosure (`VERIFIED SOURCE FACT`)

Patroner's target ecosystem relies on six strategic partner archetypes: (1) Textile Testing Labs (`KES-F`/`FAST`), (2) Pilot Sampling Ateliers, (3) Agile Micro-Factories & Digital Cutting Centers, (4) Industrial CAD/PLM Interoperability Validators, (5) Academic Fashion-Engineering Research Groups, and (6) Payment/Escrow & Logistics Providers.

> **Mandatory Disclosure (`VERIFIED SOURCE FACT`):** As of `02 December 2026`, Patroner records **zero confirmed executive hires, zero signed advisory agreements, zero binding factory or textile-lab contracts, and zero commercial enterprise partnerships** in this monograph. All roles and partner categories above represent target architecture only.

---

## Chapter 18 — Enterprise Risk Register & Mitigation Architecture

Reconciling `v5.16` Chapter 18 with `plan/07_RISK_AND_OPEN_DECISIONS_REGISTER.md` and Stage I audit findings (`VERIFIED SOURCE FACT`), `R5.17` maintains an active **22-risk enterprise register**:

| ID | Risk Title | Category | Likelihood | Impact | Early Warning Trigger | Concrete Mitigation Strategy | Owner |
| :---: | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| **R-01** | AI hallucination of unseen garment construction / fiber | AI / Quality | High | High | Hallucination >5% or unsupported fiber claims in eval | Enforce `visible`/`inferred`/`unavailable` schema; block claims until `M04b` (`PGQ-001` 70/70) closes | AI & Fashion QA |
| **R-02** | `PGQ-001` real photography acquisition bottleneck (`0/70`) | Data / Ops | High | Critical | Zero `E1` garments ingested >60 days post-DA tooling | Fund dedicated physical garment procurement & studio capture sprint with rights-cleared garments | Dataset Ops |
| **R-03** | Upstream Gemini API 503 unavailability / schema/quota limits | External Dep | High | Medium | Live error rate >2% or quota exhaustion on target model | Model-aware capability state (`INC-05`), multi-provider adapter abstraction in Python engine | AI Systems |
| **R-04** | CAD offset/cusp failure or broken `ASTM D6673` DXF export | Engineering | Medium | Critical | Any dropped notch, open seam, or scale drift in Gerber/Lectra | Keep `cutOffsetSynthesizedInTs: false`; build authoritative Python kernel + Gate 4 vendor bench tests | CAD Kernel Eng |
| **R-05** | Simulation-to-physical fabric fit divergence | Physics / Fit | High | High | >15mm systematic measurement delta vs. proto samples | Pair `C-IPC` with `KES-F`/`FAST` lab constants (`[R17]`); prohibit fit certification pre-Gate 5 | 3D Physics Eng |
| **R-06** | Premature commercial/investor overclaiming | Governance | Medium | Critical | External deck uses prohibited phrases (`Ch. 05.3`) | Mandatory pre-release review against Ch. 05.3 & Appendix F lifting gates | Exec Governance |
| **R-07** | Scope creep across 11 domains exhausting seed capital | Strategic | High | Critical | Parallel build across >2 domains before Wave 1 gates pass | Enforce strict Phase A–G & `Gate Auth-1`–`4` progression; reject unapproved scope | Exec Governance |
| **R-08** | Prototype security exposure (no Auth/RBAC/DB today) | Security | High | Critical | Attempt to onboard external client data on current prototype | Hard freeze on external client PII/IP until Gate 11 Auth/RBAC/DB + pen-test complete | Security & SRE |
| **R-09** | Missing `package-lock.json` (`ENOLOCK`) supply-chain risk | Security | Medium | Medium | Unaudited transitive package drift | Lock dependency graph & enable automated SBOM/CVE checks in production repo | Security & SRE |
| **R-10** | Platform Neutrality breach (Own Label vs. 3rd-party brands) | Trust / Legal | Low | Critical | Any shared analytics/DB role between Own Label & tenants | Enforce logical/cryptographic tenant isolation + independent Gate 9 audit pre-launch | Legal & Security |
| **R-11** | Financial misreporting (conflating GMV with Net Revenue) | Financial | Medium | High | Blended top-line metric appears in finance/investor reports | Enforce 8 non-combinable financial definitions (`Ch. 12.2`) & audited MoR sub-ledgers | FinTech Ops |
| **R-12** | EU AI Act Article 50 non-compliance (2 Dec 2026 deadline) | Regulatory | High | High | Unmarked synthetic garment images published in EU (`[R22]`) | Implement mandatory C2PA/metadata marking & visible synthetic labels in all UI exports | Legal & Web Eng |
| **R-13** | EU ESPR / Digital Product Passport schema drift (`[R21]`) | Regulatory | Medium | Medium | Textiles Delegated Act (~Q4 2027) adds new mandatory fields | Design extensible `R6`/`R7` DPP schema mapped to EU Registry specifications | Mfg & Legal |
| **R-14** | Creator spam / undisclosed sponsorship penalties (`[R1]`–`[R4]`) | Compliance | Medium | High | Creator publishes unlabeled promo or templated AI spam | Enforce contractual disclosure clauses, automated pre-launch QA, & Gate 12 audit | Brand Studio |
| **R-15** | Factory disintermediation after initial brand-atelier match | Commercial | Medium | Medium | Brands bypass Patroner after 1st sample run | Deliver continuous workflow value (revision DAG, escrow, AQL, ESPR DPP automation) | Mfg Network |
| **R-16** | High e-commerce fit returns eroding Marketplace economics | Commercial | High | High | Marketplace return rate tracks >24% industry baseline (`[R23]`) | Gate VTO claims; deploy ISO 8559 ease guidance & closed-loop block refinement | Commerce Ops |
| **R-17** | Human service drag in Brand Studio eroding software margins | Operational | High | Medium | Technical QA hours scale linearly with every SKU | Productize automated `L1`–`L4` geometry/BOM checks before human patternmaker review | Brand Studio |
| **R-18** | Dossier numbering divergence & missing source PDFs (`GAP-01`–`04`) | Governance | Medium | Medium | Engineers implement conflicting specs from different dossier indices | Maintain explicit divergence table (`App. E`); retrieve & archive canonical standalone PDFs | Exec Governance |
| **R-19** | Dual-runtime drift between Vite/Express prototype & Addendum v4.1 | Architecture | High | High | New domain logic leaks into TypeScript UI/Express layer | Enforce `ADR-001` boundary; route all new engineering authority strictly into Python engine | Architecture Lead |
| **R-20** | Third-party dataset/image copyright or trademark claim | Legal / IP | Low | Critical | Unverified web image enters Dataset Atelier `E1` | Enforce Intake Vault rights documentation + SHA-256 chain of custody + zero web-scraping | Dataset & Legal |
| **R-21** | Micro-factory AQL failure causing brand launch recall | Supply Chain | Medium | High | Defect rate exceeds contracted AQL threshold on live drop | Mandatory `R5` PP sample lock, in-line inspection checkpoints, & escrow holdbacks | Mfg QA |
| **R-22** | Hybrid fashion-tech talent scarcity delaying Phases B–C | Organization | High | High | Critical Python geometry / master patternmaker roles unfilled >90d | Build advisory/contract bridges with European pattern bureaus & computational geometry labs | Exec & Talent |

---

## Chapter 19 — Unified Open Decisions & 12-Track Strategic Research Agenda

### 19.1 Unified Open Decisions Register (`OPEN DECISION`)

`R5.17` reconciles open decisions from `Patroner_v5.16_Master.pdf`, `plan/07_RISK_AND_OPEN_DECISIONS_REGISTER.md` (`DEC-01`–`DEC-13`), and Dataset Atelier (`PATRONER-DA-MASTER-01`) into a single traceable register:

| Decision ID | Domain | Unresolved Question | Governing Gate / Deadline | Current Status |
| :--- | :--- | :--- | :--- | :--- |
| **`DEC-01`** | Security / Tenancy | Final logical vs. physical tenant-isolation model & Own-Label firewall verification spec | Gate 9 / Gate 11 | `OPEN DECISION` |
| **`DEC-02`** | Geometry Kernel | Exact Python computational geometry stack (exact arithmetic / NURBS / offset library licensing) | `M01` / `M02` (`Gate Auth-2`) | `OPEN DECISION` |
| **`DEC-03`** | CAD Interop | Target reference CAD bench suite (Gerber AccuMark, Lectra Modaris, Optitex, CLO) & tolerance threshold | Gate 4 | `OPEN DECISION` |
| **`DEC-04`** | Persistence | Authoritative relational system-of-record database engine & revision-DAG storage schema | `M01` / Gate 11 | `OPEN DECISION` |
| **`DEC-05`** | Orchestration | Asynchronous job queue / worker orchestration engine for geometry, physics, & AI batch jobs | `M01` / Phase C | `OPEN DECISION` |
| **`DEC-06`** | 3D Physics | Production cloth solver architecture (custom `C-IPC` `[R15]` vs. licensed kernel) & GPU cost ceiling | Gate 5 | `OPEN DECISION` |
| **`DEC-07`** | Body Semantics | Standard anthropometric body representation (`ISO 8559` `[R10]` + `SMPL-X` `[R16]` licensing compliance) | Phase C | `OPEN DECISION` |
| **`DEC-08`** | AI Model Routing | Multi-provider LLM/VLM routing policy, latency SLA, & fallback behavior under Gemini 503/quota events | `M04b` / Phase B | `OPEN DECISION` |
| **`DEC-09`** | Commerce / Tax | Multi-jurisdiction Merchant-of-Record, VAT/sales-tax engine, & escrow banking partner selection | Gate 8 / Gate 10 | `OPEN DECISION` |
| **`DEC-10`** | Manufacturing | Pilot geography for initial sampling ateliers & agile micro-factories (e.g., EU/Portugal/Italy vs. hybrid) | Gate 6 | `OPEN DECISION` |
| **`DEC-11`** | Contract Versioning | Evolution policy beyond frozen `Payload v2` and `v3` once Python `services/fashion-engine` goes live | `Gate Auth-2` | `OPEN DECISION` (`v2`/`v3` FROZEN) |
| **`DEC-12`** | Dataset Acquisition | Funding, procurement logistics, & studio capture protocol for `PGQ-001` (`70` real physical garments) | `M04b` | `OPEN DECISION` (`0/70` today) |
| **`DEC-13`** | Program Staging | Authorization criteria for `DEC-13 Stage 2` transition beyond current foundation phase | Executive Governance | `DEC-13 Stage 2: CLOSED` |
| **`DEC-DA-01`** | Dataset Atelier | Migration path from local JSON manifests to authenticated multi-reviewer relational backend | Gate 11 | `OPEN DECISION` |
| **`DEC-DOC-01`** | Corpus Hygiene | Archival retrieval & canonical reconciliation of missing standalone Dossiers `01`–`16` (`GAP-01`, `GAP-02`) | Next Monograph Revision | `OPEN DECISION` |

### 19.2 The 12-Track Actionable Strategic & Technical Research Plan (`PROPOSED ARCHITECTURE`)

| Track | Research Focus | Concrete Validation Output | Target Horizon |
| :---: | :--- | :--- | :--- |
| **R-01** | `PGQ-001` Physical Garment Capture & Dual-Review Protocol | `70/70` rights-cleared `E1` garments, inter-annotator $\kappa/\alpha$ datasheet (`[R20]`), `M04b` evaluation report | Immediate (Phase A) |
| **R-02** | Programmatic Parametric DSL Architecture (`[R8]`, `[R13]`) | Formal Python garment-program grammar mapping AI JSON proposals into deterministic pattern graphs | Phase A–B |
| **R-03** | Exact Offset Curves, Cusp Resolution & `ASTM D6673` Round-Trip (`[R9]`) | Automated test suite proving 0 dropped notches/seams across external industrial CAD plotters | Phase B (`Gate 4`) |
| **R-04** | Textile Lab Characterization (`KES-F` / `FAST` `[R17]`) | Calibrated material parameter library for initial 15–25 core woven & knit apparel fabrics | Phase B–C |
| **R-05** | Physical-to-Simulated Fit Error Bounds (`[R15]`, `[R16]`) | Controlled proto-garment measurement study establishing quantitative fit confidence intervals | Phase C (`Gate 5`) |
| **R-06** | `ISO 8559` Anthropometric Grading Rules (`[R10]`) | Audited parametric grading rules across core size curves with zero proportion distortion | Phase B–C |
| **R-07** | EU ESPR Textiles Delegated Act & DPP Schema Alignment (`[R21]`) | Machine-readable DPP JSON-LD prototype aligned to EU Central Registry (live 20 Jul 2026) | Phase C–D |
| **R-08** | EU AI Act Article 50 C2PA / Content Credentials Integration (`[R22]`) | Verified synthetic-image provenance watermarking & UI disclosure compliance audit | Immediate (2026) |
| **R-09** | Pilot Sampling Atelier Workflow Ethnography | Ground-truth time/cost study of tech-pack clarification & proto-sample defects with 5–10 ateliers | Phase B–C |
| **R-10** | Platform Neutrality Firewall Technical Audit Design | Formal third-party audit checklist proving zero Own-Label cross-tenant read vectors | Phase C–D (`Gate 9`) |
| **R-11** | Bottom-Up Willingness-to-Pay & Unit-Economics Discovery | Structured pricing & cohort interviews across `S2`–`S6` replacing speculative market sizing | Phase B–C |
| **R-12** | Multi-Party Apparel Escrow, Returns & MoR Tax Architecture | Legal/accounting memo locking `M1`–`M4` settlement rails across EU/UK/US jurisdictions | Phase D (`Gate 10`) |

---

## Chapter 20 — Living-Document Protocol & R5.17 Version Control

### 20.1 Upgraded Living-Document Protocol (`ARCHITECTURE DECISION`)

Preserving `v5.16`'s living-document discipline (`VERIFIED SOURCE FACT`) and upgrading it for institutional auditability:
1. **Immutable Archival Lineage:** No baseline monograph PDF (including `Patroner_v5.16_Master.pdf`) is ever overwritten, altered, or deleted. Every new edition publishes into a versioned release directory with SHA-256 verification.
2. **Evidence-Promotion Rule:** No statement may be promoted from `STRATEGIC HYPOTHESIS` or `PROPOSED ARCHITECTURE` to `PROJECT-REPORTED RESULT` or `INDEPENDENTLY VERIFIED RESULT` without an attached dated artifact, reproducible verification method, and explicit change-register entry.
3. **Zero Silent Deletions:** Prior strategic commitments, prohibited claims, unresolved source gaps, and governance invariants may only be modified or retired through an explicit signed change record documenting the closing gate evidence.
4. **Synchronized Companion Artifacts:** Every major edition release must ship synchronized Markdown, Publication PDF, Editable DOCX, Architecture & System Map PDF, Change Register, Chapter Integration Matrix, Research Register, and Release Verification Report.

### 20.2 Formal R5.17 Update Record (`02 December 2026`)

| Field | Record |
| :--- | :--- |
| **Edition** | `R5.17 — Deeply Audited, Expanded and Consolidated Master` |
| **Prior Baseline** | `Patroner_v5.16_Master.pdf` (`05 November 2026`, `42` pages, `652,516` bytes) |
| **Forensic Audit Completed** | 100% page-by-page audit (`p. 1`–`p. 42`), 20 chapters × 14-point audit, Appendices A–F, repository source audit (`docs/monograph/r5.17/audit/`) |
| **Major Additions** | Standardized 9-class inline evidence taxonomy; 11 status-labeled SVG architecture diagrams (`D01`–`D11`); verified page-numbered TOC; Addendum v4.1 / `ADR-001`–`ADR-009` reconciliation; full Ch. 11 Dataset Atelier (`PATRONER-DA-MASTER-01`, `PGQ-001` `0/70`, `TR-01-INC-06`, `E1`–`E3`) expansion; 12 Revenue Families × 11 dimensions + Network Effects + Capital Architecture; Phases A–G × 13 dimensions + `M00`–`M10` cross-map; 18 Immutable Invariants verbatim; 16 new primary external references (`[R8]`–`[R23]`); 3-way dossier numbering divergence disclosure. |
| **Preserved Intact** | All 4 Parts, all 20 Chapters, all Appendices A–F, all Platform Neutrality & prohibited-claim rules, 4 merchant models, 8 non-combinable financial definitions, Dossier 02/04 gap flag, Canonical Strategic Statement, and all 18 governance invariants. |

---

# APPENDICES

## Appendix A — Technical Architecture & Domain Reference Specifications (`A1`–`A14`, Reconciled with Addendum v4.1)

Reconciling `v5.16` Appendix A (`pp. 34–36`, `VERIFIED SOURCE FACT`) with `Patroner Architecture Correction Addendum v4.1`, `ADR-001`–`ADR-009`, and `DEC-11` (`ARCHITECTURE DECISION`):

| Spec ID | Technical Domain | Authoritative Runtime Owner (`Addendum v4.1`) | Canonical Specification & Reconciliation Status (`02 Dec 2026`) |
| :---: | :--- | :--- | :--- |
| **`A1`** | **Domain System of Record & Revision DAG** | Python (`services/fashion-engine`) | Immutable content-addressed revision nodes (`ADR-002`); relational DB (`DEC-04` OPEN). Current prototype uses local JSON only. |
| **`A2`** | **Typed Contract Layer & API Orchestration** | Shared (`packages/contracts`) | OpenAPI / Pydantic ↔ TypeScript contracts; **`Payload v2` and `v3` FROZEN** (`DEC-11` governs future `v4+`). |
| **`A3`** | **Parametric 2D Pattern Geometry Kernel** | Python (`services/fashion-engine`) | Parametric curves, dart/pleat topology, exact offset/cusp resolution (`ADR-009`). **`cutOffsetSynthesizedInTs: false`**, **`isProductionReady: false`**. |
| **`A4`** | **Material & Fabric Mechanical Properties** | Python (`services/fashion-engine`) | Anisotropic constitutive parameters calibrated to `KES-F` / `FAST` (`[R17]`) + shrinkage/hygral limits. Target specification. |
| **`A5`** | **Fit Prediction Objectives & Error Bounds** | Python (`services/fashion-engine`) | Explicit ease/tension tolerances with declared uncertainty intervals; no silent point-estimate guarantees (`isCertified: false`). |
| **`A6`** | **Validation Benchmarks & Qualification (`PGQ`)** | Python + Dataset Atelier (`AD-01`) | `TR-01-INC-06` (`M04a ACCEPTED`, `M04b BLOCKED`); Dataset Atelier tooling reported (`PROJECT-REPORTED RESULT`), `PGQ-001` at `0/70` `E1` garments. |
| **`A7`** | **Multimodal Design Interpretation** | Python AI Orchestrator (`ADR-004`) | Model-aware capability records (`INC-05`), flattened schema compliance (`INC-04`), visible-vs-inferred-vs-unavailable tagging. |
| **`A8`** | **Garment Recipes & Parametric DSL** | Python (`services/fashion-engine`) | Component-oriented programmatic recipes inspired by `GarmentCode` / `Design2GarmentCode` (`[R8]`, `[R13]`), compiled deterministically. |
| **`A9`** | **3D Cloth Simulation Credibility** | Python / Native Solver (`DEC-06`) | Penetration-free contact mechanics (`C-IPC` `[R15]`), solver-version pinned to Revision DAG, diagnostic-only until Gate 5 closes. |
| **`A10`** | **Body & Anthropometric Avatar Semantics** | Python (`services/fashion-engine`) | `ISO 8559-1/-2` landmarks (`[R10]`) & parametric articulated body targets (`SMPL-X` `[R16]`); privacy-scoped under GDPR (`[R5]`). |
| **`A11`** | **Pattern Grading & Marker Yield** | Python (`services/fashion-engine`) | Proportional multi-size grading rules & deterministic 2D marker nesting; target Phase B–C (`Gate 3`/`Gate 4`). |
| **`A12`** | **Manufacturing Release (`R6`) & `ASTM D6673`** | Python (`services/fashion-engine`) | Frozen DXF-AAMA (`[R9]` layers 1–15), locked BOM, 8-layer Evidence Matrix, ESPR DPP payload (`[R21]`). **`externalCadInteroperabilityVerified: false`**. |
| **`A13`** | **Shop-Floor Traceability & AQL QC** | Python + Lightweight Factory Web | Scan-event ledger (lot → cut → sew → AQL → ship) bound to `R6` Revision Hash; target Phase E (`Gate 6`). |
| **`A14`** | **Platform Security, Auth & Tenant Isolation** | Infra / Gateway + Python | NIST SP 800-63-4 (`[R6]`), least-privilege RBAC, cryptographic Own-Label Neutrality Firewall (`Gate 9`, `Gate 11`). **NOT implemented in current prototype.** |

---

## Appendix B — Historical Evidence & Milestone Status Ledger

### B.1 Preserved v5.16 Baseline Ledger (`05 November 2026` — Preserved Intact)

All historical status records from `Patroner_v5.16_Master.pdf` p. 37 (`VERIFIED SOURCE FACT`) are retained unmodified as the baseline anchor:
- Strategic architecture, Platform Neutrality policy, prohibited-claim rules, 12 Revenue Families, 4 Merchant Models, and 8 non-combinable financial definitions were established at `v5.16` freeze.
- Production CAD readiness (`isProductionReady`), physical fit certification (`isCertified`), external CAD interoperability (`externalCadInteroperabilityVerified`), and live commercial manufacturing were all recorded as **unverified / not achieved** as of `05 November 2026`.

### B.2 Post-v5.16 Dated Reconciliation Ledger (`06 November – 02 December 2026`)

| Date | Program / Artifact | Verified Status & Classification | Key Evidentiary Notes & Remaining Blockers |
| :--- | :--- | :--- | :--- |
| **15 Nov 2026** | `plan/decisions/ADR-001`–`ADR-009` | `ARCHITECTURE DECISION` | Codifies `Addendum v4.1` Hybrid Python (`services/fashion-engine`) + Next.js (`apps/web`) boundary & `packages/contracts`. |
| **Nov 2026** | `M00_EVIDENCE_RECONCILIATION_REPORT.md` | `VERIFIED SOURCE FACT` | **`M00: NOT ACCEPTED`** (Section 13A `NOT READY`); `Gate Auth-2/3/4: CLOSED`; `AC-09: PENDING`; `M02: BLOCKED ON GATE AUTH-2`. |
| **Nov 2026** | `TR-01-INC-03-LQ-03` & `TR-01-INC-04` | `VERIFIED SOURCE FACT` | Diagnosed Gemini 503 instability & HTTP 400 vision schema state-complexity failure; remediated vision schema for `gemini-3.1-flash-lite`. |
| **Nov 2026** | `TR-01-INC-05` Final Audit | `VERIFIED SOURCE FACT` | Implemented model-aware capability cards (`gemini-3.1-flash-lite` vs. `gemini-4-hydrogen`), independent verification states, & benchmark manifest validation. |
| **Nov 2026** | `TR-01-INC-06` Fashion Vision Benchmark | `VERIFIED SOURCE FACT` | **`M04a: ACCEPTED`** (human-reviewed benchmark framework & governance); **`M04b: BLOCKED`** (`0` authorized real garment images; original `LQ-01` set unavailable). |
| **Nov–Dec 2026** | `AD-01` & `PATRONER-DA-MASTER-01` (Dataset Atelier) | `PROJECT-REPORTED RESULT` | Reported Central Admin Dashboard (`AD-01`) + 9 Dataset Atelier sub-modules (`1,148/1,148` automated tests). **`PGQ-001` = `0/70` real garments**; local JSON storage; no Auth/RBAC; tooling ≠ qualification. |
| **02 Dec 2026** | Protected-Path Integrity & Baseline Audit | `INDEPENDENTLY VERIFIED RESULT` | `verify-tr01-protected-paths.mjs`: **`200/200` checked files, `0` violations**; `Patroner_v5.16_Master.pdf` SHA-256 unchanged (`6e238c03...ddcdaf3`); `package-lock.json` absent (`ENOLOCK`). |

---

## Appendix C — Commercial, Accounting, Network Effects & Capital Definitions Reference (`C1`–`C6`)

- **`C1` — Gross Merchandise Value (GMV):** Total buyer checkout value of third-party goods on Marketplace (`M1`) excluding canceled pre-fulfillment orders. *Strictly non-revenue.*
- **`C2` — Net Revenue (Non-Combinable Sub-Components):** Sum of independently reported lines: (a) SaaS & Compute Revenue, (b) Net Marketplace Commission (`M1`), (c) Brand Studio / Venture Service Fees (`M2`), and (d) Principal Own-Label Net Product Sales (`M3`, always reported alongside explicit physical COGS and returns).
- **`C3` — Take Rate:** Net Marketplace Commission divided by settled `M1` GMV (never inflated with payment pass-throughs or factory settlements).
- **`C4` — Pass-Through & Escrow Liabilities:** Third-party factory/atelier/carrier funds and preorder/royalty escrow balances tracked on balance sheet only (`Ch. 12.2`).
- **`C5` — Network Effect Qualification Criteria:** Any future claim of active network effects requires empirical cohort data proving declining CAC, rising brand-factory repeat velocity, or measurable fit-return reduction attributable to ecosystem scale—currently `STRATEGIC HYPOTHESIS`.
- **`C6` — Capital Milestone Discipline:** Capital deployment is tracked against technical/commercial de-risking gates (`Ch. 12.4`, `App. F`) rather than vanity headcount or unverified valuation benchmarks.

---

## Appendix D — Operational Checklists & Readiness Templates (`D1`–`D4`)

### `D1` — Pre-Release Technical Design Checklist (`R5 → R6`)
- [ ] `L1`–`L2`: All panels closed, zero self-intersections, seam lengths paired, Python-computed cusp-safe allowances (`cutOffsetSynthesizedInTs: false`).
- [ ] `L3`: `ASTM D6673` DXF-AAMA (`[R9]`) verified on external CAD viewer/plotter (`externalCadInteroperabilityVerified: true` required before commercial claim).
- [ ] `L4`–`L6`: Locked fabric/trim BOM, shrinkage tolerance (`FAST-4`), signed PP physical sample measurement delta log.
- [ ] `L7`–`L8`: Graded size-set (`ISO 8559` `[R10]`), marker yield check, AQL QC spec, and ESPR DPP payload (`[R21]`) locked to Revision Hash.

### `D2` — Sampling Atelier & Micro-Factory Onboarding Checklist (`Gate 6`)
- [ ] Legal entity, labor/environmental compliance, and confidentiality/IP agreement executed.
- [ ] Machine park, fabric-class specialty, MOQ, lead-time, and CAD/plotter format verified via live test-garment bench cut.
- [ ] Shop-floor QR traceability & AQL inspection workflow tested end-to-end on pilot batch.
- [ ] Milestone payment & escrow settlement rails configured and verified.

### `D3` — Dataset Atelier `PGQ-001` Garment Qualification Checklist (`M04b`)
- [ ] Physical garment rights, ownership proof, and studio capture release uploaded and verified (`E1` only; zero web scrapes or AI renders).
- [ ] Multi-angle photography complete and cryptographically locked via SHA-256 checksums.
- [ ] Independent blind dual human review completed with zero AI output exposure; senior adjudication & $\kappa/\alpha$ agreement recorded.
- [ ] Garment assigned atomically at **garment level** to one split (`dev`, `eval`, or sealed `holdout`) with frozen datasheet (`[R20]`).

### `D4` — Content Authenticity & EU AI Act Article 50 Compliance Checklist (`Gate 12`)
- [ ] All AI-generated or manipulated garment visuals carry machine-readable provenance metadata & visible synthetic labeling (`[R22]`).
- [ ] Physical garment photography (`E1`) is clearly distinguished from 3D simulation renders and AI concept visuals.
- [ ] Creator/affiliate posts carry mandatory platform commercial disclosures (`[R1]`, `[R2]`) and satisfy anti-spam/originality standards (`[R3]`, `[R4]`).
- [ ] Zero prohibited claims (`Ch. 05.3`) appear in storefront copy, pitch decks, or press releases.

---

## Appendix E — Source Corpus, Reconciliation Register & External References

### E.1 Internal Source Corpus, Preserved Dossier 02/04 Gap & 3-Way Numbering Divergence

Preserving `v5.16` Appendix E's explicit `SOURCE RECONCILIATION GAP` for **Dossiers 02 & 04** (`VERIFIED SOURCE FACT`), the Stage I Forensic Audit further uncovered a **three-way dossier numbering divergence** across workspace artifacts. `R5.17` publishes all three mappings side by side transparently without inventing any missing standalone PDF content:

| Dossier # | `v5.16` Appendix E Mapping (05 Nov 2026) | `ADR-001` Citation (15 Nov 2026) | `plan/01_SOURCE_REGISTER` (`R2.1.2-R1`) | Reconciliation Status |
| :---: | :--- | :--- | :--- | :--- |
| **01** | `v4.9` — Domain System of Record | Domain System of Record | Parametric Pattern Geometry & Anthropometry | Divergent numbering |
| **02** | **`SOURCE RECONCILIATION GAP` (Missing)** | `v5.0` — API Workflows & Orchestration | System Architecture & Monorepo Topology | **3-Way Divergence / Gap Preserved** |
| **03** | `v5.1` — Pattern Geometry | Pattern Geometry | Cubic Bezier & Exact Arc-Length | Divergent numbering |
| **04** | **`SOURCE RECONCILIATION GAP` (Missing)** | `v5.2` — Material & Fabric Mechanics | Exact Offset Curves & Cusp Resolution | **3-Way Divergence / Gap Preserved** |
| **05–16** | `v5.3`–`v5.14` (Fit Objectives, Benchmarks, Multimodal, Recipes, Materials, Sim Credibility, Body, Fit Opt, Grading, Mfg Release, Traceability, Security) | Not separately re-indexed | Interval Arithmetic, Topology, DXF-AAMA, Nesting, Fabric Mechanics, 3D Cloth, GenAI, Bayesian Fit, FinTech Sub-Ledger, Crypto Provenance, Micro-Factory CAM, Replay/SRE | Divergent numbering; standalone PDFs absent (`GAP-01`, `GAP-02`) |

### E.2 Seven Documented Unresolved Source Gaps (Zero Fabrication Guarantee)

1. **`GAP-01`:** Standalone PDFs for Specialist Dossiers `02` & `04` (missing in `v5.16` and divergent across `ADR-001` vs. `R2.1.2-R1`).
2. **`GAP-02`:** Standalone PDFs for Specialist Dossiers `01`, `03`, and `05`–`16` (only `v5.16` App. A summaries exist in workspace).
3. **`GAP-03`:** Standalone PDFs for `Patroner_Architecture_Correction_Addendum_v4.1.pdf` and `Patroner_Architecture_Revision_v4.5.pdf` (authority verified via Owner Brief & `ADR-001`–`ADR-009`).
4. **`GAP-04`:** Standalone intermediate monographs `v5.14` (352 pp.) and `v5.15`.
5. **`GAP-05`:** Original `LQ-01` six-image benchmark assets (confirmed unavailable during `INC-04`/`INC-06`).
6. **`GAP-06`:** Authorized real physical garment photography for `PGQ-001` (`0/70` ingested).
7. **`GAP-07`:** `package-lock.json` absent in workspace (`npm audit` returns `ENOLOCK`).

### E.3 Complete Sourced External Reference Register (`[R1]`–`[R23]`)

#### Retained from `v5.16` (`[R1]`–`[R7]`)
- **`[R1]`** TikTok Help Center, *Commercial Content Disclosure Settings* (updated April 2026).
- **`[R2]`** TikTok Help Center, *Promoting a Brand, Good, or Service on TikTok* (Branded Content Policy).
- **`[R3]`** YouTube Help Center, *Spam, Deceptive Practices & Scams Policies*.
- **`[R4]`** YouTube Help Center, *Channel Monetization Policies — Inauthentic / Repetitious Content Update* (effective 15 July 2025).
- **`[R5]`** European Union, *General Data Protection Regulation (GDPR)*, Regulation (EU) 2016/679, Articles 5, 25, and 32.
- **`[R6]`** National Institute of Standards and Technology (NIST), *Digital Identity Guidelines — NIST SP 800-63-4* (finalized 31 July 2025).
- **`[R7]`** European Union, *Digital Services Act (DSA)*, Regulation (EU) 2022/2065.

#### Added Primary Technical, Dataset & Regulatory Sources in `R5.17` (`[R8]`–`[R23]`)
- **`[R8]`** M. Korosteleva & O. Sorkine-Hornung, *GarmentCode: Programming Parametric Sewing Patterns*, ACM Transactions on Graphics (SIGGRAPH Asia 2023) — component-oriented Python (`PyGarment`) parametric DSL.
- **`[R9]`** ASTM International, *ASTM D6673 — Standard Practice for Sewn Products Pattern Data Interchange — Data Format* (DXF-AAMA layer taxonomy: Layers 1, 2/3, 4, 7, 8/11, 13, 14, 15).
- **`[R10]`** International Organization for Standardization, *ISO 8559-1:2017 & ISO 8559-2:2017 — Size Designation of Clothes* (Anthropometric Landmark Definitions & Primary/Secondary Dimension Indicators).
- **`[R11]`** L. Liu et al., *Towards Garment Sewing Pattern Reconstruction from a Single Image (SewFormer)*, ACM Transactions on Graphics (SIGGRAPH Asia 2023).
- **`[R12]`** K. He et al., *DressCode: Autoregressively Sewing and Generating Garments from Text Guidance*, SIGGRAPH / CVPR 2024 (`SewingGPT` + tile-based PBR texture synthesis).
- **`[R13]`** *Design2GarmentCode: Turning Design Concepts to Tangible Garments Through Program Synthesis*, IEEE/CVF CVPR 2025 (validating LMM synthesis of parametric DSL programs over raw coordinates).
- **`[R14]`** *ChatGarment: Garment Estimation, Generation and Editing via Large Language Models* (CVPR 2025) & *AIpparel: A Multimodal Foundation Model for Digital Garments* (CVPR 2025 Highlight).
- **`[R15]`** M. Li, D. M. Kaufman & C. Jiang, *Codimensional Incremental Potential Contact (C-IPC)*, ACM Transactions on Graphics (SIGGRAPH 2021) — $C^2$ anisotropic strain-limiting barriers, thickness-aware contact, ACCD.
- **`[R16]`** G. Pavlakos, V. Choutas, N. Ghorbani, T. Bolkart, A. A. A. Osman, D. Tzionas & M. J. Black, *Expressive Body Capture: 3D Hands, Face, and Body from a Single Image (SMPL-X)*, IEEE/CVF CVPR 2019.
- **`[R17]`** S. Kawabata, *The Standardization and Analysis of Hand Evaluation (KES-F)* (Textile Machinery Society of Japan) & CSIRO *Fabric Assurance by Simple Testing (FAST-1 through FAST-4)* textile mechanical characterization systems.
- **`[R18]`** Y. Ge, R. Zhang, X. Wang, X. Tang & P. Luo, *DeepFashion2: A Versatile Benchmark for Detection, Pose Estimation, Segmentation and Re-Identification of Clothing Images*, IEEE/CVF CVPR 2019 (~491K images; visual detection benchmark lacking CAD `E3` truth).
- **`[R19]`** M. Korosteleva, T. Kesdogan, F. Kemper, S. Wenninger, J. Koller, Y. Zhang, M. Botsch & O. Sorkine-Hornung, *GarmentCodeData: A Dataset of 3D Made-to-Measure Garments with Sewing Patterns*, ECCV 2024 (~115K synthetic 3D garments across 5,000 CAESAR-derived body shapes — synthetic `S1`, non-`E1`).
- **`[R20]`** T. Gebru, J. Morgenstern, B. Vecchione, J. W. Vaughan, H. Wallach, H. Daumé III & K. Crawford, *Datasheets for Datasets*, Communications of the ACM 64(12):86–92, 2021.
- **`[R21]`** European Union, *Ecodesign for Sustainable Products Regulation (ESPR)*, Regulation (EU) 2024/1781 (entered force 18 Jul 2024; large-enterprise prohibition on destruction of unsold consumer apparel/footwear 19 Jul 2026; Central EU DPP Registry live 20 Jul 2026; Textiles Delegated Act indicative Q4 2027).
- **`[R22]`** European Union, *Artificial Intelligence Act*, Regulation (EU) 2024/1689 (as adjusted by Digital Omnibus Reg. (EU) 2026/1744: GPAI obligations 2 Aug 2025; Article 50 transparency & machine-readable synthetic-content marking 2 Aug 2026, transitional deadline 2 Dec 2026; Annex III high-risk 2 Dec 2027).
- **`[R23]`** McKinsey & Company and The Business of Fashion, *The State of Fashion 2025 / 2026* — cited **strictly as contextual industry signal** (e-commerce fashion return rates >24% and the "GenAI Divide" where fragmented data prevents ~90% of corporate pilots from scaling); **never** used to fabricate Patroner market sizes or revenue forecasts.

---

## Appendix F — Authoritative Governance & Commercial Release Gates (`Gates 1–13`)

Every commercial claim, product launch, and engineering promotion is governed by **13 Authoritative Release Gates** reconciled with the 18 Immutable Governance Invariants (`VERIFIED SOURCE FACT`; `ARCHITECTURE DECISION`):

| Gate | Release Scope Controlled | Mandatory Closure Evidence | Current Status (`02 Dec 2026`) |
| :---: | :--- | :--- | :--- |
| **Gate 1** | Foundation Reconciliation & Authoritative Split | `M00` Section 13A accepted; Python `services/fashion-engine` vertical slice & typed contract proof | **CLOSED** (`M00: NOT ACCEPTED`) |
| **Gate 2** | Multimodal Vision Quality Claims | `PGQ-001` (`70/70` `E1`) blind dual-reviewed & `M04b` cross-model evaluation published | **CLOSED** (`M04a ACCEPTED`, `M04b BLOCKED`) |
| **Gate 3** | Deterministic 2D CAD & Offset Readiness | Python exact geometry, seam-parity, & cusp-safe offset suite passed (`isProductionReady: true`) | **CLOSED** (`Gate Auth-2 CLOSED`, `M02 BLOCKED`) |
| **Gate 4** | External Industrial CAD Interoperability | Verified round-trip `ASTM D6673` DXF-AAMA import/cut across external CAD bench (`[R9]`) | **CLOSED** (`externalCadInteroperabilityVerified: false`) |
| **Gate 5** | Calibrated 3D Simulation & Fit Certification | Physical garment correlation study against `KES-F`/`FAST` & live fit logs (`isCertified: true`) | **CLOSED** (`isCertified: false`) |
| **Gate 6** | Pilot Atelier & Manufacturing Network Launch | Signed atelier/factory SLAs, test-garment bench cuts, AQL & shop-floor traceability test | **CLOSED** (`0` signed partners) |
| **Gate 7** | Repeatable Brand Studio Commercialization | End-to-end Stages 01–15 pilot cohort completed with audited proto-to-PP lead-time/defect logs | **CLOSED** |
| **Gate 8** | Marketplace Accounting & Settlement Readiness | Audited 8 non-combinable financial definitions (`Ch. 12.2`) & automated sub-ledger reconciliation | **CLOSED** |
| **Gate 9** | Platform Neutrality Firewall & Own Label Launch | Independent audit verifying zero Own-Label cross-tenant data access (`Ch. 02.3`) | **CLOSED** |
| **Gate 10** | Multi-Model Merchant-of-Record & Tax Compliance | Legal/tax sign-off across `M1`–`M4` escrow, VAT/sales tax, customs, & consumer return rules | **CLOSED** |
| **Gate 11** | Production Auth, RBAC, Tenancy & Security Audit | NIST SP 800-63-4 MFA (`[R6]`), server-side RBAC, production DB, SBOM, & external pen-test | **CLOSED** (prototype unauthenticated) |
| **Gate 12** | Content Authenticity & EU AI Act Art. 50 Audit | Verified machine-readable synthetic marking (`[R22]`), creator disclosure QA (`[R1]`–`[R4]`), zero prohibited claims | **CLOSED** |
| **Gate 13** | Enterprise SLA, ESPR DPP & SRE Certification | Dedicated tenancy, deterministic replay SLA, SOC 2/ISO path, & live EU DPP Registry compliance (`[R21]`) | **CLOSED** (`AC-09: PENDING`) |

---

## Canonical Strategic Statement

> *Preserved verbatim in institutional spirit from `Patroner_v5.16_Master.pdf` (Page 42) and reaffirmed under `R5.17` (`02 December 2026`):*
>
> **Patroner exists to unify creative fashion imagination with deterministic garment engineering, honest physical verification, neutral brand-building rails, and accountable manufacturing commerce. It refuses to substitute visual illusion for mathematical truth, synthetic hype for human-reviewed evidence, or platform dominance for institutional neutrality. Every capability Patroner ships, every claim Patroner makes, and every garment Patroner helps bring into the physical world must earn its authority through verifiable proof.**

