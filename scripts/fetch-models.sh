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
get bge-small-en-v1.5-q8_0.gguf f046db1dc724cf4f6f0a0c5917e922823b73eb1d27b8f9a9c2797f7866974804 "$HF/ggml-org/bge-small-en-v1.5-Q8_0-GGUF/resolve/f2068edd9b54f2a369549ccc71f70ed273a2a801/bge-small-en-v1.5-q8_0.gguf"
get ggml-base-q5_1.bin 422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898 "$HF/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin"
if [ "$SMALL" = 1 ]; then
  get qwen3.5-0.8b-q4_0.gguf 57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf "$HF/ggml-org/Qwen3.5-0.8B-GGUF/resolve/1c0b5292de5ccd62235595d1557c0d70d46c3d9d/Qwen3.5-0.8B-Q4_0.gguf"
else
  get qwen3.5-2b-q4_k_m.gguf aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223 "$HF/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf"
fi
echo "Models are in $DIR"
