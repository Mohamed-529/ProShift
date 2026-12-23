export interface DeliveryRiskModelArtifact {
  readonly schemaVersion: string;
  readonly modelVersion: string;
  readonly datasetVersion: string;
  readonly license: string;
  readonly trainedOnRealData: boolean;
  readonly numericFeatures: readonly string[];
  readonly numericMeans: Readonly<Record<string, number>>;
  readonly numericStds: Readonly<Record<string, number>>;
  readonly categoricalFeatures: readonly string[];
  readonly categoricalVocab: Readonly<Record<string, readonly string[]>>;
  readonly weights: Readonly<Record<string, number>>;
  readonly bias: number;
  readonly plattCalibration: {
    readonly a: number;
    readonly b: number;
  };
}

export interface ShipmentProxyInput {
  readonly scheduledShippingDays: number;
  readonly orderItemQuantity: number;
  readonly shippingMode: string;
  readonly customerCountry?: string | undefined;
  readonly orderRegion?: string | undefined;
}

export interface DeliveryRiskPrediction {
  readonly status: "OK" | "UNSUITABLE";
  readonly label: "ADVISORY_SHIPMENT_PROXY" | "SHIPMENT_PROXY_UNAVAILABLE";
  readonly onTimeProbability: number | null;
  readonly rawLogit: number | null;
  readonly reason: string;
  readonly advisoryOnly: true;
}

function sigmoid(z: number): number {
  if (z > 35) return 1;
  if (z < -35) return 0;
  return 1 / (1 + Math.exp(-z));
}

export function predictDeliveryOnTimeProxy(
  input: ShipmentProxyInput,
  artifact: DeliveryRiskModelArtifact | null | undefined
): DeliveryRiskPrediction {
  if (
    !artifact ||
    artifact.schemaVersion !== "1.0.0" ||
    !artifact.trainedOnRealData ||
    !Number.isFinite(artifact.bias) ||
    !Number.isFinite(artifact.plattCalibration.a) ||
    !Number.isFinite(artifact.plattCalibration.b)
  ) {
    return {
      status: "UNSUITABLE",
      label: "SHIPMENT_PROXY_UNAVAILABLE",
      onTimeProbability: null,
      rawLogit: null,
      reason: "Calibrated real-dataset model artifact unavailable or unsuitable; advisory proxy disabled.",
      advisoryOnly: true,
    };
  }

  if (
    !Number.isFinite(input.scheduledShippingDays) ||
    input.scheduledShippingDays < 0 ||
    !Number.isFinite(input.orderItemQuantity) ||
    input.orderItemQuantity <= 0 ||
    !input.shippingMode.trim()
  ) {
    return {
      status: "UNSUITABLE",
      label: "SHIPMENT_PROXY_UNAVAILABLE",
      onTimeProbability: null,
      rawLogit: null,
      reason: "Missing or invalid pre-decision shipment features.",
      advisoryOnly: true,
    };
  }

  const numericMap: Record<string, number> = {
    scheduledShippingDays: input.scheduledShippingDays,
    orderItemQuantity: input.orderItemQuantity,
  };

  let z = artifact.bias;
  for (const feat of artifact.numericFeatures) {
    const val = numericMap[feat];
    if (val === undefined || !Number.isFinite(val)) {
      return {
        status: "UNSUITABLE",
        label: "SHIPMENT_PROXY_UNAVAILABLE",
        onTimeProbability: null,
        rawLogit: null,
        reason: `Missing required numeric feature: ${feat}`,
        advisoryOnly: true,
      };
    }
    const mean = artifact.numericMeans[feat] ?? 0;
    const std = artifact.numericStds[feat] ?? 1;
    const scaled = std > 0 ? (val - mean) / std : 0;
    z += (artifact.weights[feat] ?? 0) * scaled;
  }

  const catMap: Record<string, string | undefined> = {
    shippingMode: input.shippingMode,
    customerCountry: input.customerCountry,
    orderRegion: input.orderRegion,
  };
  for (const feat of artifact.categoricalFeatures) {
    const val = catMap[feat] ?? "__UNKNOWN__";
    const vocab = artifact.categoricalVocab[feat] ?? [];
    const key = vocab.includes(val) ? `${feat}=${val}` : `${feat}=__UNKNOWN__`;
    z += artifact.weights[key] ?? 0;
  }

  // Platt scaling: P(y=1|z) = 1 / (1 + exp(a * z + b))
  const calibrated = Math.min(1, Math.max(0, sigmoid(-(artifact.plattCalibration.a * z + artifact.plattCalibration.b))));
  return {
    status: "OK",
    label: "ADVISORY_SHIPMENT_PROXY",
    onTimeProbability: Number(calibrated.toFixed(6)),
    rawLogit: Number(z.toFixed(6)),
    reason: "Advisory shipment-level proxy only; never overrides verified evidence or human approvals.",
    advisoryOnly: true,
  };
}
