"use client";

import { useEffect, useState, type SyntheticEvent } from "react";
import { X } from "lucide-react";
import { api, ApiClientError } from "@/lib/api/client";
import type { StoredSupplier } from "@/lib/api/types";

export function CreateCaseModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (caseId: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [componentId, setComponentId] = useState("ECU-BRK-884");
  const [plantCity, setPlantCity] = useState("Chennai");
  const [availableInventoryUnits, setAvailableInventoryUnits] = useState(5000);
  const [dailyConsumptionUnits, setDailyConsumptionUnits] = useState(1000);
  const [requiredQuantityUnits, setRequiredQuantityUnits] = useState(5000);
  const [downtimeCostPerHour, setDowntimeCostPerHour] = useState(50000);
  const [revenueExposurePerUnit, setRevenueExposurePerUnit] = useState(15000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const submit = async (e: SyntheticEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api.createCase({
        title: title.trim(),
        inventory: {
          componentId: componentId.trim(),
          availableInventoryUnits,
          dailyConsumptionUnits,
          operatingHoursPerDay: 24,
          requiredQuantityUnits,
          approvalDurationHours: 2,
          safetyBufferHours: 4,
          incidentTimestampIso: new Date().toISOString(),
          downtimeCostPerHour,
          revenueExposurePerUnit,
          currency: "INR",
          isSyntheticAssumption: false,
          plantCity: plantCity.trim() || "Chennai",
        },
      });
      onCreated(created.caseId);
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create case.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/25 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create recovery case"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[10px] border border-outline bg-surface p-6 shadow-xl"
        onClick={(e) => { e.stopPropagation(); }}
      >
        <div className="flex items-center justify-between border-b border-outline pb-3">
          <h2 className="text-[18px] font-semibold text-on-surface">New Recovery Case</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-surface-raised">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {error && (
          <p className="mt-3 rounded-[6px] border border-critical/30 bg-critical-container px-3 py-2 text-[13px] text-on-critical-container">
            {error}
          </p>
        )}
        <form onSubmit={(e) => void submit(e)} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="cc-title" className="block text-[12px] font-medium text-on-surface">Case title</label>
            <input
              id="cc-title"
              required
              minLength={3}
              value={title}
              onChange={(e) => { setTitle(e.target.value); }}
              placeholder="e.g., Hosur Line 2 — Brake ECU Disruption"
              className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 text-[14px]"
            />
          </div>
          <div>
            <label htmlFor="cc-comp" className="block text-[12px] font-medium text-on-surface">Component ID</label>
            <input
              id="cc-comp"
              required
              value={componentId}
              onChange={(e) => { setComponentId(e.target.value); }}
              className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
            />
          </div>
          <div>
            <label htmlFor="cc-inv" className="block text-[12px] font-medium text-on-surface">Available units</label>
            <input
              id="cc-inv"
              type="number"
              min={0}
              required
              value={availableInventoryUnits}
              onChange={(e) => { setAvailableInventoryUnits(Number(e.target.value)); }}
              className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
            />
          </div>
          <div>
            <label htmlFor="cc-daily" className="block text-[12px] font-medium text-on-surface">Daily consumption</label>
            <input
              id="cc-daily"
              type="number"
              min={1}
              required
              value={dailyConsumptionUnits}
              onChange={(e) => { setDailyConsumptionUnits(Number(e.target.value)); }}
              className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
            />
          </div>
          <div>
            <label htmlFor="cc-req" className="block text-[12px] font-medium text-on-surface">Required quantity</label>
            <input
              id="cc-req"
              type="number"
              min={1}
              required
              value={requiredQuantityUnits}
              onChange={(e) => { setRequiredQuantityUnits(Number(e.target.value)); }}
              className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
            />
          </div>
          <div>
            <label htmlFor="cc-dt" className="block text-[12px] font-medium text-on-surface">Downtime ₹/hr</label>
            <input
              id="cc-dt"
              type="number"
              min={0}
              required
              value={downtimeCostPerHour}
              onChange={(e) => { setDowntimeCostPerHour(Number(e.target.value)); }}
              className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
            />
          </div>
          <div>
            <label htmlFor="cc-rev" className="block text-[12px] font-medium text-on-surface">Revenue exposure ₹/unit</label>
            <input
              id="cc-rev"
              type="number"
              min={0}
              required
              value={revenueExposurePerUnit}
              onChange={(e) => { setRevenueExposurePerUnit(Number(e.target.value)); }}
              className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="cc-city" className="block text-[12px] font-medium text-on-surface">Plant destination city (live weather corridor)</label>
            <input
              id="cc-city"
              required
              minLength={2}
              value={plantCity}
              onChange={(e) => { setPlantCity(e.target.value); }}
              placeholder="e.g., Chennai, Pune, Bengaluru, Stuttgart"
              className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 text-[14px]"
            />
          </div>
          <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={onClose} className="rounded-[6px] border border-outline-strong px-4 py-2 text-[14px]">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-[6px] bg-primary px-4 py-2 text-[14px] font-medium text-on-primary">
              {busy ? "Creating..." : "Create case"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SupplierModal({
  open,
  caseId,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  caseId: string;
  initial?: StoredSupplier | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [id, setId] = useState(initial?.id ?? "SUP-D");
  const [name, setName] = useState(initial?.name ?? "");
  const [unitPrice, setUnitPrice] = useState(initial?.unitPrice ?? 550);
  const [deliveryHours, setDeliveryHours] = useState(initial?.deliveryHours ?? 72);
  const [confirmedCapacityUnits, setConfirmedCapacityUnits] = useState<string>(
    initial?.confirmedCapacityUnits !== null && initial?.confirmedCapacityUnits !== undefined
      ? String(initial.confirmedCapacityUnits)
      : ""
  );
  const [originCity, setOriginCity] = useState(initial?.originCity ?? "Coimbatore");
  const [corridorMode, setCorridorMode] = useState<"SEA" | "AIR" | "ROAD">(initial?.corridorMode ?? "ROAD");
  const [moqUnits, setMoqUnits] = useState(initial?.moqUnits ?? 0);
  const [freightPerUnit, setFreightPerUnit] = useState(initial?.freightPerUnit ?? 0);
  const [dutyTaxPct, setDutyTaxPct] = useState(initial?.dutyTaxPct ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setId(initial?.id ?? "SUP-D");
    setName(initial?.name ?? "");
    setUnitPrice(initial?.unitPrice ?? 550);
    setDeliveryHours(initial?.deliveryHours ?? 72);
    setConfirmedCapacityUnits(
      initial?.confirmedCapacityUnits !== null && initial?.confirmedCapacityUnits !== undefined
        ? String(initial.confirmedCapacityUnits)
        : ""
    );
    setOriginCity(initial?.originCity ?? "Coimbatore");
    setCorridorMode(initial?.corridorMode ?? "ROAD");
    setMoqUnits(initial?.moqUnits ?? 0);
    setFreightPerUnit(initial?.freightPerUnit ?? 0);
    setDutyTaxPct(initial?.dutyTaxPct ?? 0);
    setError(null);
  }, [open, initial]);

  if (!open) return null;

  const submit = async (e: SyntheticEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.upsertSupplier(caseId, {
        id: id.trim(),
        name: name.trim(),
        currency: "INR",
        unitPrice,
        deliveryHours,
        confirmedCapacityUnits: confirmedCapacityUnits.trim() === "" ? null : Number(confirmedCapacityUnits),
        qualityCertStatus: initial?.qualityCertStatus ?? "UNVERIFIED",
        priceStatus: initial?.priceStatus ?? "INDICATIVE",
        evidenceStatus: initial?.evidenceStatus ?? "UNVERIFIED",
        missingEvidenceFields: initial?.missingEvidenceFields ?? [],
        evidenceIds: initial?.evidenceIds ?? [],
        originCity: originCity.trim() || "Chennai",
        corridorMode,
        moqUnits,
        freightPerUnit,
        dutyTaxPct,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save supplier.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/25 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Supplier details"
      onClick={onClose}
    >
      <div
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-[10px] border border-outline bg-surface p-4 shadow-xl sm:p-6"
        onClick={(e) => { e.stopPropagation(); }}
      >
        <div className="flex items-center justify-between border-b border-outline pb-3">
          <h2 className="text-[18px] font-semibold text-on-surface">
            {initial ? `Update ${initial.id}` : "Add Alternative Supplier"}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-surface-raised">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {error && (
          <p className="mt-3 rounded-[6px] border border-critical/30 bg-critical-container px-3 py-2 text-[13px] text-on-critical-container">
            {error}
          </p>
        )}
        <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sup-id" className="block text-[12px] font-medium">Supplier ID</label>
              <input
                id="sup-id"
                required
                disabled={Boolean(initial)}
                value={id}
                onChange={(e) => { setId(e.target.value); }}
                className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px] disabled:bg-surface-raised"
              />
            </div>
            <div>
              <label htmlFor="sup-price" className="block text-[12px] font-medium">Unit price (INR)</label>
              <input
                id="sup-price"
                type="number"
                min={0}
                required
                value={unitPrice}
                onChange={(e) => { setUnitPrice(Number(e.target.value)); }}
                className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
              />
            </div>
          </div>
          <div>
            <label htmlFor="sup-name" className="block text-[12px] font-medium">Supplier name</label>
            <input
              id="sup-name"
              required
              value={name}
              onChange={(e) => { setName(e.target.value); }}
              className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 text-[14px]"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sup-del" className="block text-[12px] font-medium">Delivery (hours)</label>
              <input
                id="sup-del"
                type="number"
                min={0}
                required
                value={deliveryHours}
                onChange={(e) => { setDeliveryHours(Number(e.target.value)); }}
                className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="sup-cap" className="block text-[12px] font-medium">Confirmed capacity</label>
              <input
                id="sup-cap"
                type="number"
                min={0}
                value={confirmedCapacityUnits}
                onChange={(e) => { setConfirmedCapacityUnits(e.target.value); }}
                placeholder="Unconfirmed"
                className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sup-origin" className="block text-[12px] font-medium">Origin city (live weather)</label>
              <input
                id="sup-origin"
                required
                minLength={2}
                value={originCity}
                onChange={(e) => { setOriginCity(e.target.value); }}
                placeholder="e.g., Coimbatore, Shenzhen, Pune"
                className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="sup-mode" className="block text-[12px] font-medium">Freight corridor mode</label>
              <select
                id="sup-mode"
                value={corridorMode}
                onChange={(e) => { setCorridorMode(e.target.value as "SEA" | "AIR" | "ROAD"); }}
                className="mt-1 w-full rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[14px]"
              >
                <option value="ROAD">ROAD (Highway Freight)</option>
                <option value="SEA">SEA (Port &amp; Marine)</option>
                <option value="AIR">AIR (Air Cargo)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="sup-moq" className="block text-[12px] font-medium">MOQ units</label>
              <input
                id="sup-moq"
                type="number"
                min={0}
                value={moqUnits}
                onChange={(e) => { setMoqUnits(Number(e.target.value)); }}
                className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="sup-freight" className="block text-[12px] font-medium">Freight ₹/unit</label>
              <input
                id="sup-freight"
                type="number"
                min={0}
                value={freightPerUnit}
                onChange={(e) => { setFreightPerUnit(Number(e.target.value)); }}
                className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="sup-duty" className="block text-[12px] font-medium">Duty / GST %</label>
              <input
                id="sup-duty"
                type="number"
                min={0}
                max={100}
                value={dutyTaxPct}
                onChange={(e) => { setDutyTaxPct(Number(e.target.value)); }}
                className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[14px]"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-col-reverse justify-end gap-2 sm:flex-row">
            <button type="button" onClick={onClose} className="rounded-[6px] border border-outline-strong px-4 py-2 text-[14px]">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-[6px] bg-primary px-4 py-2 text-[14px] font-medium text-on-primary">
              {busy ? "Saving..." : "Save supplier"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
