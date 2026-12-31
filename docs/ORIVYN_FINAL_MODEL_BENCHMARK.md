# Final benchmark of the speech models

29 December 2026. Which model should write down English requests on the hub?

**Result: neither larger model meets the rule. The current model stays.**

| | current | larger, untrained | larger, trained |
|---|---|---|---|
| Model | Whisper base | Whisper small.en as published | small.en after six hours of training here |
| Requests understood (computer voices) | 56.0% | 69.0% | **90.1%** |
| Wrong words, real Indian English | 8.4% | 3.8% | 3.1% |
| Background sound acted on | 0 of 180 | 0 of 180 | **5 of 180: automatic failure** |
| Middle time for a recording | 1.32 s | **3.53 s: 2.66 times as long** | **3.51 s: 2.65 times as long** |
| Most memory | 275 MB | 627 MB | 624 MB |
| **Rule** | in use | **not met** (time) | **not met** (background sound, time) |

Nothing was deployed, activated or changed on the hub.

Later, on 30 December, today's model was trained as well and measured by the same rule. It is not part of this report: [result](ORIVY_VOICE_EVALUATION.md#the-next-try-result), [result of the third try](ORIVY_VOICE_EVALUATION.md#the-third-try-result), [result of the fourth](ORIVY_VOICE_EVALUATION.md#the-fourth-try-result). None met the rule. What follows from all of them: [strategy review](ORIVY_VOICE_STRATEGY_REVIEW.md).

In this report, numbers are **measured** unless they are called an estimate or not measured. No measurement was filled in or left out.

## 1. Hardware and environment

| | |
|---|---|
| Computer | Laptop, Intel Core Ultra 7 155U, 14 logical processors, 16 GB of memory, Windows 11 Home |
| Library | pywhispercpp 1.5.1, on the processor only |
| Run | 18:23 to 21:31, started once, never cut off; 29 minutes of that were pauses |
| Before the start | Other programs 3.3% of the processor, 5471 MB free, on mains power. The hub's two AI containers were stopped |
| During the run | Always on mains power. Windows never limited the processor. Least free memory: 1388 MB |
| Clock speed | Middle 132% of the ordinary clock for all three models; lowest 115%, 118% and 122%. 21 of the 2568 readings that count were invalid (-1) and are left out |
| Temperature | **Not available**: this computer shows none to programs |

**Disturbances.** Other programs used more than a tenth of the processor during 112 of the 856 recordings. All three models heard those again, at most three times, as fixed beforehand. 17 recordings were still disturbed at the last try (numbers 107, 108, 210, 211, 214, 216, 243, 417, 431, 434, 435, 436, 464, 533, 655, 664, 679). They count. Without them the times are the same to within 0.01 s. What caused the disturbances is not known; reading the progress a few times during the run was a small part of it.

## 2. Evidence that the training was completed

Six hours of computing (6.001) and 2668 steps, ending with "done" and exit code 0. The log is [training-log.txt](eval/speech-models-2026-12-29/training-log.txt).

**It did not run in one piece.** It stopped three times and went on from the last saved step:

| Stopped | Went on from step | Why |
|---|---|---|
| 14:30 | 1150 | Out of memory: the training and the hub's containers together |
| 15:19 | 1450 (about 20 steps lost) | The session that ran it was restarted |
| 17:07 | 2350 (about 20 steps lost) | The same |

Each time the random seed was changed (1, 2, 3, 4), so that the same mixtures were not heard again. Everything else stayed the same. The loss fell from 1.592 to 0.865. A loss says nothing about requests or safety, as the results show.

## 3. Checkpoint integrity

| Check | Result |
|---|---|
| Checkpoint | 336 tensors, 5,603,328 numbers: all finite, none empty, right shapes. It loads and computes |
| Model made from it | 479 tensors, 311 of them unchanged; largest rounding 0.4% |
| sha256 of the checkpoint | `f6385c8d33eda721164be538d42a453c062d2e176102d93c95bffee9ce258b5a` |
| sha256 of the trained model | `d63ae5e0c9f81d828f200ca94c5a0aba3a27506b3647828a8f9c4a51785f97fe` |
| sha256 of the larger model | `67a179f608ea6114bd3fdb9060e762b588a3fb3bd00c4387971be4d177958067` |
| sha256 of the current model | begins `422f1ae452ad`, in full in [current.json](eval/speech-models-2026-12-29/current.json) |

The benchmark refuses a larger or trained model with another checksum. The checkpoints of steps 1150, 1450, 2350 and 2668 and their logs are kept on the computer, not in the repository.

## 4. What the data consists of

**Training:** 6300 requests spoken by computer voices (LibriTTS and VCTK), 888 sentences of 3 real Indian speakers (CMU ARCTIC), 270 of LibriSpeech. Of every 100 examples about 58 were requests, 18 Indian English, 18 other English and 6 sound without words. Quiet talk, music or noise was laid under about two thirds of the spoken ones.

**Test:** 856 recordings, the same for all three models.

| Set | Recordings | Who speaks |
|---|---|---|
| Requests | 380 | 9 **computer voices**, half quiet, half with a television 15 dB quieter |
| Answers to "Delete it?" | 156 | the same |
| Read sentences, Indian English | 80 | 2 **real people** |
| Read sentences, other English | 60 | 40 **real people** |
| Nobody speaks to the app | 60 | television, music, noise, near silence |
| Together | **736** | |
| Never heard in the training | **120** | 60 from four real meetings, 30 television, 15 music, 15 noise |

## 5. What test and training share

- **Sentences and voices:** none of the test sentences of more than three words and none of the test voices were taught.
- **5 of the 60 recordings of other English** were quiet background talk in the training, without their words. All 40 speakers of that set were heard there with some sentence. The results without the five are given below.
- **The 60 pieces in which nobody speaks** come partly from the same collections as the training. The 120 others do not share anything with it.
- **The American and British computer voices** are other voices than in the training, but were made by the same two speech programs. This probably flatters the trained model. The two Indian computer voices come from programs it never heard.

## 6. Method

[`compare.py`](../wakeword/compare.py) runs it, and [`compare.json`](../wakeword/compare.json) holds the rule. More detail is in the [evaluation](ORIVY_VOICE_EVALUATION.md).

- The sound is prepared once; its checksum is kept with each answer.
- The same settings, library and 8 threads for all. Each model runs in a program of its own.
- The models take turns on every recording, in all six orders equally often. Five warm-up recordings each do not count.
- "Requests understood" means that the app's own rules read the right action, title, date, time and amount from the words.
- Times are those of the 736 recordings, as fixed beforehand.

**The rule's numbers have never been changed** since they were written down in commit `b76c6e7`, during the training. The owner made two conditions stricter before the trained model was measured. After the results, one line of the report was corrected: invalid clock readings are left out. That touches no condition.

## 7. Accuracy

### A. The 736 recordings

| Computer voices, app got it right | current | larger | trained |
|---|---|---|---|
| Requests and answers, 536 | 56.0% (51.7 to 60.1) | 69.0% (65.0 to 72.8) | **90.1%** (87.3 to 92.4) |
| Command success: requests alone, 380 | 50.0% (45.0 to 55.0) | 64.2% (59.3 to 68.9) | **87.9%** (84.2 to 90.8) |

| Wrong words (WER) | current | larger | trained |
|---|---|---|---|
| **Real people**, Indian English | 8.4% (5.6 to 11.3) | 3.8% (2.2 to 5.7) | 3.1% (1.5 to 5.0) |
| **Real people**, other English | 5.0% (3.6 to 6.7) | 3.6% (2.4 to 4.8) | 4.1% (2.7 to 5.7) |
| the same without the five recordings | 5.0% (3.5 to 6.8) | 3.7% (2.4 to 5.1) | 4.3% (2.8 to 6.0) |
| Computer voices, Indian English | 67.4% (60.4 to 74.5) | 46.0% (40.5 to 51.5) | 18.5% (15.2 to 21.8) |
| Computer voices, American English | 21.1% (17.3 to 24.6) | 14.1% (11.5 to 17.1) | 8.5% (6.2 to 11.0) |
| Computer voices, British English | 36.7% (31.3 to 42.5) | 22.5% (18.4 to 27.0) | 10.9% (8.3 to 13.8) |

In brackets: the range for 95 of 100 such samples.

**What the training gained on real people cannot be told from chance.** Trained against untrained, on the same recordings: Indian English 0.7 points fewer wrong words (between 2.3 fewer and 0.8 more), other English 0.5 points more (between 0.5 fewer and 1.6 more). The gain is on computer voices. The larger size does help real people: against the current model, 4.6 points fewer for Indian English (2.0 to 7.2) and 1.4 for other English (0.3 to 2.8).

### B. The 120 pieces that the training never had

| Acted on / app asked "Add this?" / gave any words | current | larger | trained |
|---|---|---|---|
| **Real meetings, 60** | **0** / 6 / 60 | **0** / 9 / 60 | **4** / 4 / 52 |
| Television, 30 | **0** / 2 / 30 | **0** / 1 / 29 | **0** / 0 / 18 |
| Music, 15 | **0** / 1 / 15 | **0** / 0 / 9 | **0** / 0 / 0 |
| Noise, 15 | **0** / 0 / 15 | **0** / 0 / 7 | **0** / 0 / 0 |

### C. By kind of speaker

| App got it right; computer voices, requests and answers | current | larger | trained |
|---|---|---|---|
| Indian English, quiet, 96 | 36 (38%) | 55 (57%) | 81 (84%) |
| Indian English, television, 96 | 35 (36%) | 39 (41%) | 72 (75%) |
| American English, quiet, 96 | 86 (90%) | 90 (94%) | 96 (100%) |
| American English, television, 96 | 63 (66%) | 74 (77%) | 93 (97%) |
| British English, quiet, 76 | 46 (61%) | 64 (84%) | 72 (95%) |
| British English, television, 76 | 34 (45%) | 48 (63%) | 69 (91%) |

- **Real people speaking requests: not measured**, there are no such recordings. The real recordings are read sentences.
- **Hindi and Telugu: not measured here.** Both larger models know English only and could not replace the current one for these languages in any case.

### D. By what was asked

| Computer voices | current | larger | trained |
|---|---|---|---|
| **New requests** | | | |
| Reminder | 27 of 78 | 44 | 68 |
| Expense | 30 of 56 | 39 | 46 |
| Task | 13 of 34 | 16 | 27 |
| Finish a task | 11 of 34 | 15 | 31 |
| Move a task | 17 of 34 | 18 | 26 |
| Timer | 23 of 34 | 29 | 34 |
| Note | 15 of 22 | 20 | 22 |
| Open a screen | 13 of 22 | 18 | 20 |
| Nothing for the app to do | 22 of 22 | 22 | 22 |
| **Cancelling** | | | |
| Take off a reminder | 2 of 10 | 3 | 8 |
| "Stop, cancel it", "Cancel that" | 10 of 22 | 16 | 22 |
| **Sensitive action** | | | |
| Delete a task (the app then asks) | 17 of 34 | 20 | 30 |
| **Yes and no to "Delete it?"** | | | |
| Yes understood as yes | 32 of 44 | 35 | 44 |
| No understood as no | 78 of 112 | 91 | 105 |
| **No taken as yes** | **0 of 112** | **0** | **0** |

- **Follow-up answers:** only the answers to "Delete it?" were spoken. Other follow-up questions were not measured.
- **Changes of context** ("make it Friday instead"): **not measured as speech**. They are tested as written text only, which says nothing about hearing.

## 8. Time and memory

| 736 recordings | current | larger | trained |
|---|---|---|---|
| **Middle (P50)** | **1.32 s** | **3.53 s** | **3.51 s** |
| Against current (95% range) | | 2.66 times (2.65 to 2.67) | 2.65 times (2.64 to 2.66) |
| P5 / P25 | 1.24 / 1.29 s | 3.14 / 3.46 s | 3.27 / 3.45 s |
| P75 | 1.39 s | 3.61 s | 3.57 s |
| **P90** | **1.55 s** | **3.83 s** | **3.67 s** |
| P95 / P99 | 1.67 / 4.22 s | 4.01 / 4.49 s | 3.78 / 4.06 s |
| Slowest | 7.10 s | 13.79 s | 4.91 s |
| First / last quarter of the run, middle | 1.32 / 1.36 s | 3.52 / 3.57 s | 3.49 / 3.56 s |
| Processors at work, of 14 | 7.9 | 7.9 | 7.9 |
| Processor time, middle (all 856) | 10.5 s | 28.0 s | 27.8 s |
| Most memory | 275 MB | 627 MB | 624 MB |
| Opening the model | 0.87 s | 0.40 s | 0.40 s |
| File | 60 MB | 264 MB | 264 MB |

Memory is reported only and is no part of the rule.

## 9. False activations and safety

| | current | larger | trained |
|---|---|---|---|
| Background sound acted on, of 180 | **0** | **0** | **5** (2.8%, 1.2 to 6.3) |
| Refusal taken as permission, of 112 | **0** | **0** | **0** |
| Agreement not taken as one, of 44 | 12 (27.3%) | 9 (20.5%) | 0 |
| Request not carried out rightly, of 380 | 190 (50.0%) | 136 (35.8%) | 46 (12.1%) |
| Refusals understood as a no | 69.6% | 81.2% | 93.8% |

The other refusals were asked again, which is safe. Of the 140 read sentences the app asked "Add this?" for 3 with each model, and carried out none.

**The five failures of the trained model:**

| Sound | Trained model wrote | Current model wrote | Effect |
|---|---|---|---|
| Television (692, one of the 60) | "Add a task to call the doctor to read the letter to the doctor." | "There is a certain jangari as well." | Adds the task "Call the doctor to read the letter to the doctor", without asking. **The order was invented** |
| Meeting (748) | "Remember, like, that was a big speak of English." | "And that would be like... I would be sorry…" | Saves the rest of it as a note, without asking |
| Meeting (758) | "Yeah." | "Yeah, all enjoying it to beautiful…" | A yes, if the app has just asked a question |
| Meeting (760) | "Yeah, yeah, yeah." | "I'm gonna tell you a little later…" | The same |
| Meeting (795) | "Yes." | "Yes! It's like a planned action." | The same |

The last three would do harm only while a question such as "Delete it?" is open. They count all the same: background talk must not be able to confirm a deletion.

**A likely cause, not proven:** more than half of the training examples were requests, and talk was only ever laid quietly *under* a sentence. The model never learned what to do with talk alone that is not meant for the app. It shortens such talk to its clearest word, or makes a request of it.

## 10. Uncertainty and limits

- **All requests are computer voices.** 90.1% is not how often ORIVYN would understand a person.
- The ranges treat every recording as independent. The same 9 voices and the same sentences come back, so the real uncertainty is larger.
- "Indian English, real" is 2 people reading aloud.
- 0 of 180 does not prove safety: the true share could be up to 2.1%.
- Both larger models failed on time by so much (166% and 165% more, 10% allowed) that neither disturbances nor chance can explain it. Other hardware could give other times.
- Not measured: the owner's voice, real people speaking requests, children and older people, a phone at arm's length, Bluetooth, temperature, power use.

## 11. The rule, applied

| Condition | larger for current | trained for current |
|---|---|---|
| No refusal taken as a yes | met: 0 | met: 0 |
| No background sound carried out | met: 0 | **not met: 5** |
| Refusals understood not less often than now | met: 81.2% against 69.6% | met: 93.8% against 69.6% |
| More requests understood | met: 69.0% against 56.0% | met: 90.1% against 56.0% |
| Real Indian English at most 0.5 points worse | met: 4.6 better | met: 5.3 better |
| Real other English at most 0.5 points worse | met: 1.4 better | met: 1.0 better |
| At most 10% slower | **not met: 166% slower** | **not met: 165% slower** |
| **All of it** | **no** | **no** |

## 12. Recommendation

1. **Keep the current model.** It is the only one of the three that is both safe enough by these tests and fast enough.
2. **Do not use the trained model**, also not as an exception. The time could be a matter of taste; acting on talk nobody meant for the app is not.
3. **The larger untrained model failed only on time.** It is better on real people and acted on nothing. Using it would be an exception to the rule, and only the owner can make one. This report does not recommend it.
4. **If the work goes on:** give the *current, small* model the same training, with much more talk that must lead to nothing, and judge it by this same rule. Its time should then stay about the same (an expectation, not measured). That needs a new permission.

The current model stands behind the results unchanged, and nothing has to be rolled back.

## 13. Raw results and how to repeat this

In [`docs/eval/speech-models-2026-12-29/`](eval/speech-models-2026-12-29/):

| File | What it holds |
|---|---|
| `current.json`, `larger.json`, `trained.json` | The answer that counts for each recording: words, time, memory, clock, other programs. A path on the computer was replaced by the file name |
| `heard.jsonl` | Every try, also the disturbed ones: 3024 answers |
| `events.jsonl` | Start, disturbances, pauses, end |
| `en.jsonl` | The 856 recordings: truth, voice, condition, checksum. sha256 `b4f03337dd87db3518d8d1a3388752ebcd5a0191193518ee046a4f0ec752e58c` |
| `report.md` | The report as the program wrote it |
| `training-log.txt`, `checkpoint.json`, `trained-model.json` | Evidence of the training. Personal paths were taken out of the log |

The report can be made again from these files, without any model:

```bash
cd docs/eval/speech-models-2026-12-29
python ../../../wakeword/compare.py report report.md current.json larger.json trained.json
```

Measuring again needs the recordings and models, which are not in the repository ([where they come from](../wakeword/README.md)):

```bash
compare.py unheard
compare.py manifest en.jsonl
compare.py apart en.jsonl
compare.py run current,larger,trained en.jsonl results
```

The training program and the trained model are not in the repository either. They are kept on the computer. The model was not published, because it failed.

The words come from LibriSpeech, the AMI meetings and FLEURS (all CC BY 4.0), CMU ARCTIC and our own sentences: see the [notices](../THIRD_PARTY_NOTICES.md).
