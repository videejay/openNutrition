# Changelog

Newest first. Each release is a `## vX.Y.Z (YYYY-MM-DD)` section, and the release notes on GitHub are
that section. Written for the people using the app: what changed for them, short.

## v0.3.1 (2026-12-06)

The first update of the public beta: what you reported in the first two days, and the first pull requests from the community. Thank you!

**Get it**
- Android: the APK on this release and on opennutrition.ch, or the Google Play beta.
- iPhone: the TestFlight beta.
- Your own server: `docker compose pull && docker compose up -d` (compose now uses the GHCR images).

**Fixed**
- Saving works over plain http on a home network address (it failed with "Something went wrong").
- An IP address in APP_URL no longer breaks the openGym link and the progress page.
- A database password with # @ / ? % works.
- Imports no longer count a day twice because of a "Total" row.
- Text size applies at once on the iPhone, and the iPhone no longer zooms in on small text fields.
- Label photos keep sugars and saturated fat.
- The Open Food Facts bulk import reads the current export again; impossible values get a warning.
- Fibre, sugars and starch sit under carbs, the fats and omega-3s under fat.
- Drinks follow Imperial: fl oz everywhere, reminders included.
- Eggs, bananas or a slice start at one piece instead of 100 g.
- The weight field keeps its focus in the setup.
- Vitamins no food states show "–" instead of "0 µg".

**New**
- Sign in on another device with a one-time code (Settings, Account): handy for the phone apps.
- Edit and delete your own products and supplements.
- Add a product with the values per serving, as printed on the label.
- Recipe ingredients by barcode, scanned or typed.
- Your own protein, carbs and fat split in %, and a measured resting energy instead of the formula.
- Bold ring colours and your own colour.
- The Navy body fat estimate says what it still needs.
- Imports from FatSecret (Detailed report, any language) and Lifesum.
- Vietnamese.
- Photo analysis: a bowl of rice is matched as cooked rice, not dry rice.
- Link openGym says when it needs a server, or when the server does not allow openGym's address yet.

**Thanks** to everyone who reported, and to @rafael-sant-ana, @tapanmeena, @kcwang-tw, @Borgna02, @videejay and @cbao97 for their pull requests.

## v0.3.0 (2026-11-30)

The first release on GitHub, and the version the public beta starts with on 5 December.

**Get it**
- Android: the APK on this release and on opennutrition.ch, or the Google Play beta.
- iPhone: the TestFlight beta.
- Your own server: Docker images on GitHub Packages, `ghcr.io/duartesantos8/opennutrition` and
  `ghcr.io/duartesantos8/opennutrition-tools`, for amd64 and arm64.

**New in the apps**
- Use on this phone only, now on the iPhone too (from TestFlight build 4): no server, no account, the foods built in.
- The barcode scanner reads codes on the phone itself. Google's ML Kit is gone, so nothing about a
  scan goes to Google.
- Health Connect on Android, like Apple Health on the iPhone: what each logged day adds up to is
  written there when you switch it on (energy, nutrients and water). Nothing is read back.
- Android APK updates download by themselves and install with one tap; one download at a time, only
  complete files, cleaned up afterwards.
- The app shows which server it uses, checks it live, and lets you change it before signing in.
- A start animation: the kiwi builds itself while the app starts.
- A Google Play build without the updater and exact alarms.

**On the server**
- Settings shows the server's real version instead of 0.1.0.
- The demo script can sign up on an invite-only server.

**Project**
- New README and documentation: self-hosting, configuration, phone apps, how targets are worked out,
  FAQ, contributing, security, privacy, notices.
