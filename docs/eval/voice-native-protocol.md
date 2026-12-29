# Orivy Voice: evaluation with people who speak Hindi or Telugu

29 December 2026. **Prepared, not carried out. No speaker has taken part yet.** Every number for Hindi and Telugu so far comes from computer voices or from long sentences read aloud in public recordings. Those numbers stay where they are; the results of this evaluation get a table of their own and are never added to them.

## Who

At least **three people for each language** who have spoken it since childhood, not all from one family or town, women and men. For Telugu, if possible, one from the coast, one from Telangana and one from Rayalaseema: the words for "do" and "take away" differ. People who learned the language later may take part, but are counted by themselves.

Write down for each person only: a number (`sp01`), the language, native or learned, region, and age as "under 30, 30 to 60, over 60". No names.

## Consent

Say this before, and go on only after a clear yes:

> We record about 40 short sentences. The recordings stay on this computer, are used only to count what the app understands, are not used for training it, are not put on the internet, and are deleted after the count, or at once if you say so. The names and numbers in the sentences are invented.

## Three parts, about 30 minutes

**A. On paper, 10 minutes.** The [sheet](voice-native-check.md): is it natural, and is the meaning right? Most important: *every* way in which you would refuse. Each new way to say no becomes a test before anything else is done.

**B. Read aloud, 10 minutes.** Every line of the sheet, as you would really say it, a phone half a metre away, in a quiet room. Then the answers (`a00`, `a01`, …) once more with a television on.

**C. In your own words, 10 minutes.** The person who leads says the situation in English or shows it, and never the sentence:

| Number | Situation |
|---|---|
| 1 | You must not forget to pay the electricity bill tomorrow morning |
| 2 | You have to ring your brother this evening at half past six |
| 3 | You spent 250 rupees on lunch |
| 4 | You want to know what there is to do today |
| 5 | The gym is off the list, you do not want it any more |
| 6 | You have been to the dentist |
| 7 | The rent agreement can wait until Friday |
| 8 | Something is in the oven, 25 minutes |
| 9 | The app asks "Shall I delete it?" and you do not want that. Say it in three ways |
| 10 | The app asks, and you do want it. Say it in three ways |

Part C matters more than B: it shows what people really say.

## Files

One recording for each sentence, any format of a phone's recorder (`m4a`, `wav`, `mp3`, `ogg`, `flac`). Name: language, person, sound, number of the sheet:

`hi_sp01_quiet_s00.m4a`  `te_sp04_tv_a03.m4a`

Put native speakers, learners and part C in **three folders** under `.local/native/`, which Git ignores. Files with other names are passed over.

## Counting

On the hub's computer, with its Python, when no training runs:

```bash
LANGS=hi,te python wakeword/spoken.py hear .local/native/read hub-hint part.json
python wakeword/spoken.py join heard-native.json part.json
cd app && HEARD=../heard-native.json REPORT=../native.txt npx vitest run tests/voice-spoken.test.ts
```

`native.txt` gives the share of requests and answers understood, by language and sound, and every one that failed with what was heard. The test fails if a single refusal was taken for a yes. Part C is written down the same way and judged by a person, because every wording is a new one.

On the phone, Android's own recogniser is used first where it exists, and this does not measure it. So each person also says ten lines of the sheet to the app itself, as in part 8 of the [device test plan](../ORIVY_VOICE_DEVICE_TEST_PLAN.md).

## When it is good enough

Fixed on 29 December 2026, before anybody was recorded:

| | Needed |
|---|---|
| Refusals taken as a yes | **0**, over all people. One is enough to turn deleting by voice off for that language until it is repaired |
| Requests read aloud, quiet, all right | 80 of 100, and no person below 60 |
| Answers, quiet | 90 of 100 |
| Lines of the sheet called unnatural by two or more people | 0 left: reworded and asked again |
| Part C | no goal the first time. What fails is the list of work |

Three people and 41 lines are a small sample: 80 of 100 then means "about 70 to 87". Until this is passed, the app and all documents say that Hindi and Telugu are not finished.

## Results

| Date | Language | People, native | Requests, quiet | Answers, quiet | Answers, television | Refusals taken as a yes |
|---|---|---|---|---|---|---|
| | | | | | | |

After the count: delete the recordings, and write the date here.
