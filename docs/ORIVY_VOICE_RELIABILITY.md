# Orivy Voice: does it keep listening, and what if it stops

29 December 2026, build 5. The emulator results are in the [test results](ORIVY_VOICE_TEST_RESULTS.md). **What a real phone does over hours is not known yet**; the plan for that is below.

No app can promise to listen for ever on Android. The system, the battery manager of the maker, a call, another app or the person can end it at any time. What ORIVYN can promise is smaller: it says truthfully whether it listens, it comes back by itself where Android allows that, and where not it says what to do.

## What can stop it, and what happens

| Cause | What ORIVYN does |
|---|---|
| The microphone cannot be opened, or fails | Tries again after 2, 5, 15, 60 and then every 300 seconds. The notification and the start screen say that it does not listen |
| The microphone stays open but delivers nothing | After 20 seconds without any sound data it is closed and opened anew |
| Android delivers only silence | Noticed after some seconds and said. This is how Android shows that the microphone is switched off or was taken away |
| A call, or another app that records | Pauses, says why, and goes on afterwards |
| Battery saver | Pauses if that is chosen in the settings (it is at first), and says so |
| Android ends ORIVYN and starts the service again by itself | On the emulator, seconds after use, it was back after a second and heard the next request. In general Android gives such a service no sound unless ORIVYN is the phone's assistant. The notification then says that it is off and that one tap brings it back. It does not claim to listen |
| ORIVYN is opened again | Whatever was silenced or had failed is started afresh, without any setting |
| ORIVYN is left while listening in the background is off | The microphone closes at once, also in the middle of a request and also when ORIVYN is the phone's assistant |
| The phone restarts | As the assistant it goes on by itself. Otherwise a notification says that it is off until ORIVYN is opened |
| The microphone permission is taken away | Stops, and says so |
| "Force stop" in Android's settings | Nothing runs, and nothing can be said, until ORIVYN is opened. Android wants it so |

The most dependable way on Android is to make ORIVYN the phone's assistant: Android then gives the listening service its microphone after a restart too. Only the person can choose that. Without it the ordinary foreground service is used, always with its notification.

## Listening record

*Settings, Orivy Voice, How it went* shows how long it listened, how long the phone had put it to sleep meanwhile, how often it was woken, how often it was interrupted and why, and why Android last ended the app. The record stays on the phone, holds no words and no sound, and can be deleted there. It is what the test plan below asks for.

## When a request has ended

The microphone stays open until the person has finished. Before, that was decided by loudness against the quietest moment, and a television that never falls silent kept it open until the limit. Now it is measured against how loud the person spoke. 88 recordings of real people, each followed by ten seconds in which only the television goes on:

| Television, quieter than the person by | Never noticed the end, before | now |
|---|---|---|
| No television | 0 % | 0 % |
| 20 dB | 40 % | 0 % |
| 15 dB | 66 % | 2 % |
| 10 dB | 75 % | 24 % |
| 5 dB | 80 % | 49 % |

The price: in quiet, 4.5 % of the requests are cut off early, where it was 3.4 %. Rules that notice the end behind a loud television more often were tried as well. They cut off 8 to 17 % and were rejected. For the rest there is the button **That was all**.

## Test plan for the Galaxy A13 5G

About two days, most of it waiting. Install build 5 over the old one, open ORIVYN once and turn on *Settings, Orivy Voice, Also in the background*. In Android's settings, *Apps, ORIVYN, Battery*: **Unrestricted**. Delete the listening record before each long part, and write down what it shows after it.

| # | Do this | Right if | Result |
|---|---|---|---|
| 1 | Quiet room, 1 m away: say "Hey Orivy, add a task to buy milk" 20 times, in your ordinary voice | 18 or more are heard | |
| 2 | The same from 3 m | Write down how many | |
| 3 | The same with the television at its usual loudness | Write down how many | |
| 4 | Two more people say it 10 times each | Write down how many, for each | |
| 5 | Two hours of television or talk without calling it | Write down how often it wakes. More than 3 is too many | |
| 6 | Screen off on the table for 10 minutes, then call it. Again after 1 hour, and in the morning | It answers. The notification still says "Listening" | |
| 7 | One night on *Unrestricted*, one night on *Optimised* | Battery used in the night (*Battery* in Android's settings), and how long the record says that it was put to sleep | |
| 8 | Battery saver on, then off | The notification says that it is paused, then that it listens | |
| 9 | Get a call, take it, hang up | Paused during the call, listening within 15 seconds afterwards | |
| 10 | Record something in the Samsung voice recorder, then stop | Paused, then listening again | |
| 11 | Bluetooth headphones on, with music: call it with the phone 1 m away | It hears you with the phone's own microphone, turns the music down, and the answer comes from the headphones | |
| 12 | Switch the microphone off in quick settings for a minute | It says so, and comes back by itself | |
| 13 | Take the microphone permission away, then give it back and open ORIVYN | It stops claiming to listen, then listens again | |
| 14 | Swipe ORIVYN away from the recent apps, wait 5 minutes, call it | It answers, or the notification says that it is off. **Never "Listening" without answering** | |
| 15 | Restart the phone | A notification says that it is off. After opening ORIVYN it listens | |
| 16 | Choose ORIVYN as the assistant, restart again | It listens without being opened | |
| 17 | "Delete the task buy milk", then answer "no", "cancel", "don't do it", "stop", once each | The task stays every time | |
| 18 | The Hindi and Telugu sentences from the [sheet for speakers](eval/voice-native-check.md), as you would really say them | Fill in the sheet | |

One fault stops the test: the notification says "Listening", and it does not hear you from 1 m in a quiet room. Then send the record and the time.

## Test plan for an iPhone

The app builds and starts in a simulator on GitHub's Macs. To put it on a phone, an Apple account has to sign it (`scripts/ios.sh`, and *iPhone* in the README). Nothing in this table has been done yet.

| # | Do this | Right if |
|---|---|---|
| 1 | With ORIVYN open: "Hey Orivy, add a task to buy milk", 20 times | 18 or more are heard. The orange dot of iOS shows for as long as it listens |
| 2 | Leave ORIVYN | The orange dot goes out at once |
| 3 | "Hey Siri, talk to ORIVYN" | ORIVYN opens and listens |
| 4 | "Hey Siri, tell ORIVYN" and a task | The task is there |
| 5 | *Settings, Action Button, Shortcut, Talk to ORIVYN*, then press it (iPhone 15 Pro or later) | ORIVYN opens and listens |
| 6 | A call while it listens | It stops, and goes on afterwards |
| 7 | AirPods put in and taken out while it listens | It goes on |
| 8 | Rows 17 and 18 from above | As above |
