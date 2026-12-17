#!/usr/bin/env node
/** Deletes the local store (couriers are reseeded on next start). */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "data");
if (fs.existsSync(dataDir)) {
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(`Removed ${dataDir}. Demo couriers and an empty session history will be recreated on next start.`);
} else {
  console.log("Nothing to reset.");
}
