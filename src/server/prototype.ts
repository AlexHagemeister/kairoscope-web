import { readFile } from "node:fs/promises";
import path from "node:path";

/** The 2026 prototype, exactly as it sits at the repo root. */
export function readPrototype() {
  return readFile(path.join(process.cwd(), "index.html"));
}
