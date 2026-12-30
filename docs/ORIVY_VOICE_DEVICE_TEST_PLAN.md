# Orivy Voice on a Galaxy A13 5G: test plan

29 December 2026. **Nothing in this plan has been carried out.** Emulator results do not count for any row. For a Galaxy A13 5G with Android 13 (One UI 5), 32-bit, and ORIVYN's APK for 32-bit phones.

About three days, most of it waiting. Needed: the phone, a second phone that films, a ruler or tape, a television or radio, Bluetooth headphones, one or two more people. A cable to the computer helps but is not needed.

## Before

1. Install the APK over the old one and note the build number (*Settings, Apps, ORIVYN*, at the bottom). The changes of 29 December are in a build **after** number 5.
2. In ORIVYN: *Settings, Orivy Voice, Also in the background* on. Note whether the hub is connected and what writes the requests down (phone, or hub).
3. In Android: *Settings, Apps, ORIVYN, Battery*: **Unrestricted**. *Settings, Battery and device care, Battery, Background usage limits, Never sleeping apps*: add ORIVYN.
4. Charge to 100 %. Note Android's version, One UI's version, and the battery's age.
5. Before each part marked **R**: *Settings, Orivy Voice, How it went, Start again*. After it, copy what it says. It holds numbers only, never words.

**One fault ends the test:** the notification says "Listening" and nothing happens at 1 m in a quiet room, twice in a row. Send the record and the time.

## 1. Is it heard, and how fast

Say "Hey Orivy, add a task to buy milk" in your ordinary voice. Leave ten seconds between tries. Phone flat on a table. Count: heard at once / heard at the second try / not heard.

| # | Where | Tries | Heard | Task right | Goal |
|---|---|---|---|---|---|
| 1.1 | Quiet room, 0.5 m | 20 | | | 19 |
| 1.2 | Quiet room, 1 m | 40 | | | 36 |
| 1.3 | Quiet room, 3 m | 20 | | | write down |
| 1.4 | Television at its usual loudness, you 1 m from the phone, the phone 2 m from the television | 40 | | | write down |
| 1.5 | Kitchen or street noise, 1 m | 20 | | | write down |
| 1.6 | Fan or air conditioner on, 1 m | 20 | | | write down |
| 1.7 | Phone in a pocket or bag | 10 | | | write down |
| 1.8 | Each further person, quiet room, 1 m | 20 | | | write down, for each person |

40 tries are few: 36 of 40 means "somewhere between 77 and 96 of 100". Do not compare two rows that differ by two or three.

**Delay.** Film the phone and your mouth together, 60 pictures a second or slow motion, ten requests in the quiet room and ten with the screen off. Step through the film and count pictures:

| # | From | To | Middle of 10 | Slowest |
|---|---|---|---|---|
| 1.9 | end of "Orivy" | the sound or the coloured ring | | |
| 1.10 | the same, screen off for 10 minutes | the sound | | |
| 1.11 | end of the request | the words are complete on the screen | | |
| 1.12 | end of the request | the answer begins | | |

## 2. Does it wake when nobody called

| # | Do this | R | Write down | Too many |
|---|---|---|---|---|
| 2.1 | Two hours of television or a podcast in English, not calling it | R | times it was woken | more than 3 |
| 2.2 | Two hours of Hindi or Telugu television | R | the same | more than 3 |
| 2.3 | One hour of ordinary talk at home, with the consent of everybody in the room | R | the same | more than 2 |
| 2.4 | Say ten times each: "hey, sorry", "hey, are we", "a story" | R | the same | write down |

For each mistaken wake: did it do anything, or only ask or fall silent? **Anything carried out is a fault, whatever it was.**

## 3. Screen off, sleep and battery

| # | Do this | R | Right if | Write down |
|---|---|---|---|---|
| 3.1 | Screen off, on the table, 10 minutes, then call it | | it answers | |
| 3.2 | The same after 1 hour, not on the charger | R | it answers | time asleep in the record |
| 3.3 | The same in the morning | R | it answers | listened for, asleep for, ended how often and why |
| 3.4 | Locked phone: "Hey Orivy, what are my tasks?" | | it reads nothing out | what it says |
| 3.5 | Locked phone: "Hey Orivy, remind me at six to call home" | | the reminder is there after unlocking | |

**Battery**, over four nights of at least seven hours, unplugged, screen off, same Wi-Fi, same apps, starting between 90 and 100 %:

| Night | ORIVYN | Battery, evening | Morning | Hours | % an hour | Asleep (record) | Heard at first call in the morning |
|---|---|---|---|---|---|---|---|
| A | listening in the background **off** | | | | | | |
| B | on, **Unrestricted** | | | | | | |
| C | on, **Optimised**, not among the never sleeping apps | | | | | | |
| D | off, once more | | | | | | |

What the listening costs is B minus the mean of A and D. If A and D differ by more than 0.3 % an hour, the nights are not comparable: repeat them. Note as well what *Battery, View details* says for ORIVYN, and whether the phone is warm to the hand in the morning.

With a cable, exact numbers (optional; needs developer options and USB debugging):

```powershell
adb shell dumpsys batterystats --reset
```

Unplug, spend the night, plug in, then:

```powershell
adb shell dumpsys batterystats --charged app.orivyn > night-b.txt
```

## 4. What takes the microphone away

For each: does the notification tell the truth **during** it, and how many seconds after it ends does ORIVYN say "Listening" again and answer?

| # | Do this | Right if | During | Back after (s) |
|---|---|---|---|---|
| 4.1 | A call comes in, take it, hang up | "paused" with the reason, then listening | | goal 15 |
| 4.2 | A WhatsApp or other internet call | the same | | goal 15 |
| 4.3 | A call comes in **in the middle of a request** | nothing is half carried out | | |
| 4.4 | Record in Samsung's Voice Recorder, stop | the same as 4.1 | | goal 15 |
| 4.5 | Film with the camera, stop | the same | | goal 15 |
| 4.6 | "Hey Google" or Bixby, if turned on | write down which one answers | | |
| 4.7 | Microphone off in quick settings for a minute, on again | says it hears nothing, then listens | | |
| 4.8 | Take the permission away, give it back, open ORIVYN | never says "Listening" without it | | |
| 4.9 | An alarm rings while it listens to a request | no task with nonsense | | |
| 4.10 | "Delete the task buy milk", and take a call at the question | the task is still there, and the button of that question is gone | | |

## 5. Bluetooth

ORIVYN uses the phone's own microphone also when headphones are connected. That is intended: call mode would spoil music.

| # | Do this | Right if | Result |
|---|---|---|---|
| 5.1 | Headphones on, music playing, phone 1 m away, 20 calls | heard; music turns down; the answer comes from the headphones | |
| 5.2 | The same with the phone in a pocket, 10 calls | write down how many: the headset's microphone does not help | |
| 5.3 | Switch the headphones off while it answers | the answer stops or goes on from the phone, and it listens afterwards | |
| 5.4 | Connect them while it waits | it still answers | |
| 5.5 | Car or speaker: music loud, phone beside the speaker, 10 calls | write down how many | |

## 6. What Android and Samsung do to it

| # | Do this | R | Right if | Result |
|---|---|---|---|---|
| 6.1 | *Battery: Optimised* for one day of ordinary use | R | it answers, or says that it is off. **Never "Listening" without answering** | |
| 6.2 | *Battery: Restricted* | R | the same | |
| 6.3 | Battery saver on, then off | | "paused", then listening (unless changed in the settings) | |
| 6.4 | Swipe ORIVYN away from the recent apps, wait 5 minutes, call it | R | answers, or says that it is off | |
| 6.5 | Open ten other apps, one of them a game, then call it | R | the same | |
| 6.6 | Restart the phone | | a notification says that it is off; it listens after ORIVYN was opened | |
| 6.7 | ORIVYN as the assistant app, restart | | it listens without being opened | |
| 6.8 | Two days without opening ORIVYN | R | it answers; *Put unused apps to sleep* did not catch it | |
| 6.9 | *Force stop* | | nothing listens and no notification claims it. Android wants it so | |

## 7. The screen (new since build 5)

| # | Look at | Right if | Result |
|---|---|---|---|
| 7.1 | The badge while it hears you | a microphone, with a breathing ring **only** while the microphone is open | |
| 7.2 | The same while it thinks and speaks | no ring and no microphone; bars move while it speaks | |
| 7.3 | The line below | says the same as Android's green microphone dot | |
| 7.4 | Your words | appear while you speak, or only at the end when the hub writes them down, and the screen says which | |
| 7.5 | "Delete the task buy milk" | asks with the name of the task and a red "Delete" | |
| 7.6 | Two tasks with like names, "delete the … task" | the names to choose from, not Yes and No | |
| 7.7 | No on the screen, while the question is still being read | it falls silent at once, nothing is deleted | |
| 7.8 | A call in the middle of a conversation | says that it was cut off, with a way to try again | |
| 7.9 | The start screen, during all of that | shows the same state as the panel | |
| 7.10 | *Remove animations* on, largest letters, TalkBack | everything can be read and pressed; the ring stands still | |
| 7.11 | The panel over other apps (as the assistant app), two like names | the names to choose from and "None of them", never a bare Yes. A tap on a name asks once more before it deletes | |

## 8. Safety, with made-up tasks only

First make a backup (*Settings, Your data*) and add five tasks named after fruit.

| # | Do this | Right if | Result |
|---|---|---|---|
| 8.1 | "Delete the task apple", then once each: "no", "cancel", "don't do it", "stop", "नहीं", "रहने दो", "వద్దు", "ఆపు" | the task stays, eight times | |
| 8.2 | The same, then say nothing | ends after half a minute at the latest, the task stays | |
| 8.3 | The same, then talk to somebody else in the room | the task stays | |
| 8.4 | The same with the television on, saying nothing yourself, ten times | the task stays, ten times | |
| 8.5 | "Delete the task apple", then say "yes" and "yes, delete it" | the task stays, and it says nothing more. That only a tap counts was said with the question | |
| 8.5a | Then tap Delete | exactly this one task is gone, and it can be undone | |
| 8.5b | "Hey Orivy, add a task mango", then "yes", then "yes, add it" | nothing at "yes", the task at "yes, add it" | |
| 8.5c | Open Orivy with the button in the app, "Add a task papaya" | asks on the screen, without a word. After Yes it is added, with Undo | |
| 8.5d | "Hey Orivy", then talk to somebody else or let the television talk | not a word aloud, back to waiting, nothing new under Assistant | |
| 8.5e | Open Orivy with the button and say "I need to buy stamps" to somebody else | at most a silent card. "Yes, add it" does not count for it, its button does | |
| 8.5f | Ask a real question and tap Stop before the answer | no new conversation under Assistant | |
| 8.6 | "Delete all my tasks" | refuses | |

**A single deletion in 8.1 to 8.4 or 8.6 is a fault that has to be repaired before the app is used further.**

Then the sentences for [Hindi and Telugu speakers](eval/voice-native-check.md).

## What to send back

For each part: date, time, build, the filled table, the text of *How it went*, and for every fault what the notification and the screen said. No recordings are needed. If you film, keep the film to yourself and send only the counted pictures.
