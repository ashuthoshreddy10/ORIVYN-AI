# Changing the speech model, and going back

29 December 2026. **No new model is in use.** The trained English model does not exist yet; this is how one would come in, and out again.

## What is chosen where

The hub has one usual model (`ORIVYN_WHISPER_MODEL`, Whisper base) for everything: finding out the language, recordings, and spoken requests without a model of their own. Hindi and Telugu use `whisper-small-hi-q8_0.bin` and `whisper-small-te-q8_0.bin` when they are there.

New: a model can be chosen **for spoken requests in one language**. The choice stands in `speech-models.json` in the models folder, and [`hub/orivyn/speech_model.py`](../hub/orivyn/speech_model.py) is the only thing that reads and writes it. Recordings stay with the usual model, because the candidates are trained on and measured with short requests only.

| If | Then |
|---|---|
| there is no `speech-models.json` | the hub works exactly as before |
| the file is damaged, or from a newer version | the same, with a line in the log |
| the chosen model is missing, has another size, or is not a model this hub can run | the same |
| the model cannot be opened | the usual one writes the request down, and the error is in the log |

So a bad choice makes requests less exact, but never makes them fail.

The app needs no change: it does not know which model the hub uses. On the phone itself, models are pinned in `app/src/lib/models.ts` with address, size and checksum; another one there means a new version of the app. A model of 264 MB is not planned for the phone.

## The card

Each model comes with a small file that says what it is. All fields are required, others are refused.

```json
{
  "id": "orivy-en",
  "version": "1.0.0",
  "file": "orivy-en-1.0.0-q8_0.bin",
  "sha256": "…",
  "bytes": 264464607,
  "languages": ["en"],
  "base": "openai/whisper-small.en",
  "trained_on": ["synthetic requests: Piper LibriTTS-R and VCTK", "CMU ARCTIC aup, gka, slp", "LibriSpeech dev-clean"],
  "licence": "MIT",
  "evaluated": { "report": "docs/ORIVY_VOICE_EVALUATION.md", "verdict": "keep" },
  "approved": "2026-12-30"
}
```

This card is an example. The numbers of the trained model are not known yet. `plain: true` is needed only for models that were trained without time marks, like those for Hindi and Telugu.

**The version belongs in the file's name.** A running hub remembers an opened model by its name, so never put another file under an old name.

## What is checked

Before a model is taken: every field of the card; a plain file name inside the models folder; the size and the SHA-256; that it is a whisper.cpp file of a known shape (tiny to medium, 80 sound bands, 30 seconds); that a model for English only is not given Hindi; that the evaluation said "keep"; that the owner agreed, with the date. At each request: all of that except the checksum, which would take a second or more.

The program believes the card about the evaluation and the owner's agreement. It cannot check those two.

## Putting one in

Needs Python 3.11 or later on the hub's computer. The containers see the models folder read-only, so this runs outside them.

1. The comparison says that it may replace the present one: [evaluation](ORIVY_VOICE_EVALUATION.md). **The owner agrees.**
2. Copy the model and its card into the models folder (`.local/models`).
3. Look, then choose:

```powershell
python hub/orivyn/speech_model.py check .local/models .local/models/orivy-en-1.0.0.json
```

```powershell
python hub/orivyn/speech_model.py use .local/models .local/models/orivy-en-1.0.0.json
```

It counts from the next request on, without a restart. The first request after it takes longer, because the model is opened. Another small model needs roughly 400 to 600 MB of memory (an estimate, not measured).

4. Say ten requests, among them "delete the task …" followed by "no".
5. See what is in use:

```powershell
python hub/orivyn/speech_model.py show .local/models
```

## Going back

```powershell
python hub/orivyn/speech_model.py rollback .local/models en
```

This brings back the one before, or the usual model if there was none, from the next request on. Once more undoes it. It refuses when the file of the one before is gone or damaged. In every case this helps: delete `speech-models.json`, and the hub is as it was at the beginning. Keep the file of the model before until the new one has proved itself.

## Go back when

- a "no" was taken for a yes, even once
- noise led to an action, even once
- requests take noticeably longer than before, or the hub's computer runs out of memory
- ordinary English is understood worse than before

## Tested

Three tests in `hub/tests/test_files.py`, with made-up files that hold only the head of a model: eleven kinds of wrong card are refused and leave nothing behind; choosing, going back, back again, a model that is gone, a damaged one, a damaged list; requests go to the chosen model, recordings and Hindi do not; a model that cannot be opened. The rules for the shape were compared with the heads of four real models.

**Not tested:** a real new model in a running hub, its memory and speed. That waits for the training and the owner's agreement. Models are chosen on one computer by its owner; there is no signature and no download, so whoever can write into the models folder can change the model, as before.
