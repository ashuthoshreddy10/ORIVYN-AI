# Architecture decisions

Each decision states what was chosen, why, and what it costs.

## 1. The phone is complete without a server

The app holds the full database, search index, reminders, rules and assistant logic. The hub is optional and adds sync, better reading of files and a larger model. *Cost:* some logic exists twice (chunking, embedding text). Shared tests and one shared contract file keep them equal.

## 2. React Native with Expo, plus a small Kotlin module

One TypeScript core (`app/core`) runs in the app, in unit tests and in the evaluation. Native code is written only where needed: ML Kit, PDF rendering, audio conversion, exact alarms. On iOS the same module uses Vision, PDFKit and AVFoundation. *Rejected:* Flutter (weaker llama.cpp and Whisper bindings), native Kotlin (no path to iOS).

## 3. SQLite with SQLCipher, FTS5 and vectors in memory

Vectors are packed to 8 bits (384 bytes each) and compared by brute force. Thousands of passages take milliseconds. *Rejected:* a vector extension, which adds a native dependency without a measurable gain at this size.

## 4. Sync by field with hybrid logical clocks

Every change is an operation with an id, so a repeated push has no effect. The latest write wins per field, not per record. When both sides edit the same text offline, the losing text is kept as a copy marked as a conflict. Deletes replace content with a tombstone. *Rejected:* CRDT libraries (size, opaque storage), record-level last write wins (loses edits).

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
| Language | Qwen3.5 2B, Q4_K_M | Qwen3.5 0.8B, Q4_0 |
| Search by meaning | bge-small-en-v1.5, Q8 | the same file |
| Speech | Whisper base, Q5_1 | Whisper tiny or base |
| Text recognition | PP-OCRv6 via RapidOCR | Google ML Kit, built in |

All weights are pinned by revision and SHA-256. Sizes were chosen for a machine without a graphics card. `bge-small-en` works best in English; a multilingual model can replace it by configuration, after which passages must be embedded again.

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
