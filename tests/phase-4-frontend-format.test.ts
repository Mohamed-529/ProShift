import { describe, expect, it } from "vitest";
import {
  formatCountdownHms,
  formatInr,
  formatInrCompact,
  formatNumberIn,
  formatTimestampShort,
} from "../src/lib/format.js";
import { getPermissionsForRole } from "../src/hooks/useAuthSession.js";
import { addHoursClientIso } from "../src/hooks/useCaseWorkspace.js";

describe("Phase 4 — Frontend Formatting, RBAC & Simulation Clock Helpers", () => {
  it("formats Indian INR currency, compact lakhs/crores, and countdowns accurately", () => {
    expect(formatInr(3250000)).toBe("₹32,50,000");
    expect(formatInr("2500000.00")).toBe("₹25,00,000");
    expect(formatInr(null)).toBe("—");
    expect(formatInrCompact(690000)).toBe("₹6.90 L");
    expect(formatInrCompact(31245000)).toBe("₹3.12 Cr");
    expect(formatNumberIn(5000)).toBe("5,000");

    expect(formatCountdownHms(18)).toEqual({
      hoursText: "18h",
      hmsText: "18:00:00",
      expired: false,
    });
    expect(formatCountdownHms(-1).expired).toBe(true);
    expect(formatTimestampShort("2026-12-21T02:00:00.000Z")).toContain("2026-12-21 02:00:00 UTC");
    expect(addHoursClientIso("2026-12-21T00:00:00.000Z", 2)).toBe("2026-12-21T02:00:00.000Z");
  });

  it("maps RBAC UI permissions strictly per backend role and demo workspace", () => {
    const auditor = getPermissionsForRole({
      userId: "U1",
      orgId: "ORG-DEMO-1",
      email: "a@demo",
      name: "Aud",
      role: "AUDITOR",
    });
    expect(auditor.canApprove).toBe(false);
    expect(auditor.canExecute).toBe(false);
    expect(auditor.canVerifyEvidence).toBe(false);
    expect(auditor.isDemoWorkspace).toBe(true);

    const ql = getPermissionsForRole({
      userId: "U2",
      orgId: "ORG-LIVE-1",
      email: "q@live",
      name: "QL",
      role: "QUALITY_LEAD",
    });
    expect(ql.canVerifyEvidence).toBe(true);
    expect(ql.canExecute).toBe(false);
    expect(ql.isDemoWorkspace).toBe(false);

    const mgr = getPermissionsForRole({
      userId: "U3",
      orgId: "ORG-LIVE-1",
      email: "m@live",
      name: "Mgr",
      role: "PROCUREMENT_MANAGER",
    });
    expect(mgr.canApprove).toBe(true);
    expect(mgr.canExecute).toBe(true);
  });
});
