# Project status

Version 0.1.0, 24 December 2026. **Working on an Android emulator. Never run on a real phone.**

## In short

- The six main journeys work from start to end in the release build, together with a hub.
- Answers are useful but not perfect: 14 of 16 correct on questions written before the change and not looked at until the first run (13 before it). When the app is not sure, it quotes the closest passage instead of answering. See [AI evaluation](docs/AI_EVALUATION.md).
- The APK is signed with Android's public debug key. It is for your own use, not for a store.

## The six journeys

Driven by `scripts/device/journeys.py` like a person would, on an Android 16 emulator, with the release APK. This run used the hub started from source; the first version was also run against the Docker hub.

| Journey | Checks | Seen |
|---|---|---|
| Set up and connect to a hub | 1 | |
| 1. Document | 9 | PDF read in 13 s, summary and tasks 24 s later, answer in 5 s, opens the cited page |
| 2. Voice | 13 | Record, pause, transcript, suggested tasks, reminder scheduled with Android, play from a tapped time, record again three times, then ten recordings in a row |
| 3. Memory | 3 | Finds a note asked for in other words; says so when nothing is saved |
| 4. Offline | 4 | Task and file saved in airplane mode, synced by themselves in about 20 s |
| 5. Briefing | 1 | Built from stored records |
| 6. Privacy | 8 | Export, encrypted backup, hub account deleted, phone emptied, backup restored |
| Features added on 24 December | 29 | Document versions, reminders, tasks and expenses from conversation, earlier questions, questions about one item, search filters, Home, Office files and web pages, speed list, names and sizes of controls |

**68 of 68 checks passed in one uninterrupted run** on 24 December 2026, on the final build. Earlier runs that day had failed: mostly mistakes in the test script, twice the emulator's microphone, and three times real faults, now fixed: recording (below), and controls that were too small or had no name. The run needs a quiet computer, because the emulator's microphone drops sound under load.

## Completed and tested

| Area | How it was tested |
|---|---|
| Records, sync, search, dates, money, task and reminder rules, and the features added on 24 December | 173 unit tests. One needs a running hub and is skipped without it |
| Hub: accounts, separation of users, sync, files, limits, deletion | 44 tests against a real PostgreSQL |
| App core and hub together, with real models | 6 live tests, against the hub from source and in Docker |
| The six journeys above | Emulator, release build |
| Reading a Word file and a receipt photo with no hub | Emulator, by hand, airplane mode |
| Reminder arrives with the app closed, 2 s after its time; "Done" in the notification works | Emulator, by hand, once, exact alarms allowed |
| App lock, sharing text into the app, two-page camera scan, dark and light theme | Emulator, by hand, once each |
| Hub in Docker: image, database setup, all services healthy, not running as root | Started by following the deployment guide |
| Hub backup and restore | Carried out once on Docker: everything wiped, restored, a stored file came back identical |

## Added on 24 December

| Feature | How it was tested |
|---|---|
| Topics for tasks, and filtering by them | Unit tests, emulator |
| Reminders screen: see, move, turn off | Unit tests, emulator |
| Say "I need to..." to the assistant and it suggests a task or an expense | Unit tests, emulator |
| Ask what you asked before | Unit tests, emulator |
| Ask about one item only | Unit tests, emulator |
| A newer copy of a document is noticed, with the differences | Unit tests, emulator |
| Search by topic, person and your own dates. A time filter no longer hides tasks and expenses typed by hand | Unit tests, emulator |
| Home: quick capture, next reminder, "May help", "Still open" | Unit tests, emulator |
| Tap a time in a transcript to hear it | Emulator |
| A failed screen says so and the rest goes on; problems and speed are listed on the phone, without content | Emulator, with a fault put in on purpose for a test build |
| Better search order, and a second look at answers that are in doubt | Unit tests, five question sets, live tests |
| PowerPoint, Excel and HTML files through the app | Emulator |
| Every control has a name for screen readers and is at least 44 dp in size | Emulator, measured on 21 screens |

**Fixed on the way:** in 0.1.0 as first published, starting a second recording could fail. The first repair only made it rarer. The cause is a timing mistake in the expo-audio package, also in its newest version, and is now corrected in place ([decision 14](docs/ARCHITECTURE_DECISIONS.md)). The previous build failed within the first few recordings of a repeated test; this one started every time.

## Works, but not fully tested

| Area | What is missing |
|---|---|
| AI entirely on the phone (transcription, search by meaning, answers) | Worked once on the emulator with 4 GB of memory: about 60 s each for a short recording and an answer. Speed on a phone is unknown. The small model often misses answers, and the app then shows passages |
| Consent for an AI service outside the hub | Enforced and tested with a stand-in. No real provider was called |
| Screen reader | Names and sizes of controls are checked automatically. Nobody has walked through the app with TalkBack |
| CI | Three hub tests need the speech and language models and are skipped on GitHub (speech, silence, extraction). Run them with `scripts/test-hub.sh` on a computer that has the models |
| Signing with your own key | Set up in the build, never used |

## Partly done

- **iPhone.** The native part (text recognition, PDF pages, scanning, photo and audio conversion) is written, and the app is set up for iOS. On 24 December 2026 it was built on GitHub's Macs: the conversions passed their tests, and in a simulator the app started, showed its first screen, encrypted its database and kept its data out of iCloud backups. **It has never run on a real iPhone.** Beyond the first screen nothing was tried on iOS: not the six journeys, a hub connection, the scanner, recording or reminders. The features added on 24 December have not been built for iOS yet.
- **Languages.** Search by meaning, date rules and task rules are for English.
- **Reminders without permission for exact alarms** can come up to an hour late. The app says so.

## Blocked from outside

| Needs | For |
|---|---|
| A real Android phone | Speed, battery, memory, reminders under each maker's power saving |
| An iPhone and an Apple ID to sign the app | Trying the iPhone app. See [Deployment](docs/DEPLOYMENT.md#iphone-app) |
| Your own signing key and a store account | Publishing |
| Real receipts, letters and voices, with their owners' consent | An evaluation that means more |
| An independent reviewer | A security review. None has been done |

## Known limits

- An answer can still be wrong. In the final version none of 92 was wrong and marked as checked, but most of those questions were known during the work, so expect worse with your own material. The price of care: more quoted passages instead of answers, and about 2 s more per question.
- A planted instruction in a document can still become a *suggestion*. It has no effect unless someone accepts it.
- Whoever runs the hub can read its database.
- Original files on the phone rely on Android's own encryption.
- The APK is 289 MB, because it holds the AI engines for two kinds of processor. `bash scripts/android.sh release arm64-v8a` builds one for phones only; that smaller APK has not been built or tested yet.
- Seven moderate and two high advisories in npm packages, and one in Pillow, had no fix. [Security](docs/SECURITY.md) explains why they do not apply here.

## Next

See "Next" in the [implementation plan](docs/IMPLEMENTATION_PLAN.md). First: use it on a real phone.
