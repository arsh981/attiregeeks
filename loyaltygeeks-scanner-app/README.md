# LoyaltyGeeks Scanner (iPhone and Android app)

The staff scanner as a store app. It's a [Capacitor](https://capacitorjs.com) app (version 8) that opens
`https://hub.attiregeeks.com/loyalty/scanner`, with the phone's own camera scanner (QR codes and
barcodes), haptics, launch screen and no-connection page.

- App ID: `com.attiregeeks.loyaltyscanner` (both stores; can't change after the first release)
- Changes to scanner pages go live with the website. A new store release is only needed when
  something in this folder changes.
- The website spots the app by `LoyaltyGeeksScanner/` in the user agent
  (`loyaltygeeks/src/lib/scanner-app.ts`) and hides sign-up, plans and the dashboard, which the
  app stores require.

## Store builds

GitHub > Actions > **Scanner app** > Run workflow. The run number becomes the build number.
Bump the version people see in `android/app/build.gradle` (`versionName`) and the Xcode project
(`MARKETING_VERSION`).

| Repo secret | What it is |
| --- | --- |
| `SCANNER_ANDROID_KEYSTORE_BASE64` | Google Play upload key (`.jks`, base64) |
| `SCANNER_ANDROID_KEYSTORE_PASSWORD` | Its password |
| `APP_STORE_CONNECT_KEY` | App Store Connect API key (`.p8` file text), Admin role |
| `APP_STORE_CONNECT_KEY_ID` | Its Key ID |
| `APP_STORE_CONNECT_ISSUER_ID` | Issuer ID from the same page |

- **Google Play:** download the `google-play` file from the run and upload the `.aab` in Play Console.
- **iPhone:** the run signs the app and sends it to TestFlight. The app must already exist in App
  Store Connect with the App ID above.

- **App Store page:** edit `store/ios/`, then run the workflow with only "Save the App Store page"
  ticked. It saves a draft; sending it for review is done by hand in App Store Connect.

## Working on it

Needs Node 24, plus Xcode 26 or Android Studio.

```
npm ci
npx cap sync
npx cap open ios      # or android
```

Icons come from `assets/`: `npx @capacitor/assets@4 generate --ios --android`.
