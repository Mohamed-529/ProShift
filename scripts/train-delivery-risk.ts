import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const csvPath = path.resolve(root, "data/DataCoSupplyChainDataset.csv");
if (!fs.existsSync(csvPath)) {
  console.error("BLOCKED: data/DataCoSupplyChainDataset.csv is not present.");
  process.exit(2);
}

const venvPy = path.resolve(root, process.platform === "win32" ? ".venv-ml/Scripts/python.exe" : ".venv-ml/bin/python");
const pyExec = fs.existsSync(venvPy) ? venvPy : "python";
const res = spawnSync(pyExec, [path.resolve(root, "scripts/train_delivery_risk.py")], {
  cwd: root,
  stdio: "inherit",
});
process.exit(res.status ?? 1);
