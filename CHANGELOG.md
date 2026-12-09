# Changelog

Newest first. Each release is a `## vX.Y.Z (YYYY-MM-DD)` section, and the release notes on GitHub are
that section. Written for the people using the app: what changed for them, short.

## v0.3.2 (2026-12-08)

Your ideas from Discord, GitHub, TestFlight and email, a handful of iPhone fixes, and Chinese, both Simplified and Traditional. Thank you!

**New**
- A meal plan you tick off: put your saved meals on set weekdays (a meal's ··· menu on Today, or Settings, Meals, Meal plan). On those days each one waits in its meal on Today, and one tap on its circle logs it. (An idea sent by email, thank you!)
- Recent has a second order, Most often: the foods you log most in the last 90 days with how many times, and in a meal that meal's favourites. (#61, idea and first version by @Borgna02, thanks!)
- Open Food Facts can search in your country: pick it in Settings, General, and searches offer "Search in Italy" next to "Search everywhere". (#59, idea and first version by @Borgna02, thanks!)
- Make a recipe from a meal: in a meal's ··· menu, its foods become the recipe's ingredients, and one portion of the recipe can take their place in the diary. (#53, idea and first version by @Borgna02, thanks!)
- Stats is yours to arrange: hide the cards you never look at and put the rest in your order (Settings, Look & Today, Stats screen). (#47, thanks @seals187)
- Setup asks in your units: a cm · kg / ft · lb switch right where you type height and weight, with height in feet and inches. Browsers set to the US start in feet and pounds. (An idea sent by email, thank you!)
- Copy your day as text, at the bottom of Today, to ask any AI chat what it thinks.
- Describe your meal reads an answer pasted from any AI chat (lines, JSON or CSV) and logs it. "Copy a prompt" gives the chat the format.
- Number fields select their value when you tap them, so you just type the new one. (#54, thanks @Borgna02)
- Imports make foods of their own from rows with a weight, so they turn up in search and "Eat again" works. (#52, thanks @Borgna02)
- Simplified Chinese, with Chinese food search. (#50, thanks @KuanKan410)
- Traditional Chinese, on the same Chinese search, with Taiwanese food names and amounts. (#49, thanks @kcwang-tw)
- Server admins can import the Taiwan Food Nutrient Database (`npm run import:tfda`). (#48, thanks @kcwang-tw)
- A food with gaps (a scan without carbs, say) can be copied and filled in as your own: "Gaps? Copy it and fill them in" under its numbers. Your copy keeps the barcode, so the next scan finds it. (TestFlight, thank you!)

**Fixed**
- The swipe back from the left edge works in the iPhone app. (#44, thanks @loewe312)
- The goal screen shows your own ring colours. (#45, thanks @loewe312)
- iPhone: tapping a text field no longer zooms the whole app in and leaves it there, cut off on the right. (#65, thanks @hariharan-ingersal, and TestFlight)
- iPhone: the strip under the clock above the search bars is filled, so the list no longer scrolls by behind it. (TestFlight)
- Linking openGym from its web page works when openGym runs on its own subdomain, without setting OPENGYM_URL. (#70, thanks @ke5jzm)
- USDA survey foods offer real portions ("1 large") instead of codes like "60710". Server admins: rerun `npm run import:usda` to fix the stored ones.
- Describe your meal and meal photos pick a food you saved yourself before a catalogue entry with a similar name, also when yours is named in your own language. (#69, thanks @2104k0)
- The camera icon and "Start camera" sit properly centred on the Scan barcode screen. (#72, thanks @Alex-Keyes)
- Chinese search finds rarer characters too. (#73, thanks @KuanKan410)

**Your own server**
- Import a food table of your own from CSV (`npm run import:csv`, see docs/data-sources.md): regional foods, a national table, with its licence shown on the about page. (#64, idea and first version by @crackedpotato007, thanks!)
- Migrations 0019 and 0021 (Chinese search keys) and 0020 (diary entries remember their saved meal) run on start with AUTO_MIGRATE.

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
