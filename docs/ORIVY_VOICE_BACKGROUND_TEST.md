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
