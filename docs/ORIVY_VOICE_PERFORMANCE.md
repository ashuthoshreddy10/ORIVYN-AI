# Orivy Voice: speed, processor, memory

29 December 2026, build 5. **Measured on a computer and on emulators, not on a phone.** Battery use cannot be measured on an emulator at all. The numbers show that nothing is wasteful and that nothing grows; what they mean on a Galaxy A13 5G only the phone can tell (rows 6 and 7 of the [test plan](ORIVY_VOICE_RELIABILITY.md)).

## Waiting for the phrase

| | Value | How |
|---|---|---|
| Phrase noticed after its end | 138 ms (half of the calls), 227 ms at the latest in 95 of 100 | Networks on the computer, 310 calls in a quiet room |
| Processor, ordinary quiet | 0.87 and 0.93 % of one core of the computer, for the whole app | Android 16 emulator, two runs. On 28 December 1.3 to 1.6 %; the engine is the same, so this is how much the measurement varies |
| Processor, when the phrase comes every two seconds | 1.5 % of one core of the computer | Kotlin engine by itself. Then the second network works all the time |
| Swift engine | 51 ms for 2.5 s of sound | GitHub's Mac. From 28 December; the engine has not changed |
| Memory, whole app | 173 and 201 MB while it is open | Android 16 emulator |
| Memory after ten minutes with the screen off, 18 requests | 88 MB before, 97 MB after | Same. Another run than the row above, so only the difference between the two numbers counts |
| Size of both networks | 1.1 MB | File in the app |
| Processor woken | 12 times a second while waiting, 50 times during a request | From the code |

A phone's processor is several times slower than this computer's. Were it ten times slower, waiting would take about a tenth of one core. An open microphone also keeps the phone from sleeping deeply, whatever the networks cost. That is why listening can be limited to charging or to a lit screen.

## A request

| | Value | How |
|---|---|---|
| Silence that ends a request | 0.6, 0.9 or 1.5 s, as chosen | Setting |
| Answer to a question about a saved note, from the start of the recording | 5.0 to 5.5 s, of which about 4 s are the speaking | Android 16 emulator, Android's own recogniser, 28 December |
| "Interrupt" until the voice is silent | Under 1 s | Android 16 emulator |
| Microphone closed after leaving ORIVYN | 0.1 to 0.2 s | Android 16 emulator, four times |
| ORIVYN listens again after Android has killed it | Back after 1 s, and it heard the next request | Android 16 emulator, with and without the assistant role |

Whisper on the phone is slower than Android's recogniser, and how much slower on a real phone is unknown. On the 32-bit emulator, which translates every ARM instruction, one request took over a minute. That number says nothing about a phone.

## Not measured

- Battery, on any device.
- Everything above on a real phone.
- The time a spoken request takes through the hub over Wi-Fi.
- Whether hours of listening warm up the phone.

The listening record under *Settings, Orivy Voice, How it went* counts how long a phone listened, how often it was woken and how long it had been put to sleep. To repeat the measurements here: `python scripts/device/orivy.py cost long interrupt` and `wakeword/bench.py`.
