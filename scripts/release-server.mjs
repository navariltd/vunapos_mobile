const retryableStatuses = new Set([408, 425, 429, 500, 502, 503, 504]);
const attempts = 4;
const timeoutMs = 15_000;

/** Do not serialize errors/requests: they can contain headers or credentials. */
export function transportDiagnostic(error) {
  const codes = new Set();
  const seen = new Set();
  const visit = value => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (typeof value.code === "string" && /^[A-Z0-9_]+$/.test(value.code)) codes.add(value.code);
    if (value.name === "TimeoutError") codes.add("REQUEST_TIMEOUT");
    visit(value.cause);
    if (Array.isArray(value.errors)) value.errors.forEach(visit);
  };
  visit(error);
  return codes.size ? [...codes].join(", ") : "transport failure (no error code supplied)";
}

/** Read-only preflight: retry transient failures, never invent a version floor. */
export async function latestPublishedVersionCode({
  releaseServer, applicationId, request = fetch,
  wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  log = message => console.error(message),
}) {
  if (releaseServer !== "https://releases.navari.co.ke") {
    throw new Error("Version preflight requires the shared Navari release server.");
  }
  if (!/^[A-Za-z][A-Za-z\d_]*(?:\.[A-Za-z][A-Za-z\d_]*)+$/.test(applicationId ?? "")) {
    throw new Error("Invalid Android application ID for version preflight.");
  }
  const url = new URL("/api/method/mobile_release_manager.api.releases.check_for_updates", releaseServer);
  url.search = new URLSearchParams({
    application_id: applicationId, platform: "Android", version_code: "0", channel: "Production",
  }).toString();
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response;
    let failure;
    let delay = 1000 * 2 ** (attempt - 1);
    try {
      response = await request(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error",
      });
    } catch (error) {
      failure = transportDiagnostic(error);
    }
    if (response && !response.ok) {
      const status = Number.isInteger(response.status) ? response.status : "unknown";
      const requestId = response.headers?.get("x-frappe-request-id");
      failure = `HTTP ${status}${/^[A-Za-z0-9-]{1,100}$/.test(requestId ?? "") ? "; request " + requestId : ""}`;
      if (!retryableStatuses.has(response.status)) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`Unable to read the latest published release (${failure}); not retried.`);
      }
      const retryAfter = response.headers?.get("retry-after");
      if (/^\d+$/.test(retryAfter ?? "")) delay = Math.max(delay, Math.min(10_000, Number(retryAfter) * 1000));
      await response.body?.cancel().catch(() => {});
    }
    if (response?.ok) {
      let message;
      try {
        message = (await response.json())?.message;
      } catch (error) {
        // Reading the response body can fail after fetch has returned headers.
        if (error instanceof SyntaxError) throw new Error("Release server returned invalid JSON; version preflight stopped.");
        failure = transportDiagnostic(error);
      }
      if (!failure) {
        if (message?.update_available === false) return 0;
        if (message?.update_available === true && Number.isSafeInteger(message.version_code) && message.version_code > 0) {
          return message.version_code;
        }
        throw new Error("Release server returned invalid update metadata; version preflight stopped.");
      }
    }
    log(`Release preflight attempt ${attempt}/${attempts} failed: ${failure}.`);
    if (attempt === attempts) {
      throw new Error(`Unable to read the latest published release after ${attempts} attempts (${failure}). No APK was built; retry when the release server is healthy.`);
    }
    await wait(delay);
  }
}
