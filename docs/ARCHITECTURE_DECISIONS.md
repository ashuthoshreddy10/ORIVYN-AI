# Architecture decisions

Each decision states what was chosen, why, and what it costs.

## 1. The phone is complete without a server

The app holds the full database, search index, reminders, rules and assistant logic. The hub is optional and adds sync, better reading of files and a larger model. *Cost:* some logic exists twice (chunking, embedding text). Shared tests and one shared contract file keep them equal.

## 2. React Native with Expo, plus a small Kotlin module

One TypeScript core (`app/core`) runs in the app, in unit tests and in the evaluation. Native code is written only where needed: ML Kit, PDF rendering, audio conversion, exact alarms. On iOS the same module uses Vision, PDFKit and AVFoundation. *Rejected:* Flutter (weaker llama.cpp and Whisper bindings), native Kotlin (no path to iOS).

## 3. SQLite with SQLCipher, FTS5 and vectors in memory

Vectors are packed to 8 bits (384 bytes each) and compared by brute force. Thousands of passages take milliseconds. *Rejected:* a vector extension, which adds a native dependency without a measurable gain at this size.

## 4. Sync by field with hybrid logical clocks

Every change is an operation with an id, so a repeated push has no effect. The latest write wins per field, not per record. When both sides edit the same text offline, the losing text is kept as a copy marked as a conflict. Deletes replace content with a tombstone, in whatever order things arrive: a hub also keeps the tombstone of a record it has not seen, and a phone that connects sends its own. A tombstone holds ids and one time stamp and never expires, because no hub can know how long a phone will be away. Nothing that belongs to a tombstone is taken, on the hub or on a phone, and the answer is "conflict, deleted" rather than "rejected", since there is nothing for the person to correct. No clock is compared for this. A text written after the deletion, by someone who did not know, is kept on the phone it was written on, in `kv` and in none of the synced or indexed tables, until the person restores it as a new note or discards it; a text from before goes with the note. The clocks decide only between these two, and [a wrong one can decide wrongly](SECURITY.md#text-written-in-a-note-that-is-gone). A name is not marked but emptied when its last note goes, because its id comes from the name and a mark would forbid the name for ever; new apps therefore send the name with each mention. For the same reason two accounts of a hub may have a name with the same id, so the account is part of the key of names on the hub, and only there: every other id is random or calculated from a random one. An answer records every note the model was given for it, so that it can go with each of them. A deleted id is never used again; what is derived again takes the next id. An operation the hub cannot store is refused alone, the phone keeps the record and shows the reason, and nothing refused is sent again unless it is corrected or the person asks. Only the hub says which files it has. *Rejected:* ids of names that depend on the account (a phone without a hub has none, and every phone and backup in use would need new ids), CRDT libraries (size, opaque storage), record-level last write wins (loses edits), tombstones that expire (a phone that was away longer would bring everything back), a copy on the hub of words written after a deletion (it would put the deleted text on every phone without anybody asking), correcting the phones' clocks from the hub (it would only improve the choice between keeping and losing such a text, and makes a phone wrong whose clock was set right in the meantime).

## 5. The hub is one Python service, one worker and PostgreSQL

Jobs live in a PostgreSQL table with leases. *Rejected:* Redis, Celery, a vector database, RAGFlow. Each would add a service to run and back up for no gain at the size of one household.

## 6. Two stages: read first, understand later

Text recognition makes an item searchable within seconds. The language model follows in separate lanes and can fail without losing anything.

## 7. Model output is a proposal, never a fact

The model fills in a JSON form. Code then checks that quotes occur in the source, parses dates and amounts itself, and drops the rest. Tasks, expenses and subscriptions become suggestions that need a tap. In answers, every sentence must be supported by a cited passage; citation markers are checked and corrected by code. If the cited passage lacks a word of the question, the model is asked again whether that passage answers it, and a "no" turns the answer into a quoted passage. *Cost:* about two seconds, and some good answers are shown as quotes. *Why:* a wrong answer that looks checked does more harm than a passage to read. If nothing relevant is found, the assistant says so without asking a model.

## 8. Where work runs is decided by one function

`route()` in `app/core/ai.ts` picks phone, hub or "wait", with a reason that the app shows. Two modes: *Phone and my hub* and *This phone only*. An AI service outside the hub needs consent from each user, and the hub enforces it.

## 9. Models

| Purpose | Hub | Phone (optional) |
|---|---|---|
| Language | Gemma 4 E2B, Q4_0 | Qwen3.5 0.8B, Q4_0 |
| Search by meaning | EmbeddingGemma 2, Q8 | bge-small-en-v1.5, Q8, English only |
| Speech | Whisper base, Q5_1; for Telugu and Hindi Whisper small by vasista22, Q8 | Whisper tiny or base |
| Text recognition | PP-OCRv6 via RapidOCR; PP-OCRv5 for Telugu and Devanagari | Google ML Kit, built in, Latin letters |

All weights are pinned by revision and SHA-256. Sizes were chosen for a machine without a graphics card. Qwen3.5 2B did the hub's work until 27 December 2026. Gemma 4 E2B answers more questions itself, above all in Telugu and Hindi, and needs about 2 GB more memory; `ORIVYN_CHAT_FILE` switches back.

## 10. Design

Paper, ink and one green. Amber is used only for something that is due. A small mark shows where a statement comes from: saved, inferred, confirmed or unverified. Lists are lists, not stacks of cards.

## 11. Problems and speed are recorded on the phone, and nowhere else

A failed screen, a failed background step and the time that searches, answers and file reading take are kept in the phone's encrypted database. Quoted text, numbers, addresses and paths are removed before anything is written. The person can read the whole report and share it by hand. *Cost:* nobody learns of a crash unless told, and a crash in native code is not recorded. *Rejected:* a crash reporting service, which would send data about a private app to a third party.

## 12. Helpers on Home follow rules, not a model

"May help" shows the item a task came from, one that mentions the same person or place, or one that contains its words. The reason is shown. *Cost:* it misses connections that only a model would see. *Rejected:* generated advice, which could not be traced to a record.

## 13. Search is ordered by meaning, and shared words add to it

The usual way to merge the two lists, by rank, put passages first that shared only words like "time" or "cost". Now the similarity counts, a share of matching words adds up to 0.1, and a passage with every word gets 0.2 more, so that names and numbers are found exactly. Weighting rare words was measured and made no difference, so it was left out. Without a search model the words alone decide, as before.

## 14. A package is corrected in place when no release has the fix

expo-audio asks Android for its recording service and only then notes that it is waiting for the answer. When Android was quicker, the recording failed after five seconds. The newest version, 59.0.4, still does this. `app/patches/apply.mjs` changes those lines after every install and stops if the package version is no longer the one it was written for. *Cost:* the package is compiled from source, and every update of expo-audio needs a look at this file. *Rejected:* trying again after the failure, which would lose the first five seconds of what someone says.

The same file corrects llama.rn 0.13.0, which wrote every prompt to Android's system log as token numbers, and in one error message as plain text. That is the question and the passages from saved documents. Now it logs only the count. The `no_hub` step of `scripts/device/journeys.py` reads the log and fails if any of it returns.

## 15. Vectors of two search models are never compared

Each passage records which model made its vector. Search uses only those of the model in use, and `embedPending` makes the others again. Similarities of a new model are brought to the old scale by two measured points (`calibrated` in `app/core/vector.ts`), so the limits stay as they were. A phone that belongs to a hub with another model searches by words while the hub is away. *Rejected:* keeping two vectors for each passage.

## 16. Telugu and Hindi have their own rules, not translations of the English ones

Verbs come last and endings are attached to words, so dates, times and tasks have their own patterns in `app/core/indic.ts`. Vowel signs count as part of a word; without that, the search index took every Telugu and Hindi word apart, and a database change builds it again. "कल" means tomorrow and yesterday; the verb decides. *Cost:* the rules know common forms only. The model on the hub finds more.

## 17. Speech in Telugu and Hindi runs without time marks, in pieces of 14 seconds

The small Whisper model hears which language it is, then a model trained for that language writes it down. Those were trained without time marks: with them, Hindi went from 14 % wrong words to 48 %. In pieces of 28 seconds half of the Hindi was lost, because Whisper stops at about 220 tokens and these scripts need several for a letter. So the hub cuts at quiet moments, and a transcript has one time for each piece.

## 18. The widget and the quick button do not weaken the microphone rule

A tap on either opens the recording screen and starts recording there, in sight. The start signal is held in memory for two minutes and used once; no link or other app can send it. The widget keeps the titles of today's tasks outside the encrypted database, because Android draws it without the app. With the app lock on it gets only the number of tasks.

## 19. The phone's calendar is read, never written or copied

Events are read when a screen or a question needs them and are not saved, synced or sent to the hub. Reading the calendar needs the person's permission, asked for only when they turn it on. *Rejected:* expo-calendar, which also asks for permission to write.

## 20. An own small network listens for "Hey Orivy"

Ready engines need a key and a sales agreement, have models that may not be used commercially, or miss the phrase too often (sherpa-onnx: 69 % found at best on clean synthetic speech). A phrase that never changes needs little: a network of 65,000 numbers that listens all the time, and one of 222,000 that looks again when the first reacts. Plain Kotlin and Swift can calculate them without a library, also on 32-bit phones. The cost is that we have to train and measure it ourselves. *Rejected:* Porcupine, openWakeWord, LiveKit WakeWord, sherpa-onnx; reasons and numbers in [the research](ORIVY_VOICE_RESEARCH.md).

## 21. Listening in the background narrows the microphone rule, it does not end it

Rule 18 said that a tap starts every recording. "Hey Orivy" needs the microphone before a tap, so the person turns it on themselves, once, after an explanation. What is heard before the phrase is overwritten at once. The notification reads the microphone's real state in native code, so it cannot say "listening" when it is not, or the other way round. *Rejected:* listening without a notification, and starting again by tricks after Android has ended the service.

## 22. Rules decide what a voice may do; a language model only suggests

A model may choose from a short list of harmless actions when the rules do not understand an order, and may use only words that were said. Its suggestion is checked like any input and is always confirmed by the person. *Rejected:* letting the model call functions itself, and pressing buttons in other apps.

## 23. Calculated ids are sealed with a key of the account

Phones must arrive at the same id for the same name or detail, but a bare hash of it lets anyone with the database test guesses. The stored id is `HMAC-SHA-256(key of the account, old id)`. It is made from the old id, not from the words, because the mark of a deleted record has no words left. That also makes the change the same on every device, whatever each of them knows. Sealed ids look like random ones (version 4); version 8 means "not sealed yet". Updated apps use `/v2/sync` and say which key they have, so an older app can neither read nor write once the ids are sealed. *Rejected:* random ids, which bring removed records back and double the others when two phones read a note without a connection; changing the ids when the hub is updated, which would shut out all phones at once and make a different key after a restore. *Cost:* a key to keep, and phones with the old app must be updated.
