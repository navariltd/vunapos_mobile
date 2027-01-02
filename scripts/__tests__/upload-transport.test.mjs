import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { buildCurlArguments, runCurl } from "../publish-android-release.mjs";

const hasCurl = spawnSync("curl", ["--version"]).status === 0;
async function fixture(t, handle) {
  const directory = await mkdtemp(join(tmpdir(), "mrm-transport-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const apk = join(directory, "app.apk");
  await writeFile(apk, "test-only-artifact");
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => handle(request, response));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return buildCurlArguments({
    endpoint: new URL("http://127.0.0.1:" + server.address().port + "/upload"),
    apiKey: "test-api-key", apiSecret: "test-api-secret",
    input: { apk, applicationId: "ke.example.pos", versionName: "2.1.0", versionCode: 500,
      releaseChannel: "Production", releaseNotes: "", gitCommitSha: "", githubRunUrl: "" },
    metadata: { sha256: "a".repeat(64) },
  });
}

test("a real cURL retry returns only the final JSON, not an earlier 502 body", { skip: !hasCurl }, async t => {
  let requests = 0;
  const args = await fixture(t, (request, response) => {
    assert.equal(request.headers.authorization, "token test-api-key:test-api-secret");
    if (++requests === 1) {
      response.writeHead(502, { "Content-Type": "text/html" });
      response.end("<html>upstream unavailable</html>");
    } else {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ message: { status: "Draft" } }));
    }
  });
  const body = await runCurl(args);
  assert.equal(requests, 2);
  assert.deepEqual(JSON.parse(body), { message: { status: "Draft" } });
  assert.ok(!body.includes("upstream unavailable"));
  assert.equal(args[args.indexOf("--connect-timeout") + 1], "15");
  assert.equal(args[args.indexOf("--max-time") + 1], "180");
  assert.equal(args[args.indexOf("--retry-max-time") + 1], "600");
  assert.ok(!args.includes("--insecure"));
});

test("a real 502 fails with status and request ID, without logging response details", { skip: !hasCurl }, async t => {
  const args = await fixture(t, (_request, response) => {
    response.writeHead(502, { "x-frappe-request-id": "qa-request-id" });
    response.end("sensitive server traceback");
  });
  args[args.indexOf("--retry") + 1] = "0";
  await assert.rejects(runCurl(args), error => {
    assert.match(error.message, /curl exit 22; HTTP 502; elapsed/);
    assert.match(error.message, /request qa-request-id/);
    assert.ok(!error.message.includes("sensitive"));
    assert.ok(!error.message.includes("test-api-secret"));
    return true;
  });
});

test("redacts credentials from transport errors and removes temporary response files", async () => {
  let directory;
  const spawnProcess = (_command, args) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough(); child.stderr = new PassThrough();
    const body = args[args.indexOf("--output") + 1];
    const headers = args[args.indexOf("--dump-header") + 1];
    directory = dirname(body);
    void (async () => {
      await writeFile(body, "sensitive response body");
      await writeFile(headers, "HTTP/2 502\r\nx-frappe-request-id: qa-id\r\n\r\n");
      child.stderr.emit("data", "connection failed for test-api-key:test-api-secret");
      child.stdout.emit("data", "MRM_UPLOAD_HTTP:502");
      child.emit("close", 22);
    })().catch(error => child.emit("error", error));
    return child;
  };
  await assert.rejects(runCurl(["-H", "Authorization: token test-api-key:test-api-secret", "https://releases.navari.co.ke"], { spawnProcess }), error =>
    error.message.includes("[redacted]") && !error.message.includes("test-api-key") && !error.message.includes("test-api-secret"));
  await assert.rejects(stat(directory), { code: "ENOENT" });
});

test("pipefail keeps an upload failure nonzero when the publisher output uses tee", { skip: process.platform === "win32" }, () => {
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", "node -e 'process.exit(22)' | tee /dev/null"]);
  assert.equal(result.status, 22);
});
