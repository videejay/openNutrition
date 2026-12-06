# Privacy

The full text, kept up to date, is at [opennutrition.ch/privacy](https://opennutrition.ch/privacy).
This is the short version for people reading the code.

- **No telemetry.** The apps and the server send no analytics, no crash reports and no usage data to
  anyone, including the project. There is no openNutrition cloud.
- **Your server, your data.** Your account, diary, recipes, supplements, body weight and settings sit
  in the database of the server you use. Whoever runs that server looks after them; their name
  belongs in `PRIVACY_OPERATOR` and `PRIVACY_CONTACT`, which the app's privacy page shows.
- **On this phone only** (Android): no server at all. Everything stays in the app's storage on the
  phone.
- **What leaves the server or phone, and only when you use it:** the barcode or search words of an
  online food lookup (Open Food Facts, optionally USDA); a meal photo, resized and without metadata,
  if photo analysis is set up and you use it (with an outside provider only after you opt in); the
  Android APK's update check against opennutrition.ch, without account data. Product pictures from
  Open Food Facts load from their servers.
- **Health data** (Apple Health, Health Connect) is written after you switch it on. Something is read
  only behind a switch of its own: weigh-ins for your weight history, and (iPhone, with the insulin
  log on) insulin doses other apps saved there. What is read goes to your own server only.
- **Leave any time.** Export everything as JSON or CSV and delete your account in Settings.

Contact about the project: contact@duarte-santos.ch. About your data on a particular server: the
person who runs it.
