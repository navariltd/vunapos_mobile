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

## Older installations

Keep the published migration APKs downloadable from the legacy release servers.
Older apps discover the migration there; after installing it, they check only the
shared server. There is no cross-origin fallback.

Existing verified signed APKs can be uploaded separately to the shared server
when needed, retaining their original bytes, identity and version code. Host APKs
on the trusted origin; do not redirect downloads to a legacy server. Users can
upgrade directly to the newest compatible published version without installing
every intermediate version.
