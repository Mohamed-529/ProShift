import { runMonteCarloSensitivity, type MonteCarloConfig } from "../domain/monte-carlo";

let cancelled = false;

self.onmessage = (event: MessageEvent<{ type: "RUN"; config: MonteCarloConfig } | { type: "CANCEL" }>) => {
  if (event.data.type === "CANCEL") {
    cancelled = true;
    return;
  }
  cancelled = false;
  try {
    const result = runMonteCarloSensitivity(
      event.data.config,
      (completed, total) => {
        self.postMessage({ type: "PROGRESS", completed, total });
      },
      () => cancelled
    );
    self.postMessage({ type: "RESULT", result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Monte Carlo worker error";
    self.postMessage({ type: "ERROR", message: msg });
  }
};
