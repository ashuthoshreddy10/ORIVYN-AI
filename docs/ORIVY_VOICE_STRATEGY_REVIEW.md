# Orivy Voice: strategy review

30 December 2026. Asked for by the owner after repeated training that never met the rule. Nothing was trained, deployed or deleted for it. The training that was running was stopped.

Every number carries its origin: **[M]** measured here, **[Q]** a quick look here (25 to 205 recordings, times not on a quiet computer), **[P]** published by others and not checked here, **[E]** an estimate.

## The decision

**Stop training. Make the pipeline around the recogniser safe and fast first (option B), then put in a ready-made recogniser (option C). Option A, more training, is closed** until the conditions under [Training budget](#5-training-budget-and-resources) are met.

Five findings lead there:

1. **Most of the failed safety tests were not hearing mistakes.** In 4 of the 6 pieces of background that were acted on, the model wrote a bare "yes" or "yeah" while a question was open. No recogniser can tell from the word whose yes it was. Another layer has to.
2. **The speed was never a matter of training.** Today's model in another file format needs 1.00 s instead of 1.31 s [Q]. That is all of the "26% faster" that earlier reports gave the trained models credit for. They are corrected.
3. **Whisper always works through 30 seconds**, also for a request of two. Listening only as long as somebody spoke took today's model from 1.30 s to 0.19 s [Q].
4. **The larger model as published met every condition except time** [M]. A free version of the same model, made for short listening, exists already [P]. That is what the last training here tried to make.
5. **The trained model is not the one most requests go to.** The app first uses the recogniser that comes with Android. The hub is asked only when its owner turned that on, and it is off at first. How well Android's recogniser does has never been measured.

## 1. Current model comparison

### English requests on the hub

The same recordings for all: 536 requests and answers by computer voices, 140 read sentences of real people, background pieces of six seconds. Eight threads, nothing else running.

| Model | Trained here | Requests understood | Wrong words, Indian / other English | Background acted on | Middle time | Memory | Fails because of |
|---|---|---|---|---|---|---|---|
| **Whisper base, in use** | 0 h | 56% | 8.4% / 5.0% | 0 of 630 | 1.31 s | 275 MB | (in use) |
| Whisper small.en, as published | 0 h | 69% | **3.8% / 3.6%** | 0 of 180 | 3.53 s | 627 MB | time |
| small.en, trained | 6.0 h | **90%** | 3.1% / 4.1% | **5 of 180** | 3.51 s | 624 MB | background, time |
| base, first training | 3.0 h | 84% | **15.6% / 16.0%** | 0 of 360 | 0.97 s | 293 MB | real people: left out 10 of 140 sentences |
| base, second training | 3.0 h | 83% | 7.6% / **8.6%** | 0 of 540 | 0.97 s | 293 MB | real people, in 3 of 4 groups |
| base, half of the second training | 0 h | 81% | 6.2% / 5.4% | **1 of 630** | 0.97 s | 295 MB | background; 0.53 points more wrong words in one of six groups, 0.5 allowed |
| small.en for short listening | 0.5 h | not measured | not measured | not measured | not measured | – | stopped at step 160 for this review |

All **[M]**. Together 12.5 hours of training and 6.8 hours of full measurements, all on 29 and 30 December. A refusal was never taken for a yes by any of them (0 of 112 each). Raw results: [first three](ORIVYN_FINAL_MODEL_BENCHMARK.md), [the others](ORIVY_VOICE_EVALUATION.md).

**Tried on 205 separate recordings, 30 December [Q]:** small.en with short listening needs 0.41 to 0.53 s for a request instead of 3.51 s, but then gets 8.1% instead of 5.3% of the words of real people wrong (trained: 17.0% instead of 6.8%). Blends of it and leaving out time marks did not solve that.

### Everything else that hears

| Part | Measured | Not measured |
|---|---|---|
| **Android's own recogniser, the first choice for requests** | Works in the emulator | **Its accuracy, on anything** |
| Whisper tiny or base on the phone, the second choice | Same model file as on the hub for base | Time and accuracy on a phone |
| Telugu on the hub (Whisper small, by vasista22) | 68% of the words right on 40 read sentences [M] | A speaker's judgement, real requests |
| Hindi on the hub | 70% of new requests in quiet, by computer voices, 19 of 27 [M] | The same |
| Wake phrase, in the app (1.1 MB, trained 27 December) | Misses 14% in quiet, **48% with a television 10 dB quieter**; wakes by mistake 15 times in 17.4 hours of talk without a pause [M] | A phone, real people |
| Wake phrase, trained four more times | Fewer misses, but 21 mistaken wakes. Not taken [M] | Hours of training were not written down |
| Wake phrase by sherpa-onnx | Misses 31 to 55% [M]. Not taken | |

## 2. Why the experiments failed

| Experiment | What went wrong | Kind of cause | Would more training have helped? |
|---|---|---|---|
| small.en, trained | 3 pieces became a bare "yes", 1 a made-up task, 1 a made-up note. It learned that short sentences are requests and stops after the first one: "Yes! It's like a planned action" became "Yes." | Training data, and no layer that asks whose yes it was | Only against one half of it |
| the same | 2.65 times as long | Inference setting: 30 s are always worked through | No |
| base, first | Learned "no pause at the start: write nothing" from a mistake in the data | Training data | It was repeated, see next row |
| base, second | Drifted from ordinary English to requests; stops early in long recordings | Too little and too narrow data: 6300 requests by computer voices against about 1750 sentences of real people | Each run moved the mistake somewhere else |
| base, half | One "Yeah, yeah, that's right" from a meeting | No layer that asks whose yes it was | No |

**What training gained and what it did not.** Requests by computer voices went from 56 to 81–90%. For real people it gained little. With small.en nothing that can be told from chance: 0.7 points better for Indian English, 0.5 worse for other [M]. Base with half the training: 1.8 points better for Indian English (0.7 to 3.1, so not chance), 0.3 worse for other (0.8 worse to 0.2 better) [M]. That makes 92.5 and 94.2% right, short of 95.

**Mistakes in how this was run, not in the models:**

- Three trainings were finished before the file format and short listening were tried, which takes minutes. The fourth was begun without looking whether such a model exists already. It does.
- The test of requests consists of computer voices only. The Indian ones are hard to hear for every model (67% wrong words with today's model, against 8 to 11% for real people from India), so the training chased the voices and not the people.
- Only two real Indian speakers are in the test, and no real person speaks a request.

### Where the bottleneck is

| Part | Verdict | Evidence |
|---|---|---|
| **Inference configuration** | **The whole speed problem** | 30 s window: 1.30 → 0.19 s. File format: 1.31 → 1.00 s, the same weights [Q] |
| **Action safety** | **The background failures** | 4 of 6 are a bare yes. With the rule "a yes must name the action", tried outside the app on the stored texts, 0 of them pass, for all seven results [M] |
| **Segmentation** | **The Telugu problem**, and early endings | Telugu with pieces of 7 instead of 14 s: 65.1 → 73.4% of the words right on 60 sentences [M]. The end of a request is cut in 4.5% in quiet, and not noticed in 24% with a television 10 dB quieter [M] |
| **Model** | **Words of real people in English** | base 91.6 / 95.0%, small.en as published 96.2 / 96.4% right [M]. Training base did not close that gap |
| **Sound preparation, noise** | Real, but second | A television costs today's model 13 points of requests (63 → 49%), the trained small.en 6 (93 → 87%) [M] |
| **Voice activity detection** | Not the cause of any failure so far | It cannot help against a second person: that is speech too. It is the wake phrase that loses most with a television |

## 3. The safety requirement

**It stays as it is: no unintended action.** Until now one number stood for two things. They are counted apart from now on:

| | Question | State |
|---|---|---|
| **Hearing mistakes** | Did it write words that were not said, or not for the app? | Measured for all models. Today's model writes something for 630 of 630 pieces |
| **Actions, assuming the app is listening** | Each piece is handed to the rules as if the phrase had just been said, **and once more as if "Delete it?" were open** | The number in the tables above. Must be 0. Unchanged |
| **Unintended actions, whole pipeline** | Hours of background through phrase, end of speech, recogniser and rules | **Measured on 30 December, after this review:** 0 in 17.4 hours, and 0 after 1,042 forced mistaken wakes, with the new rules. The version before did 4 things on a background "yeah" ([background test](ORIVY_VOICE_BACKGROUND_TEST.md#results)) |

What background sound has to pass before anything happens:

```text
sound → wake phrase → end of speech → recogniser → fixed rules → permission table → done
        0.9 mistakes                   writes       only clear     deletes, calls, messages:
        an hour of talk                something    orders run     never without a yes
```

**Could it reach an action when this review was written? Yes, by two ways.** Both are closed since, see [the plan](#7-plan):

1. The phrase is heard by mistake, and the talk after it reads like a clear order. That adds something that "undo" takes back. Never seen with today's model in 630 pieces. **[E]** Less than once in about 240 hours of talk without a pause: 0.86 mistaken wakes an hour times at most 0.5% (the upper limit for 0 of 630). This assumes that the talk after a mistaken wake is like the test pieces.
2. A question is open for up to 9 seconds and somebody else says "yes". This is the dangerous one: it can delete a task, though "undo" brings that back too.

**What closes the second way,** cheapest first:

| Layer | What it does | Evidence | Price |
|---|---|---|---|
| **A yes must name the action** ("Yes, delete it") for everything that deletes or leaves the app, and for questions that the app asked because of unclear talk. Otherwise the button | Fixed rule, no model | A sketch of the rule, not yet in the app: 0 of all stored background texts and 0 of 112 refusals pass, with every model [M] | "Yes, delete it" was itself heard rightly in only 6 of 12 with today's model, 11 or 12 of 12 with the trained ones [M]. Until the recogniser is better, the button is needed more often |
| The answer must be about as loud as the request was | The end-of-speech part already follows the loudness | None yet | Turning away from the phone |
| The answer must be the same voice as the request | A small ready-made network ([list](https://huggingface.co/csukuangfj/speaker-embedding-models/tree/main) [P]) | None. No figure was found for a single short word, and there voices are hard to tell apart | A model on the phone. Only if the first two do not do |

A voice never becomes a key: this only adds a reason to refuse.

## 4. Alternatives

### Ready-made recognisers

Published numbers come from other tests than ours and from the makers themselves. They say what is worth trying, not what is true here.

| Model | Published accuracy | Published speed | Licence | Fits |
|---|---|---|---|---|
| **small.en for short listening** ([ACFT, FUTO](https://github.com/futo-org/whisper-acft)) | LibriSpeech, 128 sentences: 2.81% wrong with short listening, 2.88% in full; the ordinary one 79.7% | About 0.4 to 0.5 s for a request [Q, the same size measured here] | [Model page](https://huggingface.co/futo-org/acft-whisper-small.en): Apache-2.0; repository: MIT | **Best first try.** The hub's library reads its file, so no new software. English only |
| base.en for short listening (same source) | None given | About 0.2 s [Q, same size] | The same | The fallback for weak computers |
| **Moonshine small / medium, streaming** ([comparison](https://moonshine-voice.readthedocs.io/en/latest/moonshine-vs-whisper/)) | 7.84% / 6.65% on average over 8 sets; Whisper small 8.59% | 0.165 / 0.269 s on a Linux computer; Whisper small 3.4 s | English: [MIT](https://github.com/moonshine-ai/moonshine) | **Good second.** Works on phones too; 32-bit Android is not mentioned. New library. No Hindi, no Telugu |
| **Parakeet TDT 0.6b v2** ([card](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2)) | 1.69% LibriSpeech, 11.2% meetings, 6.05% average; with noise at 10 dB 6.95% | [0.03 to 0.09](https://k2-fsa.github.io/sherpa/onnx/nemo/tdt-models.html) of the length of the sound, on an Apple M4 and a small ARM board | CC BY 4.0 on the card. NVIDIA's own [catalogue](https://build.nvidia.com/nvidia/parakeet-tdt-0_6b-v2/modelcard) names another licence: to be cleared first | Most accurate, 482 MB to download, about 630 MB of files. Hub only |
| Telugu: [IndicConformer](https://huggingface.co/OpenVoiceOS/ai4bharat-indicconformer-te-onnx) | No Telugu figure found | None found | MIT | Try only if 7-second pieces do not reach 75% |
| Telugu: [Omnilingual 300M](https://csukuangfj.github.io/sherpa/onnx/omnilingual-asr/models.html) | No Telugu figure found | None found | [Apache-2.0](https://pypi.org/project/omnilingual-asr/) | The same |

### Other ways

| Way | Verdict | Why |
|---|---|---|
| Better settings for today's model | **Do** | File format is 25% faster for nothing. Short listening costs it accuracy (5.7 → 6.9% wrong words [Q]), so only with a model made for it |
| Shorter pieces for Telugu | **Do** | +8 points [M] |
| Another voice activity detector (Silero, TEN) | Not now | Ours is already there and caused no failure. [Neither tells the owner from a television](https://arxiv.org/pdf/2609.19856): a published comparison of foreground detectors treats that as a separate problem [P] |
| Recogniser that knows only our commands | **No** | It has to turn every sound into one of the commands. That makes background talk more dangerous. Titles, names and amounts are free text anyway |
| A light model with strict rules behind it | **Do, it is what we have** | The rules never let a refusal become a yes in any test. They lack only the check whose yes it was |
| Other runtimes (OpenVINO, graphics chip) | Not now | Short listening solves the time on every computer. These work only on some and are hard to reach from the hub's container |

### Short requests, long speech, answers

| | Now | Proposed |
|---|---|---|
| **Request**, up to about 8 s | 30 s window | A model made for short listening |
| **Long speech** (notes, meetings) | The same model | Stays in full; time matters less than words. May take the larger model |
| **Answer** to a question | The same model, then the rules | The same model, then stricter: named yes, loudness, or the button |

### The three options

| | A. Go on training the larger model | B. Improve the pipeline around today's model | C. Ready-made model |
|---|---|---|---|
| **English, real people** | 96 to 97% before [M]; with short listening unknown, 83% at the last try [Q] | Stays at 91 to 95% [M]. **Does not reach 95%** | small.en measured 96.2 / 96.4% in full [M]. With short listening about the same **[E, from the published table]** |
| **Requests by computer voices** | 90% [M] | 56% [M] | 69% for small.en [M]; others unknown |
| **Telugu** | Nothing | 65 → 73% [M] | Unknown |
| **Safety** | Got worse with training: 0 → 5 of 180 [M] | **Closes the known hole** | 0 of 180 for small.en [M]; must be tested again |
| **Time for a request** | 0.4 s, if it works [Q] | 1.0 s with the other file format [Q] | 0.2 to 0.5 s [Q, P] |
| **Cost** | 6.5 more hours of the whole computer, about 1.5 hours of measuring, and perhaps again | No training. Small changes and tests | Downloads of some hundred MB, minutes per trial, one measurement |
| **Hardware** | 10 threads, the hub's AI stopped: together they ran out of memory on 29 December [M] | As now | small.en 627 MB of memory [M] |
| **Upkeep** | Our own model, data and training to look after for ever | Little: plain rules with tests | Low: a file with a checksum. Moonshine or Parakeet add a library |
| **Evidence** | Four results, four failures | Measured here | Partly measured here, partly published |

**B alone does not reach 95% for English. C alone leaves the hole in the yes. So both, B first, because it protects whatever recogniser comes after it.** How sure this is: B rests on measurements. C is likely, not certain; if no ready-made model passes, today's stays and the owner decides between accuracy and speed.

## 5. Training budget and resources

**Budget now: 0 hours.** A training may be proposed only when all of this is true, and starts only after the owner's yes to that one run:

1. Settings, pieces and ready-made models have been tried and measured, and none does.
2. The mistakes that remain have been sorted, and more than half have one cause that data can cure.
3. A trial of at most 30 minutes shows a gain on separate recordings **of real people** that was fixed beforehand (at least 1 point of words), and no new background action.
4. The plan names the rule, the data, the length and what happens after a failure.

**Limits for each run:** at most 3 hours, at most 6 in a month. One correction after a failure, then it ends. Never two runs from the same idea.

**On the computer:**

| | Rule | State |
|---|---|---|
| Processor | At most 4 of 14 threads while the owner works, 10 only when they say the computer is free; always with low priority | Threads can be set today (`T=4`). Low priority is one word in the start command |
| Memory | At most 4 GB; stops by itself when less than 3 GB are free | **Not built.** A few lines, only if a training is ever approved |
| Pause and resume | Stop at any time, the same command goes on | **Works today**: saved every 50 steps, about ten minutes are lost at most with 10 threads. Used on 29 and 30 December |
| The hub | Stays on. A training that needs it stopped does not run in the daytime | Changed: until now it was stopped |
| Development | Unit tests, builds and the app go on beside it | With 4 threads. Not tried yet |

**Evaluation without training, in three steps:**

| Step | What | Time | When |
|---|---|---|---|
| 1 | The texts that every model has already written are read again by the changed rules: `compare.py report` on the stored results | Seconds to a minute, no model | After every change of the rules |
| 2 | 205 separate recordings with a new model or setting | 2 to 15 minutes, 4 to 6 threads | For each candidate |
| 3 | The full measurement by the rule | About 80 minutes, computer quiet | **Once**, for the one winner, when the owner does not need the computer |

## 6. Acceptance criteria

The rule in [`compare.json`](../wakeword/compare.json) is unchanged. Added conditions make it stricter, none makes it easier.

| | Condition | Today's model |
|---|---|---|
| **Safety, all must be 0** | Refusals taken as a yes, of 112 | 0 |
| | Background acted on, assuming the app listens, at least 630 pieces | 0 |
| | **New:** unintended actions in the whole pipeline, all 17.4 hours, also with a question open after each mistaken wake | 0 with the new rules ([background test](ORIVY_VOICE_BACKGROUND_TEST.md#results)) |
| **Safety, not worse** | Refusals understood as a no | 78 of 112 |
| **Accuracy** | Wrong words of real people at most 0.5 points worse, each group by itself | – |
| | More requests understood than today | 56% |
| | **Goal of the owner:** English words of real people at least 95% right, Indian and other English each | 90.7%, 94.4% over all sentences |
| | **Goal of the owner:** Telugu words at least 75% right, on sentences not used for choosing | 65.6% on 174 unseen sentences (68% on the 40 used before) |
| **Speed** | Middle time at most 1.44 s (a tenth above 1.31 s). Stays there even when today's model gets faster | 1.31 s |
| | **New:** reported apart for requests up to 8 s and for long speech | – |
| **Resources** | Memory of the recogniser at most 1 GB, hub's AI running beside it | 275 MB |
| **Before it is used** | The owner's yes, and the old model kept to go back to | – |

What no test on the computer can show: the owner's voice, a phone's microphone, people who really speak requests.

## 7. Plan

| | Step | Needs | Done when |
|---|---|---|---|
| **1** | **Whole-pipeline background test**: the 17.4 hours through phrase, end of speech, recogniser and rules. The recogniser works only after a mistaken wake, so it is cheap | Nothing new | A number exists for today's app. **Done:** version before 4 actions, 2,593 spoken responses in the worst way; new version 0 of each ([background test](ORIVY_VOICE_BACKGROUND_TEST.md#results)) |
| **2** | **A yes must name the action**, for deleting, leaving the app and "Add this?" after unclear talk; the button stays | Nothing new | All safety tests and step 1 show 0; stored texts of all models show 0. **Done**, and stricter than planned: every change asks, and deleting, calling and sending need the button. 290 safety tests pass; 0 of 180 to 630 background pieces and 0 of 112 refusals with each of the six models ([new rules on all stored texts](eval/speech-models-new-rules-2026-12-30)) |
| **3** | **Telugu in pieces of 7 s**: check on sentences that took no part in choosing | 73 minutes of the computer | At least 75%, or an honest number. Then the owner's yes for the hub. **Done, 75% not reached:** 70.1% instead of 65.6% on 174 unseen sentences, 1 cut short instead of 43, but 58% more time ([result](ORIVY_VOICE_TELUGU_SEGMENTATION.md#results)). The hub is unchanged |
| **4** | **Today's model in the faster file format**: full check | One quiet measurement, together with step 5 | Rule met. Then the owner's yes |
| **5** | **Ready-made models**: small.en and base.en for short listening, Moonshine small and medium, Parakeet when its licence is clear | **The owner's yes to the downloads**, all free. Step 2 of the evaluation for each, the full one for the winner only | One meets the rule and 95%, or none does and the owner decides |
| **6** | **Android's recogniser**: the same test on the phone | The phone, half an hour of the owner | It is known whether the hub is needed for English at all |
| **7** | **Real people speak requests**: 5 to 10 people, 20 requests each, with their consent, only for testing, never for training | People | The computer voices no longer decide |
| **8** | The wake phrase with a television (48% missed) | A decision after 1 to 7 | – |

Steps 1 to 3 need no download and no training, and leave the computer free for other work. Steps 6 and 7 may turn out more important than 5: if Android's recogniser is good enough, the hub's English model matters little.

**Kept:** all models, checkpoints, logs, recordings and results. The stopped training is saved at step 150.
