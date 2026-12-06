# openNutrition on the iPhone (TestFlight, App Store) and on Android

The iPhone app lives in `mobile/` (the Android app too: see *Android* below). It is a Capacitor 8 shell around **your own openNutrition
server**, built and shipped the way openGym's iPhone app is: compiled unsigned on a GitHub macOS
runner, signed on the release machine with `rcodesign` (no Mac), uploaded through the App Store
Connect API.

## How the app works

openNutrition is a Next.js app with its own API routes, sessions and database, so its pages cannot
be exported into a static bundle that runs on the phone. The app therefore does what Home Assistant,
Nextcloud or Jellyfin do for self-hosted servers:

1. **First start: the server picker** (`mobile/shell`, bundled in the app, works offline). The person
   types their server's address (`food.example.org`, or `192.168.1.20:3000` at home). The shell
   checks `GET /api/v1/health` answers `{ ok: true, app: "openNutrition" }` (servers from before
   that field: the web manifest's name), saves the origin in the app (`OnServerPlugin`,
   UserDefaults) and opens it.
2. **Then the person's own server**, in the app's web view, with the normal sign-in (password; see
   *Passkeys*). Every later start is a short hop from the shell to the saved server.
3. **Server not answering** (no VPN, server down): Capacitor's `errorPath` shows the shell's offline
   screen with *Try again* and *Use another server*, instead of a blank page.
4. Settings → **iPhone app** (only shown inside the app) shows the server and the app version, and
   *Use another server* goes back to the picker.

Only the saved server's origin runs inside the app (`OnServerPlugin.shouldOverrideLoad`); any other
web address opens in Safari, so no other site ever has the native plugins in reach. Plain `http://`
is accepted for local addresses only (Info.plist `NSAllowsLocalNetworking`); the internet is HTTPS.

The server's pages reach the native side through the bridge Capacitor injects
(`src/lib/client/native.ts`, no Capacitor package in the server's bundle). Outside the app all of it
does nothing, so the web app and PWA are unchanged.

### What the app adds over the website (App Review 4.2, "minimum functionality")

| Native feature | Where |
|---|---|
| **Native barcode scanner** (the app's own `OnScanPlugin`: zxing-cpp on Android, iOS's own reading on the iPhone, never Google ML Kit, which sends usage logs to Google): full-screen camera, faster and more reliable than the web scanner, with a haptic on a hit | `BarcodeScanner.tsx` → `lib/client/nativeScan.ts` |
| **Apple Health**: the day's energy, protein, carbohydrates, fat, saturated fat, sugar, fibre, sodium, caffeine and water written as dietary samples (one per value and day, replaced when the day changes, removed when it is emptied; nothing read). Behind a switch, off by default | `OnHealthPlugin.swift`, `lib/client/appleHealth.ts`, Settings → iPhone app |
| **Supplement dose reminders as local notifications** at the planned times (web push does not exist in a web view): one per time and weekday, naming what is due, rebuilt from the stack whenever it loads | `lib/client/nativeReminders.ts`, Settings → Notifications → *Remind me of doses* |
| **Haptics** (Taptic Engine) on swipes, pull to refresh and a found barcode | `lib/client/haptics.ts` |
| **Server picker + offline screen** bundled in the app, in seven languages | `mobile/shell` |

What does **not** work in the app (and why):

- **Passkeys.** A web view may only use passkeys for domains in the app's own Associated Domains
  entitlement, and a self-hosted server is never one of them. The app hides passkeys and signs in
  with the password. A passkey-only account needs a password first (Settings → Account, in a
  browser). If you want passkeys for *your* server later: add `webcredentials:<your host>` to the
  App ID and `App.entitlements`, and serve `/.well-known/apple-app-site-association` there with
  `<TEAMID>.ch.duartesantos.opennutrition` under `webcredentials.apps`.
- **Offline diary.** WKWebView only runs service workers for App-Bound Domains (fixed at build
  time), so the app has no offline cache of the diary; when the server is away the offline screen
  shows. The PWA keeps its offline mode.
- **Web push** (water, weigh-in, protein, weekly reminders) does not reach a web view. Supplement
  doses are local notifications (above); the other reminders stay a browser/PWA feature for now.
- **Voice input** for "Describe your meal" (no Web Speech API in WKWebView); typing works.
- **A sign-in proxy on another host** (Authelia, Cloudflare Access) opens in Safari, not in the app.
  Put openNutrition behind its own sign-in, or a VPN.

## Layout

```
mobile/
  package.json, package-lock.json   Capacitor 8.5.3 + plugins, esbuild (separate from the server's deps)
  capacitor.config.json             appId ch.duartesantos.opennutrition, webDir www, errorPath offline.html
  shell/                            the picker: index.html, style.css, main.ts (DOM), server.ts (logic, tested)
  www/                              built by `npm run build:shell` (git-ignored)
  assets/icon.svg                   the logo (the kiwi), written by assets/logo/build.mjs
  scripts/build-shell.mjs           shell → www (esbuild)
  scripts/build-app-icons.mjs       icon.svg → AppIcon (1024), launch screen, shell logo (needs root npm ci for sharp)
  scripts/finish-ipa.sh             sign the CI's unsigned IPA on Linux (rcodesign)
  ios/App/                          the Xcode project (CocoaPods): MainViewController, OnServerPlugin,
                                    OnHealthPlugin, Info.plist, App.entitlements (HealthKit), PrivacyInfo.xcprivacy
.github/workflows/ios.yml           macOS runner: simulator build + launch check, unsigned App Store IPA
```

Build it locally (Linux is fine up to `cap sync`; it skips `pod install`):

```sh
cd mobile && npm ci && npm run build:mobile
```

Tests: `tests/unit/mobile-shell.test.ts` (addresses, health answers, the picker's seven languages),
`tests/unit/native-app.test.ts` (bridge, Apple Health values and writes, dose reminders, scanner
formats), `tests/integration/iphone-app.test.ts` (a real server's health answer and a real diary
day as Apple Health values).

## Requirements the build meets

- Xcode 26 (`macos-26` runner), iOS 15.5 and up (ML Kit's minimum), **iPhone only**
  (`TARGETED_DEVICE_FAMILY = 1`: no iPad screenshots needed), portrait.
- Privacy manifest (`PrivacyInfo.xcprivacy`): no tracking, no data collected; UserDefaults (CA92.1)
  for the server address.
- `ITSAppUsesNonExemptEncryption = NO` (HTTPS only, no own cryptography).
- Usage strings: camera (barcode, meal and label photos), local network (a server at home), Health
  write (`NSHealthUpdateUsageDescription`). No Health read, no location, no tracking prompt.
- Account deletion is in the app (Settings → Account → Delete account), as Guideline 5.1.1(v) asks.

## Owner steps, once

The Apple Developer account, the Apple Distribution certificate (`dist.p12`) and the App Store
Connect API key already exist for openGym (`/root/.config/opengym/`); one certificate signs every
app of the team. What is new is per app:

1. **App ID** (developer.apple.com → Certificates, Identifiers & Profiles → Identifiers → +, App IDs,
   App): description "openNutrition", explicit bundle id **`ch.duartesantos.opennutrition`**,
   capability **HealthKit** ticked (nothing else). If Apple says the id is taken (it happened to
   `ch.duartesantos.opengym`: any Xcode build of public code reserves it for that team), pick
   `ch.opennutrition.app` and change `appId` in `mobile/capacitor.config.json`,
   `PRODUCT_BUNDLE_IDENTIFIER` (both configurations) in `mobile/ios/App/App.xcodeproj/project.pbxproj`
   and the bundle id in `.github/workflows/ios.yml`.
2. **Provisioning profile**: Profiles → + → App Store Connect (Distribution) → the App ID above →
   the existing Apple Distribution certificate → name it `openNutrition_AppStore` → download
   `openNutrition_AppStore.mobileprovision` into `/root/.config/opengym/` (next to the rest, never in
   a repo).
3. **App record** in App Store Connect → Apps → + → New App: platform iOS, name
   "openNutrition" (if taken as a store name, e.g. "openNutrition: Food Tracker"; the home screen
   still says openNutrition), primary language English, bundle id from step 1, SKU `opennutrition`,
   full access. Note the **Apple ID** of the app (App Information → General): the upload needs it.
4. **App Information**: category Health & Fitness (secondary: Food & Drink), age rating
   questionnaire all "None" → 4+, content rights "does not contain third-party content" (food data
   comes from the user's own server).
5. **App Privacy** → Get Started → **"No, we do not collect data from this app"**, *as long as* the
   only servers are ones the users run themselves: the diary, the e-mail address and the photos go to
   the user's server, never to the developer, and nothing goes to third parties. Privacy policy URL:
   `https://<your server>/privacy` works (every server has the page) or the project site. **If you
   ever run a public server for other people** (a hosted instance, also a demo for App Review that
   strangers use), this changes: then declare Contact Info (email), Health & Fitness, User Content
   (photos) and Identifiers (user id), all "linked to the user", "app functionality", no tracking.
6. **TestFlight internal group**: TestFlight → Internal Testing → + → group "Team", add yourself
   (and anyone on the team). Internal builds need **no review**; a build appears for them as soon as
   Apple has processed it and the export compliance question is answered (it is, via Info.plist).
   An external/public group needs Beta App Review (see step 7).
7. **For external TestFlight and the App Store** (not needed for internal testing): a **demo server
   and account** for the reviewer, since the app does nothing without a server. E.g. a small public
   instance with `REGISTRATION_OPEN=false` and one account with a few days logged. App Review notes,
   in plain words:
   > openNutrition is a client for a self-hosted server (like Nextcloud or Home Assistant). On the
   > first screen enter `<demo host>`, then sign in with `<email>` / `<password>`. Native features:
   > barcode scanner (Track → Scan), Apple Health (Settings → iPhone app → Apple Health, writes
   > dietary energy and macros, reads nothing), supplement reminders as local notifications
   > (Supplements → Remind me of doses), account deletion in Settings → Account.

   Lessons from openGym's reviews: no price words ("free") in the subtitle, and no "Not now" on a
   screen in front of a system permission dialog (the app asks for Health, camera and notifications
   only when the person flips the switch or taps Scan, so it has no such screens).

## Every build (release machine, pve)

Bump `MARKETING_VERSION` (= `mobile/package.json` version) and always `CURRENT_PROJECT_VERSION`
(the build number; App Store Connect refuses one it has seen) in
`mobile/ios/App/App.xcodeproj/project.pbxproj`, both configurations. Then:

1. **Compile (CI).** Push to `main` or `ios-shell` with a change under `mobile/`, or run the `iOS`
   workflow by hand (Actions → iOS → Run workflow). It builds for the simulator, starts the app once
   (the shell must reach `OnServer`), archives for devices unsigned and uploads `ios-unsigned-ipa`.
   macOS minutes count ten times on a private repository, so it runs only for `mobile/` changes.
   ```sh
   gh run list -R DuarteSantos8/openNutrition -w iOS -L 3
   gh run download <run-id> -R DuarteSantos8/openNutrition -n ios-unsigned-ipa -D /mnt/backup-hdd/build-cache/on-ipa
   ```
2. **Sign** from a checkout at the same commit (the script refuses another commit or a version that
   differs from `mobile/package.json`):
   ```sh
   K=/root/.config/opengym
   TMPDIR=/mnt/backup-hdd/build-cache RCODESIGN=/mnt/backup-hdd/build-cache/tools/rcodesign \
     mobile/scripts/finish-ipa.sh /mnt/backup-hdd/build-cache/on-ipa/App-unsigned.ipa \
     $K/dist.p12 $K/dist.pass $K/openNutrition_AppStore.mobileprovision
   #  → openNutrition-<version>.ipa, entitlements from the profile (HealthKit, team)
   ```
   (File names as openGym keeps them; the `.p12` must be exported with `openssl pkcs12 -legacy`
   for rcodesign.)
3. **Upload** through the App Store Connect API (Build Uploads; no Mac, no Transporter, which
   refuses to run on Linux). openGym's script is generic, it takes the app's Apple ID:
   ```sh
   node /root/homelab/scripts/asc/upload-build.mjs <openNutrition Apple ID> openNutrition-0.1.0.ipa 0.1.0 1
   ```
   It creates the build upload, sends the parts, confirms with the MD5 and polls until Apple has it.
   The build shows up in TestFlight after processing (about 10 to 30 minutes), for the internal
   group at once.

## Android (sideloaded APK)

The same shell runs on Android (`mobile/android`, Capacitor 8, Android 7 and up, target SDK 36).
Two builds of the same app, same package and same key (`productFlavors` in `app/build.gradle`):
**sideload**, the APK handed over as a file and on the project site, which updates itself; and
**play**, the bundle for Google Play (`openNutrition-<version>.aab`, also from
`build-android-release.sh`), with no updater, no `REQUEST_INSTALL_PACKAGES` and no
`USE_EXACT_ALARM` (Play keeps that for alarm and calendar apps; the Play build's reminders are
exact on Android 12 and inexact from 13 on, `exactAlarmsAllowed()` in `nativeReminders.ts`).
Play App Signing uses our own key (PEPK), so a phone can move from the APK to Play keeping its
data. The APK is built and signed on the release machine and handed over as a file. Whoever installs it has to allow "install unknown apps" for the app they
open it with (Files, the browser, a messenger). From 0.2.0 on the app updates itself from the
project site (see *Updates from inside the app*).

What is the same as on the iPhone: the server picker on the first start (`https://localhost` here),
then your own server in the web view with the user agent suffix `openNutritionApp/1`, the offline
screen, Settings → iPhone app (the section's name comes from the server's pages), haptics, and
supplement dose reminders as local notifications. Other sites open in the browser.

What is different, and why:

| | Android |
|---|---|
| **Bridge on the server's pages** | Capacitor for Android only gives `window.Capacitor` to its own local pages and to hosts fixed at build time. `RemoteBridge.java` gives it to exactly one more origin, the saved server, and moves it when the server changes. It reaches four private members of Capacitor by reflection: check that class when `@capacitor/android` is raised, and keep code shrinking off (or keep those names). |
| **Barcode scanner** | Both apps have their own scanner under the name the pages call (`BarcodeScanner`): Android `OnScanPlugin.java` + `ScanActivity.java` (CameraX and **zxing-cpp**, open source, inside the app, no network code), iPhone `OnScanPlugin.swift` (AVFoundation's own barcode reading). Google ML Kit was dropped in 0.3.1: it sends usage logs to Google, which would make the store's data-safety answer "collects data". No Google Play services needed either. |
| **Plain `http://`** | Android cannot allow cleartext for "local addresses only" the way iOS does, so the app allows it as a whole (`res/xml/network_security_config.xml`, as openGym does) and the rule lives in the picker and in `OnServerPlugin.java`: `http://` is only accepted for a local address. CAs the owner of the phone installed are trusted, so a server behind a private CA opens. |
| **Back** | The button or gesture goes back in the web view's history; where there is nothing to go back to (and on the offline screen) it leaves the app. |
| **Offline screen** | Shown when the server cannot be reached or a gateway answers 5xx. A 404 or 401 from the server itself is shown as it is (`OnWebViewClient.java`); Capacitor alone would show the offline screen for those too. |
| **Apple Health** | Not there (`OnHealth` is an iPhone plugin); the server's pages hide the switch. Health Connect would be its Android partner. |
| **Passkeys** | Hidden as on the iPhone (the pages hide them for `openNutritionApp/`); sign in with the password. |

Permissions the APK asks for: `INTERNET`; `CAMERA` (asked when the person taps Scan or a camera
button); `POST_NOTIFICATIONS` (asked when dose reminders are switched on); and from the plugins
`RECEIVE_BOOT_COMPLETED` and `WAKE_LOCK` (reminders come back after a restart) and `VIBRATE`
(haptics); `USE_EXACT_ALARM` (Android 13 and up) and `SCHEDULE_EXACT_ALARM` (Android 12 only) for
reminders on the minute. With `SCHEDULE_EXACT_ALARM` alone, Android 14 and up sends the person to
the system's "Alarms & reminders" page every time the reminders are rebuilt. ML Kit adds
`ACCESS_NETWORK_STATE` (its usage statistics to Google; the pictures stay on the phone).
`REQUEST_INSTALL_PACKAGES` for updates from inside the app.

### Layout

```
mobile/android/
  variables.gradle                  SDK levels (min 24, compile and target 36) and library versions
  app/build.gradle                  applicationId ch.duartesantos.opennutrition, versionName from mobile/package.json, versionCode
  app/src/main/AndroidManifest.xml  permissions, the two activities, the file provider for camera photos
  app/src/main/java/ch/duartesantos/opennutrition/
    MainActivity.java               registers the two plugins, back, the bridge for the server
    OnServerPlugin.java             the saved server (get, set, clear) and which pages load inside the app
    RemoteBridge.java               window.Capacitor for the saved server's pages
    OnWebViewClient.java            when the offline screen shows
    OnScanPlugin.java, ScanActivity.java   the barcode scanner
  app/src/main/res/                 icons and splash (written by scripts/build-android-icons.mjs), theme,
                                    xml/network_security_config.xml, backup rules (only the server address)
mobile/scripts/build-android-icons.mjs    icon.svg → adaptive launcher icon (with monochrome layer), splash, notification icon
mobile/scripts/build-android-release.sh   build, sign, verify
```

### Build

Needs Node 22 or newer (the Capacitor CLI), Java 21 and the Android SDK (platform 36, build-tools).

```sh
cd mobile && npm ci
npm run build:android          # shell → www, then www and the plugin list into android/ (cap sync android)
# a debug build to try out (package ch.duartesantos.opennutrition.debug, installs beside the release app):
cd android && ANDROID_HOME=/opt/android-sdk ./gradlew --no-daemon assembleDebug
```

After changing the logo: `npm ci` in the repository root (for sharp), then `npm run icons:android`.

### Use on this phone only

The Android app carries the whole of openNutrition and can run with no server at all
(`local/README.md`). The picker shows the button when the APK was built with it
(`OnServerPlugin.get` answers `canLocal`); choosing it saves the word `local` instead of an address.

- The screens are a static export of the same Next.js app, one `.html` per page, in the APK next
  to the picker. `OnWebViewClient.localPath` turns an address into its file (Capacitor alone would
  answer every address without an extension with the picker): `/` is the app's start page while
  the phone runs on its own (`/?change=1` is always the picker), `/settings/general` is
  `settings/general.html`, and any `/recipes/<id>` is the one exported recipe page.
  `scripts/local/serve.mjs` follows the same rules for a desktop browser.
- The server is a Web Worker (`local/worker.ts`) with the route handlers of `src/app/api` over
  PGlite in IndexedDB. `LOGIN_REQUIRED=false`: one local user, no accounts. The catalogue comes as
  a ready-made database (`seed.bundle`: USDA Foundation, SR Legacy and FNDDS, all public domain;
  nothing whose licence forbids passing it on).
- Updating the app keeps the data (it is the app's own storage, same package, same key). Removing
  the app removes it: Settings, Your data, **Save a backup** hands the whole database to the share
  sheet as one file (`OnFilesPlugin`), **Restore a backup** takes one back after checking it.
- Not there on the phone alone: accounts, invites and passkeys, web push (dose reminders are local
  notifications as before), the link to openGym (its server does not allow the request from the
  app's origin), recipe import from sites that do not allow cross-origin requests.

### Updates from inside the app

`Updates.java` asks `https://opennutrition.ch/app/version.json` (only that address, https, no
redirects): on every start of Settings, Updates, for the card on Today (at most every six hours),
and twice a day in the background (`UpdateWorker`, WorkManager), which shows one notification per
new build. `OnUpdatePlugin.install` downloads the APK named there (it must be under
`https://opennutrition.ch/app/`), checks its SHA-256 against the file, checks that it is this
package in a higher `versionCode`, and opens Android's installer. The person allows "install
unknown apps" for openNutrition once (`REQUEST_INSTALL_PACKAGES`). Android itself refuses an APK
signed with another key.

After a release build, `node mobile/scripts/publish-android.mjs <apk> notes.json` writes
`website/app/version.json` and copies the APK beside it; the website's deploy publishes both.
Publish only an APK that was installed and started on a real phone: every installed app will
offer it.

### Release (release machine, pve)

1. Set the version in `mobile/package.json` (the APK's `versionName` is read from it) and raise
   `versionCode` in `mobile/android/app/build.gradle` by one. Android refuses an update whose
   `versionCode` is not higher than the installed one.
2. Build and sign:
   ```sh
   GRADLE_USER_HOME=/mnt/build-fast/gradle mobile/scripts/build-android-release.sh /root/uploads/opennutrition/apk
   #  → openNutrition-<version>.apk and openNutrition-<version>.apk.sha256
   ```
   The script runs `npm run build:android`, `gradlew clean assembleRelease` (unsigned), then
   `zipalign` and `apksigner` from the SDK's build-tools, the way openGym's release is signed, and
   prints the certificate's SHA-256 and what the APK states about itself (`aapt2 dump badging`).
   On pve run nothing else heavy beside it (it already uses `nice` and two gradle workers).

### The signing key

`/root/.config/opennutrition/` (folder mode 700, files 600), **never in a repository**:

| File | What |
|---|---|
| `opennutrition-release.keystore` | PKCS12, one key: alias `opennutrition`, RSA 4096, `CN=openNutrition, O=Duarte Santos, C=CH`, valid until 2056 |
| `keystore.pass` | the password of the keystore and of the key (apksigner reads it from this file) |
| `key.alias` | `opennutrition` |

Certificate SHA-256: `55:D5:9F:F6:6B:E7:00:25:B0:80:D4:4B:F2:9D:D7:EE:6A:3C:DE:3F:88:25:D4:F8:94:4C:F7:B1:F8:A1:B7:F8`
(public; `apksigner verify --print-certs <apk>` must show it for every release).

**Keep that keystore and its password.** Android only installs an update that is signed with the
same key; with the key lost, everyone has to uninstall the app (the saved server and the sign-in go
with it, the diary stays on the server) and install a new one. It is created once with:

```sh
keytool -genkeypair -keystore opennutrition-release.keystore -storetype PKCS12 -alias opennutrition \
  -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=openNutrition, O=Duarte Santos, C=CH" \
  -storepass:file keystore.pass -keypass:file keystore.pass
```

### Not done yet on Android

- A Google Play listing (needs an app bundle, Play App Signing with this key as the upload key, a
  privacy form, and a demo server for the reviewer as for App Review). Play only accepts
  `USE_EXACT_ALARM` for alarm and calendar apps: for Play, either argue the dose reminders or drop
  it and have the server's pages schedule with `isExactNotification: false`.
- Health Connect, as the partner of Apple Health.
- A torch button in the scanner.

## Later

- Associated Domains for the owner's own server, so passkeys work there (see *Passkeys*).
- Local notifications for the water, weigh-in and protein reminders too, from the same settings
  (Settings → Notifications). Quiet hours only hold back web push today; local notifications would need the same window.
- A Home Screen widget (today's rings) through an App Group, like openGym's.
