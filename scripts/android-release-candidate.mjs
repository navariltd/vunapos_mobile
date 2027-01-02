import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { artifactMetadata, parseArguments, uploadRelease, UploadError } from "./publish-android-release.mjs";

const digestPattern = /^[a-f\d]{64}$/i;
const digest = value => createHash("sha256").update(value).digest("hex");

function uploadInput(candidate, directory) {
  if (candidate.schemaVersion !== 1 || typeof candidate.apk !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._+-]*\.apk$/.test(candidate.apk)) {
    throw new UploadError("Invalid candidate manifest or APK filename.");
  }
  if (!digestPattern.test(candidate.sha256) || !digestPattern.test(candidate.certificateSha256) ||
      !Number.isSafeInteger(candidate.fileSize) || candidate.fileSize <= 0 ||
      !Number.isSafeInteger(candidate.versionCode) || candidate.versionCode <= 0 ||
      candidate.abis !== "arm64-v8a,armeabi-v7a" || candidate.releaseChannel !== "Production" ||
      typeof candidate.releaseNotes !== "string" || !/^[a-f\d]{40}$/i.test(candidate.gitCommitSha ?? "") ||
      typeof candidate.githubRunUrl !== "string") {
    throw new UploadError("Incomplete or invalid verified candidate metadata.");
  }
  return parseArguments([
    "--apk", resolve(directory, candidate.apk),
    "--application-id", candidate.applicationId,
    "--version-name", candidate.versionName,
    "--version-code", String(candidate.versionCode),
    "--release-channel", candidate.releaseChannel,
    "--release-notes", candidate.releaseNotes,
    "--git-commit-sha", candidate.gitCommitSha,
    "--github-run-url", candidate.githubRunUrl,
    "--expected-sha256", candidate.sha256,
    "--expected-file-size", String(candidate.fileSize),
  ]);
}

/** Persist only public verified metadata; never serialize the environment/secrets. */
export async function writeCandidate(manifestPath, environment = process.env) {
  const candidate = {
    schemaVersion: 1,
    apk: basename(environment.APK_PATH ?? ""),
    applicationId: environment.PACKAGE_ID,
    versionName: environment.VERSION_NAME,
    versionCode: Number(environment.VERSION_CODE),
    releaseChannel: "Production",
    releaseNotes: environment.RELEASE_NOTES ?? "",
    gitCommitSha: environment.GITHUB_SHA,
    githubRunUrl: environment.GITHUB_RUN_URL,
    sha256: environment.APK_SHA256,
    fileSize: Number(environment.APK_FILE_SIZE),
    abis: environment.ABIS,
    certificateSha256: environment.CERTIFICATE_SHA256,
  };
  const input = uploadInput(candidate, dirname(resolve(manifestPath)));
  const metadata = await artifactMetadata(input.apk);
  if (metadata.sha256 !== candidate.sha256 || metadata.fileSize !== candidate.fileSize) {
    throw new UploadError("Candidate APK differs from the verified build.");
  }
  const contents = JSON.stringify(candidate, null, 2) + "\n";
  await fs.writeFile(manifestPath, contents);
  return { candidate, manifestSha256: digest(contents) };
}

/** Upload the original candidate; never derive a version or rebuild on retry. */
export async function publishCandidate(manifestPath, environment = process.env, request) {
  if ((environment.FRAPPE_URL ?? "").replace(/\/$/, "") !== "https://releases.navari.co.ke") {
    throw new UploadError("Candidate uploads require the shared Navari release server.");
  }
  const contents = await fs.readFile(manifestPath);
  if (!digestPattern.test(environment.EXPECTED_METADATA_SHA256 ?? "") ||
      digest(contents) !== environment.EXPECTED_METADATA_SHA256) {
    throw new UploadError("Candidate metadata differs from the original build.");
  }
  const candidate = JSON.parse(contents.toString("utf8"));
  if (candidate.applicationId !== environment.EXPECTED_APPLICATION_ID ||
      candidate.gitCommitSha !== environment.GITHUB_SHA ||
      candidate.githubRunUrl !== environment.GITHUB_RUN_URL) {
    throw new UploadError("Candidate does not belong to this application, commit and workflow run.");
  }
  const input = uploadInput(candidate, dirname(resolve(manifestPath)));
  const stat = await fs.lstat(input.apk);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new UploadError("Candidate APK must be a regular file.");
  }
  return uploadRelease(input, environment, request);
}

async function main() {
  const [command, path, ...extra] = process.argv.slice(2);
  if (!path || extra.length) throw new UploadError("Usage: android-release-candidate.mjs write|upload MANIFEST");
  if (command === "write") {
    const result = await writeCandidate(path);
    if (process.env.GITHUB_OUTPUT) {
      await fs.appendFile(process.env.GITHUB_OUTPUT, "manifest_sha256=" + result.manifestSha256 + "\n");
    }
    console.log("Verified release candidate metadata retained.");
  } else if (command === "upload") {
    console.log(JSON.stringify(await publishCandidate(path)));
  } else {
    throw new UploadError("Unknown release candidate command.");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
