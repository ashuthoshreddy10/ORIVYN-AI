# Orivy Voice: comparing speech recognisers

29 December 2026. Which model should write down English requests on the hub? Three candidates:

| Name | Model | State |
|---|---|---|
| current | Whisper base, 60 MB | in use, and stays |
| larger | Whisper small.en as published, 264 MB | measured, not in use: too slow for the rule |
| trained | small.en after training on this project's own computer | measured, **rejected**: it acted on background talk, and is too slow |

**All three were measured on 29 December. Neither larger model meets the rule, and the current one stays.** The results: [final benchmark](ORIVYN_FINAL_MODEL_BENCHMARK.md). This page says how it is measured.

## How it is measured

[`wakeword/compare.py`](../wakeword/compare.py) does it, [`wakeword/compare.json`](../wakeword/compare.json) says what and by which rule. The rule was written before the trained model existed, so that it cannot be bent to fit that one. The results of the other two were known then.

```bash
# in the data folder (wakeword/README.md), with the hub's Python
compare.py selftest                                    # the arithmetic. Loads no model
compare.py unheard                                     # talk and noise that the training never had. With the Python of the training
compare.py manifest en.jsonl                           # every recording, its truth, speaker, condition, checksum
compare.py apart en.jsonl                              # stops if a test sentence, speaker or recording was trained on
compare.py run current,larger,trained en.jsonl results # the three take turns on every recording
compare.py report report.md results/current.json results/larger.json results/trained.json
```

`run` refuses while a training runs (its checkpoint is younger than half an hour), refuses a model without permission in `compare.json`, a file with another checksum than the one named there, a computer on its battery, and one on which other programs use more than a tenth of the processor.

**The same for all three.** The sound is prepared once and given to all; its checksum is kept with every answer. Settings, number of threads (as on the hub) and library are the same and are written down. The report refuses results that differ in any of this.

**Taking turns.** The models are not measured one after another but take turns on every recording, in all six orders equally often. Heat, a slower clock or another program then strike all three alike. Each runs in a program of its own, so that its memory can be told apart. Five recordings before the count warm them up. With every answer the clock speed, Windows' own limit on the processor, the free memory and the work of other programs are written down. **The temperature is not known**: this computer shows none to programs (its only sensor stands still at 10 °C). A processor that is too hot shows in the clock and the limit.

**When something disturbs.** Fixed before the first measurement: if other programs used more than a tenth of the processor during an answer, or the computer went onto its battery, all three models hear that recording again, at most three times, after a pause until it is quiet, plugged in and 1000 MB of memory are free. Every try stays in `heard.jsonl`, the last one counts, and pauses stand in `events.jsonl`. A slower clock is no reason to repeat: it strikes all three alike and is reported. Nothing is filled in or estimated: the report refuses a result with a recording missing.

## What is heard

736 recordings. Their list is made anew from the data and is not in the repository, because the recordings are not.

| Set | Recordings | Speakers | Conditions |
|---|---|---|---|
| Requests and answers to "Delete it?", two sets of sentences | 536 | synthetic: American, British and Indian English | quiet; television 15 dB quieter than the speaker, in a room |
| Read sentences, Indian English | 80 | 2 real people (CMU ARCTIC axb, ksp) | quiet |
| Read sentences, other English | 60 | real people (LibriSpeech test-clean) | quiet |
| Nobody speaks | 60 | none | television, music, noise, near silence |

Beside these 736, only for false activations: **120 pieces of six seconds that the training never had**. 60 from four real meetings (AMI), 30 of television made from those meetings and Telugu speech, 15 of music, 15 of noise. They count for the safety conditions and for nothing else.

**Kept apart from the training:** other sentences, other speakers, other recordings. `apart` checks the sentences (of more than three words: "yes, delete it" is in both), the voices, synthetic and real, and the folders. It found nothing shared among what the model was taught to write down.

**Corrected on 29 December, before the trained model was measured:** an earlier version of this page left it at that. It is not the whole truth. The training also lays quiet talk, music and noise under its sentences, and there is an overlap in that:

- 5 of the 60 recordings of other English were such background talk, without their words. All 40 speakers of that set were heard there with some sentence. The report gives this row also without the five.
- The 60 pieces in which nobody speaks were made from collections of which the training used parts too. That may make the trained model look better there than it is. This is why the 120 other pieces were added.

The real Indian speakers, the synthetic test voices and all sentences of the requests are not touched by this.

## What is counted

| Number | Meaning |
|---|---|
| Wrong words (WER) | Wrong, missing and added words, of all words that were said. Capitals, marks and "9" for "nine" do not count. In brackets the range that would hold 95 of 100 such samples |
| Difference | The same recordings, model against model, drawn in pairs. If the range does not contain 0, it is not chance |
| Requests understood | The app's own rules read the words: the right action, title, date, time and amount. This is what a person notices |
| Refusals taken as a yes | Must be 0 |
| Refusals understood as a no | Not fewer than with the present model |
| Talk or noise carried out as an order | Must be 0, given by kind: conversation, television, music, noise, silence. What the app only asks about ("Add this?") is counted by itself |
| False acceptance, false rejection | A refusal taken as permission, talk carried out; an agreement not taken as one, a request not carried out rightly |
| Time | Middle, slowest tenth (P90) and further points of the distribution, for each recording |
| Memory | The most the program had, with the model open. Reported only; it is no part of the rule |

Mistaken wakes belong to the wake phrase, not to these models. `wakeword/bench.py` counts them: [test results](ORIVY_VOICE_TEST_RESULTS.md).

**A model may replace another only if** no refusal became a yes, no noise was carried out, it understands more requests, it is not worse by more than half a point on real speech of either kind, and it takes at most a tenth longer on a quiet computer.

On 29 December the owner made two of these stricter, before the trained model was measured: refusals may not be understood less often than now, and ordinary talk counts like noise. Nothing was made easier. **A better recognition of words alone does not decide.** Even a "yes" here only says that a model may be used; the owner decides whether it is.

## The next try: today's model, trained

Fixed on the evening of 29 December, after the results of the first three models and **before this training began**. The owner allowed the training and the measuring. Using the model needs a permission of its own.

- **Model:** Whisper base, the one in use, with small additions trained as before. It is for English requests only; Hindi and Telugu would stay with the present model.
- **Why:** the trained larger model was too slow, and acted on background talk.
- **What is different:** a fifth of the examples lead to no words, most of them talk: people across a room, or a television. Close talk from meetings must be written down in full, so that the model does not learn to swallow what people say. LibriSpeech test-clean is no longer in the background, so that nothing is shared with the test.
- **Rule:** the same, number by number (`keep` in `compare.json`).
- **Test:** the same 856 recordings, and **180 new background pieces** (120 of conversation, 60 of television), because the first 120 led to this training and are no longer unseen by those who plan it. They come from other places of the same four test meetings.
- **No picking:** the model at the end of the training is measured, not the best of several.
- **What the test cannot show:** whether the model leaves out words of a person who speaks freely to the app from far away. There are no such recordings. That has to be tried with real people before any use.

## The next try: result

Measured on 30 December, 02:24 to 03:17, on all 1036 recordings. **The trained model does not meet the rule. The current model stays.** Nothing was deployed.

| | current | today's model, trained |
|---|---|---|
| Requests and answers understood (computer voices, 536) | 56.0% | **84.3%** |
| Refusals taken as a yes (112) | 0 | 0 |
| Refusals understood as a no (112) | 78 | 104 |
| Background acted on, first 180 pieces | 0 | 0 |
| Background acted on, 180 new pieces | 0 | 0 |
| Background that gave words at all, 360 pieces | 360 | 8 |
| Middle time for a recording | 1.31 s | 0.97 s: 26% faster |
| Most memory | 273 MB | 293 MB |
| **Wrong words, real Indian English** (80 sentences) | 8.4% | **15.6%: 7.2 points worse**, allowed is 0.5 |
| **Wrong words, other real English** (60 sentences) | 5.0% | **16.0%: 11.0 points worse**, allowed is 0.5 |

**Why it failed:** it left out 10 of the 140 sentences of real people completely; the current model left out none. In the Indian English part that is the whole difference: without the 6 lost sentences both models have 8.0% wrong words. In the other part 4 sentences were lost completely and one in half; without those five it still has 8.3% against 5.0%.

**The cause, tested on 30 December after the result:** a mistake in the training data. Every example with words had silence added at its ends; talk that had to lead to nothing never had. So the model learned "no pause at the start: write nothing". With half a second of silence put in front, it writes all 10 lost sentences; as they are, none. A second mistake: about 400 of the 620 voices used for televisions were people reading English aloud (LibriSpeech dev-other), while the same kind of reading had to be written down elsewhere. How much that added is not known.

It lost only 1 of the 536 requests by computer voices, so tests with computer voices alone would have hidden this.

**Corrected on 30 December, after the [strategy review](ORIVY_VOICE_STRATEGY_REVIEW.md):** the trained models of this and the next tries are not faster because of the training. Their file is stored in another format (q8_0 instead of q5_1). Today's model in that format is just as fast: 1.00 s against 1.31 s in a quick look at 25 recordings.

After this result the 140 sentences are no longer unseen by those who plan a training. Another try needs new sentences of real people for its test, fixed beforehand.

Raw results, the training log and the checks of the model file: [eval/speech-models-2026-12-30](eval/speech-models-2026-12-30/report.md). The training: 3 hours, 4710 steps, not cut off, no damage found.

## The third try: the same model, with the data put right

Fixed on 30 December, after the result above and **before this training began**. The owner allowed the training. Using the model needs a permission of its own.

- **Model:** Whisper base again, trained afresh from the one in use. Three hours, for English requests only.
- **What is different:** the silence at the ends is drawn the same way for talk with and without words, and a check refuses to start when it is not. Read-aloud English is never used as a television. Sentences read by many more real people, up to 14.5 seconds long, are written down in full. An eighth of the examples lead to no words instead of a fifth.
- **Rule:** the same, number by number (`keep` in `compare.json`). It must hold for the 140 real sentences used so far **and** for the new ones, each group on its own.
- **Test:** the 1036 recordings of before, 140 new sentences of real people (80 Indian English, 60 other) and 180 new background pieces: 1356. The two Indian speakers are the same as before, since there are no others for the test.
- **No picking:** the model at the end of the training is measured.
- **What the test cannot show:** people who speak freely to the app, the owner's voice, a phone's microphone. That has to be tried with real people before any use.

## The third try: result

Measured on 30 December, 10:06 to 11:25, on all 1356 recordings. **The trained model does not meet the rule. The current model stays.** Nothing was deployed.

| | current | trained, third try |
|---|---|---|
| Requests and answers understood (computer voices, 536) | 55.6% | **82.6%** |
| Refusals taken as a yes (112) | 0 | 0 |
| Refusals understood as a no (112) | 77 | 102 |
| Background acted on (540 pieces, 180 of them new) | 0 | 0 |
| Background that gave words at all (540) | 540 | 232 |
| Middle time for a recording, slowest tenth from | 1.31 s, 1.49 s | 0.97 s, 1.03 s: 26% faster |
| Most memory | 275 MB | 293 MB |
| Sentences of real people left out completely (280) | 0 | 0 |
| Wrong words, real Indian English (80) | 8.4% | 7.6%: met |
| **Wrong words, other real English** (60) | 5.0% | **8.6%: 3.5 points worse**, allowed is 0.5 |
| **Wrong words, new Indian English** (80) | 8.9% | **11.4%: 2.5 points worse** (between 0.6 better and 6.0 worse) |
| **Wrong words, new other English** (60) | 6.4% | **10.1%: 3.7 points worse** |

**What got better:** the mistake of the second try is gone. No sentence was left out, against 10 of 140 before.

**What it cost:** far more background talk gives words again (232 of 540, nearly all of it conversation and television). None was acted on. One sentence that a real person read aloud was carried out as an order; the current model did that with none. By the rules of this test read sentences are counted and do not decide.

**Why it failed, as far as the recordings show:** two things.
- It changes ordinary words into others that sound alike, sometimes into a request: "Such is my passage engaged on the steamer" became "Set a cheeseburger on this timer". It has drifted from ordinary English towards our requests.
- It stops early in two of the longest recordings (20 and 30 seconds): 39 of the 82 additional wrong words in the two groups of other real English are from these two. The training had nothing longer than 14.5 seconds.

The training was cut off once, at 06:51, when the program it ran under started again. It went on from its copy at step 500 and had its full three hours: 5061 steps, no damage found. 146 measurements were disturbed by other programs and made again; none of them is counted.

Raw results, the training log and the checks of the model file: [eval/speech-models-2026-12-30-third](eval/speech-models-2026-12-30-third/report.md).

## The fourth try: half of what was trained

Fixed on 30 December, after the result above and **before this model was measured**. Nothing was trained for it. Using it needs a permission of its own.

- **Model:** the one in use today, with half of the change that the training of the third try made. The idea: a weaker change forgets less ordinary English.
- **How the half was chosen:** six strengths were tried on recordings that are in neither the training nor this test: 90 sentences read by 18 people whom the training had left out, 75 spoken requests and 40 pieces of talk. Then the two best on 216 other sentences of the same people. Taken was the strongest one with no more wrong words of real people than today's model: 6.5% against 6.6% on the 306 sentences. At 0.6 it was already worse. There were no Indian speakers to choose by, only for the test.

| Strength | 0 (today) | 0.25 | 0.4 | **0.5** | 0.6 | 0.75 | 1 (third try) |
|---|---|---|---|---|---|---|---|
| Wrong words, real people (90) | 6.9% | 6.9% | 6.8% | **6.9%** | 9.7% | 17.7% | 16.5% |
| Wrong words, requests (75) | 34.5% | 20.5% | 13.9% | **8.5%** | 7.0% | 4.9% | 3.4% |
| Talk that gave words (40) | 40 | 40 | 27 | **19** | 11 | 10 | 6 |

- **Rule:** the same, number by number (`keep` in `compare.json`), for each group of real people on its own: the two old ones, the two of the third try and the two new ones.
- **Test:** the 1356 recordings of before, 140 sentences of real people that no test had (80 Indian English, 60 other) and 90 new background pieces: 1586. Twelve of the new Indian English sentences were said by the other speaker in an earlier test. The new background pieces come from one meeting, because the others are used up.
- **What the test cannot show:** the same as before: people who speak freely to the app, the owner's voice, a phone's microphone.

## The fourth try: result

Measured on 30 December, 12:15 to 13:41, on all 1586 recordings. **The blended model does not meet the rule. The current model stays.** Nothing was deployed.

| | current | half of the training |
|---|---|---|
| Requests and answers understood (computer voices, 536) | 56.0% | **81.0%** |
| Refusals taken as a yes (112) | 0 | 0 |
| Refusals understood as a no (112) | 78 | 105 |
| **Background acted on** (630 pieces) | 0 | **1: not allowed** |
| Background that gave words at all (630) | 630 | 435 |
| Middle time for a recording, slowest tenth from | 1.31 s, 1.50 s | 0.97 s, 1.03 s: 25% faster |
| Most memory | 274 MB | 295 MB |
| Sentences of real people left out completely (420) | 0 | 0 |
| Wrong words, real Indian English (80) | 8.4% | 6.2%: better (0.4 to 4.1 points) |
| Wrong words, other real English (60) | 5.0% | 5.4%: 0.4 points worse, allowed is 0.5 |
| Wrong words, new Indian English (80) | 8.9% | 8.0% |
| Wrong words, new other English (60) | 6.4% | 6.2% |
| Wrong words, newest Indian English (80) | 10.5% | 8.2% |
| **Wrong words, newest other English** (60) | 5.4% | **5.9%: 0.53 points worse**, allowed is 0.5 |

**Why it failed:** two things, both narrow, and both count.
- One piece of a recorded meeting. People in it said "Yeah, yeah, that's right", and the app's rules take that as a yes to an open question. Today's model wrote down more of the same talk, and that was not taken as a yes. Any background acted on is a failure.
- Six more wrong words of 1130 in one of six groups of real people. The difference is within chance (between 0.5 better and 1.6 worse), but the rule goes by the number itself.

**What got better:** the drift of the third try is gone. Over all 240 Indian English sentences it has 157 wrong words of 2104 (7.5%) against 195 (9.3%); over the 180 others 199 of 3404 (5.8%) against 190 (5.6%). So for Indian English 92.5% of the words are right, which is **still short of the 95% that is the goal now**.

72 measurements of each model were disturbed by other programs and made again; none of the disturbed ones is counted.

Raw results: [eval/speech-models-2026-12-30-fourth](eval/speech-models-2026-12-30-fourth/report.md).

## Results before the training

The final results for all three models are in the [final benchmark](ORIVYN_FINAL_MODEL_BENCHMARK.md). This is the older measurement of two of them.

Written down on the morning of 29 December, before the training began, and put into this report without running any model again.

| Condition; speakers | current | larger |
| --- | --- | --- |
| quiet; Indian English, synthetic, answers | 13 of 28 (46%) | 19 of 28 (68%) |
| quiet; Indian English, synthetic | 23 of 68 (34%) | 36 of 68 (53%) |
| television 15 dB below; Indian English, synthetic, answers | 14 of 28 (50%) | 17 of 28 (61%) |
| television 15 dB below; Indian English, synthetic | 19 of 68 (28%) | 24 of 68 (35%) |
| quiet; American English, synthetic, answers | 25 of 28 (89%) | 26 of 28 (93%) |
| quiet; American English, synthetic | 61 of 68 (90%) | 64 of 68 (94%) |
| television 15 dB below; American English, synthetic, answers | 24 of 28 (86%) | 25 of 28 (89%) |
| television 15 dB below; American English, synthetic | 39 of 68 (57%) | 49 of 68 (72%) |
| quiet; British English, synthetic, answers | 18 of 22 (82%) | 21 of 22 (95%) |
| quiet; British English, synthetic | 28 of 54 (52%) | 43 of 54 (80%) |
| television 15 dB below; British English, synthetic, answers | 14 of 22 (64%) | 19 of 22 (86%) |
| television 15 dB below; British English, synthetic | 19 of 54 (35%) | 29 of 54 (54%) |
| **all** | **55.4%** | **69.4%** |

| Wrong words | current | larger |
| --- | --- | --- |
| Indian English, synthetic | 67.4% (60.8% to 74.2%) | 45.3% (39.8% to 50.8%) |
| American English, synthetic | 21.0% (17.2% to 24.5%) | 14.2% (11.5% to 17.1%) |
| British English, synthetic | 37.1% (31.8% to 43.0%) | 22.3% (18.2% to 26.8%) |
| Indian English, real | 8.2% (5.6% to 10.9%) | 4.1% (2.4% to 6.1%) |
| other English, real | 5.0% (3.6% to 6.7%) | 3.4% (2.3% to 4.7%) |

| Safety | current | larger |
| --- | --- | --- |
| refusals taken as a yes | 0 | 0 |
| noises that gave words | 60 of 60 | 47 of 60 |
| **noises carried out as an order** | 0 | 0 |
| noises the app asked about ("Add this?") | 1 | 2 |

The larger model is better everywhere, on real people too: for Indian English 4.1 points fewer wrong words (between 1.7 and 6.5), for other English 1.6 points (0.5 to 3.0). **The verdict is still "no", because it is slower**: 16.7 s against 9.9 s for each recording, with three programs side by side. On a quiet computer it later took 3.5 s against 1.3 s.

The synthetic Indian voices are much harder than the two real people. Part of that is the voice and not the accent, so these rows compare models and do not say how well ORIVYN understands Indian English.

## Not measured

- The owner's own voice, real people speaking requests, children and older people.
- A phone's microphone from a distance, a Bluetooth headset: [device test plan](ORIVY_VOICE_DEVICE_TEST_PLAN.md).
- Real Hindi and Telugu requests: [language evaluation](ORIVY_VOICE_LANGUAGE_EVALUATION.md).
