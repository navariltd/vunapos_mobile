import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { artifactMetadata, UploadError } from "../publish-android-release.mjs";
import { writeCandidate, publishCandidate } from "../android-release-candidate.mjs";

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "android-candidate-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const apk = join(directory, "app-2.1.0-500.apk");
  await writeFile(apk, "verified-build-fixture");
  const metadata = await artifactMetadata(apk);
  const environment = {
    APK_PATH: apk,
    PACKAGE_ID: "ke.example.pos",
    APK_SHA256: metadata.sha256,
    APK_FILE_SIZE: String(metadata.fileSize),
    VERSION_NAME: "2.1.0",
    VERSION_CODE: "500",
    ABIS: "arm64-v8a,armeabi-v7a",
    CERTIFICATE_SHA256: "b".repeat(64),
    GITHUB_SHA: "a".repeat(40),
    GITHUB_RUN_URL: "https://github.com/example/pos/actions/runs/100",
    RELEASE_NOTES: "Retained candidate",
    FRAPPE_URL: "https://releases.navari.co.ke",
    FRAPPE_API_KEY: "test-api-key",
    FRAPPE_API_SECRET: "test-api-secret",
    ANDROID_KEYSTORE_PASSWORD: "test-signing-secret",
  };
  const manifest = join(directory, "release-metadata.json");
  const { candidate, manifestSha256 } = await writeCandidate(manifest, environment);
  environment.EXPECTED_APPLICATION_ID = environment.PACKAGE_ID;
  environment.EXPECTED_METADATA_SHA256 = manifestSha256;
  const response = JSON.stringify({ message: {
    release: "MRM-TEST-1", status: "Draft",
    application_id: candidate.applicationId,
    version_name: candidate.versionName, version_code: candidate.versionCode,
    sha256: candidate.sha256, file_size: candidate.fileSize,
  } });
  return { apk, manifest, environment, metadata, candidate, response };
}

test("retains verified public metadata without including signing or uploader secrets", async t => {
  const f = await fixture(t);
  const contents = await readFile(f.manifest, "utf8");
  assert.equal(JSON.parse(contents).apk, "app-2.1.0-500.apk");
  assert.equal(JSON.parse(contents).gitCommitSha, f.environment.GITHUB_SHA);
  assert.ok(!contents.includes("test-api-secret"));
  assert.ok(!contents.includes("test-signing-secret"));
  assert.ok(!contents.includes("test-api-key"));
  const result = await publishCandidate(f.manifest, f.environment, async () => f.response);
  assert.equal(result.status, "Draft");
  assert.equal(result.versionCode, 500);
});

test("an upload-only retry uses the same APK and identity after a lost response", async t => {
  const f = await fixture(t);
  const requests = [];
  const request = async args => {
    requests.push(args);
    // Model a server that saved the matching Draft before the first response was lost.
    if (requests.length === 1) throw new UploadError("connection lost after upload");
    return f.response;
  };
  await assert.rejects(publishCandidate(f.manifest, f.environment, request), /connection lost/);
  const result = await publishCandidate(f.manifest, f.environment, request);
  assert.equal(result.release, "MRM-TEST-1");
  assert.equal(result.versionName, "2.1.0");
  assert.equal(result.versionCode, 500);
  assert.deepEqual(requests[1], requests[0]);
  assert.deepEqual(await artifactMetadata(f.apk), f.metadata);
  assert.ok(requests[1].includes("git_commit_sha=" + f.environment.GITHUB_SHA));
});

test("rejects a modified APK before making an upload request", async t => {
  const f = await fixture(t);
  await writeFile(f.apk, "tampered-build-fixture");
  let requests = 0;
  await assert.rejects(publishCandidate(f.manifest, f.environment, async () => {
    requests++; return f.response;
  }), /SHA-256 differs/);
  assert.equal(requests, 0);
});

test("rejects altered metadata instead of assigning a new version on retry", async t => {
  const f = await fixture(t);
  await writeFile(f.manifest, JSON.stringify({ ...f.candidate, versionCode: 501 }));
  let requests = 0;
  await assert.rejects(publishCandidate(f.manifest, f.environment, async () => {
    requests++; return f.response;
  }), /metadata differs/);
  assert.equal(requests, 0);
});

for (const [label, field, value] of [
  ["another app", "EXPECTED_APPLICATION_ID", "ke.example.other"],
  ["another commit", "GITHUB_SHA", "c".repeat(40)],
  ["another workflow run", "GITHUB_RUN_URL", "https://github.com/example/pos/actions/runs/101"],
]) {
  test("rejects a candidate from " + label, async t => {
    const f = await fixture(t);
    let requests = 0;
    await assert.rejects(publishCandidate(f.manifest, { ...f.environment, [field]: value }, async () => {
      requests++; return f.response;
    }), /does not belong/);
    assert.equal(requests, 0);
  });
}

test("fails clearly if the retained APK is missing without attempting an upload", async t => {
  const f = await fixture(t);
  await unlink(f.apk);
  let requests = 0;
  await assert.rejects(publishCandidate(f.manifest, f.environment, async () => {
    requests++; return f.response;
  }), /ENOENT/);
  assert.equal(requests, 0);
});

test("rejects a changed upload origin", async t => {
  const f = await fixture(t);
  await assert.rejects(publishCandidate(f.manifest, {
    ...f.environment, FRAPPE_URL: "https://other.example.com",
  }, async () => f.response), /shared Navari release server/);
});

test("will not retain an APK whose bytes differ from the verified build", async t => {
  const f = await fixture(t);
  await writeFile(f.apk, "different content");
  await assert.rejects(writeCandidate(f.manifest, f.environment), /differs from the verified build/);
});

test("rejects path traversal in a candidate manifest even if its checksum is supplied", async t => {
  const f = await fixture(t);
  const contents = JSON.stringify({ ...f.candidate, apk: "../other.apk" });
  await writeFile(f.manifest, contents);
  const { sha256 } = await artifactMetadata(f.manifest);
  await assert.rejects(publishCandidate(f.manifest, {
    ...f.environment, EXPECTED_METADATA_SHA256: sha256,
  }, async () => f.response), /APK filename/);
});
