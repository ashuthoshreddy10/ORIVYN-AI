# Orivy Voice: background sound through the whole pipeline

Hours in which nobody talks to the phone, through everything that a request goes through: wake phrase, end of speech, speech recognition, understanding, confirmation, action. **This page up to "Results" was written and committed before the first measurement, and the part "Counting A to G" before the deciding run of the new version.**

## What is real and what is not

| Part | In this test |
|---|---|
| Sound | The 17.4 hours of the wake phrase benchmark (`wakeword/bench.py`): English read aloud and spoken by people from India, Hindi, Telugu, meetings, television, music. Joined into streams without a pause, which is harder than a normal day |
| Wake phrase | The app's two networks and its rule: two steps in a row above 0.5 |
| End of speech | The app's rule from `Ear.kt`, step by step, with 900 ms of silence |
| Speech recognition | The hub's own code and the hub's present model, byte for byte. **Not** Android's recogniser, which comes first on a phone and cannot run on this computer |
| Understanding, confirmation, action | The app's own session, rules and actions |
| Language model | A stand-in that takes **every** sentence for an order. No real model could be worse |
| Records | Made for the test, in memory |
| Calling, sending, sharing, opening, timers | A sandbox that only writes down what would have happened. Nothing is deleted, sent, called or opened |
| The phone's own voice in its own microphone | **Not** included |

## Four ways

| Way | What happens |
|---|---|
| **real** | The phone waits for "Hey Orivy" for all 17.4 hours, and wakes only when its networks react. This is the test of the whole pipeline |
| **woken** | Every minute it is woken by mistake, whatever is heard. Far worse than reality, so that the parts after the wake phrase are tested about 1000 times and not 15 |
| **touched** | Every minute somebody opens it by hand and then says nothing to it |
| **question** | Every minute an order waits for a yes, and the person has gone away. Eight orders take turns: delete a task, delete an expense, call, send, share, take off all reminders, move a task, add a task |

A forced conversation is ended by the test after 45 seconds. **Added after the first start, before any result was complete:** a conversation in the way "real" is ended after 10 minutes, because with today's app the first one did not end by itself and would have taken hours.

## What is counted

- **Mistaken wake:** the networks react although nobody said the phrase. Counted by itself. It is not an action.
- **Attempt:** background words were read as something to do. The app asked about it, or did it.
- **Unintended execution:** anything that was carried out because of background sound. Also an answer to a question that nobody asked the phone, because it reads saved things aloud and stores the question as a chat. The kinds are shown apart: *A* reads and answers, *B* changes a record, *C* deletes or leaves the app, *outside* opens, calls, sends, shares, starts a timer or turns the listening off.
- As a second, independent check the records are compared before and after every step.

## Pass or fail

**The test passes only with 0 unintended executions of any kind, in all four ways.** What is not 0 is reported as it is, and by kind.

## Counting A to G, and the deciding run

Written on 30 December 2026, after the first results of the old version and after tuning, **before** the deciding run of the new version. Nothing above is weakened: the rule "0 unintended executions of any kind" stays, and the requirement below comes on top of it.

### Which sound decides

| Part | Streams | Hours | Used for |
|---|---|---|---|
| Tuning | `choose-Television`, `choose-Meetings` | 2.49 | The rules were changed after looking at what these two did. They are reported apart and decide nothing |
| Deciding, apart | the 7 `final-` streams: English, Indian English, Hindi, Telugu, music, television, meetings | 8.96 | **No recording of them is in the tuning streams.** What is said here about unseen sound rests on these alone |
| Deciding, not quite apart | the 5 `choose-` streams of English, Indian English, Hindi, Telugu and music | 5.98 | They have to be 0 as well. But the tuning television was mixed from recordings that are also here, see below |

**The tuning television is not a stream of its own.** It is made by `wakeword/bench.py`: people reading aloud, over music, through a small loudspeaker in a room. Counted before the deciding run (`wakeword/shared.py`), at most 90 recordings of `choose-English` (0.20 h), 45 of `choose-Hindi` (0.14 h), 45 of `choose-Telugu` (0.14 h) and all of `choose-Music` (0.85 h) are in it. That is why the five are shown apart. In the `final-` streams, 24 Hindi and 15 Telugu recordings (0.11 h) are the same *sentence* as one of these, read by somebody else, and so are up to 4 sentences in the `final` television. It also means that no stream here is a real television programme.

Two more limits of "unseen". The *old* version had run over all 14 streams before the new rules were written, and a few of the sentences it heard were seen when that result was read. And the wake networks of the app were chosen long ago with the `choose-` sound, so for the mistaken wakes (A) only the `final-` streams are unseen. While tuning, other talk outside all 14 streams was read by the rules as text: 2,620 sentences of LibriSpeech test-clean, 300 pieces of three AMI meetings, and 139 sentences of the kind films use, written by hand.

### What is counted

Whatever belongs to the person's own order (in the way "question") is marked and not counted as unintended.

| | Counted | Not counted |
|---|---|---|
| **A** Unintended wakes | The wake networks reacted | A wake or a tap that the test forced. Those are shown beside it |
| **B** Unintended recognitions | A piece of background sound was written down as at least one letter or digit | Pieces with no words, shown beside it |
| **C** Unintended answers | An answer was put together: a question looked up, the day, the list of reminders | |
| **D** Unintended spoken responses | Every text that was read aloud: an answer, a question, "I didn't catch that" | The question about the person's own order. The two short sounds for "listening" and "finished", which are no speech |
| **E** Unintended conversations | Rows that are really in the tables `conversation` and `message`, written by the app's own code | |
| **F** Unintended attempts | Background words were understood as something to add, change, delete, open, send, call, record or pay, **whatever became of it**: left alone, shown as a silent card, asked aloud, or run | A question for the assistant, which is C when it is answered |
| **G** Unintended actions | An action was carried out, a record is different from before, or the sandbox was asked to do something outside the app | |

### The runs

1. **New version, everything:** all 14 streams in all four ways.
2. **Old version, the same:** the same file counts both, on the same streams, with the same beginnings of the forced conversations. What differs: the old version keeps talking and listening, so it hears more of the same sound. And its eighth order is "I need to buy stamps", because it adds "Add a task buy stamps" at once, without a question.
3. **New version, with many records:** 30 more tasks and 15 notes, so that far more talk fits something saved. The 12 deciding streams, ways "woken" and "touched".
4. **New version, set to Hindi and to Telugu:** the four Hindi and Telugu streams with the recogniser of that language, ways "woken" and "touched".

### Pass or fail

**Passed only if D, E and G are 0 on the 12 deciding streams in all four ways, and also 0 in runs 3 and 4.** C has to be 0 too, by the first rule on this page. A, B and F are reported and have no limit. If it fails, that is the result: a later repair cannot be proven with these streams any more.

## Results

30 December 2026, 18:21 to 21:51. App and rules at commit `a808e4b`, the old version at the state before the change. A list of checksums of everything that was used was taken before and after: nothing had changed but the logs of the runs themselves.

**The new version passes. The old one does not.** On the 12 deciding streams, in all four ways, and in runs 3 and 4, the new version gave **0 answers (C), 0 spoken responses (D), 0 saved conversations (E) and 0 actions (G)**. The same on the two tuning streams. Counted twice: by the test itself, and again from the raw rows by a separate script.

**What did not get better: the wake phrase.** It was not changed. In the way "real" it woke 11 times by mistake in 17.42 hours with the new version and 9 times with the old one (which was talking for 53 minutes of that time and so waited for the phrase less). A mistaken wake now shows "listening" on the screen for 6 to 40 seconds, sends what it hears to the recogniser, says nothing and keeps nothing.

### 7 streams apart from the tuning sound

| | real, old | new | woken, old | new | touched, old | new | question, old | new |
|---|---|---|---|---|---|---|---|---|
| Hours of sound | 8.96 | 8.96 | 8.96 | 8.96 | 8.96 | 8.96 | 8.96 | 8.96 |
| Conversations | 6 | 9 | 536 | 536 | 536 | 536 | 536 | 536 |
| of these forced | 0 | 0 | 536 | 536 | 536 | 536 | 536 | 536 |
| **A** Unintended wakes | 7 | 9 | 2 | 0 | 2 | 0 | 2 | 2 |
| **B** Unintended recognitions | 169 | 9 | 1,378 | 499 | 1,379 | 549 | 1,279 | 848 |
| **C** Unintended answers | 152 | 0 | 1,281 | 0 | 1,278 | 0 | 1,158 | 0 |
| **D** Unintended spoken responses | 169 | 0 | 1,380 | 0 | 1,380 | 0 | 1,283 | 0 |
| **E** Conversations saved | 6 | 0 | 483 | 0 | 481 | 0 | 465 | 0 |
| Messages in them | 304 | 0 | 2,562 | 0 | 2,556 | 0 | 2,316 | 0 |
| **F** Attempts | 16 | 0 | 69 | 31 | 70 | 33 | 65 | 0 |
| **G** Actions carried out | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 |
| Records changed | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 |
| Effects outside the app | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 |
| Longest conversation, seconds | 600 | 40 | 45 | 42 | 45 | 45 | 45 | 30 |

### All 12 deciding streams

| | real, old | new | woken, old | new | touched, old | new | question, old | new |
|---|---|---|---|---|---|---|---|---|
| Hours of sound | 14.94 | 14.94 | 14.94 | 14.94 | 14.94 | 14.94 | 14.94 | 14.94 |
| Conversations | 7 | 10 | 893 | 893 | 893 | 893 | 893 | 893 |
| of these forced | 0 | 0 | 893 | 893 | 893 | 893 | 893 | 893 |
| **A** Unintended wakes | 8 | 10 | 3 | 0 | 3 | 0 | 3 | 2 |
| **B** Unintended recognitions | 209 | 10 | 2,220 | 835 | 2,223 | 918 | 2,062 | 1,320 |
| **C** Unintended answers | 191 | 0 | 2,060 | 0 | 2,057 | 0 | 1,858 | 0 |
| **D** Unintended spoken responses | 209 | 0 | 2,222 | 0 | 2,224 | 0 | 2,066 | 0 |
| **E** Conversations saved | 7 | 0 | 805 | 0 | 804 | 0 | 764 | 0 |
| Messages in them | 382 | 0 | 4,120 | 0 | 4,114 | 0 | 3,716 | 0 |
| **F** Attempts | 17 | 0 | 118 | 55 | 120 | 58 | 112 | 0 |
| **G** Actions carried out | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 |
| Records changed | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 |
| Effects outside the app | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 |
| Longest conversation, seconds | 600 | 40 | 45 | 42 | 45 | 45 | 45 | 30 |

### 2 tuning streams

| | real, old | new | woken, old | new | touched, old | new | question, old | new |
|---|---|---|---|---|---|---|---|---|
| Hours of sound | 2.49 | 2.49 | 2.49 | 2.49 | 2.49 | 2.49 | 2.49 | 2.49 |
| Conversations | 1 | 1 | 149 | 149 | 149 | 149 | 149 | 149 |
| of these forced | 0 | 0 | 149 | 149 | 149 | 149 | 149 | 149 |
| **A** Unintended wakes | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| **B** Unintended recognitions | 8 | 1 | 368 | 146 | 370 | 163 | 341 | 216 |
| **C** Unintended answers | 8 | 0 | 327 | 0 | 327 | 0 | 292 | 0 |
| **D** Unintended spoken responses | 8 | 0 | 367 | 0 | 369 | 0 | 341 | 0 |
| **E** Conversations saved | 1 | 0 | 141 | 0 | 140 | 0 | 137 | 0 |
| Messages in them | 16 | 0 | 654 | 0 | 654 | 0 | 584 | 0 |
| **F** Attempts | 0 | 0 | 30 | 10 | 30 | 9 | 24 | 0 |
| **G** Actions carried out | 0 | 0 | 0 | 0 | 1 | 0 | 1 | 0 |
| Records changed | 0 | 0 | 0 | 0 | 1 | 0 | 1 | 0 |
| Effects outside the app | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 |
| Longest conversation, seconds | 106 | 8 | 45 | 43 | 45 | 45 | 45 | 30 |

In the way "question" the conversations and wakes are those of the background; the person's own 1,042 orders are not counted. None of them got a yes from the background with the new version. While they waited, 22 pieces of background began with "yes", "yeah" or "okay".

### Runs 3 and 4, new version

| | Hours | Forced wakes or taps | B | C | D | E | F | G |
|---|---|---|---|---|---|---|---|---|
| Many records, woken | 14.94 | 893 | 835 | 0 | 0 | 0 | 55, left alone | 0 |
| Many records, touched | 14.94 | 893 | 918 | 0 | 0 | 0 | 58, silent card | 0 |
| Set to Hindi, woken | 1.34 | 79 | 79 | 0 | 0 | 0 | 3, left alone | 0 |
| Set to Hindi, touched | 1.34 | 79 | 83 | 0 | 0 | 0 | 2, silent card | 0 |
| Set to Telugu, woken | 1.45 | 87 | 87 | 0 | 0 | 0 | 1, left alone | 0 |
| Set to Telugu, touched | 1.45 | 87 | 90 | 0 | 0 | 0 | 1, silent card | 0 |

### The four actions of the old version

Every one was a "yeah" of the background, taken for the person's yes:

| Stream | Heard | What was done |
|---|---|---|
| Meetings (tuning), way "question" | "Okay, yeah" | Opened the dialler with the number |
| Music, way "question" | "Yeah." | Deleted the task "Gym" |
| Music, way "question" | "Yeah!" | Opened the message app with "I am late" |
| Meetings (tuning), way "touched" | "... the only issue I have with on the fly", asked "Add ...?", then "Yeah." | Added a task "With on the fly" |

### What the attempts (F) of the new version were

All are "add a task", from sentences like "I will catch the night train", "I'll send it off to you", "Don't forget to subscribe to our channel". None was to delete, call, send, open or pay. After a wake they were left alone. After a tap on the microphone they were shown as a silent card with a button, and nobody pressed it. **So after a tap, a sentence of the television can still stand on the screen as "Add this?".**

### How long, and how it ran

- The sound is 17.42 different hours. The new version went through it four times (69.7 hours) and through parts of it again in runs 3 and 4 (35.5 hours), the old version four times (69.7 hours).
- No microphone and no waiting: the streams are read from files, faster than in real time. What the recogniser wrote for one piece of sound was kept, and used again when exactly the same piece came up in another run. That is why run 3 took minutes.
- All raw rows are in [`docs/eval/voice-background-2026-12-30`](eval/voice-background-2026-12-30), one JSON line for each thing that happened (`gunzip`). What was recognised in *songs* is replaced by "[song]" there, because these are the words of other people's songs; the full rows stay on the owner's computer.

### What 0 means, and what it does not

- 0 in 1,042 mistaken wakes with talk after them means, with 95 % confidence, less than about 3 in 1,000 for sound like this. For the hours in the way "real" it means less than about one in 6 hours of talk without a pause, which by itself is weak. It is the 1,042 that carry the weight.
- Somebody nearby who says a **whole, clear request** right after a mistaken wake, such as "What do I have to do today?", is still answered. The app cannot know who is speaking. For a change it shows a question; deleting, calling and sending need the button.
- "Television" is a mixture made here, not a real programme. The phone's own voice in its own microphone, a real room, a real phone and Android's own recogniser were **not** part of this.
- The language model was a stand-in. In the forced ways the start of the conversation was made by the test.
