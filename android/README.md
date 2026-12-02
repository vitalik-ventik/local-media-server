# Android TV Client (`Local Media Server TV`)

Native Kotlin + Jetpack Compose + AndroidX Media3 client for Android TV / Google TV boxes (e.g. X96 Max Plus).

## Building via GitHub Actions

1. Push to `main` to run a CI build and download the APK from the workflow's **Artifacts**.
2. Push a version tag (e.g. `git tag v1.0.1 && git push origin v1.0.1`) or run **Build Android TV APK & Release** manually from the GitHub **Actions** tab with a `release_tag` (e.g. `v1.0.1`) to publish a GitHub Release with the `.apk` attached.
3. Optional: Add `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` to GitHub repository secrets so every release is signed with your persistent release key (required for seamless in-place APK upgrades without uninstalling first).

## In-App Self-Updater

- Automatically checks `https://api.github.com/repos/vitalik-ventik/local-media-server/releases/latest` on startup.
- Provides a **Check for Updates** and **Download & Install** flow in **Settings → App Updates**.
- Uses Android's `FileProvider` and `REQUEST_INSTALL_PACKAGES` to install the downloaded `.apk` directly on the TV box.
