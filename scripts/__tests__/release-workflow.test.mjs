import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import test from "node:test";

const workflow = readFileSync(new URL("../../.github/workflows/android-release.yml", import.meta.url), "utf8");
const origin = "https://releases.navari.co.ke";

test("pins client updates, version preflight and uploads to the shared release origin", () => {
  assert.ok(workflow.includes("EXPO_PUBLIC_VUNAPOS_UPDATE_SERVER_URL: " + origin));
  assert.ok(workflow.includes("if (releaseServer !== '" + origin + "')"));
  assert.ok(workflow.includes('test "$FRAPPE_URL" = "' + origin + '"'));
  assert.ok(workflow.includes("vars.FRAPPE_URL || secrets.FRAPPE_URL"));
});

test("retains protected-main triggers, Draft uploads and monotonic version checks", () => {
  assert.ok(workflow.includes("branches: [main]"));
  assert.ok(workflow.includes("workflow_dispatch:"));
  assert.ok(workflow.includes("Upload Draft to Mobile Release Manager"));
  assert.ok(workflow.includes("versionCode <= latestPublishedCode"));
  assert.ok(workflow.includes("minimumVersionCode + commitCount - 1"));
});

test("the workflow's inline version preflight remains valid JavaScript", () => {
  const source = workflow.match(/node <<'NODE'\n([\s\S]*?)\n\s*NODE/);
  assert.ok(source, "Expected an inline version preflight");
  assert.doesNotThrow(() => new Script(source[1]));
});
