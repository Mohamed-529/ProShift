"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Info } from "lucide-react";
import {
  predictDeliveryOnTimeProxy,
  type DeliveryRiskModelArtifact,
} from "@/domain/delivery-risk-model";
import weightsArtifact from "@/domain/models/delivery-risk-weights.json";

const ARTIFACT = weightsArtifact as unknown as DeliveryRiskModelArtifact;
const SHIPPING_MODES = ["Standard Class", "Second Class", "First Class", "Same Day", "Incompatible Mode"];
const ORDER_REGIONS = ["South Asia", "Western Europe", "Central America", "Southeast Asia", "Unknown Region"];

export function DeliveryRiskAdvisoryPanel({
  orderQuantityUnits,
}: {
  orderQuantityUnits: number;
}) {
  const [open, setOpen] = useState(false);
  const [shippingMode, setShippingMode] = useState("Standard Class");
  const [orderRegion, setOrderRegion] = useState("South Asia");
  const [scheduledDays, setScheduledDays] = useState(4);

  const validMode = shippingMode !== "Incompatible Mode";
  const prediction = open
    ? predictDeliveryOnTimeProxy(
        {
          scheduledShippingDays: validMode ? scheduledDays : -1,
          orderItemQuantity: orderQuantityUnits,
          shippingMode: validMode ? shippingMode : "",
          orderRegion,
        },
        ARTIFACT
      )
    : null;

  return (
    <div className="mt-3 rounded-[10px] border border-outline bg-canvas">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => { setOpen((v) => !v); }}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-[13px] font-semibold text-on-surface hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C5C]"
      >
        <div className="flex items-center gap-2">
          <Info className="h-4 w-4 text-primary" aria-hidden="true" />
          <span className="text-[12px] font-semibold text-on-surface">
            Historical Shipment-Level Risk Proxy — DataCo V5 (Advisory Only)
          </span>
        </div>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>

      {open && (
        <div className="space-y-3 border-t border-outline p-4">
          <p className="rounded-[6px] border border-outline bg-surface px-3 py-2 text-[11px] text-surface-secondary">
            Historical Shipment-Level Risk Proxy — DataCo V5. Automotive supplier OTIF requires buyer ERP/ASN data.
            Never overrides verified evidence, human approvals, or Decimal.js solver math.
          </p>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">DataCo Shipping Mode</span>
              <select
                value={shippingMode}
                onChange={(e) => { setShippingMode(e.target.value); }}
                className="w-full rounded border border-outline bg-surface px-2 py-1 font-mono text-[11px]"
              >
                {SHIPPING_MODES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">Order Region</span>
              <select
                value={orderRegion}
                onChange={(e) => { setOrderRegion(e.target.value); }}
                className="w-full rounded border border-outline bg-surface px-2 py-1 font-mono text-[11px]"
              >
                {ORDER_REGIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">Scheduled Days</span>
              <input
                type="number"
                min={0}
                max={30}
                value={scheduledDays}
                onChange={(e) => { setScheduledDays(Number(e.target.value)); }}
                className="w-full rounded border border-outline bg-surface px-2 py-1 font-mono text-[11px]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-outline bg-surface px-3 py-2 font-mono text-[11px]">
            <span>
              Model: <strong>{ARTIFACT.modelVersion}</strong> ({ARTIFACT.trainedOnRealData ? "DataCo V5 Verified" : "UNSUITABLE"})
            </span>
            {prediction?.status === "OK" && prediction.onTimeProbability !== null ? (
              <span data-testid="ml-advisory-prob" className="font-semibold text-primary">
                On-Time Proxy: {(prediction.onTimeProbability * 100).toFixed(2)}% ({prediction.label})
              </span>
            ) : (
              <span data-testid="ml-advisory-unavailable" className="font-semibold text-warning">
                UNSUITABLE — {prediction?.label ?? "SHIPMENT_PROXY_UNAVAILABLE"}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
