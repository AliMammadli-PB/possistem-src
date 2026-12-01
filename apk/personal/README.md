# POSSİSTEM Personal (Android, `az.possistem.waiter`)

One staff phone app for Restoran POS (was "Ofisiant" up to 1.0.2; the package id stays so phones self-update).
Every employee (waiter, cashier, manager, owner) signs in with their own 6-digit PIN; the role's permissions at the
till decide what shows: orders, guests with names per table, "later" items, payment (cash/card, split), discount
(manager PIN fallback), merge/transfer, today's report. The till keeps a sign-in journal (who, which phone, when).
Needs Restoran 1.10.39+ for those; against an older till the app shows only the 1.0.2 features.

A Kotlin WebView shell around a local web UI (`app/src/main/assets/www`)
that talks to the restaurant's main till over the LAN. No Firebase, no internet needed on the floor.

## How it fits the till

| Piece | Where |
|---|---|
| Phone ↔ till protocol (signed `POST /rpc`, `GET /events` on port 43180, phone key, login/password, tables, permissions, notifications) | `restoranpos/waiter/phones.cjs` |
| Till patch (LAN server hook, IPC `waiter.phones`, Parametrlər → Ofisiant telefonları) | `restoranpos/scripts/apply-restaurant-waiter-phones-1124.mjs`, `restoranpos/waiter/admin.js` |
| QR inbox / QR-pay hooks (guest call, bill request, paid) | `restoranpos/qr-orders/runtime.cjs`, `restoranpos/qr-payments/runtime.cjs` |
| Core: `waiter.identity` returns the waiter's permissions | `restoranpos/native/core/src/handlers/AuthHandlers.cpp` |

Owner flow: Parametrlər → Ofisiant telefonları → (1) APK QR, (2) "Ofisiant telefonlarını aç" → pairing QR,
(3) per waiter: login, password, tables (Masa 1–10 → Elvin). Waiter flow: scan the pairing QR once, sign in
with login + password, see "Mənim masalarım", order → "Mətbəxə göndər". "Paket" (bottom right) opens a takeaway bill with no
table: the till puts it on its own P-n table (core `takeaway.start`), which leaves the floor once paid. Permissions given to the waiter's
role at the till (order.void, order.transfer, receipt.print) switch on Ləğv / Masanı köçür / Hesabı kassaya
göndər by themselves (re-read every 30 s).

Notifications (foreground service, long-poll `/events`, sound + vibration, lock screen): dish ready at the
pass, guest calls / asks for the bill (QR menu, once the server side ships), guest starts / finishes QR
payment, new QR order. They go to the table's waiter; unassigned tables ring every phone.

## Build

JDK 17 + Android SDK (platform 37, build-tools 36.0.0); toolchain used here: `~/.local/share/possistem-android-toolchain`.

```sh
node tools/build-www-assets.mjs ../trial-access-20261030/source/restoranpos   # Lucide sprite, Manrope, jsQR
./gradlew testDebugUnitTest lintRelease assembleRelease -PversionName=1.0.0 -PversionCode=1
node tools/release-manifest.mjs app/build/outputs/apk/release/app-release.apk 1.0.0 1 "<notes>"
tools/deploy-waiter-apk.sh     # APK first, then latest.json; adds the nginx block once
```

Release signing uses the same key as the other POSSİSTEM Android apps (`ANDROID_KEYSTORE_*`, see
`~/.local/share/possistem-admin-android/signing.env`); bump `versionCode` for every update.

## Test

- `node restoranpos/waiter/phones.qa.mjs`: protocol QA against the real core (Wine).
- `node restoranpos/waiter/phone-host.mjs --www app/src/main/assets/www`: demo restaurant + browser preview
  (`.claude/launch.json` → `waiter-preview`); logins elvin/elvin123, aysel/aysel123.
- `node restoranpos/scripts/qa-waiter-phones-ui.mjs`: the till's settings page on the real renderer.
- Emulator: the API 35 AVD reaches the host at `10.0.2.2:43180` (included in the preview pairing QR).

Third-party: Lucide icons (ISC), Manrope (OFL), jsQR (Apache-2.0).

### POSSİSTEM super admin

Giriş ekranında **POSSİSTEM girişi** seçin və Restoran POS-da istifadə olunan platformanın 10 rəqəmli PIN-ini yazın. Telefonun super admin paneli qoşulduğu kassada həmin platforma qeydini yoxlayır. Daha əvvəl qoşulan cihazlarda **Qoşulma QR kodunu yenilə** seçib eyni kassanın yeni Personal QR kodunu skan edin.
