# ProofShift — Source-Verified Industry Validation (IMP-1)

## 1. Automotive Standards & Operational Governance Mapping
1. **IATF 16949:2016 Clause 6.1.2.3 — Contingency Plans**  
   - **Source:** [IATF 16949 SIs July 2021](https://www.iatfglobaloversight.org/wp/wp-content/uploads/2021/07/IATF-16949-SIs-July-2021.pdf)  
   - **Mapping:** Requires documented contingency plans for supply interruptions, key equipment failures, and external provider disruptions. Maps directly to ProofShift **Pillar 2 (Dynamic Stockout Cutoff)** and **Pillar 4 (Minimum Safe Emergency Bridge)** by quantifying exact hours before line stoppage and sizing split-delivery contingency buffers.
2. **IATF 16949:2016 Clause 8.4.2.4 — Supplier Monitoring (SI 19, Aug 2020)**  
   - **Source:** [IATF 16949 SIs Aug 2020](https://www.iatfglobaloversight.org/wp/wp-content/uploads/2020/08/IATF-16949-SIs-Aug-2020.pdf)  
   - **Strike-through Verification:** SI 19 (issued Aug 2020, effective Oct 2020) **deleted** item (d) *"number of occurrences of premium freight"* from the mandatory minimum supplier-monitoring scorecard list, noting premium freight is addressed under broader customer satisfaction/process efficiency (Cl. 9.1.2.1). ProofShift does **not** claim premium-freight occurrence counting as a mandatory IATF audit requirement; instead, it treats expedited freight as an **economic trade-off** (`Decimal.js` break-even premium ceiling).
3. **AIAG/Odette MMOG/LE & AIAG PPAP Level 3 / Supplier Deviation PRR**  
   - **Source:** [Automotive Supplier Quality Manual (PPAP / PRR reference)](https://leggett.com/document/load/lp-automotive-supplier-quality-manual.pdf)  
   - **Mapping:** Switching to an unverified backup supplier (e.g., Supplier C lacking PPAP Level 3 or valid IATF/ISO certificate) creates quality/audit bottlenecks. ProofShift **Pillar 1 (VoI Ranking)** prioritizes missing capacity/quality proof (`₹6,90,000` VoI), **Pillar 3 (Review Hold)** blocks execution until `QUALITY_LEAD` verification, and Screen 07 surfaces contextual PPAP/quality governance warnings (`APPROVED`, `PENDING`, `UNKNOWN`, `EXPIRED`, `CONTRADICTED`, `AUTHORIZED_DEVIATION`).

## 2. ERP Contrast: Structured Portals vs. Off-Portal Email/PDF Reality
- **SAP Ariba SCC / `ARBCIG_ORDRSP`:** ([SAP Ariba Order Confirmation Approval](https://help.sap.com/docs/sisgw/sap-ariba-cloud-integration-gateway-overview-guide/order-confirmation-approval)) evaluates structured cXML/IDoc order confirmations against configured buyer tolerances and routes out-of-tolerance confirmations to buyer approval.
- **ProofShift Scope & Fit:** ProofShift does not claim SAP lacks portal tolerance workflows. Rather, ProofShift targets **off-portal** disruptions — unstructured English, Tamil, and Tanglish emails, PDFs, and CSVs from Tier-2/regional suppliers — linking every extracted claim to an exact source excerpt, pausing unverified contradictions (`REVIEW_HOLD`), and reopening stale approvals (`INVALIDATED_REOPENED`).

## 3. Downtime Cost Benchmarks (Explicitly Separated)
| Benchmark Tier | Rate | Scope & Provenance |
| :--- | :---: | :--- |
| **A. Illustrative Conservative Assumption** | `₹50,000 / hr` | ProofShift default sub-line catch-up simulation rate (synthetic demo assumption; not an audited OEM figure). |
| **B. India OEM–Tier-1 Contractual Range** | `₹1,00,000 – ₹5,00,000 / hr` | Secondary-source reported Indian OEM line-stop debit-note range ([Terra Insight](https://www.terra-insight.com/insights/oem-tier1-settlement-debit-notes-reconciliation-india/)). Distinct from pure economic value-add loss. |
| **C. Global Large-OEM Automotive** | `$2,300,000 / hr` | *Siemens True Cost of Downtime 2024* ([PDF](https://assets.new.siemens.com/siemens/assets/api/uuid:1b43afb5-2d07-47f7-9eb7-893fe7d0bc59/tcod-2024_original.pdf)) — large automotive assembly line stoppage (includes energy/overhead/lost output). |

## 4. Five-Pillar Role & Workflow Mapping
- **Procurement / Buyer:** Uses Pillar 1 (VoI ranking + EN/TA request) and Pillar 4 (split-delivery sizing + break-even freight ceiling) before approving (`PROCUREMENT_MANAGER`).
- **Production Planning & Stores:** Uses Pillar 2 (`120h` runway, `18h` cutoff, `4h` buffer) to avoid line stoppage.
- **Supplier Quality Engineer (SQE / `QUALITY_LEAD`):** Resolves `REVIEW_HOLD` contradictions, verifies certificates/PPAP or authorized deviations, triggering `INVALIDATED_REOPENED` when facts shift.
- **Finance / Audit (`AUDITOR`):** Verifies Pillar 5 SHA-256 receipt, Unicode PDF/JSON pack, and signed ERP sandbox payload (`ERP SANDBOX — SIMULATED PROCUREMENT`).

## 5. Known Gaps & Non-Claims
- ProofShift makes **no** IATF certification/compliance guarantee and **no** legal block claim on customer-specific authorized deviations.
- **Cutoff Semantics (18h vs. 14h):** At `T+2h` elapsed (`120h` runway, `4h` safety buffer), `18h` is the fallback cutoff to original `96h` standard delivery (`120 - 96 - 4 - 2 = 18h`), whereas `14h` is the emergency-bridge confirmation cutoff for `100h` expedited delivery (`120 - 100 - 4 - 2 = 14h`).
- **Maritime vs. Automotive Scope:** Ocean schedule-reliability anchors (Sea-Intelligence Issue 179, June 2026: `62.6%` reliability, `5.31d` mean late-vessel delay) are illustrative maritime stress-simulation parameters, not automotive plant-level OTIF measurements.
- Synthetic demo scenarios use illustrative operational parameters; real deployments must supply plant-specific hourly downtime, buffer, and contractual terms.
