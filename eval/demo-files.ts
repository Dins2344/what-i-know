import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { certificate, handbook, leaseV1, leaseV2, report } from "./docs";

// Writes the eval's documents to eval/demo-files/ for recording the demo (docs/demo-script.md).
// Lease v2 has the same filename as v1, so the app offers to treat it as a new version.
const dir = new URL("./demo-files/", import.meta.url);
mkdirSync(new URL("v2/", dir), { recursive: true });
const files: [string, Uint8Array | string][] = [
  ["Lease.pdf", leaseV1],
  ["v2/Lease.pdf", leaseV2],
  ["Lumen Freight Annual Report 2025.pdf", report],
  ["Fire Safety Certificate.pdf", certificate],
  ["Northwind Staff Handbook.md", handbook],
];
for (const [name, bytes] of files) writeFileSync(new URL(name, dir), bytes);
console.log(`Wrote ${files.length} files to ${fileURLToPath(dir)}`);
