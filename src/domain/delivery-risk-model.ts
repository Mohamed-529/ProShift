export interface BaselineModelArtifact {
  readonly globalPrior: number;
  readonly modeSmoothing: number;
  readonly pairSmoothing: number;
  readonly modeRates: Readonly<Record<string, { readonly mean: number; readonly count: number }>>;
  readonly pairRates: Readonly<Record<string, { readonly mean: number; readonly count: number }>>;
}

export interface DeliveryRiskModelArtifact {
  readonly schemaVersion: string;
  readonly modelVersion: string;
  readonly modelType?: "HISTORICAL_RATE_BASELINE" | "L2_LOGISTIC_REGRESSION" | "RANDOM_FOREST" | "XGBOOST_DEPTH_BOUNDED" | undefined;
  readonly datasetVersion: string;
  readonly datasetSha256?: string | undefined;
  readonly license: string;
  readonly trainedOnRealData: boolean;
  readonly numericFeatures: readonly string[];
  readonly numericMeans: Readonly<Record<string, number>>;
  readonly numericStds: Readonly<Record<string, number>>;
  readonly categoricalFeatures: readonly string[];
  readonly categoricalVocab: Readonly<Record<string, readonly string[]>>;
  readonly weights?: Readonly<Record<string, number>> | undefined;
  readonly bias?: number | undefined;
  readonly baselineModel?: BaselineModelArtifact | undefined;
  readonly plattCalibration: {
    readonly a: number;
    readonly b: number;
  };
}

export interface ShipmentProxyInput {
  readonly scheduledShippingDays: number;
  readonly orderItemQuantity: number;
  readonly orderLineCount?: number | undefined;
  readonly orderMonth?: number | undefined;
  readonly orderDow?: number | undefined;
  readonly shippingMode: string;
  readonly customerCountry?: string | undefined;
  readonly orderRegion?: string | undefined;
  readonly market?: string | undefined;
  readonly categoryName?: string | undefined;
  readonly customerSegment?: string | undefined;
}

export interface DeliveryRiskPrediction {
  readonly status: "OK" | "UNSUITABLE";
  readonly label: "ADVISORY_SHIPMENT_PROXY" | "SHIPMENT_PROXY_UNAVAILABLE";
  readonly onTimeProbability: number | null;
  readonly rawProbability: number | null;
  readonly rawLogit: number | null;
  readonly reason: string;
  readonly advisoryOnly: true;
}

function sigmoid(z: number): number {
  if (z > 35) return 1;
  if (z < -35) return 0;
  return 1 / (1 + Math.exp(-z));
}

function logitProb(p: number): number {
  const pc = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return Math.log(pc / (1 - pc));
}

function unsuitable(reason: string): DeliveryRiskPrediction {
  return {
    status: "UNSUITABLE",
    label: "SHIPMENT_PROXY_UNAVAILABLE",
    onTimeProbability: null,
    rawProbability: null,
    rawLogit: null,
    reason,
    advisoryOnly: true,
  };
}

export function predictDeliveryOnTimeProxy(
  input: ShipmentProxyInput,
  artifact: DeliveryRiskModelArtifact | null | undefined
): DeliveryRiskPrediction {
  if (
    !artifact ||
    (artifact.schemaVersion !== "1.0.0" && artifact.schemaVersion !== "2.0.0") ||
    !artifact.trainedOnRealData ||
    !Number.isFinite(artifact.plattCalibration.a) ||
    !Number.isFinite(artifact.plattCalibration.b)
  ) {
    return unsuitable("Calibrated real-dataset model artifact unavailable or unsuitable; advisory proxy disabled.");
  }

  if (
    !Number.isFinite(input.scheduledShippingDays) ||
    input.scheduledShippingDays < 0 ||
    !Number.isFinite(input.orderItemQuantity) ||
    input.orderItemQuantity <= 0 ||
    !input.shippingMode.trim()
  ) {
    return unsuitable("Missing or invalid pre-decision shipment features.");
  }

  if (artifact.schemaVersion === "2.0.0" && artifact.modelType === "HISTORICAL_RATE_BASELINE") {
    const bm = artifact.baselineModel;
    if (!bm || !Number.isFinite(bm.globalPrior)) {
      return unsuitable("Invalid baseline model parameters.");
    }
    const region = input.orderRegion?.trim() || "__UNKNOWN__";
    const modeInfo = bm.modeRates[input.shippingMode];
    const modePrior = modeInfo
      ? (modeInfo.mean * modeInfo.count + bm.modeSmoothing * bm.globalPrior) / (modeInfo.count + bm.modeSmoothing)
      : bm.globalPrior;
    const pairKey = `${input.shippingMode}||${region}`;
    const pairInfo = bm.pairRates[pairKey];
    const rawProb = pairInfo
      ? (pairInfo.mean * pairInfo.count + bm.pairSmoothing * modePrior) / (pairInfo.count + bm.pairSmoothing)
      : modePrior;
    const rawLogit = logitProb(rawProb);
    const calZ = artifact.plattCalibration.a * rawLogit + artifact.plattCalibration.b;
    const calibrated = Math.min(1, Math.max(0, sigmoid(calZ)));
    return {
      status: "OK",
      label: "ADVISORY_SHIPMENT_PROXY",
      onTimeProbability: Number(calibrated.toFixed(8)),
      rawProbability: Number(rawProb.toFixed(8)),
      rawLogit: Number(rawLogit.toFixed(6)),
      reason: "Historical Shipment-Level Risk Proxy — DataCo V5. Automotive supplier OTIF requires buyer ERP/ASN data.",
      advisoryOnly: true,
    };
  }

  // Linear L2 Logistic Regression path (v1.0.0 or v2.0.0)
  if (!artifact.weights || artifact.bias === undefined || !Number.isFinite(artifact.bias)) {
    return unsuitable("Missing logistic weights or bias in model artifact.");
  }
  let z = artifact.bias;

  const numericMap: Record<string, number | undefined> = {
    scheduledShippingDays: input.scheduledShippingDays,
    orderItemQuantity: input.orderItemQuantity,
    scheduled_shipping_days: input.scheduledShippingDays,
    order_item_quantity: input.orderItemQuantity,
    order_line_count: input.orderLineCount ?? 1,
    order_month: input.orderMonth ?? 1,
    order_dow: input.orderDow ?? 0,
  };

  for (const feat of artifact.numericFeatures) {
    const val = numericMap[feat];
    if (val === undefined || !Number.isFinite(val)) {
      return unsuitable(`Missing required numeric feature: ${feat}`);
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
    shipping_mode: input.shippingMode,
    order_region: input.orderRegion,
    market: input.market,
    category_name: input.categoryName,
    customer_segment: input.customerSegment,
  };
  for (const feat of artifact.categoricalFeatures) {
    const val = catMap[feat] ?? "__UNKNOWN__";
    const vocab = artifact.categoricalVocab[feat] ?? [];
    const key = vocab.includes(val) ? `${feat}=${val}` : `${feat}=__UNKNOWN__`;
    z += artifact.weights[key] ?? 0;
  }

  const rawProb = sigmoid(z);
  const calibrated =
    artifact.schemaVersion === "1.0.0"
      ? Math.min(1, Math.max(0, sigmoid(-(artifact.plattCalibration.a * z + artifact.plattCalibration.b))))
      : Math.min(1, Math.max(0, sigmoid(artifact.plattCalibration.a * z + artifact.plattCalibration.b)));

  return {
    status: "OK",
    label: "ADVISORY_SHIPMENT_PROXY",
    onTimeProbability: Number(calibrated.toFixed(6)),
    rawProbability: Number(rawProb.toFixed(6)),
    rawLogit: Number(z.toFixed(6)),
    reason: "Historical Shipment-Level Risk Proxy — DataCo V5. Automotive supplier OTIF requires buyer ERP/ASN data.",
    advisoryOnly: true,
  };
}
