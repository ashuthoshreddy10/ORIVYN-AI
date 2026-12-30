# Orivy Voice: background sound through the whole pipeline

Hours in which nobody talks to the phone, through everything that a request goes through: wake phrase, end of speech, speech recognition, understanding, confirmation, action. **This page up to "Results" was written and committed before the first measurement.**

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
