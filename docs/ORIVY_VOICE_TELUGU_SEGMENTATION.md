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
