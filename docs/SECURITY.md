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
- **Deletion is real, and [stays so](#what-happens-to-a-deleted-note).** Deleting an item empties its records, search index and files on the phone and the hub, and removes answers and names that came only from it. Deleting the account removes all rows and files at once. The hub's daily backups keep a copy until newer ones replace them, after about five weeks of use. What is deleted while a phone has no hub is deleted on the hub and on other phones once each of them has connected; until then they still have it.
- **A changed password signs out every other phone**, and a reset on the hub's computer signs out all of them.
- **No stray copies.** Pickers, the camera and the recorder leave a copy in the app's cache. It is deleted once the file is saved, and a wipe empties the whole cache.
- **Phone backups leave ORIVYN's data out** (Android backup and iCloud), because the database key would not survive them. Use the app's own backup.
- **On iPhone**, a sideloading tool signs the app with your Apple ID. That tool sees your Apple password and could change the app. Use one you trust, or your own Mac.
- **ML Kit's usage reporting is removed** from the build by the manifest.

## What happens to a deleted note

Until 31 December 2026 a phone that had not heard of a deletion could bring words of the note back to the hub, where no screen showed them (audit finding 12). **Every hub and phone with an older version still has this gap until it is updated.** Update the hub first.

1. The phone empties the note, its passages with their search data, suggestions, details, files and mentions. It removes answers that were made from it, and names that no other note mentions. Changes to these that still wait to be sent are dropped.
2. What stays is a mark: the id, the ids of what it belonged to, and the time of the deletion. No words, titles or names.
3. The hub does the same, and sends the marks to every phone, whenever that phone comes back.
4. From then on neither the hub nor a phone takes anything that belongs to the note: not from a phone that was away, not a second time, not in another order, not from work that was still going on, not from a backup of the phone. **No clock is asked.** A phone whose clock is wrong by years cannot bring a note back.
5. **The marks are kept for as long as the account exists**, on a phone until it is emptied. There is no date after which they go, because a phone may have been away for any length of time.
6. What earlier versions left is removed when the new hub and the new app start for the first time.

### Text written in a note that is gone

| Written | What happens |
|---|---|
| Before the deletion | It goes with the note, also if nobody else has seen it. |
| After the deletion, on a phone that did not know | It is kept on that phone alone, as a *recovered text*. It is not sent to the hub, indexed, searched, used in answers, exported or backed up. Home shows a warning that the note was deleted on another device. The person restores it as a new note or discards it for good. |

A recovered text may contain parts of the deleted note, and the app says so before it is restored. The note that is made of it has an id of its own; the deleted one stays deleted.

The phones' clocks decide only which of the two rows applies. If a clock is wrong, a text from before the deletion may be kept aside on the phone it was written on, or one from after it may be lost. Neither can bring the note back.

### Names, and answers

- A name of a person, organisation or place goes with the last note that mentions it, on the phone and the hub. If another note has it, it stays. A later note can have the name again.
- What stays of a name is its id, on the hub and in the marks. The id is calculated from the name: it does not show the name, but someone who has the database can check a guess against it.
- An answer goes with every note that was given to the model for it, whether it cites the note or not, and so do answers that build on such an answer. The questions stay.
- Answers from before this version recorded only what they cite. One that used a note without citing it cannot be found and stays.
- An answer that only lists tasks, expenses or subscriptions you accepted stays, as these do.

### Copies that remain

- **Backups of the hub keep the note for about five weeks**, and longer if the hub is switched off for a while, since old backups go when new ones are made. Copies you put on another disk stay until you delete them. After [restoring one](DEPLOYMENT.md#back-up-and-restore), deletions made since have to be sent again.
- **Backups and exports of the phone** that you saved keep what was in them. A backup that is restored on a phone without the hub brings the note back there, until that phone connects.
- **Older versions.** An older app keeps names, and its own answers that quote the note, until it is updated. It has no recovered texts: with a new hub, words that someone writes in the note after its deletion are lost. An older hub still stores what phones send, and makes a "(conflicted copy)" note of such words, for all phones to see.
- **Copies are notes of their own.** When two phones change a note at the same time, the hub keeps both versions, one as "(conflicted copy)". That copy, and any that an older hub made, stays when the original is deleted, because you may want to keep just that one. Delete it by hand.
- **Tasks and expenses you accepted stay**, with their titles. The app says so before it deletes.
- A phone that never connects again keeps what it has.
- A passage that was removed by *editing* a note can come back when the phones move to a new hub and one of them had missed the edit. It goes when the note is deleted.
- Databases write over freed space later, not at once. The search index on the phone removes deleted words at once. The rest of the phone's freed space is encrypted; on the hub it is as safe as the hub's disk. An export stays in the app's own temporary folder until the app is next started.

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
