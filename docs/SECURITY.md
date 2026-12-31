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
2. What stays is a mark: the id, the ids of what it belonged to, and the time of the deletion. No words, titles or names. Ids that are calculated from words are [sealed with a secret key](#ids-that-are-calculated-from-words).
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

**A recovered text can be lost for good.** It is on that phone only. No backup or export includes it, neither the hub's nor one made on the phone. If ORIVYN is removed, its data is erased, or the phone is lost or reset before the text is restored, nobody has it any more. The app says so where it shows the text, and before it erases the phone. Once restored, it is a note like any other: synced, searched, and part of backups and exports from then on.

**What a wrong clock can do.** The phones' clocks decide only which of the two rows applies. They never decide whether the deleted note comes back.

| Wrong clock | Written before the deletion | Written after it |
|---|---|---|
| None, or both phones equally fast | Goes with the note | Kept as a recovered text |
| The writing phone is ahead, or the deleting phone is behind | *Kept as a recovered text, by mistake* | Kept as a recovered text |
| The writing phone is behind, or the deleting phone is ahead | Goes with the note | ***Lost*, by mistake, and the app does not say so** |

The difference between the clocks has to be larger than the time between the edit and the deletion. If both clocks are behind, either mistake is possible.

### Names, and answers

- A name of a person, organisation or place goes with the last note that mentions it, on the phone and the hub. If another note has it, it stays. A later note can have the name again.
- An answer goes with every note that was given to the model for it, whether it cites the note or not, and so do answers that build on such an answer. The questions stay.
- Answers from before this version recorded only what they cite. One that used a note without citing it cannot be found and stays.
- An answer that only lists tasks, expenses or subscriptions you accepted stays, as these do.

### Ids that are calculated from words

Two phones that read the same note have to arrive at the same records. So the ids of these are calculated:

- a person, organisation or place: from its type and name;
- a mention: from the note's id and the name;
- a detail that was found, such as a date, an amount or a number: from the note's id and the value;
- a suggested task: from the note's id and its title.

A bare hash of these would let anyone with a copy of the database test guesses. In a test, a four-digit code of a deleted note was found among all 10,000 possible ones in 22 milliseconds. So **every account has a secret key, and the id that is stored is an HMAC-SHA-256 of the hash** (`app/core/ids.ts`, `hub/orivyn/ids.py`). Without the key the same attack on a restored copy of a hub's database, and on the opened database of a phone, finds nothing. With the key it finds the code, so the key is what protects it.

**Where the key is**

| Place | How |
|---|---|
| Hub | In the database, sealed with AES-256-GCM under a key that comes from `ORIVYN_SECRET`. That is in `.env`, which is in no backup of the hub |
| Phone | In the Android Keystore or iOS Keychain, on this device only. Not in the database |
| Backup of the phone | Inside the part that the passphrase encrypts. The readable export does not have it |

**How existing data changes.** Nothing changes when the hub is updated. The first updated phone that connects brings it about: hub and phone each turn the old id into the new one. The new id depends on the old id and the key alone, so all arrive at the same one, and the marks of deleted records change too, though their content is gone. It is one transaction on each side. If it stops halfway, nothing has changed, and it runs again.

**Older apps** go on with an updated hub until then. After that the hub takes nothing from them, not even a part, and they say "Update ORIVYN on this phone". What they have is kept, and sent after the update. The other way round, an updated phone that has its key sends nothing to an older hub.

**If the key is lost**

- `ORIVYN_SECRET` changed or lost: the hub cannot open the key, and takes it back from the first phone that has it.
- A phone lost it: it gets it from the hub when it connects.
- A hub restored from a backup from before the change makes the same key again, as long as `ORIVYN_SECRET` is the same, or gets it from a phone.
- Lost everywhere: the hub makes a new one. No record is lost, but names, details and suggestions may then appear twice, and ones that were removed may be suggested again when a note is read again. If an old phone or backup turns up with the old key, the account keeps both keys and recognises the records of both.

**What this does not protect**

- **Backups of the hub from before the change still have the old ids, and guesses can still be tested against them.** They go by themselves after about five weeks of use. So do backups of a phone from before, for someone who knows their passphrase, until you delete them. Restoring either one is safe: the ids are changed on the way in. [What to do](DEPLOYMENT.md#after-the-update-to-keyed-ids).
- Someone who has the database **and** `.env`, or an unlocked phone, has the key as well.
- **A phone that has never been in an account has no key.** Its ids stay as they were until it connects. Its database is encrypted with a key from the same keystore, so whoever can open the one could read the other.
- Postgres keeps old rows in its own files for a while. In a test the old ids were there until a `VACUUM FULL`, and in its write-ahead log until that was written over. Backups made with `backup.sh` have neither.
- A suggestion accepted twice without a connection, once on a phone with the old app and once on an updated one, becomes one task. If the old phone had also lost the hub's answer to it, it can become two.

### Copies that remain

- **Backups of the hub keep the note for about five weeks**: the newest 7 are kept, and before them one for each of 4 weeks. It takes longer if the hub is switched off for a while, since old backups go when new ones are made. Copies you put on another disk stay until you delete them. After [restoring one](DEPLOYMENT.md#back-up-and-restore), deletions made since have to be sent again.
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
