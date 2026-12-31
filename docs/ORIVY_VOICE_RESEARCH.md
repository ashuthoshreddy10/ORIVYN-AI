# Orivy Voice: research

December 2026. What was looked at before "Hey Orivy" was built, what was measured, and what was chosen. Everything marked *measured* was run on this project's computer; everything else is quoted from the source named next to it.

## What ORIVYN already had

| Need | Already there | Used for voice |
|---|---|---|
| Speech to text on the phone | `whisper.rn` with Whisper tiny or base | yes, straight from memory |
| Speech to text on the hub | Whisper base, and small models of their own for Hindi and Telugu | yes, through one new endpoint that stores nothing |
| Speaking | Android's and Apple's voices that work offline (`Voice.kt`, `Voice.swift`) | yes, with speed, choice of voice and a way to interrupt |
| Understanding | rules for dates, money and tasks in three languages, and an assistant that cites its sources | yes |
| Tasks, reminders, notes, expenses | one encrypted database with sync | yes; voice has no store of its own |
| Recorder | `expo-audio` on the recording screen | unchanged. Voice needs raw sound all the time, which it cannot give, so there is one more reader of the microphone, and the two never run together |

## Wake phrase engines

| Engine | "Hey Orivy" possible | Phones | Licence | Result |
|---|---|---|---|---|
| Picovoice Porcupine | typed in their console | Android, iOS | proprietary; needs a key that checks in, a custom phrase in an app needs a sales agreement ([FAQ](https://picovoice.ai/docs/faq/general/)) | **No.** ORIVYN must work without anyone's key, and nothing may be bought |
| openWakeWord | must be trained | Python; ports exist | code Apache-2.0, its ready phrase models CC BY-NC-SA 4.0 (not for commercial use) | **No.** Its base model needs ONNX or TensorFlow Lite on the phone |
| `msnilsen/openwakeword-android` | as above | Android | Apache-2.0 | **No.** 8 stars, last change March 2026, and the points above |
| LiveKit WakeWord 2.2 | must be trained | ONNX | Apache-2.0 | **No.** About 7 MB; training needs a graphics card this computer does not have, or an account |
| sherpa-onnx keyword spotting | any phrase, by its sounds | Android incl. 32-bit, iOS | Apache-2.0 | **Measured, not good enough**, see below. Adds about 20 MB |
| Android's own hotword detector | no | – | – | **No.** `AlwaysOnHotwordDetector` needs a sound model on a chip and is in effect for apps that come with the phone |
| A small network of our own | made for it | everything | ours | **Chosen** |

### Measured: sherpa-onnx

Its 3-million-parameter spotter with "Hey Orivy" given as sounds, on clean synthetic phrases by three speech synthesisers:

| Setting | Kokoro | LibriTTS-R | VCTK | All | False wakes in 0.56 h |
|---|---|---|---|---|---|
| most eager (0.05 / 3.0) | 63 of 81 | 113 of 142 | 69 of 130 | 69 % | 0 |
| 0.1 / 2.0 | 55 of 81 | 98 of 142 | 58 of 130 | 60 % | 0 |
| 0.25 / 1.0 | 46 of 81 | 76 of 142 | 38 of 130 | 45 % | 0 |

It takes 24.8 ms of processor time for each second of sound on this computer. A phrase that is missed three times in ten in perfect silence is not usable. (Its GigaSpeech model does not load in version 2.0.4, so there is no result for it.)

## Why our own network

A phrase that never changes needs little. A network of 65,000 numbers listens all the time. Alone it was not good enough: it found the phrase but also reacted to ordinary talk dozens of times an hour. So a second one of 222,000 numbers looks at the last second and a half again, only when the first reacts. Together they are 1.1 MB. That is small enough to run in some 200 lines of plain Kotlin and Swift, so the app gets **no new library, no key, no licence limit**, and it works on the 32-bit Galaxy A13 like anywhere else. The first network also says whether somebody is speaking, which is what ends a request. The price: it is only as good as its training and has to be measured honestly ([results](ORIVY_VOICE_TEST_RESULTS.md)). `WakeWordEngine` is an interface, so another engine can replace it.

Training uses only sources whose licences allow it (`wakeword/README.md`): synthetic voices from LibriTTS-R and VCTK (CC BY 4.0) and Kokoro (Apache-2.0), speech from LibriSpeech, FLEURS and AMI (CC BY 4.0), noise, music and rooms from MUSAN and OpenSLR 28. One Indian voice, the Telugu "venkatesh", has a licence that allows training. The other Indian voices are used **only for testing**. Nobody's recordings from ORIVYN are used.

## Android

- An app may use the microphone in the background only through a visible service of the type "microphone", started while the app is on the screen. Android 14 and newer refuse it otherwise. One exception matters here: the app that provides the phone's assistant ([background starts](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start)).
- `RoleManager.ROLE_ASSISTANT` cannot be requested by a dialog; the person picks the assistant in Android's settings. The role needs a `VoiceInteractionService`, a session service and a `RecognitionService`.
- That `RecognitionService` becomes the one for **all** apps. ORIVYN passes each request on, unread, to the recogniser that came with the phone, so that dictation elsewhere keeps working.
- From Android 13, `SpeechRecognizer.createOnDeviceSpeechRecognizer` recognises on the phone and accepts sound from the app, so the microphone is opened once.
- Since Android 10 only the assistant may bring a screen to the front from the background. In all other cases ORIVYN puts a notification there and says so.

## iPhone

- No app may wait for a phrase of its own in the background. ORIVYN does it only while it is open.
- Siri phrases must contain the name of the app: "Hey Siri, talk to ORIVYN". The same shortcut works on the Action Button and in Shortcuts.
- `SFSpeechRecognizer` can be told to work on the phone only; ORIVYN always does.
