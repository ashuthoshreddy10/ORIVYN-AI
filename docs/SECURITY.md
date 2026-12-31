# Security and privacy

## What is protected, and how

| Data | On the phone | On the hub | On the way |
|---|---|---|---|
| Records, text, search index, vectors | SQLCipher database; random 256-bit key, itself encrypted by the Android Keystore | PostgreSQL, separated by user | TLS, or plain HTTP inside a private network only |
| Original files | App-private storage, protected by Android's own device encryption, **not encrypted again** | AES-256-GCM; one key for the hub, derived from `ORIVYN_SECRET`, with each file bound to its record | as above |
| Sign-in | Tokens encrypted by the Keystore; the password is never stored | Argon2id hash; refresh tokens stored as hashes and replaced at each use | as above |
| Backups | One file, XChaCha20-Poly1305, key derived from the passphrase with scrypt | Daily, on the hub's own disk. The database part is **not encrypted**; stored files in it are | |

The export is a plain zip on purpose, so other programs can read it. The app says so.

## Rules the code enforces

- **No provider keys in the app.** Only the hub can hold one.
- **No silent upload.** In *This phone only* mode no hub is contacted. An AI service outside the hub needs consent from each user in the app, and the hub refuses such requests without it.
- **No covert recording.** A recording that is kept starts only with a tap and is visible the whole time. Waiting for "Hey Orivy" is off until the person turns it on; it is checked on the phone, kept nowhere, and always shown by a notification and the system's own microphone indicator. See [Orivy Voice: privacy](ORIVY_VOICE_PRIVACY.md).
- **A spoken request has no more rights than a typed one.** A fixed set of rules, not a language model, decides what may run. Deleting, calling and sending always ask first; payments do not exist. While the phone or ORIVYN is locked, nothing saved is read out or changed.
- **The widget and the Record button** open the visible recording screen. The signal that starts recording works once, for two minutes, and cannot be sent by a link or another app.
- **The phone's calendar** is read only after the person turns it on, and is never saved, synced or sent to the hub.
- **Model output cannot act.** It becomes a suggestion that a person approves. Text in documents is treated as content; a planted instruction can at most produce a suggestion.
- **Uploads are checked** by content, size, page count and declared hash. Each is parsed in a separate process with a time limit.
- **Every query is limited to the signed-in user.** Tests try to read, write and link across accounts.
- **Rate limits** cover sign-in, sign-up and AI use.
- **Logs** contain ids, timings and error types. They never contain content, questions or email addresses. Builds before the evening of 24 December 2026 broke this rule when a model on the phone was used: its library wrote questions and passages, as token numbers, to Android's system log. Only a computer connected with USB debugging, or a bug report someone shares, can read that log, and Android overwrites it. On iPhone the library is used as its makers compiled it and prints the same to the app's standard output, which iOS does not store.
- **The app's own list of problems and timings** (*Settings, How it is running*) stays on the phone, in the encrypted database. Quoted text, numbers, addresses and paths are removed first. Only the person can share it.
- **Deletion is real, with one open exception that [blocks production](#open-and-blocking-production).** Deleting an item empties its records, search index and files on the phone and the hub. Deleting the account removes all rows and files at once. The hub's daily backups keep a copy until newer ones replace them, after about five weeks of use. What is deleted while a phone has no hub is deleted on the hub and on other phones once each of them has connected; until then they still have it.
- **A changed password signs out every other phone**, and a reset on the hub's computer signs out all of them.
- **No stray copies.** Pickers, the camera and the recorder leave a copy in the app's cache. It is deleted once the file is saved, and a wipe empties the whole cache.
- **Phone backups leave ORIVYN's data out** (Android backup and iCloud), because the database key would not survive them. Use the app's own backup.
- **On iPhone**, a sideloading tool signs the app with your Apple ID. That tool sees your Apple password and could change the app. Use one you trust, or your own Mac.
- **ML Kit's usage reporting is removed** from the build by the manifest.

## Open, and blocking production

**Text of a deleted note can stay on the hub (audit finding 12, not fixed).** When a phone that has not heard of a deletion sends a passage of that note, the hub stores it. It then keeps the words in its database and in the backups made from it, and sends them to the other phones that sync. No screen of the app shows them, so nobody would notice. Reproduced on 30 December 2026: a note is deleted, a passage for it is sent afterwards, the hub answers "applied" and hands the passage out again.

The cause is in `_apply` of `hub/orivyn/sync.py`: it checks that the note a passage belongs to exists, not whether it has been deleted. The same check covers everything else that belongs to a note. Deleting the hub account removes these rows too.

**The app must not be released, and the hub must not be offered to others, until this is fixed, tested, and passages already left behind are cleaned up.**

## Known limits

- A person who runs the hub can read its database. Hub and account owner are assumed to be the same person or household. There is no end-to-end encryption, because the hub has to read content to work on it.
- Plain HTTP is possible for private addresses. Android cannot express "private addresses only" in its network policy, so the app checks this in `checkHubUrl`. On a network you do not trust, use HTTPS.
- Original files on the phone are not encrypted a second time.
- The home screen widget keeps the titles of today's tasks in the app's private storage, outside the encrypted database, and shows them to anyone who sees the home screen. With the app lock on it holds only their number. Nothing is kept once the widget is removed.
- Reading aloud uses the voices installed on the phone. Voices that need the internet are left out.
- The app lock hides the app's screens, also from screen readers. It does not add encryption, and Android's list of recent apps can still show a small picture of the last screen.
- Document scanning with edge detection needs Google Play services. Without it the plain camera is used.
- Rate limits are kept in the memory of one API process. Running several would need shared limits.
- No independent security review has been done.

## Known advisories in dependencies

Checked on 2026-12-24 with `npm audit --omit=dev` and `pip-audit`. None had a compatible fix that day; CI repeats the check.

| Package | Advisory | Why it does not apply here |
|---|---|---|
| `css-select`, `css-what`, `domutils` (high, through `react-native-svg`) | Slow or failing on hostile stylesheets | Only used to read SVG files with styles. The app draws its own shapes and loads no SVG file |
| `minimatch` (moderate, through `expo` build tools) | Slow on hostile patterns | Runs only while building |
| `pillow` CVE-2026-137940 | Crash in `ImageMath` division | The hub does not use `ImageMath`; files are also parsed in a separate process |

## Reporting a problem

Contact the maintainer privately, with steps to reproduce. Do not include personal documents.
