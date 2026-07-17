import { strict as assert } from "node:assert";
import { test } from "node:test";
import { safeExportName } from "../src/exporter";

test("removes characters that cannot be used in an exported filename", () => {
  assert.equal(safeExportName("Project: Orbit / Notes"), "Project- Orbit - Notes");
});

test("avoids Windows reserved filenames", () => {
  assert.equal(safeExportName("CON"), "CON-note");
});
