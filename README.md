# ORIVYN

**Your life. Intelligently connected.**

ORIVYN keeps the notes, papers, recordings and links you save, finds the dates and promises inside them, and brings them back in time. It runs on your Android phone. An iPhone version builds but has not been tried on a real iPhone. A small server of your own, the *hub*, is optional.

- **Works alone.** Saving, reading printed text, searching, tasks, reminders and money tracking need no server and no account.
- **Shows its sources.** Every answer links to the passage it came from. If you saved nothing about a question, it says so.
- **Asks first.** Tasks and expenses found by ORIVYN are suggestions until you add them.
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
[Third-party notices](THIRD_PARTY_NOTICES.md) ·
[Status](PROJECT_STATUS.md)

## Licence

Apache-2.0. Components and models keep their own licences, see [notices](THIRD_PARTY_NOTICES.md).
