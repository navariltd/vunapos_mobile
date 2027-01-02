import assert from "node:assert/strict";
import test from "node:test";
import { latestPublishedVersionCode, transportDiagnostic } from "../release-server.mjs";

const args = { releaseServer: "https://releases.navari.co.ke", applicationId: "ke.example.pos" };
const ok = message => new Response(JSON.stringify({ message }), { headers: { "Content-Type": "application/json" } });

test("retries connection failures and 502 without changing preflight parameters", async () => {
  const calls = [], delays = [], logs = [];
  const code = await latestPublishedVersionCode({ ...args,
    request: async (url, init) => {
      calls.push({ url: String(url), init });
      if (calls.length === 1) throw new TypeError("fetch failed", { cause: Object.assign(new Error("private diagnostic"), { code: "ECONNRESET" }) });
      if (calls.length === 2) return new Response("upstream failed", { status: 502, headers: { "x-frappe-request-id": "trace-123" } });
      return ok({ update_available: true, version_code: 490 });
    }, wait: async delay => delays.push(delay), log: line => logs.push(line),
  });
  assert.equal(code, 490);
  assert.deepEqual(delays, [1000, 2000]);
  assert.equal(new Set(calls.map(call => call.url)).size, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get("version_code"), "0");
  assert.equal(url.searchParams.get("channel"), "Production");
  assert.equal(url.searchParams.get("application_id"), args.applicationId);
  assert.equal(calls[0].init.redirect, "error");
  assert.ok(calls.every(call => call.init.signal instanceof AbortSignal));
  assert.match(logs[0], /1\/4.*ECONNRESET/);
  assert.match(logs[1], /2\/4.*HTTP 502; request trace-123/);
  assert.ok(!logs.join("").includes("private diagnostic"));
});

test("fails closed after four failed reads instead of using zero as a fallback", async () => {
  let requests = 0;
  const delays = [], logs = [];
  await assert.rejects(latestPublishedVersionCode({ ...args,
    request: async () => { requests++; throw new DOMException("request timed out", "TimeoutError"); },
    wait: async delay => delays.push(delay), log: line => logs.push(line),
  }), /after 4 attempts.*REQUEST_TIMEOUT/);
  assert.equal(requests, 4);
  assert.deepEqual(delays, [1000, 2000, 4000]);
  assert.equal(logs.length, 4);
});

for (const status of [401, 403, 404, 422]) {
  test(`does not retry HTTP ${status}`, async () => {
    let requests = 0;
    await assert.rejects(latestPublishedVersionCode({ ...args,
      request: async () => { requests++; return new Response("private server details", { status }); },
    }), new RegExp(`HTTP ${status}.*not retried`));
    assert.equal(requests, 1);
  });
}

test("bounds Retry-After delays on a busy release server", async () => {
  const delays = [];
  let requests = 0;
  assert.equal(await latestPublishedVersionCode({ ...args,
    request: async () => ++requests === 1
      ? new Response("busy", { status: 429, headers: { "Retry-After": "99999" } })
      : ok({ update_available: false }),
    wait: async delay => delays.push(delay), log: () => {},
  }), 0);
  assert.deepEqual(delays, [10_000]);
});

for (const message of [{}, { update_available: true, version_code: "498" }, { update_available: true, version_code: -1 }]) {
  test("rejects invalid release metadata " + JSON.stringify(message), async () => {
    let requests = 0;
    await assert.rejects(latestPublishedVersionCode({ ...args,
      request: async () => { requests++; return ok(message); },
    }), /invalid update metadata/);
    assert.equal(requests, 1);
  });
}

test("rejects invalid JSON without exposing the server body", async () => {
  await assert.rejects(latestPublishedVersionCode({ ...args,
    request: async () => new Response("<html>sensitive server traceback</html>"),
  }), error => /invalid JSON/.test(error.message) && !error.message.includes("sensitive"));
});

test("retries a transport error while reading a successful HTTP body", async () => {
  let requests = 0;
  assert.equal(await latestPublishedVersionCode({ ...args,
    request: async () => ++requests === 1
      ? { ok: true, json: async () => { throw Object.assign(new TypeError("terminated"), { cause: { code: "UND_ERR_SOCKET" } }); } }
      : ok({ update_available: true, version_code: 490 }),
    wait: async () => {}, log: () => {},
  }), 490);
});

test("reports nested/aggregate connection codes without exposing headers or causes", () => {
  const nested = Object.assign(new Error("secret"), { code: "ENOTFOUND" });
  const error = new TypeError("fetch failed", { cause: new AggregateError([nested, Object.assign(new Error("token"), { code: "ECONNREFUSED" })]) });
  assert.equal(transportDiagnostic(error), "ENOTFOUND, ECONNREFUSED");
  assert.ok(!transportDiagnostic(error).includes("secret"));
});

test("rejects a different release server before making a request", async () => {
  let called = false;
  await assert.rejects(latestPublishedVersionCode({ ...args, releaseServer: "https://other.example.com",
    request: async () => { called = true; return ok({ update_available: false }); },
  }), /shared Navari release server/);
  assert.equal(called, false);
});
