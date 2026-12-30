# LoyaltyGeeks for Clover devices

A small Android app that runs on the Clover device next to Register. When staff scan a
customer's LoyaltyGeeks card (barcode or QR) with the Clover scanner during a sale, it:

1. checks the card with LoyaltyGeeks (`POST /loyalty/api/clover/scan`, signed with the merchant's Clover token),
2. attaches that member to the order open in Register (when the merchant already has them as a Clover customer; otherwise the sale is linked on our side only),
3. shows a banner with their name and points.

Two ways to scan, because scanners differ:

- **Clover's own scanners** (built-in camera/laser, Clover-integrated scanners) send a scan broadcast.
  The app hears it in the background while Register stays on screen: just scan during the sale.
- **USB handheld scanners** act like a keyboard and type into whatever is on screen, so a background
  app can't see them. For those, staff tap the **LoyaltyGeeks** button on Register's pay screen
  (Clover's "modify order" button) and scan into the box that opens. Typing the member number works too.

When the order is paid, the usual webhook gives the points. Product barcodes are ignored on the
device, so item scanning in Register keeps working.

## Clover app settings it needs

Same Clover app as the web integration (sandbox: QXTC11Y2Z1RC4; production: KVE30G6GE16M0
only after Clover approves the current web version):

- App Type: tick **Android** as well as Web. Package name `com.attiregeeks.loyaltygeeks.clover`.
- Permissions: **Orders: Write** (already on the production app) to attach the member to the order. No customer write permission is needed: the app never creates Clover customers.
- App Releases: upload the signed APK from the "Clover app" workflow (Run workflow).

## Signing

Clover wants every APK version signed with the same key (v1 + v2 signatures). Repository secrets:

- `CLOVER_KEYSTORE_BASE64`: the keystore, base64
- `CLOVER_KEYSTORE_PASSWORD`: its password (alias `clover`)

## Testing in the sandbox

Needs a Clover developer device (Dev Kit) set to the sandbox, with the sandbox test merchant
connected to a LoyaltyGeeks location:

1. Upload the APK to the sandbox app and install it on the device from the sandbox App Market.
2. Open LoyaltyGeeks once from the app list (it keeps running after that, also after restarts).
3. In Register, add an item, scan a LoyaltyGeeks card: the banner shows the member and "added to this sale".
4. Pay with a test card: points arrive on the card within seconds.

Local build: `./gradlew assembleDebug` (needs the Android SDK).

## Store scanner: Zebra DS2208 (USB, corded)

The stores use a Zebra DS2208, a 2D imager, so it reads both barcode and QR cards. It types each scan as keyboard input over USB. Expect staff to tap the **LoyaltyGeeks** button on Register's pay screen and scan there; whether Register also broadcasts its scans to the background listener has to be checked on a Station Duo. The scan screen accepts Enter, keypad Enter or Tab after a scan, and sends on its own after a short pause if the scanner adds nothing. If the scanner was reset, Zebra's DS2208 guide has the "Add Enter key" barcode to scan.
