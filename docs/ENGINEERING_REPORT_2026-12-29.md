# Engineering report, 29 December 2026

Where the seven parts of the work stand, with the evidence for each, and what is waiting for what. Branch `feat/voice-experience`, [pull request 2](https://github.com/ashuthoshreddy10/ORIVYN-AI/pull/2).

**In one sentence:** the training ended, all three speech models were measured, and **neither larger one meets the rule, so the current model stays** ([final benchmark](ORIVYN_FINAL_MODEL_BENCHMARK.md)); the new Android code is built and was tried on an emulator, **but on no phone, and no speaker of Hindi or Telugu has checked anything.**

## The seven parts

| # | Part | Built | Tested | Open |
|---|---|---|---|---|
| 1 | Comparison of three speech models | Yes | Self-test; no sentence or voice of the 736 recordings is among the 7518 sentences and 994 synthetic voices of the training, but **5 of the 736 were quiet background talk in it**; 120 further pieces of talk and noise share nothing; all three models measured on 856 recordings, 18:23 to 21:31 | Real people speaking requests |
| 2 | Voice interface | Yes, in the app and in the panel over other apps | 3 tests of what the screen is told; the Android code compiles; the panel over other apps 8 of 8 on an emulator | **No phone yet** |
| 3 | Safety | 189 tests | All pass, here and on GitHub | Real voices |
| 4 | Hindi and Telugu | More numbers, dates, times, orders; both in English letters | 79 lines of tests, and 10 new sentences on the speakers' sheet | **No speaker has checked anything** |
| 5 | Galaxy A13 test plan | Written | **Nothing carried out** | The phone |
| 6 | The app as a whole | No change this week outside of voice | 831 app tests. On the new build in an emulator: voice 14 of 14, everyday 13 of 13. The journeys with a hub last passed on 27 December, on an **older** build | The journeys with a hub on the new build |
| 7 | Changing the model, and going back | Yes | 3 tests with made-up files; rules compared with the heads of four real models | A real model in a running hub |

## The stages

| Stage | State | Waits for |
|---|---|---|
| 1 Training | **Ended** at 17:39 after six hours of computing and 2668 steps. Stopped three times (memory, twice the session) and went on from the last saved step. The checkpoint is sound | nothing |
| 2 Evaluation | **Done.** The larger model fails on time (166% slower, 10% allowed). The trained one fails on time (165%) and acted on 5 of 180 pieces of background sound, which is an automatic failure | nothing |
| 3 Voice interface | Panel over other apps corrected: it offered Yes and No for "Which one?" and now shows the names, "Delete" in place of "Yes", and "None of them". **Built, and tried on an emulator** | a phone |
| 4 Phone | [Plan](ORIVY_VOICE_DEVICE_TEST_PLAN.md) | the Galaxy A13 and its owner |
| 5 Languages | [Protocol](eval/voice-native-protocol.md), [sheet](eval/voice-native-check.md) with numbers, recordings of a phone can be counted as they are. Goals fixed beforehand. Native speakers get their own table | at least three speakers of each language |
| 6 Integration | GitHub on commit `b76c6e7`: hub tests (3 groups), hub image, app, audit all passed. **The Android job was skipped**: it runs on `main` only. Built here instead; hub tests with models passed | a merge into `main`, which is up to the owner |
| 7 Deployment | **Nothing deployed.** By the rule there is nothing to deploy. The present model was never touched | the owner, if anything is to change |

## The rule for choosing a model

It stands in [`wakeword/compare.json`](../wakeword/compare.json) and `verdict()` in `wakeword/compare.py`, committed in `b76c6e7` at 12:08 on 29 December, while the training was at step 270. The results of the present and of the larger **untrained** model were known by then, those of the trained one were not. **The rule has not been changed since.** All of it is needed:

1. no refusal taken as a yes
2. no noise carried out as an order
3. more requests understood than with the present model
4. at most half a point more wrong words for real Indian English and for other real English, each
5. at most a tenth slower, measured on a quiet computer in one part

Made stricter by the owner on the same day, before the trained model was measured: refusals may not be understood less often than now, and ordinary conversation counts like noise. The models take turns on every recording, so that heat does not favour one of them.

It was written here before the measuring that the fifth condition would probably fail for both larger models. It did: 3.5 s against 1.3 s. Using the larger untrained model all the same would be an exception to the rule, and a decision of the owner. The trained one also failed the second condition, and for that no exception is recommended.

## Found and corrected today

| Fault | Where |
|---|---|
| After a tap on No, words still being written down were carried out as a new order | `session.ts` |
| The question was read on after a tap; an old question stayed on the screen after closing | `session.ts` |
| "An hour and a half" in Hindi set a timer of five hours; half past ten at night became the morning | `orders.ts`, `dates.ts` |
| "Which one?" offered Yes and No, in the app and in the panel over other apps | `voice.tsx`, `Assistant.kt` |

## Limits that stay

- A call that cuts off a conversation closes the panel over other apps without a word. The app's own panel and the notification say why.
- "For ten minutes more" is not understood.
- The phone reaches the hub only while both are in the same network.
- Two of the four sets of test sentences were used to improve the rules. Only the third and fourth say something new.
- All spoken requests in the comparison are computer voices. The real recordings are read sentences.

## Record of checks

| Check, 29 December | Result |
|---|---|
| App tests, all but the live ones | 831 passed, 1 skipped (needs a running hub) |
| Types, style | clean |
| Safety tests alone | 189 passed |
| Hub tests for the speech model | 5 passed; style clean |
| Hub tests, all 56, with models | 54 passed in the first run. One needed AI servers that were switched off, and passed with them. One, the way back from a speech model, failed once because Windows refused to replace a file; it then passed 19 times in a row. Nothing was changed for it: the old list stays whole when this happens |
| App core against a development hub with real models (`npm run test:e2e`) | 6 passed, 1 skipped |
| Android build | done, for 32-bit and 64-bit phones and the emulator |
| Panel over other apps, emulator (`orivy.py panel`, new) | 8 of 8: "Which one?" offers both names and "None of them" but no Yes; a name only leads to "Delete …?"; No keeps the task; Delete removes only that one. The first run ended early: the panel waits nine seconds for an answer, and the check was slower |
| Voice, emulator (`orivy.py app change assistant`) | 14 of 14 on an empty app, and the assistant button 8 of 8. Before that 4 failed, because a second bank task was left from the panel check and ORIVYN rightly asked which one |
| Everyday, emulator (`journeys.py everyday`) | 13 of 13 |
| Journeys with a hub, emulator | **not repeated**: emulator and language model together do not fit into this computer's memory |
| Phone | **not done** |
| iPhone build | last on commit `9cd11be`. **Not done** on the new code |
