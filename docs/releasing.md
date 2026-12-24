# Releasing

Run this from a clean checkout of the branch to release:

```sh
npm run release -- patch
```

Use `minor` or `major` instead of `patch` when appropriate; omitting the bump defaults to `patch`. The version increments from the greater of `package.json` and the highest local `vX.Y.Z` tag. The script updates `package.json`, `package-lock.json`, Android `versionName` and `versionCode`, then commits, tags as `vX.Y.Z`, and pushes the branch and tag to `origin`. Pushing the tag starts the OTA GitHub Actions workflow, which builds and publishes the OTA bundle as a GitHub Release.

Preview without changing files or pushing:

```sh
npm run release -- patch --dry-run
```

The same push starts the Android workflow, which builds a signed release APK and keeps it as the `android-release-apk` artifact for 7 days. It needs two repository secrets (Settings > Secrets and variables > Actions):

- `ANDROID_KEYSTORE_BASE64`: the keystore file, base64 encoded. The key alias is `xsmn`.
- `ANDROID_KEYSTORE_PASSWORD`: the password of the keystore and its key.

Keep the keystore and its password backed up outside this repository. Android only installs an update over an app signed with the same key, so losing it means every user has to uninstall first. An app installed from an older debug APK also has to be uninstalled once.
