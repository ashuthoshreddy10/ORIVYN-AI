# Orivy Voice: implementation plan

Written before the work, updated with where each step stands. "Tested" says how; what could not be tested is in [test results](ORIVY_VOICE_TEST_RESULTS.md) and [limits](ORIVY_VOICE_PLATFORM_LIMITATIONS.md).

| Step | Contents | Done when |
|---|---|---|
| 1. Core | states, session, times, intents, list of actions, rules, answers | every path has a unit test without a phone |
| 2. Wake phrase | training data, network, export, Kotlin and Swift engines | both engines give the numbers of the training; measured on unseen voices |
| 3. Android | ear, service, notification, assistant role, panel, recogniser that hands on | runs on an emulator: phrase, screen off, call, permission taken away |
| 4. Words | phone's recogniser, Whisper from memory, hub endpoint | each falls back to the next; the hub keeps nothing |
| 5. Screens | panel over every screen, settings with explanation, talk button in the assistant | shows only real states |
| 6. iPhone | ear, words on the phone, Siri shortcuts | builds and passes its engine test on a Mac |
| 7. Real phones | Galaxy A13, an iPhone | **open: needs the owner's phones** |

## Risks looked at in advance

- *It wakes by itself.* Measured per hour on read speech, meetings, music, Hindi and Telugu; three levels in the settings.
- *Battery.* The network is small, and the processor is woken 12 times a second instead of 100. An open microphone keeps the processor from sleeping all the same. Choices: only while charging, only with the screen on, pause with the battery saver.
- *Android ends the service.* The app says so in a notification when Android lets it know, and never claims to listen when it does not.
- *Something overheard changes data.* Class B asks when it was only mentioned; everything can be undone; class C always asks.
