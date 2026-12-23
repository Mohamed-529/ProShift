import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  predictDeliveryOnTimeProxy,
  type DeliveryRiskModelArtifact,
  type ShipmentProxyInput,
} from "../src/domain/delivery-risk-model.js";

interface HoldoutRow {
  orderKey: string;
  input: ShipmentProxyInput;
  expectedRawProb: number;
  expectedCalibratedProb: number;
}

const holdoutPath = path.resolve(process.cwd(), "artifacts/ml-holdout-9435.json");
const modelPath = path.resolve(process.cwd(), "src/domain/models/delivery-risk-weights.json");
const reportPath = path.resolve(process.cwd(), "tests/fixtures/ml/training-metadata.json");

if (!fs.existsSync(holdoutPath)) {
  console.error("BLOCKED: artifacts/ml-holdout-9435.json not present (run python trainer with DataCo CSV first).");
  process.exit(2);
}

const rows = JSON.parse(fs.readFileSync(holdoutPath, "utf8")) as HoldoutRow[];
const artifact = JSON.parse(fs.readFileSync(modelPath, "utf8")) as DeliveryRiskModelArtifact;
const report = JSON.parse(fs.readFileSync(reportPath, "utf8")) as {
  dataset: { sha256: string };
  timing: { testBatchMedianMs: number; testBatchP95Ms: number; perOrderMedianMs: number; pythonVersion: string };
};

const distinctKeys = new Set(rows.map((r) => r.orderKey));
if (distinctKeys.size !== rows.length || rows.length !== 9435) {
  throw new Error(`Expected 9,435 distinct held-out orders, got ${distinctKeys.size}/${rows.length}`);
}

let maxAbsDiff = 0;
for (const row of rows) {
  const pred = predictDeliveryOnTimeProxy(row.input, artifact);
  if (pred.status !== "OK" || pred.onTimeProbability === null || pred.rawProbability === null) {
    throw new Error(`Unexpected UNSUITABLE prediction on ${row.orderKey}`);
  }
  const diffCal = Math.abs(pred.onTimeProbability - row.expectedCalibratedProb);
  const diffRaw = Math.abs(pred.rawProbability - row.expectedRawProb);
  maxAbsDiff = Math.max(maxAbsDiff, diffCal, diffRaw);
  if (maxAbsDiff > 1e-6) {
    throw new Error(`Parity violation on ${row.orderKey}: maxAbsDiff=${maxAbsDiff}`);
  }
}

for (let w = 0; w < 2; w += 1) {
  for (const row of rows) predictDeliveryOnTimeProxy(row.input, artifact);
}

const batchMs: number[] = [];
for (let r = 0; r < 15; r += 1) {
  const t0 = performance.now();
  for (const row of rows) predictDeliveryOnTimeProxy(row.input, artifact);
  batchMs.push(performance.now() - t0);
}
batchMs.sort((a, b) => a - b);
const tsBatchMedianMs = batchMs[Math.floor(batchMs.length * 0.5)] ?? 0;
const tsBatchP95Ms = batchMs[Math.min(batchMs.length - 1, Math.floor(batchMs.length * 0.95))] ?? 0;

console.log(
  JSON.stringify(
    {
      datasetSha256: report.dataset.sha256,
      distinctHeldOutOrders: distinctKeys.size,
      maxPythonTsAbsDiff: Number(maxAbsDiff.toExponential(3)),
      parityPassLe1e6: maxAbsDiff <= 1e-6,
      warmupRuns: 2,
      timedRuns: 15,
      tsBatchMedianMs: Number(tsBatchMedianMs.toFixed(4)),
      tsBatchP95Ms: Number(tsBatchP95Ms.toFixed(4)),
      tsPerOrderMedianMs: Number((tsBatchMedianMs / rows.length).toFixed(6)),
      pyBatchMedianMs: report.timing.testBatchMedianMs,
      pyBatchP95Ms: report.timing.testBatchP95Ms,
      pyPerOrderMedianMs: report.timing.perOrderMedianMs,
      nodeVersion: process.version,
      pythonVersion: report.timing.pythonVersion,
      platform: os.platform(),
      cpuModel: os.cpus()[0]?.model ?? "unknown",
    },
    null,
    2
  )
);
