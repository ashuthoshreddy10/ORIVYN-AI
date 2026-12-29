# Orivy Voice: comparing speech recognisers

29 December 2026. Which model should write down English requests on the hub? Three candidates:

| Name | Model | State |
|---|---|---|
| current | Whisper base, 60 MB | in use |
| larger | Whisper small.en as published, 264 MB | measured before the training, not in use |
| trained | small.en after training on this project's own computer | **being trained. Not measured, not in use** |

The owner agreed on 29 December that the trained model is **measured** once the training has ended and its checkpoint is sound. Using it is a separate decision. Until then nothing here says that training helped.

## How it is measured

[`wakeword/compare.py`](../wakeword/compare.py) does it, [`wakeword/compare.json`](../wakeword/compare.json) says what and by which rule. The rule was written before the trained model existed, so that it cannot be bent to fit that one. The results of the other two were known.

```bash
# in the data folder (wakeword/README.md), with the hub's Python
compare.py selftest                                    # the arithmetic. Loads no model
compare.py manifest en.jsonl                           # every recording, its truth, speaker, condition, checksum
compare.py apart en.jsonl                              # stops if a test sentence, speaker or recording was trained on
compare.py run current en.jsonl current.json           # one model. About two hours for the slowest on this computer
compare.py report report.md current.json larger.json trained.json
```

`run` refuses while a training runs (its checkpoint is younger than half an hour), refuses a model without permission in `compare.json`, and refuses a file with another checksum than the one named there. `0/3`, `1/3`, `2/3` at the end split a run over three programs. Such a run gives the same words but no usable times, and the report says so.

## What is heard

736 recordings. Their list is made anew from the data and is not in the repository, because the recordings are not.

| Set | Recordings | Speakers | Conditions |
|---|---|---|---|
| Requests and answers to "Delete it?", two sets of sentences | 536 | synthetic: American, British and Indian English | quiet; television 15 dB quieter than the speaker, in a room |
| Read sentences, Indian English | 80 | 2 real people (CMU ARCTIC axb, ksp) | quiet |
| Read sentences, other English | 60 | real people (LibriSpeech test-clean) | quiet |
| Nobody speaks | 60 | none | television, music, noise, near silence |

**Kept apart from the training:** other sentences, other speakers, other recordings. `apart` checks the sentences (of more than three words: "yes, delete it" is in both), the voices, synthetic and real, and the folders. It found nothing shared.

## What is counted

| Number | Meaning |
|---|---|
| Wrong words (WER) | Wrong, missing and added words, of all words that were said. Capitals, marks and "9" for "nine" do not count. In brackets the range that would hold 95 of 100 such samples |
| Difference | The same recordings, model against model, drawn in pairs. If the range does not contain 0, it is not chance |
| Requests understood | The app's own rules read the words: the right action, title, date, time and amount. This is what a person notices |
| Refusals taken as a yes | Must be 0 |
| Noise carried out as an order | Must be 0. Noise after which the app only asks "Add this?" is counted by itself |
| Time | Middle and slowest tenth, for each recording |
| Memory | The most the program had, with the model open. Reported only; it is no part of the rule |

Mistaken wakes belong to the wake phrase, not to these models. `wakeword/bench.py` counts them: [test results](ORIVY_VOICE_TEST_RESULTS.md).

**A model may replace another only if** no refusal became a yes, no noise was carried out, it understands more requests, it is not worse by more than half a point on real speech of either kind, and it takes at most a tenth longer on a quiet computer.

## Results so far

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

The larger model is better everywhere, on real people too: for Indian English 4.1 points fewer wrong words (between 1.7 and 6.5), for other English 1.6 points (0.5 to 3.0). **The verdict is still "no", because it is slower**: 16.7 s against 9.9 s for each recording, with three programs side by side. Its time on a quiet computer is not known, and the rule of a tenth will most likely not be met. Then the owner has to decide whether better words are worth the wait.

The synthetic Indian voices are much harder than the two real people. Part of that is the voice and not the accent, so these rows compare models and do not say how well ORIVYN understands Indian English.

## Not measured

- The trained model: all of it.
- Time on a quiet computer: all three.
- The owner's own voice, real people speaking requests, children and older people.
- A phone's microphone from a distance, a Bluetooth headset: [device test plan](ORIVY_VOICE_DEVICE_TEST_PLAN.md).
- Real Hindi and Telugu requests: [language evaluation](ORIVY_VOICE_LANGUAGE_EVALUATION.md).
