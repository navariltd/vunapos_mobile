# Shared update-server publishing

New Android candidates upload to https://releases.navari.co.ke, the same trusted
origin used by migrated apps. Business-data connections, application IDs, signing
identities and the Production channel are independent of this destination.

## GitHub configuration

In the repository's protected release environment, set FRAPPE_URL to
https://releases.navari.co.ke and configure FRAPPE_API_KEY and FRAPPE_API_SECRET
for an authorized uploader on that server. An environment variable takes priority
over a secret when both define FRAPPE_URL. Never commit credentials or change
the established signing key.

The Android release workflow runs on a push to protected main, or by manual
dispatch. Both version preflight and upload reject other publishing origins.
The APK updater origin is pinned to the same shared server.

Version preflight uses four bounded attempts for connection failures and transient
HTTP errors, with a 15-second timeout per attempt and capped backoff. It reports
connection error codes and available Frappe request IDs, never request headers or
credentials. Permission errors and malformed version metadata stop immediately.
It never substitutes zero for a failed read or bypasses the monotonic version check.

## Publish a new update

1. Register this app's existing package ID and grant the CI uploader permission.
2. Keep version codes above every distributed APK, including migration builds.
   An empty new server does not establish the previous version-code floor.
   The workflow retains deterministic main-history numbering and checks it
   against the shared server's latest published version.
3. Merge to main and approve the protected environment when required.
   CI builds, signs, verifies and uploads a **Draft** candidate.
4. Review and publish that Draft in Mobile Release Manager. GitHub tags/releases
   and successful Draft uploads do not themselves publish an in-app update.
5. Verify Check for updates on an installed migration-or-newer build.

## Retry a failed upload without rebuilding

The workflow has two jobs: Build, sign and retain verified APK, then Upload
retained APK as Draft. The first stores the signed APK and release-metadata.json
as an immutable GitHub artifact before the release-server upload starts.

If only the upload job fails, select **Re-run failed jobs** (or re-run that
specific upload job). The successful build is not repeated. The upload job
downloads the original artifact by ID and checks the metadata digest, source
commit, application, workflow run, APK size and SHA-256 before sending it.
It does not recalculate versions or need Gradle, the Android SDK or signing keys.
An upload failure remains a failure even though its output is piped to tee.

Uploads keep their existing bounded HTTP retry policy, with explicit connection
and request timeouts. The job has a 15-minute ceiling. Only the final response
body is parsed; earlier error pages cannot be mixed into a successful JSON
response. Failures report cURL exit code, HTTP status, total elapsed time and an
available Frappe request ID. These diagnostics do not log server response bodies
or uploader credentials.

The existing protected environment is retained for both jobs, so approval may be
required again for the upload job. Signing values are passed only to the build;
uploader credentials are passed only to the upload job.

Artifacts are retained for 30 days, subject to repository policy. Missing or
expired artifacts fail rather than silently rebuilding. A fresh build/run needs
a new candidate when the original artifact is no longer available.

Matching duplicate uploads reuse the release manager's existing candidate;
different APK bytes cannot replace the same identity. A candidate already
published or revoked is not confirmed as a Draft by the uploader.

Live build/upload-only retry acceptance is scheduled for the next release.
Local tests simulate a lost upload response and verify that retry uses the same
bytes and version. No release is triggered by making these source edits.

### Runs created before this workflow change

Re-running an old run uses its original commit/workflow; merging this change does
not retrofit the two-job layout into that run. If an old run retained its signed
APK, download that exact artifact and retry with the existing
`scripts/publish-android-release.mjs` command, retaining its original package,
version, provenance, expected SHA-256 and byte size. Use authorized uploader
credentials supplied securely through the environment, not committed files.

Do not rebuild to recover an existing version identity: a new build can have
different bytes, which the server correctly rejects under that same identity.
Check Mobile Release Manager for a matching Draft before retrying. A successful
upload is still only a Draft and does not publish an update to installed apps.
The local client changes do not establish the cause of a server-side 502:
use the timestamps/request IDs to inspect cloud proxy and worker logs.

## Older installations

Keep the published migration APKs downloadable from the legacy release servers.
Older apps discover the migration there; after installing it, they check only the
shared server. There is no cross-origin fallback.

Existing verified signed APKs can be uploaded separately to the shared server
when needed, retaining their original bytes, identity and version code. Host APKs
on the trusted origin; do not redirect downloads to a legacy server. Users can
upgrade directly to the newest compatible published version without installing
every intermediate version.
