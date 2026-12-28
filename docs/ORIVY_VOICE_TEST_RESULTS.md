# Orivy Voice: test results

27 December 2026. **Nothing here was measured on a real phone.** In first use on a Galaxy A13 5G, on 28 December, the owner reports that it heard them at once and wrote the request down. The networks were measured on a computer, the app on Android emulators. Battery use, the range of a real microphone and real people's voices are open.

## The phrase

The networks had never heard any of the voices or recordings below. The sensitivity levels were chosen by looking at these same results, so expect real use to be a little worse.

### How often it wakes when it should

Share of "Hey Orivy" found, spoken by speech synthesisers in many pronunciations and speeds. "Indian voices" are four (three Hindi, one Malayalam) from synthesisers that took no part in the training.

| Situation | English voices: only when sure | normal | easily | Indian voices: only when sure | normal | easily |
|---|---|---|---|---|---|---|
| Quiet, near | 95 % | 96 % | 97 % | 87 % | 91 % | 93 % |
| Very quiet voice | 90 % | 93 % | 95 % | 83 % | 87 % | 90 % |
| Echo of a room | 90 % | 94 % | 96 % | 83 % | 87 % | 88 % |
| Noise close to the voice's loudness (5 dB) | 78 % | 84 % | 88 % | 68 % | 73 % | 82 % |
| Music as close (5 dB) | 75 % | 82 % | 88 % | 60 % | 66 % | 72 % |
| Room and noise (10 dB) | 71 % | 80 % | 86 % | 65 % | 72 % | 78 % |
| Room and somebody else talking, as from a television (10 dB) | 50 % | 57 % | 67 % | 40 % | 47 % | 51 % |

One of the Indian voices (pratham) is found clearly less often, 79 % in quiet. Windows' two English voices: 30 of 30 phrases, 9 of 9 requests that begin with the phrase, and 0 of 9 requests without it woke it.

**With a television or another person talking, it misses about every second call.** Then the button is the better way.

### How often it wakes when it should not

Per hour of talk or music **without a pause**, which is much more than a normal day holds. 12.2 hours in all.

| Sound | Hours | Only when sure | Normal | Easily |
|---|---|---|---|---|
| English, read aloud | 5.3 | 0.9 | 1.3 | 3.8 |
| Meetings, English | 2.2 | 0.5 | 0.9 | 0.9 |
| Hindi, read aloud | 1.3 | 0.7 | 2.2 | 3.7 |
| Telugu, read aloud | 1.5 | 1.4 | 1.4 | 1.4 |
| Music | 1.8 | 0 | 0 | 0 |
| **All** | 12.2 | **0.7** | **1.2** | **2.4** |

With so few events each number is rough. Of short phrases made to sound alike ("hey Ivy", "hey already", "hey or be", or the phrase broken off), about 3 % wake it with English voices and 10 % with Indian ones. A false wake opens the microphone for a few seconds, shows it, and ends by itself when no request follows. Nothing is saved from it.

### What it took to get there

| Version | Found in quiet, English and Indian voices | False wakes per hour |
|---|---|---|
| One small network, first training | 97 %, 98 % | 10 to 61, depending on the sound |
| The same, trained against 35 hours of ordinary sound | 99 %, 99 % (passes the sound on to the second look) | about 28 |
| With a second, larger network | 93 %, 82 % | 1.5 to 6 |
| The second one trained with many more Indian pronunciations and artificially changed voices | 96 %, 91 % | 1.2 |

### Work for the processor

1.5 % of one core of the development computer in the Kotlin version, for a sound in which the phrase comes every two seconds. In ordinary quiet the second network rests and it is about a third of that. The Kotlin engine gives the same numbers as the training, within 0.004, however the sound is cut up; the phrase is found as surely after 30 seconds of quiet as at once.

## Speech to text on the hub

40 recordings each of many different people, evenly picked from public test sets (FLEURS for Hindi and Telugu, LibriSpeech for English). Whisper base for English, small models of their own for the other two. The range is where the true value lies with 95 % certainty for speech like this.

| Language | Words | Wrong words | Range | Wrong letters |
|---|---|---|---|---|
| English | 749 | 6 % | 4 to 8 % | 3 % |
| Hindi, language given | 940 | 18 % | 14 to 24 % | 9 % |
| Telugu, language given | 701 | 32 % | 26 to 38 % | 15 % |
| Hindi, language guessed | 940 | 19 % | 14 to 26 % | 11 % |
| Telugu, language guessed | 701 | 44 % | 33 to 55 % | 28 % |

Voice requests tell the hub the chosen language. The guess was wrong for 6 of 40 Telugu recordings and 2 of 40 Hindi ones; it still matters for recordings, whose language nobody chooses. These are long sentences from encyclopaedias, read aloud. Short requests should do better, but that was not measured. Telugu joins words, which makes this measure look worse than reading the text does. A minute of Hindi or Telugu took one and a half to two minutes on this computer while it was busy with other work.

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

In the run of 28 December three checks failed at first (the spoken task, the question before deleting, a request in the background). The emulator had lost sound, at least in the first two, and "at nine" was missing. Repeated on a fresh app, all passed.

**How far to trust this.** The emulator's sound driver at times replaces up to several seconds of sound with silence. The script counts the gaps and says a request again when more than half a second was lost. While the computer was busy with something else, one phrase in the run was not heard. On the way the run found real faults, all corrected: amounts in words, "rupees" kept as the currency, a reason that was wrong when the microphone was switched off, and an empty strip on the assistant's panel.

### The 32-bit app, as for the Galaxy A13 5G

The finished phone file on Android 11, 32-bit. It installs over the version before. "Hey Orivy" is heard. That Android has no speech recogniser of its own that works on the phone, so Whisper writes the words down: right, but after **68 seconds**, because the emulator translates every ARM instruction. This says nothing about the time on a phone, only that a phone without its own recogniser will be slower than the 5 seconds above. For the test, the ARM libraries had to be unpacked by hand, because the emulator calls itself an x86 device first; a phone does not need that. The older everyday features: 13 of 13.

### The features from before

The whole older run (`journeys.py`, 17 parts, with a separate test hub): 56 of 58, plus `everyday` 13 of 13. Both failures were looked into and are not faults of the app. The search by day failed because the run went over midnight; repeated, all 8 passed. The recording failed because the emulator swallowed the sound: the same recording without gaps came out word for word, with 16.7 s of gaps as silence. Repeated, 11 of 12 passed; the twelfth wants a reminder, and the swallowed sound had left a task without a date.

## Not tested

- **A real phone and a real person's voice, beyond the first use above.** Distance, noise, a pocket, a car, Bluetooth.
- **Battery use.** An emulator cannot tell.
- What Samsung's power saving does to the listening after hours. ORIVYN's settings say how to exempt it.
- Spoken requests in Hindi and Telugu through the whole app. The rules have unit tests, and the words were measured above. Nobody who speaks these languages has checked the rules, and everyday wordings will be missing. A task written in English letters is not found by its name in Hindi or Telugu letters ("Call the bank" by "बैंक").
- **iPhone:** the app builds with it (run 52191041590 on GitHub, 28 December), starts in the simulator, and the phrase engine gives the numbers of the training on a Mac. Nobody has spoken to it. An optimised build of the engine needs 51 ms for 2.5 s of sound on that Mac (run 52305996999), and the test fails if it cannot keep up.
