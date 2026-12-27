#!/usr/bin/env bash
# Download the hub's models at pinned revisions and verify them. Usage: scripts/fetch-models.sh [folder] [--small]
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=.local/models; SMALL=0
for a in "$@"; do if [ "$a" = --small ]; then SMALL=1; else DIR=$a; fi; done
mkdir -p "$DIR"
get() { # name sha256 url
  local to="$DIR/$1"
  if [ -f "$to" ] && echo "$2  $to" | sha256sum -c --status; then echo "ok       $1"; return; fi
  echo "fetching $1"; curl -fL --retry 3 --progress-bar -o "$to.part" "$3"
  echo "$2  $to.part" | sha256sum -c --status || { rm -f "$to.part"; echo "checksum mismatch: $1" >&2; exit 1; }
  mv "$to.part" "$to"
}
HF=https://huggingface.co
get embeddinggemma-2-q8_0.gguf 2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135 "$HF/ggml-org/embeddinggemma-2-GGUF/resolve/6ea3e3a309d12a4779cfda98b8c19800d2d5da71/embeddinggemma-2-Q8_0.gguf"
get ggml-base-q5_1.bin 422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898 "$HF/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin"
OCR=https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5/rec
get ocr-te.onnx a3690451b50028a09a3316a1274f7c05728151ea3f8fd392696397a7fefcbd92 "$OCR/te_PP-OCRv5_rec_mobile.onnx"
get ocr-devanagari.onnx d6f0a906580e3fa6b324a318718f1f31f268b6ea8ef985f91c2012a37f52c91e "$OCR/devanagari_PP-OCRv5_rec_mobile.onnx"
# Telugu and Hindi speech is published as a PyTorch file (967 MB each) and converted here. Python with NumPy is needed; without it the rest still works.
speech() { # language sha256 checkpoint-sha256 url
  local to="$DIR/whisper-small-$1-q8_0.bin"
  if [ -f "$to" ] && echo "$2  $to" | sha256sum -c --status; then echo "ok       $(basename "$to")"; return; fi
  local py=""; for p in "${PYTHON:-python3}" python; do if "$p" -c 'import numpy' 2>/dev/null; then py=$p; break; fi; done
  if [ -z "$py" ]; then echo "skipped  $(basename "$to"): needs Python with NumPy (pip install numpy)" >&2; return; fi
  get "whisper-$1.pytorch" "$3" "$4"
  "$py" scripts/convert_speech.py "$DIR/whisper-$1.pytorch" "$DIR/ggml-base-q5_1.bin" "$to.part"
  echo "$2  $to.part" | sha256sum -c --status || { rm -f "$to.part"; echo "checksum mismatch: $to" >&2; exit 1; }
  mv "$to.part" "$to"; rm "$DIR/whisper-$1.pytorch"
}
if [ "$SMALL" != 1 ]; then
  speech te a89640c0e97ec20e9e0e593226c545e2ec1da0d8b5347ec601af764f7e85cb48 c78c51ce67e379fac27f6a457bf193f0bef276c637e26778f96450d8e44888b1 "$HF/vasista22/whisper-telugu-small/resolve/717212f9c4c16a78a86ddcb98f93c7f73ef8a5cc/pytorch_model.bin"
  speech hi 03d8bfe496463bd1fa616b9d7605eb4eb3dd66863aa4d2b717b48ba022a564d3 a19127581a96928c53cc8322249610df2cd59c59e6d06a707d9b1a1b9b25e2d9 "$HF/vasista22/whisper-hindi-small/resolve/fb4a24afc20c42906deed31c3689e4be31da41fe/pytorch_model.bin"
fi
if [ "$SMALL" = 1 ]; then
  get qwen3.5-0.8b-q4_0.gguf 57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf "$HF/ggml-org/Qwen3.5-0.8B-GGUF/resolve/1c0b5292de5ccd62235595d1557c0d70d46c3d9d/Qwen3.5-0.8B-Q4_0.gguf"
else
  get gemma-4-e2b-q4_0.gguf 8e30dff3ac4c8434c49a7036fa15564bdbb6044e42bf04550bf1a096ad7e6a52 "$HF/ggml-org/gemma-4-E2B-it-GGUF/resolve/2a8538c2e2d4687953a86c422c7c623cfd022880/gemma-4-E2B-it-Q4_0.gguf"
fi
echo "Models are in $DIR"
