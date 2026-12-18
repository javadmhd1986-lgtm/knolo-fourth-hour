import { verifySnapshot } from "./evidence.mjs";

const { counts, witness, report } = verifySnapshot();
if (!process.argv.includes("--brief")) {
  for (const { bundle, verified, citation } of report) {
    console.log(bundle, JSON.stringify({ verify: verified, cite: citation }, null, 2));
  }
  console.log(JSON.stringify(witness, null, 2));
}
console.log("Replayed", report.length, "receipts.", counts);
