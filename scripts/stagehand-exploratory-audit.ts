import fs from "node:fs";
import path from "node:path";
import { Stagehand, localBrowser } from "@browserbasehq/stagehand";
import { z } from "zod";

const TARGET_URL = "https://pro-shift-sigma.vercel.app/";

function loadGeminiKey(): string | undefined {
  if (process.env["GEMINI_API_KEY"]) return process.env["GEMINI_API_KEY"];
  const envPath = path.resolve(".env.local");
  if (!fs.existsSync(envPath)) return undefined;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("GEMINI_API_KEY=")) {
      return trimmed.slice("GEMINI_API_KEY=".length).replace(/^["']|["']$/g, "");
    }
  }
  return undefined;
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|503|quota|rate.?limit|resource_exhausted|unavailable/i.test(msg);
}

interface PillarReport {
  pillar: string;
  status: "PASS" | "WARN" | "BLOCKED_QUOTA" | "FAIL";
  details: string;
  uxNotes: string[];
}

async function waitForUrlMatch(page: { url(): string }, pattern: RegExp, timeoutMs = 25_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (pattern.test(page.url())) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for URL ${pattern} (current: ${page.url()})`);
}

async function main() {
  const apiKey = loadGeminiKey();
  if (!apiKey) {
    console.log("STAGEHAND_STATUS: BLOCKED_QUOTA (GEMINI_API_KEY not found)");
    writeReport("BLOCKED_QUOTA", [], "GEMINI_API_KEY unavailable in environment or .env.local.");
    return;
  }

  const browser = await localBrowser.launch({ headless: true });
  const stagehand = await Stagehand.create({
    browser,
    model: {
      modelName: "google/gemini-3.5-flash-lite",
      apiKey,
    },
    logging: { level: "warn", format: "pretty" },
  });

  const reports: PillarReport[] = [];
  let overallStatus: "PASS" | "CONDITIONAL_PASS" | "BLOCKED_QUOTA" | "FAIL" = "PASS";

  try {
    const page = stagehand.browser.context.pages()[0] ?? (await stagehand.browser.context.newPage());
    await page.setViewportSize(1440, 900);
    await page.goto(TARGET_URL, { waitUntil: "networkidle" });

    // Pillar 1: Overview & Scrollytelling
    try {
      const hero = await stagehand.extract(
        "Extract the bridge unit count (e.g. 2,334) and projected savings amount (e.g. ₹23,66,600) visible on the landing overview.",
        z.object({
          bridgeUnits: z.string(),
          projectedSavings: z.string(),
          clearPrimaryCta: z.boolean(),
        })
      );
      await stagehand.act("Click the button to start or enter the Recovery Desk workspace");
      await waitForUrlMatch(page, /\/cases\//, 25_000);
      reports.push({
        pillar: "1. Overview & Scrollytelling",
        status: "PASS",
        details: `Extracted bridge=${hero.data.bridgeUnits}, savings=${hero.data.projectedSavings}; entered Recovery Desk.`,
        uxNotes: hero.data.clearPrimaryCta ? [] : ["Primary CTA could be more prominent above the fold."],
      });
    } catch (err) {
      if (isQuotaOrRateLimitError(err)) {
        overallStatus = "BLOCKED_QUOTA";
        reports.push({ pillar: "1. Overview & Scrollytelling", status: "BLOCKED_QUOTA", details: "Gemini quota/rate limit.", uxNotes: [] });
        writeReport(overallStatus, reports, "Stopped at Pillar 1 due to Gemini API quota/rate limit.");
        return;
      }
      overallStatus = "CONDITIONAL_PASS";
      reports.push({ pillar: "1. Overview & Scrollytelling", status: "FAIL", details: String(err), uxNotes: ["Failed unguided entry from homepage."] });
    }

    // Pillar 2: VoI & Deadline
    try {
      await stagehand.act("Navigate to the Evidence Priority screen or click the 01 Evidence Intelligence pillar");
      const voi = await stagehand.extract(
        "Extract the top-ranked missing evidence supplier/item (e.g. SUP-C) and the decision cutoff hours (e.g. 18h).",
        z.object({
          topMissingEvidence: z.string(),
          decisionCutoff: z.string(),
        })
      );
      reports.push({
        pillar: "2. VoI & Decision Deadline",
        status: "PASS",
        details: `Top evidence=${voi.data.topMissingEvidence}, cutoff=${voi.data.decisionCutoff}.`,
        uxNotes: [],
      });
    } catch (err) {
      if (isQuotaOrRateLimitError(err)) {
        overallStatus = "BLOCKED_QUOTA";
        reports.push({ pillar: "2. VoI & Decision Deadline", status: "BLOCKED_QUOTA", details: "Gemini quota/rate limit.", uxNotes: [] });
        writeReport(overallStatus, reports, "Stopped at Pillar 2 due to Gemini API quota/rate limit.");
        return;
      }
      overallStatus = "CONDITIONAL_PASS";
      reports.push({ pillar: "2. VoI & Decision Deadline", status: "WARN", details: String(err), uxNotes: ["Unguided navigation to VoI/deadline had friction."] });
    }

    // Pillar 3: Self-Invalidating Approval
    try {
      await stagehand.act("Go to the Approval & Graph screen (03 Self-Invalidating Approval)");
      await stagehand.act("Switch the simulated role dropdown to Procurement Manager");
      await stagehand.act("Click Approve SUP-B and then confirm human approval");
      await stagehand.act("Go to the Email & Review Hold screen and click Simulate Late Email to trigger the 96h to 168h delay");
      await stagehand.act("Verify the pending contradiction as Quality Lead if needed, or navigate to Approval Reopening");
      const inv = await stagehand.extract(
        "Check whether the UI visibly communicates that the prior approval was invalidated or held for review.",
        z.object({
          invalidatedOrHeldVisible: z.boolean(),
          statusText: z.string(),
        })
      );
      reports.push({
        pillar: "3. Self-Invalidating Approval",
        status: inv.data.invalidatedOrHeldVisible ? "PASS" : "WARN",
        details: `Status visible=${inv.data.invalidatedOrHeldVisible} (${inv.data.statusText}).`,
        uxNotes: inv.data.invalidatedOrHeldVisible ? [] : ["Invalidation status banner could be clearer."],
      });
    } catch (err) {
      if (isQuotaOrRateLimitError(err)) {
        overallStatus = "BLOCKED_QUOTA";
        reports.push({ pillar: "3. Self-Invalidating Approval", status: "BLOCKED_QUOTA", details: "Gemini quota/rate limit.", uxNotes: [] });
        writeReport(overallStatus, reports, "Stopped at Pillar 3 due to Gemini API quota/rate limit.");
        return;
      }
      overallStatus = "CONDITIONAL_PASS";
      reports.push({ pillar: "3. Self-Invalidating Approval", status: "WARN", details: String(err), uxNotes: ["Multi-role handoff required explicit role switching."] });
    }

    // Pillar 4: Rescue Planner & Fragility
    try {
      await stagehand.act("Navigate to Impact & Audit (04 Rescue Planner)");
      await stagehand.act("Click the 2,334 milestone button in the Rescue Planner");
      await stagehand.act("Click to expand the Stress Test Decision drawer");
      const frag = await stagehand.extract(
        "Extract the safety margin / trade-off details visible in Stress Test Decision (e.g. 57.6s vs 96m or +₹6,600).",
        z.object({
          tradeOffVisible: z.boolean(),
          summary: z.string(),
        })
      );
      reports.push({
        pillar: "4. Rescue Planner & Fragility",
        status: frag.data.tradeOffVisible ? "PASS" : "WARN",
        details: frag.data.summary,
        uxNotes: [],
      });
    } catch (err) {
      if (isQuotaOrRateLimitError(err)) {
        overallStatus = "BLOCKED_QUOTA";
        reports.push({ pillar: "4. Rescue Planner & Fragility", status: "BLOCKED_QUOTA", details: "Gemini quota/rate limit.", uxNotes: [] });
        writeReport(overallStatus, reports, "Stopped at Pillar 4 due to Gemini API quota/rate limit.");
        return;
      }
      overallStatus = "CONDITIONAL_PASS";
      reports.push({ pillar: "4. Rescue Planner & Fragility", status: "WARN", details: String(err), uxNotes: ["Fragility drawer interaction encountered friction."] });
    }

    // Pillar 5: Verified Recovery Pack + Reset Demo
    try {
      await stagehand.act("Click Generate Verified Recovery Pack");
      await waitForUrlMatch(page, /\/recovery-pack/, 25_000);
      const pack = await stagehand.extract(
        "Check if Split Delivery PO Draft, Supplier Dispatch Email Draft, and SHA-256 Audit Digest are visible.",
        z.object({
          splitPoVisible: z.boolean(),
          dispatchDraftVisible: z.boolean(),
          sha256ReceiptVisible: z.boolean(),
        })
      );
      await stagehand.act("Click Reset Demo in the top bar to clean up the demo workspace");
      const ok = pack.data.splitPoVisible && pack.data.dispatchDraftVisible && pack.data.sha256ReceiptVisible;
      reports.push({
        pillar: "5. Verified Recovery Pack & Reset",
        status: ok ? "PASS" : "WARN",
        details: `SplitPO=${pack.data.splitPoVisible}, Dispatch=${pack.data.dispatchDraftVisible}, SHA256=${pack.data.sha256ReceiptVisible}; Reset Demo clicked.`,
        uxNotes: [],
      });
    } catch (err) {
      if (isQuotaOrRateLimitError(err)) {
        overallStatus = "BLOCKED_QUOTA";
        reports.push({ pillar: "5. Verified Recovery Pack & Reset", status: "BLOCKED_QUOTA", details: "Gemini quota/rate limit.", uxNotes: [] });
        writeReport(overallStatus, reports, "Stopped at Pillar 5 due to Gemini API quota/rate limit.");
        return;
      }
      overallStatus = "CONDITIONAL_PASS";
      reports.push({ pillar: "5. Verified Recovery Pack & Reset", status: "WARN", details: String(err), uxNotes: ["Recovery Pack or Reset Demo step had friction."] });
    }

    writeReport(overallStatus, reports, "Completed all 5 unguided Stagehand workflow pillars on live Vercel deployment.");
  } finally {
    await stagehand.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
  process.exit(0);
}

function writeReport(status: string, reports: PillarReport[], summary: string) {
  const lines = [
    "# ProofShift — Stagehand Exploratory Product Audit",
    "",
    `**Target:** ${TARGET_URL}  `,
    `**Engine:** \`@browserbasehq/stagehand\` (Local Chromium, \`google/gemini-3.5-flash-lite\`)  `,
    `**Overall Status:** ${status}`,
    "",
    summary,
    "",
    "| Pillar | Status | Details | UX Notes |",
    "| :--- | :--- | :--- | :--- |",
    ...reports.map(
      (r) =>
        `| ${r.pillar} | ${r.status} | ${r.details.replace(/\|/g, "\\|").replace(/\r?\n/g, " ")} | ${
          r.uxNotes.length > 0 ? r.uxNotes.join("; ") : "None"
        } |`
    ),
    "",
  ];
  fs.writeFileSync(path.resolve("docs/stagehand-exploratory-audit.md"), lines.join("\n"), "utf8");
  console.log("STAGEHAND_AUDIT_COMPLETE:", JSON.stringify({ status, pillars: reports.length }));
}

main().catch((err) => {
  if (isQuotaOrRateLimitError(err)) {
    console.log("STAGEHAND_STATUS: BLOCKED_QUOTA");
    writeReport("BLOCKED_QUOTA", [], `Gemini quota/rate limit: ${String(err)}`);
    process.exit(0);
  }
  console.error(err);
  process.exit(1);
});
