import fs from "node:fs";
import path from "node:path";

const csvPath = path.resolve(process.cwd(), "data/DataCoSupplyChainDataset.csv");
if (!fs.existsSync(csvPath)) {
  console.error(
    "BLOCKED: data/DataCoSupplyChainDataset.csv not found (DataCo V5, DOI 10.17632/8gx2fvg2k6.5). " +
      "Real ML training is skipped; synthetic weights are never deployed as trained ML."
  );
  process.exit(2);
}

console.log("DataCo CSV found; ready for chronological 60/15/10/15 order-grouped training.");
