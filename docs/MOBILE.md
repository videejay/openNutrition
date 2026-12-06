# Phone apps

openNutrition has an app for Android and one for iPhone, both in beta. Get them on
[opennutrition.ch](https://opennutrition.ch/#download).

## Where your diary lives

```mermaid
flowchart TB
  start(["First start"]) --> choice{"Where should the diary live?"}
  choice -->|"Use on this phone only"| local["The app runs its own server inside itself<br>PGlite database, 13,600 foods built in<br>no account, works offline"]
  choice -->|"Your server's address"| server["The app opens your server<br>one diary for every device<br>openGym can link to it"]
  local -. "Save a backup: one file" .-> file[("backup file")]
```

- **Use on this phone only** (Android today, iPhone with its next beta build): no server and no account.
  Everything stays on the phone. Save a backup now and then under Privacy & data, it is one file with
  everything in it. Barcodes are still looked up at Open Food Facts when there is a connection. Meal photo
  analysis needs your own AI key in this mode.
- **Your own server**: type its address, sign in, done. See [SELF_HOSTING.md](SELF_HOSTING.md).

You can switch later in Settings.

## Android

| Way | Updates |
|---|---|
| The APK from [opennutrition.ch](https://opennutrition.ch/#download) | From inside the app: a notification and a card when a new build is out, Settings, Updates installs it. The download is checked against its SHA-256. |
| The Google Play beta: join [the tester group](https://groups.google.com/g/opengym-testers), then [become a tester](https://play.google.com/apps/testing/ch.duartesantos.opennutrition) | Through Google Play. |

Health Connect: switch it on in Settings and each day's energy, macros and water are written to Health
Connect. Two more switches below it: weigh-ins read into the weight history, and (with the insulin log
on) the blood glucose noted with a dose written. Health Connect has no record type for insulin doses.

## iPhone

The beta runs through Apple's TestFlight app; the invite link is [https://testflight.apple.com/join/M3fKS4Z7](https://testflight.apple.com/join/M3fKS4Z7).
The current beta connects to your own server. Apple Health works like Health Connect, and with the
insulin log on it also takes the doses (insulin delivery, basal or bolus) and reads in the ones a pump or
pen app saved there.

## Any other device

Your server is also a web app. Open its address and install it to the home screen (Safari: Share, Add to Home
Screen; Chrome: Install app). Offline it shows what it loaded last and queues what you log.

## Building the apps

### iPhone

`mobile/` is the iPhone app (Capacitor 8), in beta on TestFlight, made the way openGym's is. On the first start it asks for your server's address (checked against `/api/v1/health`), then opens
your server in the app; offline it shows its own "server not answering" screen. Inside the app you get a
**native barcode scanner**, **Apple Health** (the day's energy, macros and water written as dietary
samples, behind a switch; weigh-ins and insulin each behind a switch of their own, src/lib/client/healthSync.ts), **supplement reminders as local notifications** and haptics; the same
pages in a browser are unchanged. Passkeys are not available in the app (a web view only allows them for the
app's own domains), so it signs in with your password, or with a one-time code: on a signed-in device open
Settings, Account, Sign in on another device, then tap "Sign in with a code" in the app.

```bash
cd mobile && npm ci && npm run build:mobile   # shell into www/, then cap sync ios (pod install runs on a Mac)
```

The `iOS` workflow (`.github/workflows/ios.yml`) compiles it on a macOS runner and leaves an unsigned IPA; signing
(`mobile/scripts/finish-ipa.sh`, rcodesign on Linux), the upload and the one-time App Store Connect steps are in
[docs/APP_STORES.md](APP_STORES.md).


### Android

The same app for Android: a signed APK from opennutrition.ch and a closed beta on Google Play. It does two things the iPhone app does not:

- **Use on this phone only.** The first screen offers it next to the server address: no server, no account, no
  internet needed. The app then runs its own server inside itself (the same route handlers, over PGlite, which is
  Postgres as WebAssembly, kept in the app's storage) with 13,600 public-domain USDA foods built in. Barcodes are
  still looked up at Open Food Facts when there is a connection. Settings, Your data has **Save a backup** and
  **Restore a backup** (one file with everything), because with no server there is no other copy. How it is put
  together: [local/README.md](../local/README.md).
- **Updates from inside the app.** The app asks `https://opennutrition.ch/app/version.json` a few times a day, shows a
  notification and a card when a newer build is out, and Settings, Updates downloads and installs it over the
  old one (same signing key, so data stays). The download is checked against the SHA-256 in that file and has to
  be this very app in a newer build.

Photo analysis works in both modes; on the phone alone the person puts in their own Claude or other API key.

```bash
node scripts/local/build.mjs                       # the on-phone app into .local-out/ (worker, catalogue, screens)
mobile/scripts/build-android-release.sh out/       # the signed APK (builds the line above if it is missing)
node mobile/scripts/publish-android.mjs out/openNutrition-x.y.z.apk notes.json   # website/app/ for the updater
```

