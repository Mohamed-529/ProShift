# ProofShift — Isolated Guided Demo Flow

1. **Launch**: Open `/` and click **Enter Guided Demo** (or **Start Clean Scenario**). `POST /api/v1/demo/session` creates an isolated `ORG-DEMO-<id>` workspace with `CASE-ECU-BRK-884` (`incidentTimestampIso = now`) and sets an `HttpOnly` session cookie without exposing passwords or tokens.
2. **01 Recovery Desk (Analyst)**: Observe `120h` runway (`5,000` units @ `1,000/day`), `18h` safe decision cutoff, and `SUP-A`/`SUP-C` conditional vs `SUP-B` eligible.
3. **02 Evidence Priority (Analyst)**: Inspect `₹6,90,000` VoI on `SUP-C` and `₹3,60,000` on `SUP-A`; open `Request Evidence (EN/TA)` drawer (`DRAFT_ONLY`).
4. **03 Approval & Graph (Procurement Manager)**: Use topbar **Simulated role handoff** (`POST /api/v1/demo/switch-role`) to switch to `Procurement Manager`, inspect the 2.5D dependency graph, and approve `SUP-B` (`₹32,50,000`, `98h` arrival, `0h` downtime).
5. **04 Email & Review Hold (Quality Lead)**: Click **Simulate Late Email (96h → 168h)** (`POST /api/v1/demo/simulate-late-email` at `T+2h`). Execution is paused (`REVIEW_HOLD`). Switch to `Quality Lead` and verify the `168h` delivery evidence -> automatically transitions to `INVALIDATED_REOPENED`.
6. **05 Approval Reopening**: Review the `1.2s` invalidation cascade and `Replay Automation Sequence` (presentation-only).
7. **06 Impact & Audit (Procurement Manager / Auditor)**: Review `₹25,00,000` additional downtime cost, `50 hours` interruption, and `₹57,50,000` revised loss (`₹3,12,45,000` separate exposure). Switch to `Procurement Manager` to run **Fresh Human Approval** and **Simulate Execution** (`EXECUTED`), then inspect **Audit Trail** and switch to `Auditor (Read-Only)` to confirm read-only enforcement.
