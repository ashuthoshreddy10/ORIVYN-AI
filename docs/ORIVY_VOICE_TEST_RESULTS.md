# Orivy Voice: test results

27 to 30 December 2026. **Nothing here was measured on a real phone.** In first use on a Galaxy A13 5G, on 28 December, the owner reports that it heard them at once and wrote the request down. The networks were measured on a computer, the app on Android emulators. Battery use, the range of a real microphone and real people's voices are open.

## The phrase

Measured on 29 December 2026 with a new benchmark (`wakeword/bench.py`): the same sounds for every version, in two halves. Everything was decided with the first half. The second half, with other voices, another television and other hours, was used once, at the end. The networks had never heard any of it. All numbers for finding the phrase come from **computer voices, on a computer**. Detail: [eval/wake-final.json](eval/wake-final.json).

A stronger version was trained in four rounds and compared. **It was not taken**, because it wakes by mistake more often, so build 5 carries the same networks as before.

### Calls that are missed, second half, normal level

310 calls in each row, by American and British voices and by four Indian ones, of which one (pratham) is hard for both.

| Situation | Missed by the networks in the app | Missed by the retrained ones |
|---|---|---|
| Quiet, near | 14 % (10 to 18) | 9 % |
| Very quiet voice | 16 % | 14 % |
| Echo of a room | 15 % | 15 % |
| Room, noise 10 dB below the voice | 25 % | 26 % |
| Room, noise 5 dB below | 33 % | 36 % |
| Room, music 10 dB below | 25 % | 25 % |
| Room, music 5 dB below | 41 % | 38 % |
| Television 15 dB below | 32 % | 24 % |
| Television 10 dB below | **48 %** | 34 % |
| Television 5 dB below | 73 % | 54 % |
| Television as loud as the voice | 92 % | 80 % |
| People talking 10 dB below | 34 % | 24 % |
| People talking 5 dB below | 50 % | 42 % |
| Cheap microphone | 28 % | 24 % |

In brackets, for the first row, the range in which the true value lies with 95 % certainty. It is about as wide in the others. The phrase is noticed 138 ms after its end (half of the calls), and 227 ms at the latest in 95 of 100.

**These numbers are worse than the 96 % and 91 % given here on 28 December.** The networks are the same. Then the levels had been chosen by looking at the same results. Now the voices took no part in any decision, so these numbers are the fairer ones.

### Waking by mistake, both halves together, normal level

Per hour of talk, television or music **without a pause**, which is much more than a normal day holds.

| Sound | Hours | Networks in the app | Retrained |
|---|---|---|---|
| English, read aloud | 5.4 | 7 times | 7 |
| English spoken by people from India | 2.2 | 1 | **5** |
| Hindi, read aloud | 1.3 | 3 | 1 |
| Telugu, read aloud | 1.4 | 2 | **5** |
| Meetings, English | 2.2 | 2 | 1 |
| Television | 3.0 | 0 | 2 |
| Music | 1.8 | 0 | 0 |
| **All** | 17.4 | **15 times, 0.9 an hour** | **21 times, 1.2 an hour** |

15 against 21 may be chance. But made strict enough to wake by mistake as rarely as the present ones (13 times), the retrained networks keep only their gain with a television and with people talking, and lose some with noise. More real voices from India are the way on; see `wakeword/README.md`.

Of short phrases made to sound alike ("hey Ivy", "hey already", or the phrase broken off), 7 % wake it, in both versions. A false wake opens the microphone for a few seconds, shows it, and ends by itself when no request follows. **This page said here that nothing is saved from it. That was wrong when people talk or a television runs:** until 30 December the app then answered what it heard and kept it as chats ([measured](ORIVY_VOICE_BACKGROUND_TEST.md)).

### Rounds of training

First half, normal level of each.

| Version | Missed: quiet | Television 10 dB | Cheap microphone | False wakes per hour |
|---|---|---|---|---|
| In the app | 7 % | 37 % | 14 % | 0.5 |
| 1: television, more Indian pronunciations | 3 % | 16 % | 9 % | 2.8 |
| 2: what fooled it is shown more often | 4 % | 24 % | 19 % | 1.2 |
| 3: the mean of 1 and 2, stricter level | 4 % | 26 % | 24 % | 0.6 |
| 4: cheap microphones, and the mean with 3 | 4 % | 25 % | 18 % | 0.5 |

On the first half round 4 was better almost everywhere at the same number of false wakes. The second half did not confirm that. That is why there are two.

### Work for the processor

1.5 % of one core of the development computer in the Kotlin version, for a sound in which the phrase comes every two seconds. In ordinary quiet the second network rests and it is about a third of that. The Kotlin engine gives the same numbers as the training, within 0.004, however the sound is cut up; the phrase is found as surely after 30 seconds of quiet as at once.

## Words and meaning

Now in a report of their own: [how well it understands English, Hindi and Telugu](ORIVY_VOICE_LANGUAGE_EVALUATION.md). In short: of requests spoken by computer voices that nobody had tuned the rules for, 54 % in English, 70 % in Hindi and 78 % in Telugu were done entirely right in a quiet room, against 47, 41 and 37 % in the version before. Of 340 recorded refusals none was taken for a yes; before, five were.

## Background sound through the whole pipeline

30 December. 17.4 hours of talk, meetings, music and a made-up television, from the wake phrase to the action, in a sandbox. In the hardest ways the app was woken or opened 1,042 times and only background was heard. The version before gave 2,384 to 2,387 answers there, read about 2,590 texts aloud and saved about 945 conversations. The new version: **0 answers, 0 spoken responses, 0 saved conversations, 0 actions.** Mistaken wakes are not fewer: 11 in 17.4 hours, 9 before. The new rules are in the code and **not yet in a build or on a phone**. Method, all numbers and limits: [background test](ORIVY_VOICE_BACKGROUND_TEST.md).

## The app on the emulator

Android 16, the finished release build, requests spoken by a Windows voice into the emulated microphone, words written down by Android's own recogniser on the phone (`scripts/device/orivy.py`).

| Check | Result |
|---|---|
| Nothing listens while it is turned off; Android shows its microphone sign while it is on | Passed |
| "Hey Orivy, remind me to call the bank tomorrow at 9 AM" becomes a task with its reminder | Passed |
| "Delete the bank task" asks first, and "cancel" keeps the task | Passed |
| A question about a saved note is answered with its source, and the source opens the note | Passed. Asked five times in a row: five right answers, 5.0 to 5.5 s after the recording began, which itself takes about 4 s |
| "Open the Brightwell invoice" | Passed: the right saved PDF is found and opened |
| From the home screen, with ORIVYN closed: "I spent 250 rupees on lunch" | Passed: ₹250.00, Lunch |
| With the screen off | Passed |
| The spoken reminder is really set | Android lists an alarm for the next day, 09:00 |
| It goes back to waiting after each request | Passed |
| Packets that leave the phone from the phrase to the finished task, counted by Android's firewall, no hub connected | 0 |
| A phone call | Listening pauses and comes back |
| The microphone permission is withdrawn | It stops and says so |
| The microphone is switched off in quick settings | It says so within seconds and recovers |
| The phone restarts | The notification says that it does not listen, about a minute after the start. Opening ORIVYN brings it back |
| ORIVYN as the phone's assistant | Android accepts it, the panel opens over the home screen |
| "Change it to ten AM" after a reminder for nine (28 December) | Passed: Android's alarm moves from 09:00 to 10:00 |
| "Cancel the bank reminder" | Passed: Android holds no alarm for it any more |
| No way to turn speech into words | Passed: the reason is still on the screen 15 seconds later, and it listens for the phrase again |
| The rules for Hindi and Telugu on the phone's JavaScript engine | 135 written sentences, each with the same result as in the unit tests |
| Waiting | 1.3 to 1.6 % of one core of the computer, 162 to 166 MB for the whole app |

### Build 5, 29 December

The rows above were run again with build 5, and these are new. Everything on the Android 16 emulator, release build.

| Check | Result |
|---|---|
| The battery saver is turned on, then off | Listening pauses, the notification says why, and it goes on afterwards |
| Android's deep sleep (doze) | It still hears the phrase and carries out the request |
| Ten minutes with the screen off, a request about every half minute | 18 of 18 heard; it never claimed to listen without a microphone; memory 88 to 97 MB |
| Android kills the app | Back after a second, and the next request was really heard, without opening ORIVYN, with and without the assistant role. The kill came seconds after use. After hours Android may decide differently |
| Restart, three times in a row | Says that it is off; opening ORIVYN brings it back |
| Notification compared with the real microphone, after opening ORIVYN twelve times | The same every time |
| "Interrupt" while it speaks | Silent within a second |
| A spoken "yes" after "Delete the task?" | Deleted, four of four. **No longer so since 30 December:** only the button deletes. Not run on an emulator since |
| As the phone's assistant, without listening in the background: leaving ORIVYN while it waits, and in the middle of a request | The microphone closes, both times |
| A request to the assistant's panel | Carried out |

**Two faults found by this run, both corrected:**

- With ORIVYN as the phone's assistant and listening in the background turned *off*, the microphone stayed open after ORIVYN was left, for as long as it was watched (45 s). This had been so since the first version of Orivy Voice. Without the assistant role it closed after 0.2 s.
- After a restart the notification once said "Not listening" although the microphone was on. The text was compared with an older one and not renewed. In another order it could have said "Listening" when nobody listened.

**What failed on the way.** The emulator swallows up to several seconds of sound, nearly always when the microphone has only just opened. In the complete runs 3 to 5 checks failed because of that, because the script then said a request twice (two tasks of the same name, and ORIVYN rightly asked which), or because of the order of its steps. Each was looked into and passed when it was repeated with its sound complete. There is no single run in which everything passed. The script now measures the loss of every request.

**How far to trust this.** The emulator's sound driver at times replaces up to several seconds of sound with silence. The script counts the gaps and says a request again when more than half a second was lost. While the computer was busy with something else, one phrase in the run was not heard. On the way the run found real faults, all corrected: amounts in words, "rupees" kept as the currency, a reason that was wrong when the microphone was switched off, and an empty strip on the assistant's panel.

### The 32-bit app, as for the Galaxy A13 5G

**Build 5, 29 December.** It installs over the version before and keeps what was saved. Speech reaches it ("I hear you"), it listens in the background with its notification, and the microphone closes when it is left. The phrase woke it in **12 of 24** calls, in every mode. Every call that was measured had gaps in its sound (0.1 to 0.3 s in a call of 1.7 s), because this emulator delivers it late, and the networks are the same as in the Android 16 app, which heard 18 of 18. So this says little about a phone, but a whole request from the phrase to the task was not seen in this build. The first 20 calls on the phone (row 1 of the [test plan](ORIVY_VOICE_RELIABILITY.md)) will show it.

**The version before, 27 and 28 December.** The finished phone file on Android 11, 32-bit. It installs over the version before. "Hey Orivy" is heard. That Android has no speech recogniser of its own that works on the phone, so Whisper writes the words down: right, but after **68 seconds**, because the emulator translates every ARM instruction. This says nothing about the time on a phone, only that a phone without its own recogniser will be slower than the 5 seconds above. For the test, the ARM libraries had to be unpacked by hand, because the emulator calls itself an x86 device first; a phone does not need that. The older everyday features: 13 of 13.

### The features from before

The whole older run (`journeys.py`, 17 parts, with a separate test hub): 56 of 58, plus `everyday` 13 of 13. Both failures were looked into and are not faults of the app. The search by day failed because the run went over midnight; repeated, all 8 passed. The recording failed because the emulator swallowed the sound: the same recording without gaps came out word for word, with 16.7 s of gaps as silence. Repeated, 11 of 12 passed; the twelfth wants a reminder, and the swallowed sound had left a task without a date.

## Not tested

- **A real phone and a real person's voice, beyond the first use above.** Distance, noise, a pocket, a car, Bluetooth.
- **Battery use.** An emulator cannot tell.
- Build 5 on the Galaxy A13 5G, and what Samsung's power saving does to the listening after hours. ORIVYN's settings say how to exempt it.
- Spoken requests in Hindi and Telugu through the whole app in one piece. The parts were measured one after the other: recogniser, then rules. Nobody who speaks these languages has checked them.
- **iPhone:** the app builds with it, now also with the Phase 3 code (run 52437501984 on GitHub, 29 December: tests, simulator and the file for a phone), starts in the simulator, and the phrase engine gives the numbers of the training on a Mac. Nobody has spoken to it. An optimised build of the engine needs 51 ms for 2.5 s of sound on that Mac (run 52305996999), and the test fails if it cannot keep up.
