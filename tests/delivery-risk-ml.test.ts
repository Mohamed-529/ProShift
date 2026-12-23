import { describe, expect, it } from "vitest";
import {
  predictDeliveryOnTimeProxy,
  type DeliveryRiskModelArtifact,
} from "../src/domain/delivery-risk-model.js";

const SYNTHETIC_TEST_ARTIFACT: DeliveryRiskModelArtifact = {
  schemaVersion: "1.0.0",
  modelVersion: "test-only-0.0.1",
  datasetVersion: "SYNTHETIC_UNIT_TEST",
  license: "TEST_ONLY",
  trainedOnRealData: true, // unit-test fixture only; never deployed as real ML
  numericFeatures: ["scheduledShippingDays", "orderItemQuantity"],
  numericMeans: { scheduledShippingDays: 4, orderItemQuantity: 5 },
  numericStds: { scheduledShippingDays: 2, orderItemQuantity: 3 },
  categoricalFeatures: ["shippingMode"],
  categoricalVocab: { shippingMode: ["Standard Class", "First Class"] },
  weights: {
    scheduledShippingDays: 0.8,
    orderItemQuantity: -0.2,
    "shippingMode=First Class": 0.6,
    "shippingMode=Standard Class": -0.3,
    "shippingMode=__UNKNOWN__": 0,
  },
  bias: 0.1,
  plattCalibration: { a: -1.1, b: 0.05 },
};

describe("IMP-4 — Pure-JSON Calibrated Delivery-Risk Proxy", () => {
  it("matches independent logistic + Platt scaling formula on unseen features and handles unknown categories", () => {
    const t0 = performance.now();
    const pred = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 6, orderItemQuantity: 2, shippingMode: "First Class" },
      SYNTHETIC_TEST_ARTIFACT
    );
    const latencyMs = performance.now() - t0;
    expect(latencyMs).toBeLessThan(20);
    expect(pred.status).toBe("OK");
    expect(pred.label).toBe("ADVISORY_SHIPMENT_PROXY");
    expect(pred.advisoryOnly).toBe(true);

    // Independent manual calculation:
    // z = 0.1 + 0.8*((6-4)/2) - 0.2*((2-5)/3) + 0.6 = 0.1 + 0.8 + 0.2 + 0.6 = 1.7
    // P = 1 / (1 + exp(-1.1 * 1.7 + 0.05)) = 1 / (1 + exp(-1.82)) ≈ 0.860566
    expect(pred.rawLogit).toBeCloseTo(1.7, 5);
    expect(pred.onTimeProbability).toBeCloseTo(1 / (1 + Math.exp(-1.82)), 5);

    const unknownCat = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 4, orderItemQuantity: 5, shippingMode: "Unseen Mode" },
      SYNTHETIC_TEST_ARTIFACT
    );
    expect(unknownCat.status).toBe("OK");
    expect(unknownCat.onTimeProbability).toBeGreaterThanOrEqual(0);
    expect(unknownCat.onTimeProbability).toBeLessThanOrEqual(1);
  });

  it("refuses synthetic/untrained artifacts, invalid versions, and missing/invalid features", () => {
    const syntheticBlocked = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 4, orderItemQuantity: 5, shippingMode: "Standard Class" },
      { ...SYNTHETIC_TEST_ARTIFACT, trainedOnRealData: false }
    );
    expect(syntheticBlocked.status).toBe("UNSUITABLE");
    expect(syntheticBlocked.label).toBe("SHIPMENT_PROXY_UNAVAILABLE");
    expect(syntheticBlocked.onTimeProbability).toBeNull();

    const badSchema = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 4, orderItemQuantity: 5, shippingMode: "Standard Class" },
      { ...SYNTHETIC_TEST_ARTIFACT, schemaVersion: "0.0.0" }
    );
    expect(badSchema.status).toBe("UNSUITABLE");

    const badInput = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: -1, orderItemQuantity: 0, shippingMode: "" },
      SYNTHETIC_TEST_ARTIFACT
    );
    expect(badInput.status).toBe("UNSUITABLE");

    // Missing required numeric feature in artifact
    const missingFeat = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 4, orderItemQuantity: 5, shippingMode: "First Class" },
      { ...SYNTHETIC_TEST_ARTIFACT, numericFeatures: ["nonExistentFeature"] }
    );
    expect(missingFeat.status).toBe("UNSUITABLE");

    // Sigmoid saturation (z > 35 and z < -35) + std=0 guard
    const extremeHigh = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 500, orderItemQuantity: 1, shippingMode: "First Class" },
      {
        ...SYNTHETIC_TEST_ARTIFACT,
        numericStds: { scheduledShippingDays: 0, orderItemQuantity: 0 },
        bias: 40,
      }
    );
    expect(extremeHigh.onTimeProbability).toBe(1);

    const extremeLow = predictDeliveryOnTimeProxy(
      { scheduledShippingDays: 4, orderItemQuantity: 5, shippingMode: "Standard Class" },
      { ...SYNTHETIC_TEST_ARTIFACT, bias: -40 }
    );
    expect(extremeLow.onTimeProbability).toBe(0);

    // Optional categorical features (customerCountry, orderRegion) with missing vocab fallback
    const withRegion = predictDeliveryOnTimeProxy(
      {
        scheduledShippingDays: 4,
        orderItemQuantity: 5,
        shippingMode: "First Class",
        customerCountry: "India",
        orderRegion: "South Asia",
      },
      {
        ...SYNTHETIC_TEST_ARTIFACT,
        categoricalFeatures: ["shippingMode", "customerCountry", "orderRegion"],
        categoricalVocab: { shippingMode: ["First Class"] },
      }
    );
    expect(withRegion.status).toBe("OK");
  });
});
