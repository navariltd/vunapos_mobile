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
  assert.ok(workflow.includes("latestPublishedVersionCode"));
  assert.ok(workflow.includes("scripts/release-server.mjs"));
  assert.ok(!workflow.includes("await fetch(requestUrl"), "All preflight reads must use bounded retries");
  assert.ok(workflow.includes("defaults:\n  run:\n    shell: bash"));
  const sources = [...workflow.matchAll(/node <<'NODE'\n([\s\S]*?)\n\s*NODE/g)];
  assert.ok(sources.length > 0, "Expected an inline version preflight");
  for (const source of sources) assert.doesNotThrow(() => new Script(source[1]));
});

test("retains the APK before a separate upload-only job can fail", () => {
  const [build, upload] = workflow.split("\n  upload-draft:");
  assert.ok(upload, "Expected a separate upload job");
  assert.ok(build.includes("  build-sign-verify:"));
  assert.ok(build.includes("node scripts/android-release-candidate.mjs write release-metadata.json"));
  assert.ok(build.includes("actions/upload-artifact@v4"));
  assert.ok(build.includes("release-metadata.json"));
  assert.ok(!build.includes("Upload Draft to Mobile Release Manager"));
  assert.ok(upload.includes("needs: build-sign-verify"));
  assert.ok(upload.includes("actions/download-artifact@v4"));
  assert.ok(upload.includes("needs.build-sign-verify.outputs.artifact_id"));
  assert.ok(upload.includes("needs.build-sign-verify.outputs.metadata_sha256"));
  assert.ok(upload.includes("node scripts/android-release-candidate.mjs upload"));
  assert.ok(upload.includes("set -euo pipefail"), "tee must not hide upload failures");
  assert.ok(upload.includes("timeout-minutes: 15"));
});

test("upload-only retries cannot rebuild, re-sign or derive a new version", () => {
  const [build, upload] = workflow.split("\n  upload-draft:");
  assert.ok(!build.includes("FRAPPE_API_SECRET"));
  assert.ok(upload.includes("FRAPPE_API_SECRET"));
  for (const forbidden of ["./gradlew", "expo prebuild", "ANDROID_KEYSTORE", "steps.version", "android-version-name.mjs", "npm ci"]) {
    assert.ok(!upload.includes(forbidden), "Unexpected upload-only dependency: " + forbidden);
  }
  assert.ok(workflow.includes("github.run_attempt"), "Full build reruns need distinct immutable artifacts");
});
