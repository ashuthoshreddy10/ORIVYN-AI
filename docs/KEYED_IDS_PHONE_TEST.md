# Test the update to keyed ids on real phones

The change is described in [Security](SECURITY.md#ids-that-are-calculated-from-words). It has been tested with real older versions, real database dumps and an Android emulator. This page is for what only a real phone can show: its own keystore, its speed, and an update installed over an older app.

## Android

Nothing here touches the ORIVYN app on the phone or your hub. "ORIVYN Test" is an app of its own with its own data, and it talks to a hub on the computer that exists only for the test, over the USB cable.

1. On the computer, once: `docker compose -f docker-compose.dev.yml up -d`, and `bash scripts/test-apks.sh <commit of the version in use> <folder>`.
2. On the phone: turn on USB debugging (Settings, About phone, Software information, tap *Build number* seven times; then Developer options). Connect the cable, allow this computer, and leave the phone unlocked.
3. `adb devices` shows the phone's serial number. Then, with the hub's Python:

   ```bash
   ANDROID_SERIAL=<number> python scripts/device/keyed_ids.py <folder>/old.apk <folder>/new.apk --keep
   ```

It installs the older app, makes an account and notes, one of them without a connection, installs the new app over it, and compares the hub before and after. Every line has to say `pass`. The phone must not be touched meanwhile.

**Done on 31 December 2026 on a Galaxy A13 5G (SM-A136U, Android 13, 32-bit): 10 of 10.** From `8a957da` to `5fe7fd0`. The app that was in use on that phone, `0a49992`, differs from `8a957da` only in how it understands spoken requests, not in storage, sync or keys. It was not touched. The list below was done on the same phone later that evening, apart from the restart.

By hand afterwards, in ORIVYN Test, because a script cannot judge it:

- [ ] Restart the phone, unlock it, open the app: the notes are there. With the app lock on as well.
- [x] *Settings, Your data, Back up*, then *Delete everything on this phone*, then restore the file: the notes, the suggestions and the search are as before. *Done: signed in again, the hub has the same 10 records under the same ids. The file that was restored came from a second device of the account, because this phone offers no way to save a backup on the phone itself, only to send it to another app. Making it took 53 s.*
- [x] Remove a name, then have the note read again, also by another device: it stays away.
- [ ] Mark a detail as *Wrong*, then edit the note: it stays wrong. *Failed on 31 December: an edit took back "Wrong" and "Correct", in every version since `8a957da` at least. Corrected since, with a test, but not tried on a phone again.*
- [ ] Uninstall ORIVYN Test.

**Only after this has passed** should the hub and the app in use be updated, in the order in [Deployment](DEPLOYMENT.md#after-the-update-to-keyed-ids).

## iPhone: blocked

**No iPhone gets this version until all of this has been done on a real one.** The key is in the iOS Keychain there, which behaves differently from Android's keystore, and no part of it has run on an iPhone. The simulator does not count.

- [ ] Older app with notes, then this app installed over it: the notes are there, the app syncs, and no id on the hub has version 8.
- [ ] The app is ended during the first start after the update, and opened again.
- [ ] The phone is restarted and the app opened after the first unlock, and while it is still locked, from a notification.
- [ ] **The app is deleted and installed again.** iOS keeps Keychain entries of deleted apps, so the app starts with an old key and an empty database. It has to work without an account, with the same account, and with another one.
- [ ] An encrypted iPhone backup is restored to another iPhone. The key does not go with it (`THIS_DEVICE_ONLY`), and neither does the key of the database.
- [ ] A backup file made on Android is restored on the iPhone, and the other way round.
