# Implementation plan

What was built, in order, and what each step had to show before the next began. Test results are in `PROJECT_STATUS.md`.

| Phase | Result | Gate |
|---|---|---|
| 1. Audit | Eight projects read, four chosen | Docling, PP-OCR, Whisper and Qwen measured on the target machine |
| 2. Core | Records, sync clocks, search, dates, money, rules, reminders | Unit tests |
| 3. Hub | Accounts, sync, encrypted files, job queue | Tests against a real PostgreSQL, including attempts across accounts |
| 4. Reading and AI | File parsing, speech, extraction, grounded answers | Journeys run by the app core against a live hub |
| 5. App | Screens, capture, native module, models on the phone | Types, lint, build |
| 6. Journeys on a device | Six journeys in an Android emulator | Script plus screenshots |
| 7. Quality | AI evaluation, dependency audit, speed | Numbers recorded as measured |
| 8. Delivery | APK, containers, CI, documents | A clean start by following the documents |
| 9. The rest of the brief | Topics, reminders screen, tasks from conversation, earlier questions, questions about one item, document versions, more search filters, Home, on-phone problem list | Unit tests, the journeys again, the AI evaluation again |
| 10. Better answers | Search ordered by meaning, a second look at doubtful answers, larger touch areas, device checks for Office files, web pages, people, days and Home | A question set written beforehand, all older sets, the journeys again |
| 11. Everyday use, more help, two languages | Widget, one-tap recording, reading aloud, phone calendar; weekly review, clashes, promises, questions in several parts; Telugu and Hindi | Unit tests, device checks, models compared on sets written before |

## Next

In this order, because each builds on what real use shows:

1. **Use on real phones.** Memory and speed of the small models, battery use, reminders under each manufacturer's power saving, screen reader walk-through.
2. **Real material.** Extend the evaluation with real receipts, letters and voices, with permission of their owners.
3. **iPhone.** It builds, and starts in a simulator. Next: a real iPhone and the six journeys there.
4. **More languages.** Telugu and Hindi work with a hub; the app's own texts are still in English, and other languages have no rules.
5. **Independent security review** before anyone runs a hub for people outside their household.
