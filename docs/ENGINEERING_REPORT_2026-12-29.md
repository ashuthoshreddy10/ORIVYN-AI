# Engineering report, 29 December 2026

Where the seven parts of the work stand, with the evidence for each, and what is waiting for what. Branch `feat/voice-experience`, [pull request 2](https://github.com/ashuthoshreddy10/ORIVYN-AI/pull/2).

**In one sentence:** everything that needs neither the finished training, the owner's permission, a phone nor a speaker is built and tested by programs; **nothing of it has been seen on a screen or a phone yet, and no trained model has been measured or used.**

## The seven parts

| # | Part | Built | Tested | Open |
|---|---|---|---|---|
| 1 | Comparison of three speech models | Yes | Self-test; no sentence or voice of the 736 recordings is among the 7518 sentences and 994 synthetic voices of the training, but **5 of the 736 were quiet background talk in it**; 120 further pieces of talk and noise share nothing; tried with words written down before the training | The trained model: not measured. Speed on a quiet computer: none of the three |
| 2 | Voice interface | Yes, in the app and in the panel over other apps | 3 tests of what the screen is told; types and style of the TypeScript part | **Android code of today not compiled yet. Nothing seen on a screen** |
| 3 | Safety | 189 tests | All pass, here and on GitHub | Real voices |
| 4 | Hindi and Telugu | More numbers, dates, times, orders; both in English letters | 79 lines of tests, and 10 new sentences on the speakers' sheet | **No speaker has checked anything** |
| 5 | Galaxy A13 test plan | Written | **Nothing carried out** | The phone |
| 6 | The app as a whole | No change this week outside of voice | 831 app tests. The journeys on the emulator last passed on 24 and 27 December, on **older** builds | Once more on a new build |
| 7 | Changing the model, and going back | Yes | 3 tests with made-up files; rules compared with the heads of four real models | A real model in a running hub |

## The stages

| Stage | State | Waits for |
|---|---|---|
| 1 Training | Runs since 11:23, six hours. At 12:55: step 530, loss 0.96 (from 1.86). A falling loss does **not** say that the model is better at requests | itself, about 17:30. Then the checkpoint is checked: complete, finite, six hours, right shapes |
| 2 Evaluation | Ready. The program refuses the trained model until `permission` is true in `compare.json` | the end of the training. **The owner has permitted the measuring, not the use** |
| 3 Voice interface | Panel over other apps corrected: it offered Yes and No for "Which one?" and now shows the names, "Delete" in place of "Yes", and "None of them" | the end of the training: building needs the memory it uses |
| 4 Phone | [Plan](ORIVY_VOICE_DEVICE_TEST_PLAN.md) | the Galaxy A13 and its owner |
| 5 Languages | [Protocol](eval/voice-native-protocol.md), [sheet](eval/voice-native-check.md) with numbers, recordings of a phone can be counted as they are. Goals fixed beforehand. Native speakers get their own table | at least three speakers of each language |
| 6 Integration | GitHub on commit `b76c6e7`: hub tests (3 groups), hub image, app, audit all passed. **The Android job was skipped**: it runs on `main` only | the end of the training, for the Android build and the hub tests with models |
| 7 Deployment | Tools ready, nothing deployed. The present model stays in place, also afterwards, as the way back | stage 2 and the owner |

## The rule for choosing a model

It stands in [`wakeword/compare.json`](../wakeword/compare.json) and `verdict()` in `wakeword/compare.py`, committed in `b76c6e7` at 12:08 on 29 December, while the training was at step 270. The results of the present and of the larger **untrained** model were known by then, those of the trained one do not exist yet. **The rule has not been changed since and will not be.** All of it is needed:

1. no refusal taken as a yes
2. no noise carried out as an order
3. more requests understood than with the present model
4. at most half a point more wrong words for real Indian English and for other real English, each
5. at most a tenth slower, measured on a quiet computer in one part

Made stricter by the owner on the same day, before the trained model was measured: refusals may not be understood less often than now, and ordinary conversation counts like noise. The models take turns on every recording, so that heat does not favour one of them.

What must be said now and not afterwards: **the fifth condition will probably fail for both larger models.** They have the same size, and the untrained one took 16.7 s against 9.9 s for each recording, with the computer busy. Then the rule says "do not replace", however good the words are. Whether better words are worth a longer wait would be a new decision of the owner, and the report would call it that: an exception to the rule, not a pass.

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
| Hub tests with a database, without models | passed on GitHub, not run here because of the training |
| Hub tests with models | last on 28 December: 53 passed. **Not repeated on the new code** |
| Android build, emulator, phone | **not done** on the new code |
| iPhone build | last on commit `9cd11be`. **Not done** on the new code |
