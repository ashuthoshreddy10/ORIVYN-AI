# ORIVYN

**Your life. Intelligently connected.**

ORIVYN keeps the notes, papers, recordings and links you save, finds the dates and promises inside them, and brings them back in time. It runs on your Android phone. An iPhone version builds but has not been tried on a real iPhone. A small server of your own, the *hub*, is optional.

- **Works alone.** Saving, reading printed text, searching, tasks, reminders and money tracking need no server and no account.
- **Shows its sources.** Every answer links to the passage it came from. If you saved nothing about a question, it says so.
- **Asks first.** Tasks and expenses found by ORIVYN are suggestions until you add them.
- **Listens when you want it to.** Turn on *Orivy Voice* and say "Hey Orivy, remind me to call the bank tomorrow at 9". The phone itself waits for the phrase; that sound is never stored or sent. Off until you turn it on.
- **Stays yours.** Encrypted on the phone, no telemetry, full export, real deletion.

![Six screens: a read invoice, an answer with its source, recording, a transcript with suggested tasks, tasks, and data settings](docs/screenshots/overview.png)

`PROJECT_STATUS.md` says exactly what has been tested and what has not.

## Install the app

For an iPhone, see [Deployment](docs/DEPLOYMENT.md#iphone-app). For Android:

You need [Node 22](https://nodejs.org), Android Studio (for the SDK and Java) and, on Windows, Git Bash and [uv](https://docs.astral.sh/uv/).

```bash
bash scripts/android.sh release
```

The path of the APK is printed at the end. Copy it to the phone and open it, or use:

```bash
adb install -r path/to/app-release.apk
```

Windows limits path lengths, so the script builds in a short mirror folder, `~/orivyn-build`.

## Talk to it

*Settings, Orivy Voice* turns it on, explains what the microphone is used for, and turns it off again. There are three ways to begin, from the least to the most listening:

- the microphone button in the app, or ORIVYN as the phone's assistant (hold the home or power button; you choose this in Android's own settings);
- "Hey Orivy" while ORIVYN is on the screen;
- "Hey Orivy" at any time, also with the screen off. Android shows a notification and its microphone sign for as long as this is on.

It can add, move, finish and delete tasks and reminders, record expenses, take notes, find and open what you saved, and answer from it. It asks before it deletes anything, and it never pays. [What it can't do, and why](docs/ORIVY_VOICE_PLATFORM_LIMITATIONS.md); [what was measured](docs/ORIVY_VOICE_TEST_RESULTS.md); [privacy](docs/ORIVY_VOICE_PRIVACY.md).

On an iPhone, Apple does not allow another app to wait for a phrase in the background. There it is "Hey Orivy" with ORIVYN open, or Siri, the Action button and Shortcuts.

## Run a hub

With Docker, on any machine the phone can reach:

```bash
cp .env.example .env            # set the two secrets, each from: openssl rand -hex 32
bash scripts/fetch-models.sh    # about 1.4 GB
docker compose up -d --build
```

Then open *Settings, Hub and AI* in the app and enter the address. `docs/DEPLOYMENT.md` covers access from outside, backup, updates and every setting.

## Develop

| Step | Command |
|---|---|
| Database | `docker compose -f docker-compose.dev.yml up -d` |
| Hub packages | `cd hub && uv sync` |
| Models | `bash scripts/fetch-models.sh` |
| Language model, search model | `bash scripts/llm.sh chat` and `bash scripts/llm.sh embed`, each in its own terminal |
| Database tables | `bash scripts/hub.sh migrate` |
| API, worker | `bash scripts/hub.sh api` and `bash scripts/hub.sh worker`, each in its own terminal |
| App with live reload | `bash scripts/android.sh debug`, install the APK, then `npm start` in `app` (on Windows in the mirror) |

`scripts/llm.sh` expects a llama.cpp build in `.local/llama`, from its [releases](https://github.com/ggml-org/llama.cpp/releases).

## Test

| What | Command | Needs |
|---|---|---|
| App core | `cd app && npm test` | nothing |
| Types and style | `cd app && npm run typecheck && npm run lint` | nothing |
| Hub | `bash scripts/test-hub.sh` | database, Whisper model |
| Journeys, core and hub together | `cd app && npm run test:e2e` | a running hub |
| The app in an emulator | `python scripts/device/journeys.py` | emulator, a running hub |
| Orivy Voice in an emulator | `python scripts/device/orivy.py` | the same, and spoken requests |
| The network for the phrase | `gradlew :orivyn-native:testDebugUnitTest` in `app/android`, after a build | Java |
| Quality of AI | `cd app && npm run eval -- answers` and `cd hub && python tests/evaluate.py ocr` | a running hub |

The journeys and `test:e2e` read invented documents and a computer voice. Create them once with `python hub/tests/samples.py .local/samples`.

The device script also needs, on Windows, Linux or macOS:

- An emulator image **without** Google Play (API 36 was used), started with `-port 5580 -grpc 8554`. The export and deletion checks look inside a release build, which only such an image allows.
- The emulator's microphone interface, for the voice journey: run `python -m grpc_tools.protoc -I <sdk>/emulator/lib --python_out=<folder> --grpc_python_out=<folder> emulator_controller.proto` and set `EMULATOR_STUBS=<folder>`.
- A quiet computer. Under load the virtual microphone drops most of the sound.

## Documents

[Architecture](docs/ARCHITECTURE.md) ·
[Decisions](docs/ARCHITECTURE_DECISIONS.md) ·
[Requirements](docs/PRODUCT_REQUIREMENTS.md) ·
[Security](docs/SECURITY.md) ·
[AI evaluation](docs/AI_EVALUATION.md) ·
[Deployment](docs/DEPLOYMENT.md) ·
[Plan](docs/IMPLEMENTATION_PLAN.md) ·
[Repository audit](docs/REPOSITORY_AUDIT.md) ·
[API description](docs/openapi.json) ·
Orivy Voice: [research](docs/ORIVY_VOICE_RESEARCH.md), [architecture](docs/ORIVY_VOICE_ARCHITECTURE.md), [plan](docs/ORIVY_VOICE_IMPLEMENTATION_PLAN.md), [privacy](docs/ORIVY_VOICE_PRIVACY.md), [results](docs/ORIVY_VOICE_TEST_RESULTS.md), [reliability and phone test plan](docs/ORIVY_VOICE_RELIABILITY.md), [languages](docs/ORIVY_VOICE_LANGUAGE_EVALUATION.md), [speed](docs/ORIVY_VOICE_PERFORMANCE.md), [limits](docs/ORIVY_VOICE_PLATFORM_LIMITATIONS.md), [the network](wakeword/README.md) ·
[Third-party notices](THIRD_PARTY_NOTICES.md) ·
[Status](PROJECT_STATUS.md)

## Licence

Apache-2.0. Components and models keep their own licences, see [notices](THIRD_PARTY_NOTICES.md).
