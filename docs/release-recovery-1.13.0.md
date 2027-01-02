# Recover the retained VunaPOS 1.13.0 candidate

The original [release run](https://github.com/navariltd/vunapos_mobile/actions/runs/53248287170)
retained the signed `vunapos-1.13.0-498` artifact despite its failed Draft upload.
The uploader failure was masked by the old workflow's shell pipeline. The second
attempt failed during version preflight, before rebuilding or uploading.

## Original identity

- Application: `ke.co.navari.vunapos`
- Version: `1.13.0`, code `498`
- Source commit: `6272677db8585ebee2f9c90e42401997bee1ed56`
- APK: `vunapos-1.13.0-498.apk`
- Expected size: `86508414` bytes
- Expected SHA-256: `5d11bd91c41c81121b932ad66e1d2c81e7a8ae1da9d1d96867f3227b8baf518f`

## Recovery

1. Download and extract that original artifact while signed into GitHub with
   repository access. It was unexpired when checked on 2 January 2027.
2. Confirm its APK size and SHA-256 match the values above. Do not rebuild,
   re-sign, rename a different build into place or change its version code.
3. Check the release server for code `498`. The operator reported no matching
   release on 2 January 2027; check again immediately before uploading.
4. Supply authorized uploader credentials securely as `FRAPPE_API_KEY` and
   `FRAPPE_API_SECRET` environment variables. Never put their values in this
   document, source control, a PR or chat. Run the updated uploader from the
   repository, with the original APK in the current directory:

```bash
FRAPPE_URL=https://releases.navari.co.ke node scripts/publish-android-release.mjs \
  --apk vunapos-1.13.0-498.apk \
  --application-id ke.co.navari.vunapos \
  --version-name 1.13.0 \
  --version-code 498 \
  --release-channel Production \
  --release-notes "Automated candidate from 6272677db8585ebee2f9c90e42401997bee1ed56" \
  --git-commit-sha 6272677db8585ebee2f9c90e42401997bee1ed56 \
  --github-run-url https://github.com/navariltd/vunapos_mobile/actions/runs/53248287170 \
  --expected-sha256 5d11bd91c41c81121b932ad66e1d2c81e7a8ae1da9d1d96867f3227b8baf518f \
  --expected-file-size 86508414
```

5. Require a matching `Draft` response. A matching duplicate is idempotent;
   different bytes must not replace this identity. If it is already Published,
   do not try to turn it back into a Draft. If a newer version has since been
   published, stop and review rather than bypassing version-order checks.
6. Review and publish separately through the existing authorized process. This
   recovery command does not publish or install anything on user devices.

Recovery has not been executed as part of preparing this guide. Another 502
requires proxy/worker log inspection; client retries are not proof of a healthy
server. The original failing upload step ran from 04:49:49 to 04:58:35 UTC on
2 January 2027. No signing/upload credentials are available in this guide.
