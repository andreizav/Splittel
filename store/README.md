# Google Play listing

Everything that Play Console asks for. Texts and pictures are in the language folders, the icon is `icon-512.png`.
The bundle is built by `scripts/build-android.sh`; the upload key is outside of the repository.

| Question | Answer |
| :--- | :--- |
| Package | `com.andreizav.splittel` (can never change) |
| App or game, price | App, free |
| Category | Productivity |
| Privacy policy | `https://splittel-production.up.railway.app/privacy` |
| Ads | No (initial launch; planned for future versions — update Ads & Data safety declarations before enabling any ad SDK) |
| App access | All functions are available without special access |
| Target audience | 18 and over |
| Government app, health | No |
| Financial features | None: the app counts shares and never moves money |
| Advertising ID | Not used |
| Data safety | See below |
| Contact | The email of the developer account |

## Data safety

| Data | Collected | Shared | Required | Purpose | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Photos | Yes | No | Optional | App functionality | The receipt goes to Google Gemini (a service provider, paid tier). We do not store it, but Google keeps requests for up to 55 days against abuse, so it is **not** "processed ephemerally" |
| Name | Yes | No | Optional | App functionality | The name a person types for friends; kept with the bill |
| Other user-generated content | Yes | No | Optional | App functionality | Dishes, prices and marks of a private bill; erased 90 days after the last change. Public, anonymized receipt & dish price data (no personal names, phones, cards or links to private bills) is stored separately in `public_receipts` / `public_receipt_items` for restaurant price statistics |

Encrypted in transit: yes. Deletion: the author deletes a bill in its menu at any time. No accounts, no analytics.
People see a bill only when someone gives them its link, so this is not "sharing" in the sense of the form.
Changing any of this means changing `src/web/legal.ts` and the data safety form in the same release.

## Next version

Most changes need no new bundle: the app shows the website, so `scripts/deploy.sh` is enough.
For a new bundle raise `versionCode` and `versionName` in `android/app/build.gradle` and run `scripts/build-android.sh`.
Retake the pictures when the interface changes: phone and 7-inch 1080×1920, 10-inch 2560×1440, banner 1024×500.
`/.well-known/assetlinks.json` lists the Google Play signing key and the upload key (`src/web/routes.ts`). If a key
changes and the file does not, the app opens with an address bar.
