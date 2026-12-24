# Project status

Version 0.1.0, 24 December 2026. **Working on an Android emulator. Never run on a real phone.**

## In short

- The six main journeys work from start to end in the release build, against a hub started with Docker.
- Answers are useful but not reliable: 12 of 16 correct on questions the system had not been adjusted to. Two wrong answers passed the app's own check. See [AI evaluation](docs/AI_EVALUATION.md).
- The APK is signed with Android's public debug key. It is for your own use, not for a store.

## The six journeys

Driven by `scripts/device/journeys.py` like a person would, on an Android 16 emulator, with the release APK and the Docker hub.

| Journey | Checks | Seen |
|---|---|---|
| Set up and connect to a hub | 1 | |
| 1. Document | 9 | PDF read in 5 to 7 s, summary and tasks about 20 s later, answer in 6 to 7 s, opens the cited page |
| 2. Voice | 5 | Record, pause, transcript in about 10 s, suggested tasks, reminder scheduled with Android |
| 3. Memory | 3 | Finds a note asked for in other words; says so when nothing is saved |
| 4. Offline | 4 | Task and file saved in airplane mode, synced by themselves in about 20 s |
| 5. Briefing | 1 | Built from stored records |
| 6. Privacy | 8 | Export, encrypted backup, hub account deleted, phone emptied, backup restored |

**31 of 31 checks passed in one uninterrupted run** on 24 December 2026. The run needs a quiet computer: the emulator's microphone drops sound under load, which failed the voice journey in earlier runs.

## Completed and tested

| Area | How it was tested |
|---|---|
| Records, sync, search, dates, money, task and reminder rules | 138 unit tests |
| Hub: accounts, separation of users, sync, files, limits, deletion | 44 tests against a real PostgreSQL |
| App core and hub together, with real models | 6 live tests, against the hub from source and in Docker |
| The six journeys above | Emulator, release build |
| Reading a Word file and a receipt photo with no hub | Emulator, by hand, airplane mode |
| Reminder arrives with the app closed, 2 s after its time; "Done" in the notification works | Emulator, by hand, once, exact alarms allowed |
| App lock, sharing text into the app, two-page camera scan, dark and light theme | Emulator, by hand, once each |
| Hub in Docker: image, database setup, all services healthy, not running as root | Started by following the deployment guide |
| Hub backup and restore | Carried out once on Docker: everything wiped, restored, a stored file came back identical |

## Works, but not fully tested

| Area | What is missing |
|---|---|
| AI entirely on the phone (transcription, search by meaning, answers) | Worked once on the emulator with 4 GB of memory: about 60 s each for a short recording and an answer. Speed on a phone is unknown. The small model often misses answers, and the app then shows passages |
| PowerPoint, Excel and HTML files | Tested on the hub, not through the app |
| Consent for an AI service outside the hub | Enforced and tested with a stand-in. No real provider was called |
| Screen reader | Labels are present. Nobody has walked through the app with TalkBack |
| CI | Three hub tests need the speech and language models and are skipped on GitHub (speech, silence, extraction). Run them with `scripts/test-hub.sh` on a computer that has the models |
| Signing with your own key | Set up in the build, never used |

## Partly done

- **iPhone.** The native part (text recognition, PDF pages, scanning, photo and audio conversion) is written, and the app is set up for iOS. On 24 December 2026 it was built on GitHub's Macs: the conversions passed their tests, and in a simulator the app started, showed its first screen, encrypted its database and kept its data out of iCloud backups. **It has never run on a real iPhone.** Beyond the first screen nothing was tried on iOS: not the six journeys, a hub connection, the scanner, recording or reminders.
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

- Two wrong answers in the evaluation were marked as matching their source. The check compares words and numbers. It does not understand the question.
- A planted instruction in a document can still become a *suggestion*. It has no effect unless someone accepts it.
- Whoever runs the hub can read its database.
- Original files on the phone rely on Android's own encryption.
- The APK is 289 MB, because it holds the AI engines for two kinds of processor. `bash scripts/android.sh release arm64-v8a` builds one for phones only; that smaller APK has not been built or tested yet.
- Seven moderate and two high advisories in npm packages, and one in Pillow, had no fix. [Security](docs/SECURITY.md) explains why they do not apply here.

## Next

See "Next" in the [implementation plan](docs/IMPLEMENTATION_PLAN.md). First: use it on a real phone.
