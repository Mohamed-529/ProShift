import { describe, it, expect } from "vitest";
import { evaluateBlackBoxAcceptanceGate, type BlackBoxGateInput } from "../e2e/acceptance-gate";

const PASSING_INPUT: BlackBoxGateInput = {
  screensTested: 8,
  pillarsTested: 5,
  uniqueDiscovered: 86,
  uniqueUntested: 0,
  uniqueFailed: 0,
  uniqueBlocked: 1,
  scenariosPassed: 36,
  scenariosFailed: 0,
  consoleErrors: 0,
  pageErrors: 0,
  server5xx: 0,
};

describe("Mandatory Black-Box Acceptance Gate", () => {
  it("passes only when all 8 screens, 5 pillars, 36 scenarios, >=86 controls, <=1 RBAC block, 0 untested/failed, and 0 runtime errors hold", () => {
    const res = evaluateBlackBoxAcceptanceGate(PASSING_INPUT);
    expect(res.passed).toBe(true);
    expect(res.failures).toEqual([]);
  });

  it("fails when uniqueDiscovered falls below minimum control inventory", () => {
    const res = evaluateBlackBoxAcceptanceGate({ ...PASSING_INPUT, uniqueDiscovered: 50 });
    expect(res.passed).toBe(false);
    expect(res.failures).toContain("uniqueDiscovered must be >= 86 (got 50)");
  });

  it("fails when unexpected RBAC blocking exceeds maxUniqueBlocked", () => {
    const res = evaluateBlackBoxAcceptanceGate({ ...PASSING_INPUT, uniqueBlocked: 2 });
    expect(res.passed).toBe(false);
    expect(res.failures).toContain("uniqueBlocked must be <= 1 (got 2)");
  });

  it("fails when any unique control remains untested", () => {
    const res = evaluateBlackBoxAcceptanceGate({ ...PASSING_INPUT, uniqueUntested: 1 });
    expect(res.passed).toBe(false);
    expect(res.failures).toContain("uniqueUntested must be 0 (got 1)");
  });

  it("fails when any unique control fails", () => {
    const res = evaluateBlackBoxAcceptanceGate({ ...PASSING_INPUT, uniqueFailed: 2 });
    expect(res.passed).toBe(false);
    expect(res.failures).toContain("uniqueFailed must be 0 (got 2)");
  });

  it("fails when fewer than 36 scenarios pass or any scenario fails", () => {
    const res = evaluateBlackBoxAcceptanceGate({
      ...PASSING_INPUT,
      scenariosPassed: 35,
      scenariosFailed: 1,
    });
    expect(res.passed).toBe(false);
    expect(res.failures).toContain("scenariosPassed must be 36 (got 35)");
    expect(res.failures).toContain("scenariosFailed must be 0 (got 1)");
  });

  it("fails when screensTested < 8 or pillarsTested < 5", () => {
    const res = evaluateBlackBoxAcceptanceGate({
      ...PASSING_INPUT,
      screensTested: 7,
      pillarsTested: 4,
    });
    expect(res.passed).toBe(false);
    expect(res.failures).toContain("screensTested must be 8 (got 7)");
    expect(res.failures).toContain("pillarsTested must be 5 (got 4)");
  });

  it("fails when consoleErrors, pageErrors, or server5xx > 0", () => {
    const res = evaluateBlackBoxAcceptanceGate({
      ...PASSING_INPUT,
      consoleErrors: 1,
      pageErrors: 1,
      server5xx: 1,
    });
    expect(res.passed).toBe(false);
    expect(res.failures).toHaveLength(3);
  });
});
