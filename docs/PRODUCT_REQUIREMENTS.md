# Product requirements

**ORIVYN keeps what you save, understands it, and reminds you in time.** It is for one person, or one household with separate accounts. It works on the phone alone.

## Promises

1. Saving takes one step, and never waits for a network or a model.
2. Every answer shows where it comes from. Without a source, ORIVYN says it found nothing.
3. Nothing found by a model counts until the person adds it.
4. Personal content goes only where the person allowed it.
5. Everything can be taken out, and everything can be deleted.

## Scope of version 0.1

| Area | Included | Not included |
|---|---|---|
| Home | Quick capture, next reminder, today, next 7 days, to review, saved items that belong to tasks coming up, old or important tasks without a date, renewals, recent; each can be hidden; optional morning notification | Widgets |
| Capture | Note, voice, photo, scan, file (PDF, DOCX, PPTX, XLSX, text, HTML), link, sharing from other apps | Watched folders, email import |
| Documents | Text and tables, type, summary, dates, amounts, questions about one document, comparison of two, a notice when another item is a newer or earlier copy | Editing documents, handwriting |
| Voice | Record, pause, transcript, playing from a tapped time, suggested tasks | Speaker recognition, live transcript |
| Assistant | Answers from saved items with sources, quotes the closest passage instead when it is not sure, creates tasks and expenses after approval from what you tell it, history, remembers earlier questions, shows which model answers | Web search, actions in other apps |
| Memory | Timeline, topics, people and places, connections, related items | Shared libraries |
| Tasks | Due date, time, repeat, priority, topics, one list of all reminders to move or turn off, history, calendar | Shared tasks, two-way calendar sync |
| Money | Expenses with a suggested topic, subscriptions, monthly trend, CSV export | **Bank access and payments, on purpose** |
| Search | Words and meaning, people and places by name, filters by kind, topic and time, including any two days | Search inside images by what they show |
| Data | Encrypted sync, export, encrypted backup, deletion | |
| Running | A broken screen does not close the app; speed and problems are listed on the phone, without content | Automatic reports to anyone |

## Where a statement comes from

| Mark | Meaning |
|---|---|
| Saved | Written or said by the person, or read from their file |
| Inferred | Worked out by rules or a model |
| Confirmed | Inferred, then approved by the person |
| Unverified | An answer that could not be fully matched to a source |

## Six journeys that must work

1. Save a PDF, ask about it, open the cited page.
2. Record a voice note, get suggested tasks, approve one, be reminded.
3. Ask a question across several saved items, or be told honestly that there is nothing.
4. Work offline, reconnect, lose nothing, get nothing twice.
5. See a briefing built only from real records.
6. Export everything, then delete everything.

Results for each are in `PROJECT_STATUS.md`.
