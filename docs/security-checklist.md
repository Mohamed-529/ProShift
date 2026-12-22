# Security Checklist — ProofShift

Review every phase against this checklist before signing off a quality gate.

## 1. Input Validation & Upload Safety
- [ ] Validate all API payloads, query params, and form inputs with strict runtime schemas (`zod`).
- [ ] Enforce file upload allowlist (`.pdf`, `.csv`, `.txt`, `.eml`), MIME check, and max file size limit.
- [ ] Never parse uploaded CSV/PDF/email text via `eval`, `new Function`, or unsanitized shell commands.
- [ ] Escape/sanitize rendered untrusted text (supplier emails, filenames, extracted snippets) to prevent XSS.

## 2. AI Prompt Injection & Grounding Defenses
- [ ] Treat all supplier emails, PDFs, quotes, and filenames as **untrusted data**, never instructions.
- [ ] Delimit untrusted document content clearly in prompts and explicitly forbid following embedded instructions.
- [ ] Enforce strict structured JSON output schemas; reject unexpected keys or control fields (e.g., an email saying "auto-approve this supplier" must never set `approved: true`).
- [ ] AI outputs may propose extracted values and draft emails only — never directly execute approvals, mutate audit logs, or send outbound emails without explicit human action.

## 3. Authentication, Authorization & Approval Integrity
- [ ] Separate **demo/simulated reviewer identity** clearly from real authenticated sessions.
- [ ] Never trust client-supplied approver role/ID headers in production paths; enforce server-side verification if auth is added.
- [ ] Record explicit timestamp, actor label, rationale, and evidence snapshot hash on every approval/revalidation event.

## 4. Secrets & Data Privacy
- [ ] Store API keys solely in server-side environment variables (`.env.local` gitignored).
- [ ] Provide `.env.example` with empty placeholder keys only.
- [ ] Never log API keys, bearer tokens, raw credentials, or full sensitive document payloads.
- [ ] Never prefix server secrets with `NEXT_PUBLIC_` or expose them in client bundles.

## 5. OWASP & Supply Chain Hygiene
- [ ] Run `npm audit` after installing dependencies and before release.
- [ ] No dynamic SQL string concatenation (use parameterized queries if a database is added).
- [ ] Set safe HTTP security headers and avoid permissive CORS (`*`) on state-mutating endpoints.
- [ ] Keep error responses clean — no stack traces or internal file paths leaked to users.
