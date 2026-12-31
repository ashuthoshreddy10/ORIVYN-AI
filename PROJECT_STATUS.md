# Project status

Version 0.1.0, 29 December 2026. **Tested on Android emulators. In first use on one real phone, a Galaxy A13 5G, together with a hub.**

## In short

- The six main journeys work from start to end in the release build, together with a hub.
- Answers are useful but not perfect: 14 of 16 correct on questions written before the change and not looked at until the first run (13 before it). When the app is not sure, it quotes the closest passage instead of answering. See [AI evaluation](docs/AI_EVALUATION.md).
- The APK is signed with the owner's private key since the evening of 27 December. It is for your own use, not for a store.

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

**68 of 68 checks passed in one uninterrupted run** on 24 December 2026, on the final build. Earlier runs that day had failed: mostly mistakes in the test script, twice the emulator's microphone, and three times real faults, now fixed: recording (below), and controls that were too small or had no name. It passed again, 68 of 68, on the build for the first phone test the same evening. One run before that did not count: the emulator was short of memory and a message from Android covered the app.

**The phone-only APK without a hub: 9 of 9** (`journeys.py no_hub`, 24 December). That is the ARM file itself, run through the emulator's ARM translation with 4 GB of memory: a PDF read, three models downloaded, a recording transcribed, a question answered, no private text in the phone's log, everything there after a restart. React Native does not find ARM libraries on an x86 emulator, so they were unpacked for it by hand. A phone does not need that.

**32-bit phones** (25 December). The first try on a real phone, a Galaxy A13 5G, failed: its Android is 32-bit and the APK was not. The same error came up on a 32-bit Android 11 emulator, and the new APK installs there. On that emulator, without a hub: a PDF read, a recording transcribed, a question answered with the right passage, a restart, no private text in the log. The faster speech engine that a phone uses cannot run on that emulator; compiled from the same source, it transcribed the test recording without a mistake under another ARM emulator (QEMU). Expenses, reminders and all 21 screens were also gone through; the size check there counts selectable text as buttons, which Android 11 reports as such. The 68 checks with a hub were not repeated for 32-bit, nor on the build of 25 December.

**27 December, with the new features and models.** `everyday` (calendar, reading aloud, week, widget, Record button): 13 of 13 on Android 16, and 13 of 13 on Android 11 with the very APK for 32-bit phones. The older journeys with a hub: 58 of 59 in one run. The one that failed was the voice journey: the recording held only the first sentences. With the big language model running beside the emulator, its artificial microphone went silent, in one run completely. With less load the journey recorded, transcribed, suggested tasks and set the reminder, and ten recordings in a row started. The journeys ran a few hours before the last small changes (hub at a new address, a clearer message when no voice is installed, the widget's preview picture); after them, the unit, live and `everyday` tests ran again.

The runs need a quiet computer, because the emulator's microphone drops sound under load.

## Completed and tested

| Area | How it was tested |
|---|---|
| Records, sync, search, dates, money, task and reminder rules, the features added on 24 December, and voice | 832 unit tests, run on 29 December. One needs a running hub and is skipped without it |
| Hub: accounts, separation of users, sync, files, limits, deletion | 53 tests against a real PostgreSQL, and 3 new ones for choosing a speech model, which need none |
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

**Fixed on the evening of 24 December:** the library for AI on the phone wrote questions and passages to Android's system log, as token numbers. It now logs only how many. See [Security](docs/SECURITY.md).

## Added on 27 December

| Feature | How it was tested |
|---|---|
| Home screen widget: today's tasks, Record, Write | Emulator, Android 16 |
| Record button in quick settings | Emulator, Android 16 |
| Answers and notes read aloud, with the phone's own voices | Emulator, in English |
| Events of the phone's calendar in Today, Calendar and answers; read only when turned on | Unit tests, emulator |
| Your week: done, late, promised, coming up, with a Sunday notification if wanted | Unit tests, emulator |
| A hub that got a new address: enter it and stay signed in | Unit test only |
| Change the hub password in the app; reset it on the hub's computer | Hub tests, emulator, and the reset by hand in Docker |
| Daily backup of the hub, with its date in the app | In Docker: the backup of a hub in use restored with the same number of records, and a stored file came back identical |
| Own signing key, and moving to it: old app out, new app in, notes back from the hub | Emulator, 9 of 9 (`journeys.py new_key`) |
| Clashes in the days ahead, what others promised you, what you said you would do | Unit tests |
| Questions with several parts, answered part by part | 13 questions with the hub's model |
| Telugu and Hindi: dates, times, money, tasks, search, answers | 51 unit tests, 34 questions with the hub's model, a Hindi note on the emulator |
| Telugu and Hindi speech and photos, on the hub | 12 recorded sentences, one invented bill for each; tests with real files |

On iPhone, reading aloud and the calendar are part of the build but have not been tried. The widget and the Record button exist only on Android.

## Orivy Voice, added on 27 December, made more dependable on 28 and 29 December

Say "Hey Orivy" and then what you want. Off until you turn it on in *Settings, Orivy Voice*. **First use on a real phone, the Galaxy A13 5G, on 28 December: the owner reports that it heard them at once and wrote the request down.** Distance, noise, hours with the screen off and battery use are open. Every number is in the [results](docs/ORIVY_VOICE_TEST_RESULTS.md).

| Part | State |
|---|---|
| The phrase, heard on the phone by two small networks of our own | Measured on computer voices that were neither in the training nor used for any decision: **86 % found in a quiet room, 68 % with a quiet television, 52 % with a louder one**. 0.9 false wakes per hour of talk without a pause. A retrained version found more beside a television but woke more often by mistake, and was not taken. The 96 % given here before came from a kinder measurement of the same networks |
| Listening while ORIVYN is open, in the background, with the screen off and in deep sleep; pauses for the battery saver | Android 16 emulator, up to ten minutes. Hours on a real phone are open ([plan](docs/ORIVY_VOICE_DEVICE_TEST_PLAN.md)) |
| Stops, and says so, for a call, a withdrawn permission, a switched-off microphone and after a restart | Emulator |
| ORIVYN as the phone's assistant | Emulator: Android accepts it, and the panel opens over other apps |
| Tasks, reminders, notes, expenses, finding, opening and answers by voice; follow-ups, undo, "cancel", a question before every change since 30 December, and only the button, never a spoken yes, for deleting, calling and sending; never a payment | 934 unit tests, 290 of them for voice safety. The main ones by voice on the emulator, **before the new rules** |
| The same in Hindi and Telugu: adding, moving, finishing and deleting tasks, taking off reminders, expenses, notes, timers, opening, switching the listening off | Spoken by computer voices to the hub's recogniser: of requests nobody had tuned the rules for, 70 % in Hindi, 78 % in Telugu and 54 % in English were done entirely right. 340 refusals, none taken for a yes. **Not finished: no speaker of Hindi or Telugu has checked it** ([evaluation](docs/ORIVY_VOICE_LANGUAGE_EVALUATION.md)). It needs Android's recogniser or a hub; the small models on the phone are not enough |
| Words: the phone's own recogniser, else Whisper, else the hub if you allow it | Emulator for the first two, hub tests for the third |
| iPhone: "Hey Orivy" while ORIVYN is open, Siri, Action button | **Builds. The phrase engine gives the numbers of the training on a Mac. It needs 51 ms for 2.5 s of sound there. Never tried on a real iPhone** |

**Added on 29 December, while an English speech model was being trained. In a build since the evening and tried on an emulator, not on a phone:**

| Added | State |
|---|---|
| Voice panel: microphone badge that moves only while the microphone is really open, your words as they come, names to choose from, "Delete" in place of "Yes", what to do after an interruption. The start screen shows the same state | Unit tests, and on the emulator voice requests 14 of 14 |
| Hindi and Telugu: more numbers, dates and clock times, renaming, moving by an hour, finding a task that was written in another language, answers in the language of the request, and both languages in English letters | Unit tests. **No speaker has checked it.** "For ten minutes more" is not understood; names of screens and comparisons stay English |
| Safety tests, 189 on that day and 290 now. Three faults found and corrected: words written down after a tap on No were still carried out | [Safety tests](docs/ORIVY_VOICE_SAFETY_TESTS.md) |
| A fixed way to compare speech recognisers, with the rule for keeping one written down beforehand | Works, tried with words written down before the training. **Done: neither larger model meets the rule, so the current one stays.** Without training: 69 % of the requests (computer voices) right against 56 %, but 2.7 times as slow. After training here: 90 %, just as slow, and it acted on 5 of 180 pieces of background talk ([final benchmark](docs/ORIVYN_FINAL_MODEL_BENCHMARK.md)). **30 December: today's model, trained, does not meet the rule either.** 84 % of the requests, 26 % faster, no background acted on, but it left out 10 of 140 sentences of real people ([result](docs/ORIVY_VOICE_EVALUATION.md#the-next-try-result)). **Trained once more with the data put right: still no.** 83 % of the requests, 26 % faster, no background acted on, no sentence left out, but 2.5 to 3.7 points more wrong words in three of four groups of real people, where 0.5 is allowed ([result](docs/ORIVY_VOICE_EVALUATION.md#the-third-try-result)). **With only half of that training: closer, and still no.** 81 % of the requests, 25 % faster, but one of 630 background pieces acted on and 0.53 points more wrong words in one of six groups ([result](docs/ORIVY_VOICE_EVALUATION.md#the-fourth-try-result)). **Training is stopped since 30 December.** The higher speed came from the file format and not from the training. What comes instead, and why: [strategy review](docs/ORIVY_VOICE_STRATEGY_REVIEW.md) |
| Choosing another model for spoken requests on the hub, with checks and a way back | Tested with made-up files. No new model is in use ([guide](docs/ORIVY_MODEL_DEPLOYMENT.md)) |
| Test plan for the Galaxy A13 | Written, **nothing in it done** ([plan](docs/ORIVY_VOICE_DEVICE_TEST_PLAN.md)) |

The panel that opens over other apps offers the names too since the afternoon. That works on the emulator, 8 of 8: a name only leads to "Delete …?", and only Delete deletes. It closes by itself nine seconds after the question.

All of it, stage by stage, with evidence: [engineering report](docs/ENGINEERING_REPORT_2026-12-29.md). Waiting for people who speak Hindi or Telugu: the [evaluation with them](docs/eval/voice-native-protocol.md). Waiting for the phone: battery, distance, noise, Bluetooth, interruptions, delay.

A hub from before 27 December cannot write down spoken requests. The app then does it itself. Update the hub as in [Deployment](docs/DEPLOYMENT.md).

**Corrected on 30 December: it no longer answers what is not for it.** Hours of background sound showed that after a mistaken wake, or a tap on the microphone, the app answered whatever was said nearby, read it aloud, saved it as a chat and went on listening. Now a wake or a tap allows nothing by itself: only a request that is put to the phone is answered, every change asks first, a spoken yes has to name the change, and deleting, calling and sending need the button. In the [test](docs/ORIVY_VOICE_BACKGROUND_TEST.md) of 17.4 hours, with 1,042 forced mistaken wakes, it gave 0 answers, spoke 0 times, saved 0 conversations and did 0 things. It still *wakes* by mistake about as often as before. The price of the stricter yes: with the hub's model only 24 of 45 spoken agreements in English were understood in a quiet room, 12 of 45 with a television; the button always works. **In the code, not yet in a build and not tried on a phone.**

**Telugu recordings, checked on 30 December on 174 sentences nobody had looked at:** 65.6 % of the words are right today, and a quarter of the sentences lose words because the recogniser stops too early. Shorter pieces give 70.1 % and lose almost none, but need 58 % more time. Neither reaches the goal of 75 %. The hub is unchanged until the owner decides ([result](docs/ORIVY_VOICE_TELUGU_SEGMENTATION.md#results)).

**Corrected on 28 December, after an audit:** in Hindi and Telugu, everyday words for "cancel it" ("रद्द कर दो", "రద్దు చేయండి") counted as a yes, so a task was deleted that should have been kept. A moved task kept no exact reminder and could ring half an hour early. "Remind me before Netflix renews" made a task that never reminded; it now sets the reminder of the subscription, or asks when. "Cancel the bank reminder" is understood. Errors stay on the screen until they are closed.

**Corrected on 29 December:** as the phone's assistant, with listening in the background turned off, ORIVYN kept the microphone open after it was left. A notification could show an old state after a restart. A refusal that the recogniser cut short ("रद्द करो" to "करो") counted as a yes; now such a short answer is asked about again. How long it listens and what interrupts it is recorded on the phone, without words.

**Found on the way:** on phones, amounts with the currency as a word ("250 rupees") kept that word as the currency, so an expense from typed text could be refused by the hub. Corrected, also in what was saved before.

## Works, but not fully tested

| Area | What is missing |
|---|---|
| AI entirely on the phone (transcription, search by meaning, answers) | Works on the emulator with 4 GB of memory, also in the ARM file. Speed on a phone is unknown. The small model often misses answers, and the app then shows passages: of two easy questions about one invoice it answered one. With 2.5 GB the language model did not start, and the app said so |
| Consent for an AI service outside the hub | Enforced and tested with a stand-in. No real provider was called |
| Screen reader | Names and sizes of controls are checked automatically. Nobody has walked through the app with TalkBack |
| CI | Five hub tests need the models and are skipped on GitHub (speech, Hindi speech, a Telugu photo, silence, extraction). Run them with `scripts/test-hub.sh` on a computer that has the models |

## Partly done

- **iPhone.** The native part (text recognition, PDF pages, scanning, photo and audio conversion) is written, and the app is set up for iOS. On 24 December 2026 it was built on GitHub's Macs: the conversions passed their tests, and in a simulator the app started, showed its first screen, encrypted its database and kept its data out of iCloud backups. **It has never run on a real iPhone.** Beyond the first screen nothing was tried on iOS: not the six journeys, a hub connection, the scanner, recording or reminders. The features added on 24 December are in the [build of commit 73328ef](https://github.com/ashuthoshreddy10/ORIVYN-AI/actions/runs/51570862344) (25 MB, unsigned), but none of them was tried on iOS, including playing a recording while the iPhone is switched to silent.
- **Languages.** English, Telugu and Hindi. Speech, photos and search by meaning in Telugu and Hindi need a hub; on the phone alone, search goes by words. The app's own texts are in English. Nobody who speaks them has checked the rules yet. Telugu or Hindi written in English letters is understood only for common voice requests.
- **Reminders without permission for exact alarms** can come up to an hour late. The app says so.

## Blocked from outside

| Needs | For |
|---|---|
| More time on real Android phones | Speed, battery, memory, reminders and "Hey Orivy" under each maker's power saving, and how well it hears real people |
| An iPhone and an Apple ID to sign the app | Trying the iPhone app. See [Deployment](docs/DEPLOYMENT.md#iphone-app) |
| A store account | Publishing |
| Real receipts, letters and voices, with their owners' consent | An evaluation that means more |
| An independent reviewer | A security review. None has been done |

## Known limits

- **Blocks production until it is reviewed, merged and installed:** text of a deleted note could stay on the hub, when a phone that did not know of the deletion still sent it. Corrected on 31 December and tested with old and new versions together and with phones whose clocks are wrong by years, on test databases only, not on a phone. Words that someone writes in a note after it was deleted elsewhere are now kept aside on that phone until they decide. Hubs and phones in use still have the older version. [What happens to a deleted note, and what does not](docs/SECURITY.md#what-happens-to-a-deleted-note).
- **Until it is reviewed, merged and installed:** whoever has a copy of the database can test guesses for names and short details, also deleted ones, because their ids are bare hashes. Corrected on 31 December with a secret key for each account. Tested with the versions before and after it together, restored backups, and an update on an Android emulator and on a Galaxy A13 5G, with a test app and a test hub ([what is still open there](docs/KEYED_IDS_PHONE_TEST.md)). **Not to be given to iPhones** until the update and the key in the Keychain have been tested on a real one. Backups from before keep the old ids until they are deleted. [How it works, and what it does not protect](docs/SECURITY.md#ids-that-are-calculated-from-words).
- Editing a note takes back "Wrong" and "Correct" on its details. Found on a Galaxy A13 on 31 December and corrected the same day; the app in use still does it. Marks that were lost do not come back.
- An answer can still be wrong. In the final version none of 92 was wrong and marked as checked, but most of those questions were known during the work, so expect worse with your own material. The price of care: more quoted passages instead of answers, and about 2 s more per question.
- A planted instruction in a document can still become a *suggestion*. It has no effect unless someone accepts it.
- On a phone with a 32-bit Android there is no search by meaning and no written answer without a hub. The app says so and shows the matching passages.
- On Android 11 and older with the three-button bar, its buttons are hard to see in the light theme.
- Whoever runs the hub can read its database.
- Original files on the phone rely on Android's own encryption.
- The APK for phones is 200 MB, most of it AI engines for different processors. The one for 32-bit phones is 64 MB. The one for all of these and emulators is 324 MB.
- Seven moderate and two high advisories in npm packages, and one in Pillow, had no fix. [Security](docs/SECURITY.md) explains why they do not apply here.

## Next

See "Next" in the [implementation plan](docs/IMPLEMENTATION_PLAN.md). First: more use on real phones.
