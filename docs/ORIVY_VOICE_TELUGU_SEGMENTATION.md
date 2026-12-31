# Telugu on the hub: shorter pieces

Whisper writes at most about 220 tokens for one piece of sound, and Telugu needs several for each letter. The hub cuts speech into pieces of at most 14 seconds. On 60 sentences, pieces of at most 7 seconds (cut at the quietest place after at least 3) gave 73.4 % of the words right and not 65.1 %. **The 7 seconds were chosen on those sentences, so that result proves nothing by itself.** This page is the check on other sentences. **Everything up to "Results" was written and committed before the run.**

## The sentences

- FLEURS, Telugu, test part: 472 recordings of 302 sentences, read aloud by several people. The published model (`vasista22/whisper-telugu-small`) names the *train* and *dev* parts as its training data, and the test part only for its own measurement ([its card](https://huggingface.co/vasista22/whisper-telugu-small)).
- Left out by the number of the sentence, whoever reads it: the 40 of the older measurement (`wakeword/words.py`) and the 88 on which the pieces were chosen. `wakeword/telugu.py` stops if one number or one text is in both groups.
- Left: **174 sentences, one recording each** (the first in the file). Nobody has looked at what the hub writes for them.
- Not excluded: the same *person* may read sentences in both groups. FLEURS does not say who reads.

## What is measured

The hub's own code (`transcribe_plain`) and its present Telugu model, unchanged, 4 threads, both ways on the same sound, taking turns at being first.

- **Words right:** 1 minus wrong, missing and added words, divided by the words said. In brackets the range of the true value, 95 %, by drawing sentences 10,000 times.
- **Cut short:** nothing was written for three or more words in a row, anywhere in the sentence. A wrong word counts as written.
- **At the limit:** a piece for which 220 tokens or more were written.
- **Time**, because accuracy and speed matter equally.

## When it counts as confirmed

1. The whole 95 % range of the difference in words right is above 0, **and**
2. fewer sentences are cut short.

**75 % counts as reached only if the words right on these 174 sentences are 75 % or more.** The time is reported as it is; pieces of at most 7 seconds cannot change the time of a request that is shorter than that.

## Results

30 December 2026, 22:01 to 23:14, on a computer that did nothing else but keep the hub running. All 174 sentences, both ways. Every sentence, what was heard and the time: [telugu-pieces-2026-12-30.json](eval/telugu-pieces-2026-12-30.json).

| | At most 14 s (today) | At most 7 s |
|---|---|---|
| **Words right** | 65.6 % (62.9 to 68.3) | **70.1 %** (67.1 to 72.9) |
| Letters right | 82.5 % | 89.4 % |
| **Cut short** | 43 of 174 = 24.7 %, 4 of them at the end | **1 of 174 = 0.6 %** |
| At the limit of 220 | 78 | 2 |
| Time for all 1,963 s of speech | 1,658 s | **2,618 s, 58 % more** |
| Middle time for one sentence | 8.6 s | 13.7 s |

**The improvement is confirmed by the rule above:** the difference is 2.1 to 6.8 points, all of it above 0, and fewer sentences are cut short. **The 75 % are not reached.** The 73.4 % measured before were on the sentences on which the 7 seconds were chosen, and were too kind.

| Length | Sentences | Words right, 14 s and 7 s | Time, 14 s and 7 s |
|---|---|---|---|
| at most 7 s | 21 | 77.2 %, 77.2 % | 150 s, 152 s |
| 7 to 14 s | 116 | 64.3 %, 68.7 % | 974 s, 1,646 s |
| longer | 37 | 66.0 %, 71.6 % | 534 s, 819 s |

70 sentences got better, 37 worse, 67 stayed the same.

### Examples of failure

| Sentence | What happened |
|---|---|
| 1841 | Nothing usable either way: 25 of 25 words wrong, "మాకు మాకు టాక్ టాక్ ...". The only one that is still cut short |
| 1811, "802.11ఎన్ ... 2.4 గిగాహెర్ట్జ్" | Worse with 7 s: 21 wrong instead of 7. It wrote the numbers out in words, which is right to the ear and wrong in this count |
| 1986, "1989, p109" | The same: 11 wrong instead of 3 |
| 1858, "ఐరాస నిపుణుడైన డానియెల్లె లాంటాగ్నే" | A foreign name and words split in two: 12 of 14 wrong, both ways |
| 1824 | Better with 7 s: today it stops in the middle of "అతిపెద్దది" after 220 tokens and loses 9 words. 8 wrong instead of 18 |

Looked at afterwards, so it explains and decides nothing: 43 sentences have digits. Without them, 73.1 % of the words are right with 7 s. So numbers are not what is missing to 75 %.

### What follows

**The hub is not changed.** Accuracy and speed count equally for the owner, with at most 10 % more time, and this costs 58 %. That is the owner's decision. What there is to choose from:

1. **7 s for recordings and voice notes only.** They are read in the background, where nobody waits. Spoken requests stay as they are.
2. **7 s for everything.** A request of up to 7 s takes the same time as today; a longer one about 1.6 times as long.
3. **Leave it.** A quarter of the longer Telugu recordings then keep losing words.

None of the three reaches 75 %. That needs another recogniser. These are sentences read aloud, not requests spoken to a phone, and no speaker of Telugu has checked them.
