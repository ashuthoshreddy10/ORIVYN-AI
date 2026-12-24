# Repository audit

Audited 23 December 2026 from fresh clones. Each entry records the exact commit read, what was found, and what ORIVYN does with it. "Reuse" means a dependency or a pinned model; no source code was copied from any of these projects.

| Project | Commit | Release | Licence | Decision |
|---|---|---|---|---|
| [Docling](https://github.com/docling-project/docling) | `1e2a3945af208aed7074a92f6db3228ffa04b90e` | v2.159.2 (2026-12-23) | MIT | **Used on the hub** as `docling-slim` |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) | `5cf92330404ea5860077b488557bdce2268e980e` | v3.8.0 (2026-12-03) | Apache-2.0 | **Its models are used** through RapidOCR and ONNX Runtime |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | `c331e9ca30b539cb5104150cabd654b6d6cd011c` | v1.9.6 (2026-11-23) | MIT | **Used** through `pywhispercpp` (hub) and `whisper.rn` (phone) |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | `fea8bb72b5dce8f371f9278e7bb503263f060889` | b13665 (2026-12-16) | MIT | **Used** as a server (hub) and through `llama.rn` (phone) |
| [RAGFlow](https://github.com/infiniflow/ragflow) | `149f74309023be8a1f7e9541243d56ee66153b9b` | v1.1.0 (2026-12-07) | Apache-2.0 | Not used: too heavy for one person |
| [Memex](https://github.com/memex-lab/memex) | `b6928819ffb0ef7907e7237829f636a25243d336` | android-early-20261112 | GPL-3.0 | Ideas only; the licence rules out code reuse here |
| [Pocket Assistant](https://github.com/chartmann1590/Pocket-Assistant) | `78861141b487d869f36a0165ac2dbdca53a16a90` | direct-1 | MIT | Ideas only |
| [Memory AI](https://github.com/juliocorcini/memory-ai) | `25757f814829f99cc1beb2b2ce48b8ad71d51b02` | none | **No licence** | Ideas only; code without a licence may not be reused |

## Docling

- **What it does well.** Reads PDF, DOCX, PPTX, XLSX and HTML into one document model with page numbers, reading order and tables. The native PDF pipeline gives exact text without a neural network.
- **Integration.** `hub/orivyn/parse.py`. The slim package avoids the PyTorch install. A two-page invoice took 2.5 s with exact text.
- **Known problems that shaped the design.** Memory grows over many documents (#1311, #2954, #4724), a GPU memory leak (#1079), Windows trouble (#5494). Every file is therefore parsed in its own short-lived process with a time limit.
- **Hardware.** CPU is enough for the pipeline used here. The layout and vision models are not installed.

## PaddleOCR

- **What it does well.** PP-OCRv6 is accurate on photos of printed text in many languages.
- **Integration.** The framework itself is large and awkward to install next to the rest. RapidOCR 3.10.1 runs the same models on ONNX Runtime (31 MB of models). Open issues with the original runtime (#17871, #18491) are avoided this way.
- **On the phone.** Google ML Kit text recognition is used, because PaddleOCR has no maintained React Native path. This is a proprietary but free component; see `THIRD_PARTY_NOTICES.md`.

## whisper.cpp

- **Models.** `base` quantized (60 MB file) on the hub; `tiny` or `base` on the phone. Upstream figures for memory: tiny 273 MB, base 388 MB, small 852 MB.
- **Known problems that shaped the design.** It invents text on silence (#1724) and can loop (#3744, #2040, #967, #1022). The hub checks for signal first, skips non-speech markers and transcribes without feeding earlier text back in, which is what the loops grow from.

## llama.cpp

- **Integration.** An unmodified server speaking the OpenAI protocol, so another server can take its place by configuration. Output is constrained by a JSON schema for extraction.
- **Known problems that shaped the design.** Reports of schema, slot and Vulkan trouble (#34083, #34085, #33018, #32869, #35370, #32070, #31933, #8109). Every model result is validated and grounded in code, and a failed call never blocks an item from being saved, read or searched.

## RAGFlow

- Mostly Go now, with several services. It asks for at least 4 CPU cores, 16 GB of memory and 50 GB of disk.
- It solves retrieval for organisations. ORIVYN needs retrieval over one person's items on a phone, offline. SQLite full-text search plus vectors does this in milliseconds.
- Open issues #22562 and #20377 were also read. Its idea of showing the cited passage next to the answer is common practice and is present here in its own form.

## Memex, Pocket Assistant, Memory AI

- **Memex** shows that people want a timeline and a link back to the original. Its GPL-3.0 licence is not compatible with shipping its code in this Apache-2.0 project.
- **Pocket Assistant** routes simple commands without a model and falls back when exact alarms are not permitted. ORIVYN does both, written independently.
- **Memory AI** has no licence, so nothing may be taken from it. It is an Android app that sends content to cloud AI providers through a small backend holding the provider keys. ORIVYN keeps the same separation, no provider key on the phone, but runs its models locally by default.
