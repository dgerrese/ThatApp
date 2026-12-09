import { existsSync, writeFileSync } from "node:fs";

// The returned function writes the marker on the first call that finds every
// required file on disk, and never again: a later rebuild must not re-report
// readiness, and a call that finds a file missing leaves the next call free to try.
export function writeReadyMarkerOnce(markerPath, requiredFiles) {
  let written = false;
  return () => {
    if (written || !requiredFiles.every((file) => existsSync(file))) return;
    writeFileSync(markerPath, "");
    written = true;
  };
}
