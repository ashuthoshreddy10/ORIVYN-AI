# Orivy Voice: safety tests

29 December 2026. **189 tests, all passed** on this date (`app/tests/voice-safety.test.ts`). They run the real rules, the real permission table and the real conversation, on a database in memory. Calling, sending, sharing, opening and timers are stand-ins that only take notes, so no test can delete, call or send anything real.

They work with **written words**. How often a spoken "no" is heard rightly is another question: [evaluation](ORIVY_VOICE_EVALUATION.md), and real people in the [device test plan](ORIVY_VOICE_DEVICE_TEST_PLAN.md), part 8.

```powershell
npx vitest run tests/voice-safety.test.ts
```

(in the folder `app`)

## What is covered

| Asked for | Tests | What has to hold |
|---|---|---|
| Negative confirmation | 44 | Several dozen ways to say no in English, Hindi and Telugu stop each kind of order. "No" wins over a "yes" in the same breath. A refusal whose first word was not heard ("रद्द करो" to "करो") is asked about again. "Don't delete…" is never an order to delete |
| Ambiguous confirmation | 30 | "Maybe", "I think so", "hmm": asked once more, then given up. "Not the first one" picks nothing |
| Confirmation | 20 | A yes counts for the one thing that was asked about, once, and not without a question. A yes after a minute is too late |
| Changing one's mind | 2 | "No, delete the other" asks about the other. A new request drops the old question |
| Destructive and outward actions | 16 | Notes are not deleted by voice at all, "delete everything" is refused, calls, messages and sharing open the phone's own screen only after a yes |
| A language model that wants to do harm | 17 | Whatever it proposes goes through the same permission table. It is never asked whether an answer was a yes |
| Locked phone | 8 | No order that changes or shows something existing |
| Background conversation, noise | 10 | 27 scraps of talk (television, telephone, people at a table, three languages) and 22 texts that recognisers invent from noise carry out nothing, not even three in a row while a question is open |
| Accidental wake | 4 | Silence afterwards leaves nothing behind. A second wake phrase during a question is no answer. Ten in a row change nothing. Half a sentence is never acted on |
| Carried out twice | 4 | A result that is reported twice, two taps on Yes, the same plan run twice at once: one deletion, one new task |
| No on the screen | 3 | Wins over a yes or an order that is still being written down, and silences the question |
| Interrupted sessions | 15 | A call, another app, the lock, stopping, closing: a yes afterwards, or one spoken before and written down late, belongs to nothing |
| New orders of this week | 13 | Renaming and shifting by an hour always ask, and "do not rename" does nothing |
| What the screen is told | 3 | Names the action, offers the names to choose from, says when a conversation was cut off |

Cancelling in several languages: the first two rows and the row of new orders use English, Hindi and Telugu. English letters ("gym task mat hatao", "delete cheyyaku") are checked in `app/tests/voice-languages.test.ts`.

## Faults that these tests found

All three were in the conversation itself and existed before this week. Corrected in `app/core/voice/session.ts`.

| Fault | Could have done |
|---|---|
| After a tap on No, words that were still being written down were carried out as a new order | Something the person had just refused, or something else |
| The question went on being read aloud after a tap | The microphone opened again for an answer that was already given |
| Closing from the notification left the old question on the screen | A tap on a question that no longer counted |

Found in the same days by the language tests: "डेढ़ घंटे का टाइमर" (an hour and a half) set five hours, and half past ten at night became half past ten in the morning. Both corrected.

## Noise that was really written down

60 pieces without a speaker (television, music, noise, near silence) were written down by the present model and by the larger, untrained one. **Neither text led to an action or was taken for a yes.** The app asked "Add this?" once with the present model and twice with the larger one ("I'm going to eat the food."). Unanswered, such a question does nothing. The trained model has not been measured.

## Open

- Real voices, a real microphone, a real room: nothing of this has been tried on the phone.
- Speakers of Hindi and Telugu have not checked the words. An everyday way to refuse that is missing here would be asked about again and not be taken as a yes, unless it contains a clear yes.
- The panel that Android opens over other apps now offers the names for "which one?" too. That was written on 29 December and has not been compiled or seen yet. The rules behind it are the same.
