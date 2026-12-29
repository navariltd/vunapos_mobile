# Shared update-server migration

The next APK checks `https://releases.navari.co.ke` for subsequent updates.
The application's business-data connection, application ID, signing identity
and Production release channel are unchanged.

## Deliver the migration

1. Build using the existing protected-main release workflow. Its public updater
   origin is pinned to the new host.
2. Keep `FRAPPE_URL` and uploader credentials on `https://nl-vms.frappe.cloud`.
   The workflow's upload allowlist intentionally remains on this legacy host.
3. Review and publish the signed Draft candidate there using the normal release
   process. Uploading a Draft alone does not make it available to installed apps.
4. Existing apps discover the migration on their legacy host. After installation
   they check only the new host; there is no fallback to a different origin.
5. Keep the legacy migration release downloadable for users who upgrade later.

## Subsequent releases

Before moving release publishing to the new host, configure its Mobile Release
Application for this app's existing package ID and seed a version-code floor at
least as high as the migration APK. Keep the established signing key. Subsequent
codes must exceed every distributed release, not merely the new host's empty
history. Update the publisher allowlist and protected environment credentials in
a separate coordinated cutover. Never redirect APK downloads across origins:
the client intentionally accepts only files hosted on its trusted update origin.

Pushing this source branch does not itself publish an update. The protected-main
build, required environment approval and normal release publication still apply.
