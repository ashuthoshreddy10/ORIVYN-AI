#!/usr/bin/env bash
# Start one llama.cpp server. Usage: scripts/llm.sh chat|embed [model.gguf]
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=${LLAMA_SERVER:-$(find .local/llama -name 'llama-server*' -type f \( -name '*.exe' -o ! -name '*.*' \) | head -1)}
[ -x "$BIN" ] || { echo "llama-server not found. Unpack a release from https://github.com/ggml-org/llama.cpp/releases into .local/llama" >&2; exit 1; }
case "${1:-}" in
  chat)  exec "$BIN" -m "${2:-.local/models/qwen3.5-2b-q4_k_m.gguf}" -c 16384 -np 3 --kv-unified --host 127.0.0.1 --port 8091 --jinja --reasoning-budget 0 -ngl "${NGL:-99}" ;;
  embed) exec "$BIN" -m "${2:-.local/models/bge-small-en-v1.5-q8_0.gguf}" --embeddings --pooling cls -c 2048 -b 2048 -ub 2048 -np 4 --host 127.0.0.1 --port 8092 -ngl 0 ;;
  *) echo "usage: $0 chat|embed [model.gguf]" >&2; exit 2 ;;
esac
