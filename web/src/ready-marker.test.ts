import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeReadyMarkerOnce } from "../tools/ready-marker.mjs";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "ready-marker-"));
  const marker = join(dir, "marker");
  const files = ["app.js", "app.css", "sw.js"].map((name) => join(dir, name));
  const markReady = writeReadyMarkerOnce(marker, files);
  const touch = (file: string) => writeFileSync(file, "");
  return { dir, marker, files, markReady, touch };
}

test("does not write the marker while any required file is missing", () => {
  const { dir, marker, files, markReady, touch } = setup();
  try {
    for (const missing of files) {
      for (const file of files) rmSync(file, { force: true });
      for (const file of files) if (file !== missing) touch(file);
      markReady();
      assert.equal(existsSync(marker), false, `written without ${missing}`);
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("writes the marker once all required files exist", () => {
  const { dir, marker, files, markReady, touch } = setup();
  try {
    files.forEach(touch);
    markReady();
    assert.equal(existsSync(marker), true);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a call that found a file missing does not stop a later call from writing", () => {
  const { dir, marker, files, markReady, touch } = setup();
  try {
    markReady();
    files.forEach(touch);
    markReady();
    assert.equal(existsSync(marker), true);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("never writes the marker a second time", () => {
  const { dir, marker, files, markReady, touch } = setup();
  try {
    files.forEach(touch);
    markReady();
    assert.equal(existsSync(marker), true);
    rmSync(marker);
    markReady();
    assert.equal(existsSync(marker), false);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
