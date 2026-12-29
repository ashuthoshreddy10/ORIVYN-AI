# The "Hey Orivy" networks

These scripts made `hey_orivy.bin`, which both apps carry. You need them only to improve the networks or to teach them another phrase. They run on an ordinary computer without a graphics card (about 6 GB of free memory, 40 GB of disk, a long evening).

There are two. A small one listens all the time and lets much through. Whenever it reacts, a larger one looks at the last second and a half again and decides.

| Script | Does |
|---|---|
| `say.py <voice> <split> <part> <count> <share>` | speaks the phrase and look-alikes with synthetic voices, from exact sounds, in the many ways people may say it. `in-<voice>` uses the r and v of Indian languages |
| `mix.py <part> <count> [voice] [share] [over a television] [cheap microphone]` | puts them into rooms, noise, music and other people's talk, and through cheap microphones: three-second examples |
| `bulk.py <part>` | turns hours of ordinary sound into features. Parts 0 to 2 are speech, meetings and music, 3 to 6 are television: people talking over music, in a room. 7 and 8 are Hindi, Telugu and English from India once more in other rooms |
| `feat.py`, `net.py` | the front end and the small network. `Wake.kt` and `Wake.swift` do the same |
| `train.py <steps> <out> [start from or -] [threads]` | trains the small network |
| `hard.py <start from> <out> <steps> [threads] [weight]` | goes on with it, and keeps searching the ordinary sound for what still fools it |
| `check.py <small> <out> <steps> [threads] [go on from]` | trains the larger network, only on moments at which the small one reacts. What fools it most is shown to it more often, and the running mean of the weights is kept |
| `test.py <small> <check> [full]` | measures both together on voices and recordings that were not used for training |
| `bench.py <choose or final> <out> <small> <check> [<small> <check> ...]` | **the benchmark.** Finds, misses, false wakes, delay, by noise, by voice and by level, for one or more pairs of networks on the same sound. Decide with `choose`. Run `final` once, at the end, for the numbers that are published: its voices take no part in any decision. `JOBS=4` needs about 5 GB of memory |
| `endpoint.py <small> <out>` | measures the rule that decides when a request has ended, on real recordings with a television behind them |
| `spoken.py speak, hear, join` | speaks the test requests of the app, lets the speech recognition write them down, and collects the result for `app/tests/voice-spoken.test.ts` |
| `sapitest.py <small> <check>` | the same on Windows' own voices, a synthesiser that is not in the training at all |
| `spoken.ps1 <folder>` | makes the recordings with Windows' voices, for `sapitest.py` and for `scripts/device/orivy.py` |
| `words.py <en, en-in, hi or te> <count> [given] [hint]` | measures the speech recognition of the hub on recordings of many people |
| `compare.py manifest, apart, run, report` | compares speech recognisers on the same recordings, by the rule in `compare.json`: [evaluation](../docs/ORIVY_VOICE_EVALUATION.md) |
| `export.py <small> <check> <model> <vectors>` | writes the model for the apps, and test vectors |

The weights of the networks in the app are in `weights/`: `small.pt` and `check.pt`. Go on from them, not from the beginning.

## Data

Put it in the folder you run the scripts in. Sources and licences are in [THIRD_PARTY_NOTICES](../THIRD_PARTY_NOTICES.md).

| Folder | Contents | For |
|---|---|---|
| `vits-piper-en_US-libritts_r-medium`, `vits-piper-en_GB-vctk-medium`, `kokoro-int8-multi-lang-v1_0` | voices, from the sherpa-onnx releases | training; other speakers of the same sets for testing |
| `vits-piper-te_IN-venkatesh-medium` | an Indian voice whose licence allows it | training |
| `vits-piper-hi_IN-*`, `vits-piper-ml_IN-meera-medium`, `vits-piper-te_IN-maya-medium` | Indian voices. Their licences do not allow every use, so **never train with them** | testing only |
| `LibriSpeech/test-clean`, in `more/`: `dev-other`, `test-other` and part of `train-clean-100`; `fl_*_dev`, `ami` without the four in `TEST_AMI`, three quarters of `musan/music` | speech, meetings, music | training |
| `LibriSpeech/dev-clean`, `fl_*_test`, the four AMI meetings, the last quarter of the music | the same kinds | testing |
| `vits-piper-te_IN-padmavathi-medium`; `arctic/`: CMU ARCTIC speakers aup, gka, slp, axb | an Indian voice, and real English from India | testing. The fifth speaker, ksp, is for training |
| `RIRS_NOISES` | rooms and noises | training |

Do not use recordings of ORIVYN's users.

## After a new model

1. `python export.py small.pt check.pt hey_orivy.bin vectors` and copy the model to `app/modules/orivyn-native/android/src/main/res/raw/` **and** `app/modules/orivyn-native/ios/`, the vectors to `app/modules/orivyn-native/wake-test/` as `sound.pcm` and `expected.json`.
2. Run the Kotlin test (`gradlew :orivyn-native:testDebugUnitTest`) and, on a Mac, `scripts/ios.sh test`. Both compare every number with the training.
3. Set the three levels in `app/src/lib/voice.ts` from what `test.py` prints, and update [the results](../docs/ORIVY_VOICE_TEST_RESULTS.md).

The vectors contain the phrase, spoken by a LibriTTS-R voice (CC BY 4.0) that is not in the training.

For another phrase, change `NAME`, `HEY` and `CLOSE` in `say.py`, and begin with `say.py`.
