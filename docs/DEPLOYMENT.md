# Deployment

The app needs no server. Run a hub if you want sync between phones, a copy of your data off the phone, or stronger document reading and answers.

## What the hub needs

- Any machine with Docker, 4 CPU cores and 8 GB of memory. No graphics card.
- About 9 GB of disk for images and models, plus your files.
- The phone must be able to reach it.

## Start it

```bash
cp .env.example .env            # then set ORIVYN_SECRET and POSTGRES_PASSWORD, each from: openssl rand -hex 32
bash scripts/fetch-models.sh    # about 3.8 GB, verified by checksum; Telugu and Hindi speech needs Python with NumPy. Add --small for a smaller language model
docker compose up -d --build
curl http://127.0.0.1:8000/healthz
```

`{"ok":true,…}` means it is running. In the app open *Settings, Hub and AI*, enter the address and create an account. Then set `ORIVYN_ALLOW_SIGNUP=false` in `.env` and run `docker compose up -d` again.

## Reach it from the phone

| Where | How |
|---|---|
| Same home network | `ORIVYN_BIND=0.0.0.0` in `.env`. Enter `192.168.x.x:8000` in the app |
| Away from home, simplest | A private network such as WireGuard or Tailscale. Enter the hub's private address |
| Public internet | A reverse proxy with a certificate in front of port 8000, `ORIVYN_TRUST_PROXY=true`, and sign-up turned off |

The app refuses plain HTTP for public addresses.

Example for Caddy, which obtains a certificate by itself:

```
hub.example.com {
  reverse_proxy 127.0.0.1:8000
}
```

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `ORIVYN_SECRET` | none | At least 32 characters. Signs sessions, encrypts files, and seals each account's key for [calculated ids](SECURITY.md#ids-that-are-calculated-from-words). **Losing it makes stored files unreadable.** The key comes back from a phone |
| `POSTGRES_PASSWORD` | none | Database password inside the Docker network |
| `ORIVYN_ALLOW_SIGNUP` | `true` | Whether new accounts can be created |
| `ORIVYN_BIND` | `127.0.0.1` | Address the API is published on |
| `ORIVYN_TRUST_PROXY` | `false` | Read the client address from the proxy header |
| `ORIVYN_MAX_UPLOAD_MB` | `50` | Largest file |
| `ORIVYN_MAX_PAGES` | `300` | Longest document |
| `ORIVYN_SIGNUPS_PER_HOUR` | `10` | Per address |
| `ORIVYN_LLM_LANES` | `2` | Items the language model reads at once. Keep it below the number of server slots |
| `ORIVYN_LLM_URL`, `_MODEL`, `_API_KEY` | bundled server | Any OpenAI-compatible server |
| `ORIVYN_EMBED_URL`, `ORIVYN_EMBED_MODEL` | bundled server | The same for search by meaning |
| `ORIVYN_WHISPER_MODEL` | `ggml-base-q5_1.bin` | Path to a whisper.cpp model. `whisper-small-te-q8_0.bin`, `whisper-small-hi-q8_0.bin`, `ocr-te.onnx` and `ocr-devanagari.onnx` in the same folder are used when present. Another model for spoken requests, and the way back: [Changing the speech model](ORIVY_MODEL_DEPLOYMENT.md) |
| `ORIVYN_CHAT_FILE` | `gemma-4-e2b-q4_0.gguf` | Language model file of the bundled server. Set `ORIVYN_LLM_MODEL` to its name, which the app shows |
| `ORIVYN_LOCAL_AI_HOSTS` | the bundled ones | JSON list of hosts that belong to this installation. All others need consent from each user |

If the router gives the computer a new address, put it in `ORIVYN_BIND`, run `docker compose up -d`, and enter it in the app under *Settings, Hub*. Reserving the address in the router avoids this.

## Password

Change it in the app: *Settings, Hub, Change password*. Every other phone is signed out.

If it is lost, set a new one on the hub's computer, in the hub's folder. It asks twice and shows nothing while you type. All phones are signed out and keep their data.

```bash
docker compose exec api python -m orivyn.reset you@example.com
```

## Back up and restore

The hub backs itself up when the last backup is 20 hours old, as long as it runs. Each backup is a folder in `backups`, or in the folder named by `ORIVYN_BACKUPS`, with `db.dump` and `files.tgz`. The newest 7 are kept, and before them one for each of 4 weeks. The app shows the date of the last one under *Settings, Hub*. To make one now:

```bash
docker compose exec backup sh /backup.sh now
```

**Backups also hold what was deleted since they were made**, for about five weeks, and longer if the hub does not run every day. The app says so before it deletes a note.

**Two things are left to you:**

- **A copy on another disk.** A backup on the same disk does not survive that disk. `db.dump` is not encrypted and holds your notes in plain text, so use an encrypted disk or stick.
- **A copy of `.env`**, kept apart from the backups. Without its `ORIVYN_SECRET` the stored files cannot be read again. Do not put it next to `db.dump`: together they hold the key that hides [calculated ids](SECURITY.md#ids-that-are-calculated-from-words).

To restore on an empty installation, with the same `ORIVYN_SECRET` in `.env`, here from the backup `2026-12-27_105615`:

```bash
B=backups/2026-12-27_105615
docker compose create --build
docker compose up -d --wait db
docker compose exec -T db pg_restore -U orivyn -d orivyn --clean --if-exists < $B/db.dump
docker run --rm -v orivyn_files:/data -v "$PWD/$B":/in:ro alpine sh -c "tar xzf /in/files.tgz -C /data && chown -R 10001 /data"
docker compose up -d
```

The hub is then as it was on that day. What was deleted since is back on it. On each phone, disconnect the hub and connect it again (*Settings, Hub*): the phone then sends its deletions and everything it has. Do this on every phone before you rely on it: until the phone that made a deletion has connected, the deleted note is on the hub again and other phones that connect anew receive it.

Check that each step succeeds before the next. If the database step fails and the hub is started anyway, it starts empty. In Git Bash on Windows, put `MSYS_NO_PATHCONV=1` before `docker run` and write `$(pwd -W)` instead of `$PWD`.

## Update

```bash
git pull && docker compose up -d --build
```

Database changes run before the new version starts. Back up first.

**A hub with several accounts, updated from a version of before 31 December 2026:** it refused the name of a person, organisation or place that another account already had. Nothing on the phones was lost, but they do not send it again by themselves. After the update, press *Try again* in *Settings, Hub* on phones that list records under *Not on your hub*. On phones with an older app, disconnect the hub and connect it again. Once two accounts have the same name, the way back to the older version is the backup.

### After the update to keyed ids

This is the version with the database change `0004`. Update the hub first, then the phones.

1. Back up, and make sure you have `.env` as well.
2. Update the hub. Phones with the old app go on syncing.
3. Update one phone and let it sync. From then on the hub refuses phones with the old app; they keep what they have. Update them soon.
4. When all phones have synced, make a new backup (`docker compose exec backup sh /backup.sh now`) and clear the old ids out of the database's files. The hub does not answer while this runs, which takes seconds for a personal hub:

   ```bash
   docker compose exec db vacuumdb -U orivyn -d orivyn --full
   ```

5. **Backups from before still have the old ids**, on this disk and on every copy you made. They are your way back, so keep them until you are sure of the new version. Then delete them, or wait about five weeks until newer ones have replaced those on this disk. Delete old backups of the phones too, after you have made new ones.

Try the update on a phone first: [Test the update to keyed ids on real phones](KEYED_IDS_PHONE_TEST.md). iPhones have to wait until that has been done on one.

There is no way back by starting the older version on the changed database. Its migration step stops with "Can't locate revision", so `docker compose up` does not start it. If somebody starts its server on its own, sign-in and sync fail with an error and nothing is written. Restore the backup from step 1 with the older version. Phones that were already updated then wait until the hub is updated again.

## Android app

`bash scripts/android.sh release` builds an APK for 64-bit ARM phones and x86 emulators. For phones with a 32-bit Android, name that kind too: `bash scripts/android.sh release armeabi-v7a,arm64-v8a`. Do not name `armeabi-v7a` alone: llama.rn then builds a 32-bit library that nobody has tested. Without your own key it is signed with Android's public debug key, and then anyone can make a file that installs over your app and reads its data.

`bash scripts/signing-key.sh` makes your own key, once, in `~/orivyn-keys`. `scripts/android.sh` then signs every release build with it. **Copy that folder to a safe place that is not public.** Without the key no new version can be installed over the old one, and whoever has it can sign a false one. To use a key from elsewhere, set `ORIVYN_KEYSTORE`, `ORIVYN_KEYSTORE_PASSWORD`, `ORIVYN_KEY_ALIAS` and `ORIVYN_KEY_PASSWORD` before building.

### Move to an app with another key

Android does not install it over the old app, so the old one has to go, and its data with it.

1. With a hub: open *Settings, Hub* in the old app, press *Sync now* and wait until no changes are waiting. Without a hub, or to be safe: *Settings, Your data, Back up*, and save the file outside the app.
2. Uninstall the old app and install the new one.
3. Sign in to the hub, or restore the backup. Settings such as the theme, the calendar and the widget have to be set again.

### Install it on your phone

Needs Android 7 or newer. For AI on the phone itself, 4 GB of memory or more. Keep about 1.5 GB of storage free if you want all models.

Some phones run a 32-bit Android although their processor is a 64-bit one, for example Samsung's Galaxy A13 and A13 5G. They refuse an APK without `armeabi-v7a`, with a message such as "app isn't compatible with your phone". What differs on them:

| | 64-bit | 32-bit |
|---|---|---|
| Notes, files, reading PDFs and photos, tasks, reminders, money, backup | Yes | Yes |
| Transcription on the phone | Yes | Yes |
| Search without a hub | Words and meaning | Words |
| Questions without a hub | Written answers | The matching passages |
| Everything a hub does | Yes | Yes |

The reason is llama.rn, the package that runs the search and language models. It has no 32-bit version.

1. Copy the APK to the phone by cable, or put it in your own cloud storage and download it there.
2. Open it in the phone's file app. Android asks once whether that app may install apps: allow it for this file, and turn it off again afterwards.
3. Play Protect may say it does not know the developer. That is expected, because the app does not come from a store.
4. Go through the first screens and allow reminders. A hub is not needed.
5. For transcription, search by meaning and written answers without a hub: **Settings > Models on this phone**. Use Wi-Fi, all of it is about 690 MB.

An APK with only `arm64-v8a` does not start on an x86 emulator: React Native looks for its libraries under the emulator's own processor. Use the one with both for emulators.

## iPhone app

Needs iOS 16.4 or newer. Only a Mac can build an iPhone app, so the **iPhone** workflow builds it on GitHub's. Nothing is released and no Apple account is involved: the result is an unsigned file, and signing happens when you install it.

### Get the app file

1. On GitHub, open **Actions**, then **iPhone**, then the newest run with a green tick. You must be signed in to GitHub.
2. Download **orivyn-iphone-ipa** under **Artifacts** and unzip it. Inside is `orivyn-unsigned.ipa`.

With a Mac and Xcode 26.4 or newer, `bash scripts/ios.sh ipa` builds the same file in `dist/`.

### Install it from Windows with a free Apple ID

Apple only lets signed apps run. A tool such as [AltStore](https://faq.altstore.io/altstore-world/how-to-install-altstore-windows) (open source) or [Sideloadly](https://sideloadly.io/faq) signs the app with your Apple ID. They are not part of ORIVYN. They ask for your Apple ID and password, so consider a separate Apple ID made for this.

With AltStore:

1. Install iTunes and iCloud from Apple's website. The Microsoft Store versions do not work with it.
2. Install AltServer and start it as administrator.
3. Connect the iPhone by cable and tap **Trust** on it.
4. Hold **Shift**, click the AltServer icon next to the clock, choose **Sideload .ipa** and pick `orivyn-unsigned.ipa`.
5. On the iPhone, trust your Apple ID under **Settings > General > VPN & Device Management**.
6. Turn on **Settings > Privacy & Security > Developer Mode**. The iPhone restarts.

### What a free Apple ID limits

| | Free Apple ID | Paid Apple Developer account |
|---|---|---|
| The app opens for | 7 days, then sign it again | 1 year |
| Sideloaded apps at once | 3 | No such limit |

Sign again **over** the installed app and with the same Apple ID. Your data then stays. Deleting the app deletes its data, so make a backup in ORIVYN first (**Settings > Your data**) and keep it outside the app.

### What differs from Android

- Send files to ORIVYN from the share sheet. Sending links and text needs a share extension, which breaks when a sideloading tool signs the app. With your own developer team, build with `ORIVYN_IOS_SHARE=1`.
- Photos in Apple's HEIC format are turned into JPEG when you add them.
- iOS decides when the app may work in the background, and does so less often than Android. Sync always runs when you open the app.
- Plain `http` works only for addresses in your own network, as on Android.
