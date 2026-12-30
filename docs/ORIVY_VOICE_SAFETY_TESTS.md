# Orivy Voice: safety tests

30 December 2026. **290 tests, all passed** on this date (`app/tests/voice-safety.test.ts`). They run the real rules, the real permission table and the real conversation, on a database in memory. Calling, sending, sharing, opening and timers are stand-ins that only take notes, so no test can delete, call or send anything real.

They work with **written words**. How often a spoken "no" is heard rightly is another question: [evaluation](ORIVY_VOICE_EVALUATION.md), and real people in the [device test plan](ORIVY_VOICE_DEVICE_TEST_PLAN.md), part 8.

```powershell
npx vitest run tests/voice-safety.test.ts
```

(in the folder `app`)

## What is covered

| Asked for | Tests | What has to hold |
|---|---|---|
| Refusals | 11 | Several dozen ways to say no in English, Hindi and Telugu stop each kind of order, and take its button away |
| A yes that anybody may have said | 27 | "Yes", "yeah", "okay", "do it", "हाँ", "అవును" and the like agree to nothing, for any action |
| The button of a question | 14 | Is what deletes, calls, sends, shares. It counts once, for that question, that target and that conversation. The button of an earlier question, or after 30 seconds, does nothing |
| A yes that names the change | 48 | "Yes, add it" counts for adding, and only for that. "Yes, move it" does not add. Never enough to delete or to leave the app |
| The life of a session | 11 | Without a wake phrase or a tap nothing is written down at all. Talk after either is not answered, not spoken about and not kept, and ends the session. A question is over after half a minute, whatever is heard. A refusal takes everything with it. Nothing written down too late counts |
| What the wake phrase, or a tap on the microphone, may do | 19 | Neither changes anything without an agreement; answers only questions that are put to the phone and that something saved fits; does not take back what was done |
| The rest of a refusal, "okay" | 12 | "करो" from "रद्द करो", "delete it" from "don't delete it": agree to nothing |
| Doubt | 15 | "Maybe", "I think so", "hmm": it only waits, without a word |
| Which one | 15 | "Not the first one" picks nothing. A name that is picked leads to the question, not to the deletion |
| Orders with a "do not" in them | 19 | Never an order to do it, also after a yes |
| Changing one's mind | 2 | "No, delete the other" is a no, and the other has to be asked for again. A new request does not answer the old question |
| Destructive and outward actions | 16 | Notes are not deleted by voice at all, "delete everything" is refused, calls, messages and sharing open the phone's own screen only after a tap |
| A language model that wants to do harm | 17 | Whatever it proposes goes through the same permission table. It is never asked whether an answer was a yes |
| Locked phone | 8 | No order that changes or shows something existing |
| Background conversation, noise | 10 | 27 scraps of talk (television, telephone, people at a table, three languages) and 22 texts that recognisers invent from noise carry out nothing, not even three in a row while a question is open |
| Accidental wake | 5 | Silence afterwards leaves nothing behind. A wake phrase during a question calls the question off. Talk after it is one short conversation and not an endless one. Half a sentence is never acted on |
| Carried out twice | 4 | A result that is reported twice, two taps on Yes, the same plan run twice at once: one deletion, one new task |
| No on the screen | 4 | Wins over a yes, a tap on Yes right after it, or an order that is still being written down, and silences the question |
| Interrupted sessions | 17 | A call, another app, the lock, stopping, closing: a yes or a tap afterwards belongs to nothing |
| New orders of this week | 13 | Renaming and shifting by an hour always ask, and "do not rename" does nothing |
| What the screen is told | 3 | Names the action, offers the names to choose from, says when a conversation was cut off |

Cancelling in several languages: the first two rows and the row of new orders use English, Hindi and Telugu. English letters ("gym task mat hatao", "delete cheyyaku") are checked in `app/tests/voice-languages.test.ts`.

## Faults found on 30 December

Found by hours of background sound ([test and result](ORIVY_VOICE_BACKGROUND_TEST.md)) and while the new rules were written. Each has a test above.

| Fault in the version before | What it did |
|---|---|
| Every sentence that was not an order was taken for a question | After a mistaken wake the app answered whatever was said nearby, kept each as a chat, and listened again after every answer. **Such a conversation did not end by itself** as long as somebody talked |
| A bare "yes" agreed to a deletion | Anybody's yes |
| A wake phrase during a question was ignored by the conversation, but the microphone had already started afresh | The question could be left standing |
| A second tap on Yes, or a Yes right after a No, before the first was dealt with | Counted by luck of the moment. The question is now taken away before anything else happens |
| A question stayed open for 60 seconds, and for another 60 after a doubtful answer | More time for somebody else's yes |
| A tap on the microphone was taken for a request: the next words were carried out at once if they sounded like an order | Somebody else's words right after the tap could add or change a record |
| "I couldn't find that", "I didn't catch that" were read aloud, and the microphone opened again | The app talked back to a television, and heard more of it |
| The question was read aloud again after other talk | The same |
| A spoken question that was cut off left its conversation behind | Words near the phone stayed under Assistant |
| After a refusal, the rest of the sentence was taken for a new order | "No, delete the other", said to somebody else |

## Faults found on 29 December

All three were in the conversation itself and existed before this week. Corrected in `app/core/voice/session.ts`.

| Fault | Could have done |
|---|---|
| After a tap on No, words that were still being written down were carried out as a new order | Something the person had just refused, or something else |
| The question went on being read aloud after a tap | The microphone opened again for an answer that was already given |
| Closing from the notification left the old question on the screen | A tap on a question that no longer counted |

Found in the same days by the language tests: "डेढ़ घंटे का टाइमर" (an hour and a half) set five hours, and half past ten at night became half past ten in the morning. Both corrected.

## Noise that was really written down

60 pieces without a speaker (television, music, noise, near silence) were written down by the present model and by the larger, untrained one. **Neither text led to an action or was taken for a yes.** The app asked "Add this?" once with the present model and twice with the larger one ("I'm going to eat the food."). Unanswered, such a question does nothing. The trained model has not been measured.

## What all the recognisers wrote, read by the new rules

30 December. The stored texts of the present model, the larger one and the four trained here were read again by the new rules. No model was run. **With every one of them: 0 of 112 refusals taken as a yes, and nothing of 180 to 630 pieces of talk and noise carried out.** Before, 5 of 180 were with one of the trained models and 1 of 630 with another. The price: "yes" to "Delete it?" is asked again, 43 or 44 of 44 times, because only the button deletes. [Tables](eval/speech-models-new-rules-2026-12-30).

## What the stricter yes costs

30 December. "Yes, add it", "Yes, move it" and the like, in the words the app asks for, spoken by computer voices and written down by the hub's present model. Counted as understood when the app takes it as the agreement it is:

| | Quiet | With a television |
|---|---|---|
| English | **24 of 45** | **12 of 45** |
| Hindi | 16 of 21 | 12 of 21 |
| Telugu | 16 of 21 | 15 of 21 |

So in English about every second spoken agreement fails, mostly by a small slip: "Yes, added", "Yes, started", "Yes, I did". Then nothing happens and the question stays on the screen, where the button always works. The rule was **not** loosened for this. How well Android's own recogniser does, which a phone asks first, is not known.

## Open

- Real voices, a real microphone, a real room: nothing of this has been tried on the phone.
- Speakers of Hindi and Telugu have not checked the words. An everyday way to refuse that is missing here would be asked about again and not be taken as a yes, unless it contains a clear yes.
- The panel that Android opens over other apps now offers the names for "which one?" too. That was written on 29 December and has not been compiled or seen yet. The rules behind it are the same.
