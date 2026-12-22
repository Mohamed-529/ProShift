export interface BlackBoxGateInput {
  screensTested: number;
  pillarsTested: number;
  uniqueDiscovered: number;
  uniqueUntested: number;
  uniqueFailed: number;
  uniqueBlocked: number;
  scenariosPassed: number;
  scenariosFailed: number;
  consoleErrors: number;
  pageErrors: number;
  server5xx: number;
  minUniqueDiscovered?: number;
  maxUniqueBlocked?: number;
}

export interface BlackBoxGateResult {
  passed: boolean;
  failures: string[];
}

export function evaluateBlackBoxAcceptanceGate(input: BlackBoxGateInput): BlackBoxGateResult {
  const minUniqueDiscovered = input.minUniqueDiscovered ?? 86;
  const maxUniqueBlocked = input.maxUniqueBlocked ?? 1;
  const failures: string[] = [];

  if (input.screensTested !== 8) {
    failures.push(`screensTested must be 8 (got ${input.screensTested})`);
  }
  if (input.pillarsTested !== 5) {
    failures.push(`pillarsTested must be 5 (got ${input.pillarsTested})`);
  }
  if (input.uniqueDiscovered < minUniqueDiscovered) {
    failures.push(`uniqueDiscovered must be >= ${minUniqueDiscovered} (got ${input.uniqueDiscovered})`);
  }
  if (input.uniqueUntested !== 0) {
    failures.push(`uniqueUntested must be 0 (got ${input.uniqueUntested})`);
  }
  if (input.uniqueFailed !== 0) {
    failures.push(`uniqueFailed must be 0 (got ${input.uniqueFailed})`);
  }
  if (input.uniqueBlocked > maxUniqueBlocked) {
    failures.push(`uniqueBlocked must be <= ${maxUniqueBlocked} (got ${input.uniqueBlocked})`);
  }
  if (input.scenariosPassed !== 36) {
    failures.push(`scenariosPassed must be 36 (got ${input.scenariosPassed})`);
  }
  if (input.scenariosFailed !== 0) {
    failures.push(`scenariosFailed must be 0 (got ${input.scenariosFailed})`);
  }
  if (input.consoleErrors !== 0) {
    failures.push(`consoleErrors must be 0 (got ${input.consoleErrors})`);
  }
  if (input.pageErrors !== 0) {
    failures.push(`pageErrors must be 0 (got ${input.pageErrors})`);
  }
  if (input.server5xx !== 0) {
    failures.push(`server5xx must be 0 (got ${input.server5xx})`);
  }
  return { passed: failures.length === 0, failures };
}
