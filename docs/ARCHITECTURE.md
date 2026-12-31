# How ORIVYN works

```mermaid
flowchart LR
  subgraph Phone
    UI[Screens<br/>app/src/app] --> Core[Core<br/>app/core]
    Core --> DB[(SQLCipher<br/>records, search, vectors)]
    Core --> Native[Kotlin module<br/>ML Kit, PDF, audio]
    Core -. optional .-> Small[llama.rn, whisper.rn<br/>small models]
    Core --> Alarm[Android reminders]
  end
  subgraph Hub[Hub, optional, self-hosted]
    API[API<br/>hub/orivyn/api.py] --> PG[(PostgreSQL<br/>records, jobs)]
    API --> Files[(Encrypted files)]
    Worker[Worker] --> PG
    Worker --> Parse[Separate process per file<br/>Docling, PP-OCR, Whisper]
    Worker --> LLM[llama.cpp<br/>Gemma 4 E2B]
    API --> LLM
    Worker --> Emb[llama.cpp<br/>EmbeddingGemma 2]
    API --> Emb
  end
  Core <-->|sync, files, questions| API
```

## From a file to an answer

```mermaid
sequenceDiagram
  actor You
  participant Phone
  participant Hub
  You->>Phone: Save invoice.pdf
  Phone->>Phone: Stored at once, listed as "waiting"
  Phone->>Hub: Record, then file
  Hub->>Hub: Read text and tables (seconds)
  Hub-->>Phone: Text with page numbers, now searchable
  Hub->>Hub: Model fills in a form about it
  Hub-->>Phone: The form, not yet trusted
  Phone->>Phone: Check against the text, make suggestions
  You->>Phone: "When do I have to pay?"
  Phone->>Phone: Find passages by words and meaning
  Phone->>Hub: Question with those passages only
  Hub-->>Phone: Draft answer
  Phone->>Phone: Keep only sentences the passages support
  Phone-->>You: Answer with a link to page 1
```

Without a hub, reading and searching happen on the phone. Answers then come from an installed small model, or as the matching passages themselves.

## Where things are

| Folder | Content |
|---|---|
| `app/core` | Everything that does not need a phone: storage, sync, search, rules, assistant, reminders, backup |
| `app/src/lib` | The bridge to the phone: database file, models, notifications, state |
| `app/src/ui`, `app/src/app` | Design system and screens; the file name is the route |
| `app/modules/orivyn-native` | Kotlin module |
| `app/tests` | Unit tests, journeys against a live hub, evaluation |
| `hub/orivyn` | API, worker, file reading, sync |
| `hub/migrations` | Database changes |
| `scripts` | Build, run, test and device checks |

## Sync in short

Each record keeps a clock per field. A change is written locally together with an entry in an outbox. A sync sends the outbox and asks for everything after the last number it saw. The hub answers with the merged rows. Sending the same change twice has no effect. A deletion leaves a mark that never expires, and whatever still belongs to that record is not taken, on either side and whatever the clocks say ([what happens to a deleted note](SECURITY.md#what-happens-to-a-deleted-note)). `docs/ARCHITECTURE_DECISIONS.md`, section 4, explains the choices.

## The API

The hub describes itself at `/docs` (interactive) and `/openapi.json`. A copy is in `docs/openapi.json`.
