# GE-05 — COST, GOOGLE AI PRO CREDITS & BILLING GOVERNANCE ASSESSMENT

- **Document ID:** `GE-05`
- **Program:** Patroner — Google Ecosystem Infrastructure Strategy
- **Owner Subscription Context:** Google AI Pro (with Google Developer Program benefits) + Google AI Studio
- **Date (UTC):** `2026-12-06`
- **Authorization Status:** Read-Only Research & Financial Architecture Assessment — **NO BILLING ACTIVATED / NO SERVICES PROVISIONED**

---

## 1. Executive Financial Summary

> **KEY CONCLUSION:** Google AI Pro does **NOT** make Cloud SQL, Cloud Run, Cloud Storage, or Firebase unlimited or permanently free. However, **Alternative C (Custom Backend + PostgreSQL 16+ on Google Cloud)** keeps development costs near `$0–$15/month` when paired with local/CI PostgreSQL 16.16 for tests and disciplined Cloud SQL tier selection, and avoids the unpredictable per-document-read overage risk of Firestore (`Alternative A`) as well as redundant GraphQL per-operation metering (`Alternative B`).

All figures below strictly distinguish **verified official Google/Firebase documentation facts (accessed `2026-12-06`)** from **unverified assumptions and console-level checks required before any billing activation**.

---

## 2. Google AI Pro & Google Developer Program Credits — Verified Rules & Caveats

| Dimension | Verified Official Policy (`2026-12-06`) | Operational Caveat / Verification Requirement |
| :--- | :--- | :--- |
| **Link to Google Developer Program** | Standalone Google Developer Program Premium/Enterprise subscriptions have been deprecated for new sign-ups; premium developer perks are now bundled into **Google AI Pro** (`$19.99/mo`) and **Google AI Ultra** (`$40–$100/mo` in credits). | Verify current active subscription linkage on the exact `@gmail.com` account before claiming. |
| **Monthly Credit Amount** | **Google AI Pro includes `$10 USD/month`** in promotional Google Cloud / GenAI developer credits. | `$10/mo` is a modest developer subsidy—**not** an enterprise hosting grant. |
| **Activation & Claiming Requirements** | Credits do **not** apply automatically. Must sign into **Google AI Studio** (`aistudio.google.com`) with the exact Google account holding Google AI Pro, click *"Claim your monthly API credits"*, link/create a **Prepay Google Cloud Billing account**, make a small initial prepay deposit (typically **`$5 USD` minimum**), and opt into **"Auto-apply future Google Developer Program credits"**. | **Critical Prepay Rule:** Promotional credits draw *before* your cash deposit, **but your Prepay cash balance must remain strictly above `$0`** for promotional credits to apply. If cash balance hits `$0`, credit application pauses until topped up. |
| **Eligible Services** | Primarily designed to subsidize **Gemini API** usage (AI Studio, Playground, paid API keys). Because credits attach at the Cloud Billing account level, broader GCP/Firebase service eligibility depends on whether the linked billing account supports those SKUs. | **UNRESOLVED CONSOLE CHECK:** Confirm inside Google Cloud Billing Console whether credits deposited into an AI Studio **Prepay** billing account can pay for **Cloud SQL / Cloud Run / Cloud Storage / Firebase Blaze**, or whether infrastructure projects require a separate standard **Postpay** billing account. **Do NOT assume** `$10/mo` offsets Cloud SQL Enterprise until verified in the live billing account. |
| **Expiry, Accumulation & Renewal** | Monthly credit grants do **not** roll over indefinitely across canceled periods; each individual monthly `$10` grant expires **12 months** after its grant date. Google automatically consumes earliest-expiring credits first. | If Google AI Pro is canceled, new monthly grants stop; already-granted unexpired credits typically remain usable until their 12-month expiry. |
| **AI Studio Billing vs. Cloud Billing Relationship** | AI Studio API billing and GCP/Firebase projects can share a Cloud Billing account OR be isolated onto separate billing accounts. However, AI Studio defaults to **Prepay** billing accounts, which carry service restrictions compared to standard **Postpay** GCP billing accounts. | **Recommended Isolation:** Keep AI Studio Gemini API billing cleanly separated (or explicitly verified) from production/dev GCP infrastructure billing so an AI prompt burst never drains database funds—or vice versa. |
| **What Happens When Credits Are Exhausted** | On a **Postpay / Blaze** billing account, usage beyond free tiers and credits is **automatically charged to the linked payment method** with no hard default cap. On a **Prepay** account, services stop/fail when cash balance reaches `$0`. | **Cloud Billing Budgets send alert emails/Pub/Sub events ONLY — they do NOT automatically shut off spending!** |

---

## 3. Service-by-Service Pricing, Free Quotas & Scale-to-Zero Realities (`2026-12-06`)

### 3.1 Cloud SQL for PostgreSQL — Editions, Pricing & Developer Edition Limitations

| Cloud SQL Tier / Edition | Verified Specifications & Scale-to-Zero Behavior | Verified Pricing & Quotas (`2026-12-06`) | Critical Limitations & Cost Traps |
| :--- | :--- | :--- | :--- |
| **Cloud SQL Developer Edition (AI Studio / Starter Tier)** | Lightweight **max `0.5 vCPU` / `2 GB RAM`** (`1 CU = 1 vCPU + 4 GB RAM`) and **max `1 GB` total stored data**. **Scales to zero (auto-pauses)** when there are **zero active connections**. | Starter Tier includes **50 compute units** and **10 GB-equivalents of storage/month** free per billing account across projects; `$0` compute while paused; standard unit overage rates beyond monthly free quota. | **1. Channel-Restricted:** Can **ONLY** be provisioned via Google AI Studio / integrated app-builder flows—**cannot** be provisioned via Cloud Console, `gcloud`, Terraform, or Cloud SQL Admin API.<br>**2. Hard Scale-to-Zero Ceiling:** Exceeding `0.5 vCPU / 2 GB RAM` OR `1 GB` storage **disables scale-to-zero**.<br>**3. Idle Connections:** Connection pools must drop idle connections (`server/db/pool.ts:32` already sets `idleTimeoutMillis: 15_000`, which helps auto-pause).<br>**4. Unverified Compatibility:** Must empirically verify PG 16 version parity and `CREATE ROLE patroner_app` / `FORCE RLS` support before relying on it. |
| **Cloud SQL Enterprise (`db-f1-micro`)** | Shared-core `1 vCPU (shared)`, `~0.6 GB RAM`, continuous **24/7 running** (**does NOT scale to zero**). No High Availability (HA) or Committed Use Discounts (CUDs). | **NO Always Free tier.** Compute `~$8–$11/month` (region-dependent, e.g., `us-central1` lower than `europe-west3`) + SSD storage (`~$0.17/GB-mo`, min `10 GB` = `~$1.70/mo`) + automated backups (`~$0.08/GB-mo`) → **`~$10–$15/month` total**. | **CRITICAL CONSOLE TRAP:** Google Cloud Console defaults **PostgreSQL 16 and 17** creation screens to **Enterprise Plus** (much more expensive) unless you explicitly select **Enterprise** edition! Verify Enterprise supports PostgreSQL 16 in the chosen region before provisioning. |
| **Cloud SQL Enterprise (Dedicated Core — Early Commercial)** | Dedicated vCPU/RAM (e.g., `2 vCPU / 8 GB RAM` or `4 vCPU / 16 GB RAM`), supports Regional HA (2× compute), automated backups, and Point-in-Time Recovery (PITR). | Single-zone `2 vCPU / 8 GB`: `~$100–$130/mo`; `4 vCPU / 16 GB`: `~$200+/mo`; Regional HA doubles compute cost. | Predictable capacity-based cost—zero per-row read charges (unlike Firestore). |
| **Cloud SQL Enterprise Plus** | Enhanced caching, faster failover, Managed Connection Pooling, higher SLAs. | Higher vCPU/RAM unit rates than Enterprise; intended for high-throughput production, **not** low-cost dev. | Avoid accidental default selection during dev/staging provisioning. |

### 3.2 Companion Google Cloud & Firebase Service Quotas (`2026-12-06`)

| Service | Free Tier / Quota (Independent of AI Pro) | Overage / Paid Rate | Scale-to-Zero? |
| :--- | :--- | :--- | :---: |
| **Google Cloud Run** | Always Free monthly allowance: **2 million requests**, baseline vCPU-seconds & GiB-seconds (tier-1 regions). | Billed per 100 ms of active request processing only. | **YES** (true scale-to-zero) |
| **Google Cloud Storage (GCS)** | Firebase default bucket (`*.firebasestorage.app`): 5 GB storage free **only in select US regions** (`us-central1`, `us-east1`, `us-west1`). GCP Always Free: 5 GB Standard in `us-west1`/`us-central1`/`us-east1`. | Standard storage `~$0.020–$0.026/GB-mo` (region-dependent); internet egress `~$0.12/GB`; same-region Cloud Run ↔ GCS transfers avoid external internet egress. | N/A (pay per GB stored) |
| **Cloud Firestore (Alt A — Rejected)** | 1 GiB storage, 50k reads/day, 20k writes/day, 20k deletes/day, 10 GiB/mo egress (Spark or Blaze). | `$0.06 / 100k reads`, `$0.18 / 100k writes`, `$0.02 / 100k deletes`, `$0.18/GiB-mo` storage. | Serverless (risk of read-spike bill shock) |
| **Firebase SQL Connect (Alt B — Rejected)** | Blaze: **250,000 ops/mo** free + 10 GiB/mo egress; Spark: hard-capped at **8,200 ops/day**. **3-month no-cost trial** for first default Cloud SQL instance. | `$0.90 / million operations` beyond 250k/mo + post-trial Cloud SQL starting `~$9.37/mo`. | Proxy scales; underlying Cloud SQL does not (post-trial) |
| **Firebase Auth / Identity Platform** | 50k MAUs free (Email/Password, Google, Anonymous). | **TOTP MFA & multi-tenancy require Identity Platform (Blaze)**; SMS auth billed from message #1. | N/A |
| **Cloud Secret Manager** | 6 active secret versions & 10,000 access ops/month free. | `$0.06 / secret version / mo` + `$0.03 / 10k accesses`. | N/A |

---

## 4. Projected Monthly Cost Comparison (Development vs. Early Commercial Scale)

> **Modeling Assumptions (Explicitly Declared):** Estimates assume `us-central1` or `europe-west3` standard pricing as of `2026-12-06`, exclude Gemini AI API token consumption (shared across all 3 alternatives), and do **not** assume Google AI Pro `$10/mo` credits offset non-AI Cloud SQL charges until verified in the Owner's billing account.

| Scenario | Alt A: Firebase-Only | Alt B: SQL Connect + Cloud SQL | Alt C: Custom Backend + PostgreSQL on GCP (Recommended) |
| :--- | :--- | :--- | :--- |
| **Phase 0: Local / CI Dev Only (Today)** | `$0/mo` (Emulator only; weaker guarantees) | `$0/mo` (PGlite only; insufficient for PF-02 RLS tests) | **`$0/mo`** (Local/CI PostgreSQL 16.16 + local disk adapter — full 16/16 RLS qualification) |
| **Phase 1: Managed Dev Environment** *(1–5 internal users, <500 MB DB, <5 GB assets)* | `$0–$5/mo` *(Blaze required for Cloud Functions & TOTP Identity Platform + Cloud Run for Python engine)* | `$0/mo` for first 3 months (trial), then **`~$11–$18/mo`** (Cloud SQL + Cloud Run for Python) | **`$0–$5/mo`** *(if Cloud SQL Developer Edition verified compatible)* **OR `~$12–$18/mo`** *(Cloud SQL Enterprise `db-f1-micro` + 10 GB SSD + Cloud Run free tier + GCS + Secret Manager)* |
| **Phase 2: Early Commercial Scale** *(10–25 ateliers, 150 users, 50 GB assets, heavy graph/review/export queries, Python geometry engine)* | **`$80–$250+/mo`** *(unpredictable due to Firestore per-document read/write amplification on Graph View, exports, audit chains + Cloud Run Python + GCS + Identity Platform)* | **`$125–$220/mo`** *(Cloud SQL Enterprise 2 vCPU/8 GB + HA optional + SQL Connect ops + Cloud Run Express & Python + GCS)* | **`$115–$200/mo`** *(Cloud SQL Enterprise 2 vCPU/8 GB single-zone or HA + Cloud Run Express & Python + 50 GB Private GCS + Secret Manager; predictable, zero per-row read tax)* |

---

## 5. Mandatory Budget Alerts & Spending Controls (Before Any Billing Activation)

Because **Google Cloud Blaze / Postpay accounts do NOT enforce a hard spending cutoff by default**, the following controls MUST be configured before provisioning any cloud resource:

1. **Multi-Threshold Cloud Billing Budgets:** Configure budgets on the dedicated Patroner GCP project with email + mobile alerts at:
   - **Development Phase:** Monthly budget cap **`$20 USD`** with alerts at **`25% ($5)`**, **`50% ($10)`**, **`80% ($16)`**, and **`100% ($20)`**.
   - **Early Commercial Phase:** Monthly budget cap sized to expected baseline + `30%` headroom, with daily anomaly alerts.
2. **Hard Cost-Runaway Guardrails:**
   - **Cloud Run `max-instances` Cap:** Explicitly set `--max-instances=2` (dev) and `--cpu-throttling` + `--concurrency=80` so a bug or DDoS cannot spin up hundreds of paid containers.
   - **Cloud SQL Edition Lock:** Explicitly verify **Enterprise** (not Enterprise Plus) and single-zone (no HA) in dev; disable automatic storage increase caps beyond `20 GB` in dev.
   - **Gemini API Rate & Budget Cap:** Retain existing server-side rate limiting (`server/security.ts`) on `/api` AI Gateway and enforce API-key daily quota caps in Google Cloud Console so AI usage stays within the `$10/mo` AI Pro credit envelope.
   - **Optional Automated Dev Kill-Switch (Non-Production Only):** Attach a Cloud Billing Budget Pub/Sub topic to alert immediately; never auto-unlink billing on production (which can disrupt data access), but consider automated scale-down/stop scripts for non-production Cloud SQL dev instances overnight/weekends if running Enterprise `db-f1-micro`.
3. **Separate Billing Visibility:** Tag all resources with labels (`env=dev|staging|prod`, `component=db|web-api|geometry-engine|storage`) so Cloud Billing reports break down exact spend per subsystem.

---

## 6. Unresolved Financial & Provisioning Questions to Verify Before Gate 1

1. **UQ-01 (AI Pro Prepay vs. Postpay Scope):** Does the Project Owner's Google AI Studio Prepay billing account (`$10/mo` AI Pro credit) permit billing for Cloud SQL, Cloud Run, and GCS SKUs, or must infrastructure run on a separate Postpay billing account while AI Pro credits solely fund Gemini API calls?
2. **UQ-02 (Developer Edition PG 16 & Role Parity):** If Cloud SQL Developer Edition is provisioned through AI Studio, does it expose PostgreSQL 16+ and permit creating non-superuser `patroner_app` & `patroner_migrator` roles with `FORCE ROW LEVEL SECURITY`?
3. **UQ-03 (Region Free-Tier vs. Residency Trade-off):** Selecting `europe-west3` provides EU data residency and low EU latency but forfeits US-only GCS/Cloud Run free-tier allowances (`us-central1`, `us-east1`, `us-west1`). Project Owner must confirm regional priority.
4. **UQ-04 (Enterprise PG 16 Availability in Chosen Region):** Confirm in Cloud Console that Cloud SQL **Enterprise** edition (not just Enterprise Plus) offers PostgreSQL 16 in the selected region before provisioning.

---

## 7. Official Documentation References (Accessed `2026-12-06`)

1. Google Developer Program Plans & Google AI Pro Credits: `https://developers.google.com/program/plans-and-pricing` (Accessed `2026-12-06`)
2. Gemini API / Google AI Studio Billing & Prepay Credits: `https://ai.google.dev/gemini-api/docs/billing` (Accessed `2026-12-06`)
3. Cloud SQL for PostgreSQL Pricing & Editions (Developer / Enterprise / Enterprise Plus): `https://cloud.google.com/sql/docs/postgres/pricing` & `https://cloud.google.com/sql/docs/postgres/editions-intro` (Accessed `2026-12-06`)
4. Cloud Run Pricing & Always Free Tier: `https://cloud.google.com/run/pricing` (Accessed `2026-12-06`)
5. Cloud Storage Pricing & Free Tier: `https://cloud.google.com/storage/pricing` (Accessed `2026-12-06`)
6. Firebase Pricing (Spark, Blaze, Firestore, Auth, SQL Connect): `https://firebase.google.com/pricing` & `https://firebase.google.com/docs/data-connect/pricing` (Accessed `2026-12-06`)
7. Google Cloud Billing Budgets & Alerts: `https://cloud.google.com/billing/docs/how-to/budgets` (Accessed `2026-12-06`)
8. Secret Manager Pricing: `https://cloud.google.com/secret-manager/pricing` (Accessed `2026-12-06`)
