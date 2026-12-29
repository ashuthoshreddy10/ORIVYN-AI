# Orivy Voice: what phones do not allow

## Android

| Situation | What happens |
|---|---|
| Phone restarted | As the assistant, listening can begin again by itself. Otherwise Android refuses the microphone until ORIVYN was opened once; a notification says so |
| ORIVYN force-stopped | Nothing runs until it is opened. No app may work around this |
| Android or the maker's battery manager ends the service | It may come back by itself, but Android gives a service that it started itself only silence, unless ORIVYN is the assistant. The notification then says that it is off, and opening ORIVYN once is enough. If the whole app is killed and not started again, no notification is possible. **Listening without end cannot be promised.** Allow unrestricted battery use, on Samsung also "Never sleeping apps" |
| A call, or another app that records | Paused, shown in the notification, and back afterwards |
| Microphone switched off in quick settings | Android treats it like another app taking the microphone, so ORIVYN says that it was one of the two, and goes on by itself afterwards. If a phone only delivers silence and says nothing, ORIVYN opens the microphone again after a few seconds, then says that it gives no sound, and tries again every 30 s. A microphone that hangs is opened anew after 20 s |
| Opening a screen while another app is in front | Only the assistant may. Otherwise a notification has to be tapped |
| Default assistant | Only the person can choose it, in Android's settings. Some makers hide or limit that page |
| Assistant key on Samsung | The side key may be fixed to Samsung's assistant; the swipe from the corner follows the chosen one |
| Phone's recogniser | Needs Android 13 and the language installed. Else Whisper or the hub. Some recognisers stop at the first pause; if the person goes on speaking, Whisper or the hub writes down the whole request instead |
| Hindi and Telugu without Android's recogniser and without a hub | **Not usable.** The Whisper models that fit on a phone get about one request in ten right ([measured](ORIVY_VOICE_LANGUAGE_EVALUATION.md)). The voice settings say so |
| 32-bit phones (Galaxy A13) | Phrase, words and all actions work. No language model on the phone; open questions need the hub, or show the matching passages |
| Bluetooth headsets | The phone's own microphone is used. ORIVYN does not switch a headset into call mode, which would spoil music |

## iPhone

| Situation | What happens |
|---|---|
| "Hey Orivy" while ORIVYN is not open, or the phone is locked | **Not possible.** iOS allows it to no app. "Hey Siri, talk to ORIVYN" opens it; a locked phone asks for unlocking first |
| Action Button, Shortcuts | Work with the two shortcuts "Talk to ORIVYN" and "Tell ORIVYN" |
| Telugu | Apple recognises it on the phone only where it says so; else the hub. The phone's Whisper models are not good enough for it |

## Everywhere

- The phrase is a sound, not a password. Someone else, a television, or a recording can say it. That is what the lock and the questions are for.
- ORIVYN does not press buttons in other apps, does not send messages or call by itself, and does not pay.
