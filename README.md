<h1 align="center">
 <br>
 <img src="app/res/mipmap-xxxhdpi/ic_launcher.png" alt="Dzeck ai" width="128" height="128">
 <br>
 Dzeck ai
</h1>

<p align="center">
  <b>Autonomous Google Antigravity agent for Android (ARM64), rebuilt with the Dzeck UI, Dzeck persona and a full Google sign-in flow.</b><br>
  No Termux, no PRoot, no virtualization — the AI agent runs natively on your device.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Package-com.dzeckai.ai-informational.svg" alt="Package: com.dzeckai.ai">
  <img src="https://img.shields.io/badge/Version-2.15.1-blueviolet.svg" alt="Version: 2.15.1">
  <img src="https://img.shields.io/badge/Architecture-ARM64--v8a-informational.svg" alt="Arch: ARM64">
  <img src="https://img.shields.io/badge/Platform-Android%207.0%2B-brightgreen.svg" alt="Platform: Android 7.0+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-blue.svg" alt="License: Apache 2.0"></a>
</p>

---

## What is this

A customized build of the [antigravity-android](https://github.com/werdio325-png/antigravity-android) v2.15.1 mobile client:

- **Dzeck UI** — the web interface is replaced with a Manus-style Vue 3 frontend ([`frontend/`](frontend/)), served from the core's embedded web server (`assets/web` inside `liblanguage_server.so`).
- **Google login, end to end** — unauthenticated start auto-triggers the sign-in flow: UI `Login` RPC → core prints `ANTIGRAVITY_OPEN_URL:` on stdout → `CoreServerService` opens a Chrome Custom Tab with Google OAuth → `antigravity://auth-success` deep link returns to the app → WebView reloads authenticated. `GoogleLoginForm` fires automatically 1.2 s after the login screen appears, matching the original app behavior.
- **Dzeck system prompt** — the agent persona/communication rules from the Dzeck backend ([`frontend/src/api/ag/systemPrompt.ts`](frontend/src/api/ag/systemPrompt.ts)) are injected once per conversation into the first user message (`<operating_instructions>` wrapper), so the agent answers as *Dzeck*, follows the working language, and reports progress in the `message_notify_user` style.
- **Package `com.dzeckai.ai`**, app label **Dzeck ai**, launcher icon rebuilt from the Dzeck logo (white plate + glyph in both light and dark mode).

## Repository layout

| Path | Purpose |
| --- | --- |
| `core/` | The language-server core binary. `core/language_server` (169 MB) is **stored chunked** as `language_server.part-XX.chunk` + `language_server.sha256` because of GitHub's 100 MB file limit; `build.sh` reassembles it automatically. |
| `app/` | Android Java sources, resources, icons, manifest (v2.15.1, minSdk 24). |
| `frontend/` | Dzeck web UI source (Vue 3 + Vite). Build with `npm install && npm run build`, copy `dist/` → `web_ui/`. |
| `web_ui/` | The built web UI bundle that gets packed into the core binary. |
| `patches/` | Binary patches applied at build time (auth deep link, DNS, syscalls, storage, touch UI, web repack...). |
| `runtime/` | glibc/python/certs runtime embedded into the APK assets. |
| `tools/` | android.jar, r8.jar, debug keystore, native helpers. |
| `build.sh` | Six-stage build: manifest → patch pipeline → native libs → aapt/javac/D8 → zipalign → apksigner. |
| `.github/workflows/build.yml` | CI that builds the APK on every push. |

## Building the APK yourself

Requirements: Linux x86_64, Python 3, JDK 8 (javac) + JDK 11+ (java, for D8/apksigner), Android build-tools 34.

```bash
# 1. Reassemble the core binary (done automatically by build.sh if missing)
cat core/language_server.part-*.chunk > core/language_server
sha256sum -c <(echo "$(cat core/language_server.sha256)  core/language_server")

# 2. Build (prod flavor = com.dzeckai.ai)
OUTPUT_APK="Dzeck-ai-v2.15.1.apk" bash build.sh --prod

# 3. APK lands in output/Dzeck-ai-v2.15.1.apk
```

`javac` must be JDK 8, `java` must be JDK 11+ — if your system has one JDK only, wrap them (this is what CI does): a `bin-mix/javac` wrapper pointing at JDK 8 and `bin-mix/java` pointing at JDK 21, both ahead on `PATH`.

## Getting the APK from CI

1. Open the **Actions** tab → **Build Dzeck ai APK** → latest run.
2. Download the **Dzeck-ai-APK** artifact.
3. Install: allow *install unknown apps* → open the APK. All CI builds are signed with the same `tools/debug.keystore`, so they update-install over each other.

Tag pushes (`v*`) additionally publish a GitHub Release with the APK attached.

## Login flow notes

- First launch: splash → core boots (port 48000) → login screen appears → Google Custom Tab opens automatically → sign in → the app reloads signed-in.
- The OAuth redirect uses the `antigravity://auth-success` deep link (patched into the core binary, handled by `DeepLinkHandler`).
- Auth state lives in the core; `HasAuthToken` / `GetAuthStatus` / `GetUserStatus` drive the UI router guard.

## License

Apache 2.0 — inherited from the upstream project.
