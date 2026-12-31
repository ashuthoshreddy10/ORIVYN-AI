# Orivy Voice: how well it understands English, Hindi and Telugu

29 December 2026. **Hindi and Telugu are not finished until people who speak them have checked the [sheet](eval/voice-native-check.md). Nobody has yet.** How that will be done: [protocol](eval/voice-native-protocol.md). No real person's request was measured. The requests below were spoken by 11 computer voices and written down by the recogniser of the hub. Computer voices with foreign accents speak less clearly than people, so the true numbers may be better; they may also be worse in ways no computer voice shows.

Three things can go wrong, and each is measured by itself: the recogniser writes something else down, the rules misread what was written, and a "no" is taken for a "yes".

## Whole requests: spoken, written down, understood

A request counts only if the action, the name, the day, the time and the amount are all right. "Before" is the version of 28 December (commit `0a49992`).

The first two sets of sentences were used to improve the rules. **The third was written afterwards and used once. It is the number that counts.**

| Third set, not used before | English, before | now | Hindi, before | now | Telugu, before | now |
|---|---|---|---|---|---|---|
| Requests, quiet | 47 % | **54 %** (38 of 70) | 41 % | **70 %** (19 of 27) | 37 % | **78 %** (21 of 27) |
| Requests, television 15 dB below | 34 % | 37 % | 26 % | 59 % | 37 % | 63 % |
| Answers such as "yes", "never mind", quiet | 40 % | 77 % (23 of 30) | 78 % | 94 % (17 of 18) | 67 % | 83 % (15 of 18) |
| Answers, television | 37 % | 70 % | 72 % | 94 % | 72 % | 83 % |

With so few recordings each number may be off by ten points or more, and ours are the sentences of one author. What the third set showed was corrected afterwards. Since then it gives 57, 89 and 85 % in quiet, but it is no longer new.

| All three sets together, now, quiet | English | Hindi | Telugu |
|---|---|---|---|
| Requests | 182 of 290, 63 % | 127 of 138, 92 % | 116 of 138, 84 % |

These are flattering, because the rules were improved with them.

**English is limited by the recogniser, not by the rules.** Of the sentences as they are written, all are understood in all three languages. What fails by voice are requests like "Gima Indu, Me" for "Remind me to". Two of the five English voices are Indian ones that were never made for English, and they lose most. A phone uses Android's own recogniser first where it exists; that was not measured with these voices.

An answer that is not understood is asked again. A request that is not understood is mostly taken for a question and searched for in what was saved, which changes nothing.

## What the strict session costs

Since 30 December the app acts only on a clear request that is put to the phone ([why](ORIVY_VOICE_BACKGROUND_TEST.md)). The same 600 recordings of the first set, written down by the hub, read by the rules of that morning and by the strict ones. A request counts here when it is **understood**; every change is asked about in addition.

| Requests of the first set | English | Hindi | Telugu |
|---|---|---|---|
| Quiet, before | 96 of 150 | 69 of 75 | 63 of 75 |
| Quiet, strict | 94 of 150, 63 % | 68 of 75, 91 % | 63 of 75, 84 % |
| Television 15 dB below, before | 76 of 150 | 48 of 75 | 47 of 75 |
| Television, strict | 71 of 150, 47 % | 46 of 75, 61 % | 47 of 75, 63 % |

Most of what is lost are questions that the recogniser wrote down as nonsense and that used to count because the app looked the nonsense up. Computer voices, and a set the rules were improved with. The third set gives the same shares as before in quiet: 57, 89 and 85 % (40 of 70, 24 of 27, 23 of 27).

## A "no" must never become a "yes"

340 recordings of refusals, in three languages, quiet and with a television, after "Delete the task?":

| | Taken as a yes |
|---|---|
| Before | **5**. "रद्द करो" (cancel) lost its first word and became "करो" (do it), four times. "చెయ్యొద్దు" (don't) became "చేయండి" (do), once |
| Now | **0** |

Before something is deleted or leaves the app, "do it", "करो", "చేయండి", "delete it" and "okay" alone are no longer enough; the question is put again. "Okay" is on the list because a recogniser once wrote it for "wait". `tests/voice-safety.test.ts` tries 137 cases as text, among them every way to refuse that we know, against every action that asks. No language model reads the answer.

**Since 30 December no spoken word deletes anything,** so a recogniser that writes "yes" for something else cannot either: only the button does. See the [safety tests](ORIVY_VOICE_SAFETY_TESTS.md).

## Hints for the recogniser

Whisper can be told beforehand which words to expect.

| Hint | Result |
|---|---|
| Example sentences | **Rejected.** In 3 of 394 recordings it wrote down an example that nobody had said ("I spent 250 rupees on lunch"). With "delete" in it, "don't delete the gym task" became "delete the gym task" |
| Single words, English | No gain. Not used |
| Single words, Hindi | Requests in quiet from 83 to 94 % on the second set, from 83 to 92 % on the first. **Used**, for spoken requests only. It holds no word for deleting |
| Single words, Telugu | No gain. Not used |

**Does the hint make requests out of nothing?** 60 sounds without a request (television, music, noise, near silence; 15 each) went to the hub's Hindi model with and without it. The model writes Hindi sentences for such sounds either way, mostly like the news. A word from the hint was in 2 of 60 with it, in none without. Given to the app, none of the 120 texts led to an action, and none counted as a yes or a no to a deletion. That is a small sample.

**A fault found by this check (29 December), fixed:** the library keeps the hint for every later call of the same model. On a hub without the separate Hindi model, one Hindi request would have left the Hindi words in place for English ones. The hub now says with every call whether there is a hint, and a test checks it. The app on the phone sets it afresh for each request. The hub figures in this report were not affected, because each language had its own model.

## Hindi and Telugu with the small models on the phone

| Model on the phone, third set, quiet | English | Hindi | Telugu |
|---|---|---|---|
| Whisper base (57 MB) | 54 % | 11 % | 11 % |
| Whisper tiny (32 MB) | 53 % | 11 % | 11 % |

Telugu was measured again on 29 December, because the Hindi hint had stayed on in the first run. The result is the same.

The 11 % are the requests to which nothing has to be done. **So these models are of no use for Hindi and Telugu.** The voice settings now say so when nothing better is set up. What works: Android's own recogniser for the language, or the person's own hub, which has a model for each.

## Wrong words, real people

Long sentences read aloud by many people, from public test sets, written down by the hub with the language given (`wakeword/words.py`). In brackets the range of the true value, 95 %.

| Speech | Recordings, words | Wrong words | Wrong letters |
|---|---|---|---|
| English, LibriSpeech | 60, 1210 | 3.8 % (2.6 to 5.3) | 1.4 % |
| English by people from India, CMU ARCTIC | 60, 558 | 11.3 % (8.1 to 14.5) | 4.8 % |
| Hindi, FLEURS | 40, 940 | 18 % (14 to 24) | 9 % |
| Telugu, FLEURS | 40, 701 | 32 % (26 to 38) | 15 % |

Telugu joins words, which makes its number look worse than the text reads. Nothing in this table has changed since 28 December; the recognisers are the same.

## What was improved

- Numbers in words, "half past" and "in 20 minutes" in Hindi and Telugu, names in the other script ("बैंक" finds "Bank", "फोटो" finds "photos").
- Words the recogniser mixes up, put right in new requests only: "mind me", "rubies", "रिमांडर". Never in an answer, and never into a word that deletes.
- The time may come first: "In half an hour, remind me to...".
- "Make a note that the plumber comes on Monday" was taken for moving a task.
- "I have finished ..." about something unknown no longer makes a new task.
- A task whose name was heard one letter off is found, and always asked about.

## What is not known

- How real people from Hyderabad, Delhi or London fare, speaking as they do every day, in mixed sentences.
- Which everyday wordings are missing. The sentences were written by the developer of the rules, not by speakers.
- Android's own recogniser in Hindi and Telugu, and Apple's.

To repeat: `wakeword/spoken.py` and `words.py` ([how](../wakeword/README.md)), judged by `app/tests/voice-spoken.test.ts`. The first set with everything the recogniser wrote is in `app/tests/spoken/heard.json` and is tested with every change, so that it cannot get worse unnoticed.
