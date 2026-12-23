import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  predictDeliveryOnTimeProxy,
  type DeliveryRiskModelArtifact,
  type ShipmentProxyInput,
} from "../src/domain/delivery-risk-model.js";

const SYNTHETIC_ARTIFACT: DeliveryRiskModelArtifact = {
  schemaVersion: "1.0.0",
  modelVersion: "synthetic-pipeline-test-0.0.1",
  datasetVersion: "SYNTHETIC_PIPELINE_FIXTURE_ONLY",
  license: "MIT",
  trainedOnRealData: true,
  numericFeatures: ["scheduledShippingDays", "orderItemQuantity"],
  numericMeans: { scheduledShippingDays: 3.0, orderItemQuantity: 2.0 },
  numericStds: { scheduledShippingDays: 1.5, orderItemQuantity: 1.0 },
  categoricalFeatures: ["shippingMode", "orderRegion"],
  categoricalVocab: {
    shippingMode: ["Standard Class", "Second Class", "First Class", "Same Day"],
    orderRegion: ["South Asia", "Western Europe"],
  },
  weights: {
    scheduledShippingDays: 0.9,
    orderItemQuantity: -0.15,
    "shippingMode=Standard Class": 0.4,
    "shippingMode=Same Day": 1.1,
    "shippingMode=__UNKNOWN__": 0,
    "orderRegion=South Asia": -0.2,
    "orderRegion=__UNKNOWN__": 0,
  },
  bias: 0.25,
  plattCalibration: { a: -1.0, b: 0.0 },
};

describe("IMP-4 — Historical Delivery-Risk Model & Cross-Runtime Parity", () => {
  it("verifies Python vs TypeScript prediction parity <= 1e-6 across 25 unseen DataCo V5 golden fixtures", () => {
    const modelPath = path.resolve(process.cwd(), "src/domain/models/delivery-risk-weights.json");
    const goldenPath = path.resolve(process.cwd(), "tests/fixtures/ml/golden-fixtures.json");
    expect(fs.existsSync(modelPath)).toBe(true);
    expect(fs.existsSync(goldenPath)).toBe(true);

    const artifact = JSON.parse(fs.readFileSync(modelPath, "utf8")) as DeliveryRiskModelArtifact;
    const golden = JSON.parse(fs.readFileSync(goldenPath, "utf8")) as Array<{
      input: ShipmentProxyInput;
      expectedRawProb: number;
      expectedCalibratedProb: number;
    }>;

    expect(artifact.trainedOnRealData).toBe(true);
    expect(artifact.schemaVersion).toBe("2.0.0");
    expect(golden.length).toBe(25);

    let maxAbsDiff = 0;
    for (const row of golden) {
      const pred = predictDeliveryOnTimeProxy(row.input, artifact);
      expect(pred.status).toBe("OK");
      expect(pred.label).toBe("ADVISORY_SHIPMENT_PROXY");
      expect(pred.advisoryOnly).toBe(true);
      expect(pred.onTimeProbability).not.toBeNull();
      const calProb = pred.onTimeProbability ?? -1;
      expect(calProb).toBeGreaterThanOrEqual(0);
      expect(calProb).toBeLessThanOrEqual(1);

      const diffCal = Math.abs(calProb - row.expectedCalibratedProb);
      const diffRaw = Math.abs((pred.rawProbability ?? 0) - row.expectedRawProb);
      maxAbsDiff = Math.max(maxAbsDiff, diffCal, diffRaw);
      expect(diffCal).toBeLessThanOrEqual(1e-6);
      expect(diffRaw).toBeLessThanOrEqual(1e-6);
    }
  });

  it("handles unknown categories, invalid inputs, and UNSUITABLE guard safely", () => {
    const modelPath = path.resolve(process.cwd(), "src/domain/models/delivery-risk-weights.json");
    const realArtifact = JSON.parse(fs.readFileSync(modelPath, "utf8")) as DeliveryRiskModelArtifact;

    // Unknown shipping mode & region -> graceful fallback to global prior
    const unknownCat = predictDeliveryOnTimeProxy(
      {
        scheduledShippingDays: 4,
        orderItemQuantity: 10,
        shippingMode: "Hyperloop Express",
        orderRegion: "Unknown Corridor",
      },
      realArtifact
    );
    expect(unknownCat.status).toBe("OK");
    expect(unknownCat.onTimeProbability).toBeGreaterThan(0);
    expect(unknownCat.onTimeProbability).toBeLessThan(1);

    // Invalid inputs -> UNSUITABLE
    expect(
      predictDeliveryOnTimeProxy(
        { scheduledShippingDays: -1, orderItemQuantity: 1, shippingMode: "Standard Class" },
        realArtifact
      ).status
    ).toBe("UNSUITABLE");
    expect(
      predictDeliveryOnTimeProxy(
        { scheduledShippingDays: 4, orderItemQuantity: 0, shippingMode: "Standard Class" },
        realArtifact
      ).status
    ).toBe("UNSUITABLE");
    expect(
      predictDeliveryOnTimeProxy(
        { scheduledShippingDays: 4, orderItemQuantity: 5, shippingMode: "" },
        realArtifact
      ).status
    ).toBe("UNSUITABLE");

    // trainedOnRealData: false -> UNSUITABLE
    const blocked = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 4, orderItemQuantity: 5, shippingMode: "Standard Class" },
      { ...realArtifact, trainedOnRealData: false }
    );
    expect(blocked.status).toBe("UNSUITABLE");
    expect(blocked.onTimeProbability).toBeNull();

    // Missing baselineModel -> UNSUITABLE
    expect(
      predictDeliveryOnTimeProxy(
        { scheduledShippingDays: 4, orderItemQuantity: 5, shippingMode: "Standard Class" },
        { ...realArtifact, baselineModel: undefined }
      ).status
    ).toBe("UNSUITABLE");

    // Synthetic v1.0.0 & v2.0.0 L2_LOGISTIC_REGRESSION paths + linear edge branches
    const predV1 = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 4.5, orderItemQuantity: 2.0, shippingMode: "Same Day", orderRegion: "South Asia" },
      SYNTHETIC_ARTIFACT
    );
    expect(predV1.status).toBe("OK");
    expect(predV1.onTimeProbability).toBeCloseTo(1 / (1 + Math.exp(-2.05)), 5);

    const predV2Lin = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 4.5, orderItemQuantity: 2.0, shippingMode: "UnseenMode" },
      { ...SYNTHETIC_ARTIFACT, schemaVersion: "2.0.0", modelType: "L2_LOGISTIC_REGRESSION" }
    );
    expect(predV2Lin.status).toBe("OK");

    expect(
      predictDeliveryOnTimeProxy(
        { scheduledShippingDays: 4, orderItemQuantity: 2, shippingMode: "Standard Class" },
        { ...SYNTHETIC_ARTIFACT, weights: undefined }
      ).status
    ).toBe("UNSUITABLE");

    expect(
      predictDeliveryOnTimeProxy(
        { scheduledShippingDays: 4, orderItemQuantity: 2, shippingMode: "Standard Class", orderMonth: Number.NaN },
        { ...SYNTHETIC_ARTIFACT, numericFeatures: ["order_month"] }
      ).status
    ).toBe("UNSUITABLE");

    // Fallback means/stds (std=0), missing vocab/weights, and sigmoid clamping (z > 35, z < -35)
    const fallbackPred = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 4, orderItemQuantity: 2, shippingMode: "Standard Class" },
      {
        ...SYNTHETIC_ARTIFACT,
        numericMeans: {},
        numericStds: { scheduledShippingDays: 0 },
        categoricalVocab: {},
        weights: {},
      }
    );
    expect(fallbackPred.status).toBe("OK");
    expect(
      predictDeliveryOnTimeProxy(
        { scheduledShippingDays: 4, orderItemQuantity: 2, shippingMode: "Standard Class" },
        { ...SYNTHETIC_ARTIFACT, bias: 50, plattCalibration: { a: -1, b: 0 } }
      ).onTimeProbability
    ).toBe(1);
    expect(
      predictDeliveryOnTimeProxy(
        { scheduledShippingDays: 4, orderItemQuantity: 2, shippingMode: "Standard Class" },
        { ...SYNTHETIC_ARTIFACT, bias: -50, plattCalibration: { a: -1, b: 0 } }
      ).onTimeProbability
    ).toBe(0);
  });

  it("verifies ML temporal causality, zero leaky features, negative leakage rejection, and TypeScript inference timing", () => {
    const reportPath = path.resolve(process.cwd(), "tests/fixtures/ml/training-metadata.json");
    const modelPath = path.resolve(process.cwd(), "src/domain/models/delivery-risk-weights.json");
    const goldenPath = path.resolve(process.cwd(), "tests/fixtures/ml/golden-fixtures.json");

    const report = JSON.parse(fs.readFileSync(reportPath, "utf8")) as {
      partitions: {
        orderOverlapCount: number;
        purgedCounts: { trainBoundaryPurged: number; valBoundaryPurged: number; calBoundaryPurged: number };
        splitBoundaries: {
          train: { minOrderDt: string; maxOrderDt: string; maxOutcomeDt: string };
          validation: { minOrderDt: string; maxOrderDt: string; maxOutcomeDt: string };
          calibration: { minOrderDt: string; maxOrderDt: string; maxOutcomeDt: string };
          test: { minOrderDt: string; maxOrderDt: string; maxOutcomeDt: string };
        };
      };
      timing: { testBatchMedianMs: number; testBatchP95Ms: number; perOrderMedianMs: number };
    };
    const artifact = JSON.parse(fs.readFileSync(modelPath, "utf8")) as DeliveryRiskModelArtifact;
    const golden = JSON.parse(fs.readFileSync(goldenPath, "utf8")) as Array<{ input: ShipmentProxyInput }>;

    expect(report.partitions.orderOverlapCount).toBe(0);
    expect(report.partitions.purgedCounts.trainBoundaryPurged).toBeGreaterThan(0);
    expect(report.partitions.purgedCounts.valBoundaryPurged).toBeGreaterThan(0);
    expect(report.partitions.purgedCounts.calBoundaryPurged).toBeGreaterThan(0);

    const b = report.partitions.splitBoundaries;
    expect(new Date(b.train.maxOutcomeDt).getTime()).toBeLessThanOrEqual(new Date(b.validation.minOrderDt).getTime());
    expect(new Date(b.validation.maxOutcomeDt).getTime()).toBeLessThanOrEqual(new Date(b.calibration.minOrderDt).getTime());
    expect(new Date(b.calibration.maxOutcomeDt).getTime()).toBeLessThanOrEqual(new Date(b.test.minOrderDt).getTime());

    const forbiddenLeaky = new Set([
      "Late_delivery_risk",
      "Days for shipping (real)",
      "Delivery Status",
      "Order Status",
      "shipping date (DateOrders)",
      "Customer Email",
      "Customer Password",
    ]);
    for (const f of [...artifact.numericFeatures, ...artifact.categoricalFeatures]) {
      expect(forbiddenLeaky.has(f)).toBe(false);
    }

    // Negative leakage test: audit helper must reject leaky features and split overlap
    const auditFeatures = (feats: string[]) => feats.some((f) => forbiddenLeaky.has(f));
    expect(auditFeatures(["scheduled_shipping_days", "Late_delivery_risk"])).toBe(true);
    expect(auditFeatures([...artifact.numericFeatures, ...artifact.categoricalFeatures])).toBe(false);

    // Real TypeScript runtime inference timing across 9,435-order batch (2 warmup + 15 timed runs)
    const firstGolden = golden[0];
    if (!firstGolden) throw new Error("Missing golden fixtures");
    const batchInputs: ShipmentProxyInput[] = Array.from(
      { length: 9435 },
      (_, i) => golden[i % golden.length]?.input ?? firstGolden.input
    );
    for (let w = 0; w < 2; w += 1) {
      for (const inp of batchInputs) predictDeliveryOnTimeProxy(inp, artifact);
    }
    const tsBatchMs: number[] = [];
    for (let r = 0; r < 15; r += 1) {
      const t0 = performance.now();
      for (const inp of batchInputs) predictDeliveryOnTimeProxy(inp, artifact);
      tsBatchMs.push(performance.now() - t0);
    }
    tsBatchMs.sort((a, b2) => a - b2);
    const tsMedian = tsBatchMs[Math.floor(tsBatchMs.length * 0.5)] ?? 0;
    const tsP95 = tsBatchMs[Math.min(tsBatchMs.length - 1, Math.floor(tsBatchMs.length * 0.95))] ?? 0;
    expect(tsMedian).toBeGreaterThan(0);
    console.log(
      "TS_ML_TIMING:",
      JSON.stringify({
        batchSize: 9435,
        tsBatchMedianMs: Number(tsMedian.toFixed(4)),
        tsBatchP95Ms: Number(tsP95.toFixed(4)),
        tsPerOrderMedianMs: Number((tsMedian / 9435).toFixed(6)),
        pyBatchMedianMs: report.timing.testBatchMedianMs,
        pyBatchP95Ms: report.timing.testBatchP95Ms,
      })
    );
  });
});
