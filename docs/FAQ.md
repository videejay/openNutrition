# FAQ

Short answers. The same questions are on [opennutrition.ch/faq](https://opennutrition.ch/faq).


## The basics

### What is openNutrition?

A tracker for food, drinks, supplements and body weight, on your phone or on your own server. It is the sister app of openGym and is made for people who train, though nobody checks.

### Is it free?

Yes. The code is licensed AGPL-3.0-or-later. There is no subscription and no premium tier, and nothing in it needs a paid API key.

The Android app works on its own, without any server (the iPhone app gets that with its next beta build). If you want your diary on several devices, you run your own server, and a small box under the desk is enough.

### How finished is it?

It is a public beta since 5 December 2026. The code is on [GitHub](https://github.com/DuarteSantos8/openNutrition), the Android and iPhone apps are in beta, and it is in daily use by its author.

Beta means things can still move around between versions. Your diary is kept safe across updates.

### Can I try it now?

Yes. Install the Android app from [Get it](https://opennutrition.ch/#download) and pick "Use on this phone only" when it asks. No account, no server, the foods are built in. You can switch to your own server later. The iPhone beta connects to a server for now; the on-phone option comes with its next build.

### Is there an iPhone or Android app?

Both, in beta. On Android, download the APK from [Get it](https://opennutrition.ch/#download) or join the Google Play beta. On iPhone, join the beta through Apple's TestFlight app; the link is on [Get it](https://opennutrition.ch/#download) too.

On any other device the web app installs to the home screen from the browser. [How to install it](https://opennutrition.ch/docs#phone)

### Which languages does it speak?

Nine: English, German, French, Italian, Spanish, Portuguese, Vietnamese, Simplified Chinese and Traditional Chinese (Taiwan). Food search works in all of them (Vietnamese and Chinese for common food words; Vietnamese tone marks are optional), and the Swiss foods come with German, French, Italian and English names.

### Is this the same as opennutrition.app?

No. That is a different project with a similar name, built around an open food dataset. The two are unrelated: different people, different code, and openNutrition does not use its data.


## openGym and other apps

### Does it need openGym?

No. openNutrition works fully on its own. Linking openGym is optional. If you do, your weigh-ins, training days and lifts show up next to your diet.

### Does it share a database with openGym?

No. They are two applications with two databases and two deployments, and neither reads the other's database. They talk over HTTP after you type a pairing code, and you can end the link at any time.

This is on purpose. A bug in one app should not be able to hurt the data in the other.

### Why not build on OpenNutriTracker?

OpenNutriTracker is a phone app that keeps everything on the phone, with no server and no sync. openNutrition starts from the other end: a server you host, with accounts, an API and the openGym link. The two are also written in different languages, Flutter there and web here, so there is no shared foundation to build on.

Its ideas are welcome, and it stays a good choice if you want a simple app that lives on one phone.

### Can I bring my history from another app?

Yes. Food and weight exports from MyFitnessPal, Cronometer, Lose It! and FatSecret (its Detailed report, in any app language) are supported, and so is a plain CSV. When a row says how much you ate in grams or millilitres ("Pane Bianco, 80 g"), the import also makes a food of your own from it, per 100 g or 100 ml, links the rows to it and offers it in your search. You get a preview first, and one tap undoes the whole import if it was not what you wanted.


## Food data and AI

### Where does the food data come from?

From open sources, and every record says which one:- USDA FoodData Central for generic foods and detailed nutrients.
- The Swiss Food Composition Database for Swiss foods.
- Open Food Facts for packaged products and barcodes.
- The NIH Dietary Supplement Label Database for supplement labels.
Products nobody has yet can be added on your own server.

### How many foods are in it?

Out of the box, few: 363 USDA foods and 14 supplement labels. That seed is small on purpose. After you import the USDA and Swiss datasets, the catalogue holds roughly 14,800 foods. Packaged products come on top, fetched from Open Food Facts the first time someone scans them.

### Does an AI see my data?

Not unless you set one up. AI is off by default and is only used for pictures: meal photos and photographed nutrition labels.

With a local model (Ollama), the photo never leaves your server. With an API key for a hosted model, the provider counts as a third party: each user has to switch that on first, and then only the photo is sent, resized and without metadata.

Search, "describe your meal", your targets and the weekly check-in use no AI at all. That part is ordinary maths.

### Who can see my diary?

You. And, as with anything self-hosted, whoever runs the server could look into the database. So pick a server you trust, ideally your own.

You can also share a read-only link with a coach. It shows four weeks and you can revoke it.

### What leaves my server?

The barcode or the search words you look up online, when you scan a product or press the online search button. No account data goes with it. Product pictures from Open Food Facts load from their servers when shown.

There are no ads, no analytics and no telemetry.


## Targets and tracking

### How are my targets calculated?

It starts with a formula: resting energy from the Mifflin-St Jeor equation, times an activity factor. That is only the first guess.

After about two weeks of logging and a few weigh-ins, the app measures instead: what you ate, minus the energy your trend weight gained or lost. Your goal pace is then added or taken away, at 7,700 kcal per kg. Each weekly check-in moves halfway to the new number, and you approve it.

The app has a screen that shows all of this with your own values and the sources. [The short version is here](https://opennutrition.ch/#numbers)

### Can I use it without counting calories every day?

Yes. Nothing forces a full diary. You can log only supplements, water or your weight, and choose rings for what you care about, protein and water for example.

The honest catch: the measured burn needs about two weeks of fairly complete logging plus a few weigh-ins. Until then the app says "not measured yet" and keeps the formula. And a day with a missing value is shown as "at least", never as if it were complete.

### Do I eat back my workout calories?

No. The app shows what a session roughly cost, but never adds it to your target. Your measured burn already contains your training, so eating it back would count it twice.

### Is this medical advice?

No. The numbers are starting points from published research, and you can change every target by hand. For supplements the app shows what the label says and gives no dosing advice. If something about your health worries you, talk to a doctor, not to an app.


## Running it yourself

### What do I need to run it?

A machine with Docker and Docker Compose. Compose starts PostgreSQL and the app, or uses a MariaDB server you already run. For the camera and for push reminders the app has to be reachable over HTTPS. [Getting started](https://opennutrition.ch/docs#start)

### Can several people use one server?

Yes. Everyone gets their own account and their own data. The first account becomes the admin, and you can close registration once everyone is in.

### How do I back it up?

Dump the database (PostgreSQL or MariaDB), and copy the uploads volume if people keep their meal photos. Both are one command each. [Backup and restore](https://opennutrition.ch/docs#backup)

Every user can also export their own data as JSON or CSV in Settings.

### Does it work offline?

Partly. The installed app shows the screens it loaded last and queues food, drinks, supplement intakes and weigh-ins until you are back online. Search beyond cached results, new recipes and settings need a connection.
