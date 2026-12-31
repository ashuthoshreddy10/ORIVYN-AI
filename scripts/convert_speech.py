"""Turns a Whisper "small" checkpoint from Hugging Face (pytorch_model.bin) into whisper.cpp's format with 8-bit weights.

    python scripts/convert_speech.py <pytorch_model.bin> <any multilingual ggml whisper model> <output.bin>

Needs only NumPy. The vocabulary and the sound filters are the same in every multilingual Whisper model, so they are copied from the second file.
The checkpoint is a pickle; only the few names that a table of tensors needs can be loaded from it, so it cannot run code.
"""
import collections
import pickle
import struct
import sys
import zipfile

import numpy as np

KINDS = {"FloatStorage": "<f4", "HalfStorage": "<f2", "LongStorage": "<i8"}


def rebuild(storage, offset, size, stride, *_):
    kind, raw = storage
    n = int(np.prod(size)) if size else 1
    expect = [int(np.prod(size[i + 1:])) for i in range(len(size))]
    if any(s != e for s, e, d in zip(stride, expect, size) if d > 1):
        raise ValueError("unexpected memory layout")
    return np.frombuffer(raw, KINDS[kind], n, offset * np.dtype(KINDS[kind]).itemsize).reshape(size)


class Tensors(pickle.Unpickler):
    def __init__(self, f, z, root):
        super().__init__(f)
        self.z, self.root = z, root

    def find_class(self, module, name):
        if (module, name) == ("collections", "OrderedDict"):
            return collections.OrderedDict
        if (module, name) == ("torch._utils", "_rebuild_tensor_v2"):
            return rebuild
        if module == "torch" and name in KINDS:
            return name
        raise pickle.UnpicklingError(f"{module}.{name} is not allowed")

    def persistent_load(self, pid):
        return pid[1], self.z.read(f"{self.root}/data/{pid[2]}")


RENAME = [(".layers.", ".blocks."), ("encoder_attn_layer_norm", "cross_attn_ln"), ("self_attn_layer_norm", "attn_ln"), ("final_layer_norm", "mlp_ln"),
          ("encoder_attn", "cross_attn"), ("self_attn", "attn"), (".k_proj", ".key"), (".q_proj", ".query"), (".v_proj", ".value"), (".out_proj", ".out"),
          (".fc1", ".mlp.0"), (".fc2", ".mlp.2"), ("encoder.layer_norm", "encoder.ln_post"), ("decoder.layer_norm", "decoder.ln"),
          ("embed_tokens", "token_embedding"), ("embed_positions.weight", "positional_embedding")]


def main(src, like, dst):
    with open(like, "rb") as f:
        assert struct.unpack("<I", f.read(4))[0] == 0x67676D6C, "not a ggml model"
        assert struct.unpack("<11i", f.read(44))[0] == 51865, "not a multilingual Whisper model"
        head = f.read(8)
        head += f.read(int(np.prod(struct.unpack("<2i", head))) * 4)
        count = f.read(4)
        head += count
        for _ in range(struct.unpack("<i", count)[0]):
            n = f.read(4)
            head += n + f.read(struct.unpack("<i", n)[0])
    with zipfile.ZipFile(src) as z, open(dst, "wb") as out:
        table = next(n for n in z.namelist() if n.endswith("/data.pkl"))
        with z.open(table) as p:
            tensors = Tensors(p, z, table.rsplit("/", 1)[0]).load()
        assert tensors["model.decoder.embed_tokens.weight"].shape == (51865, 768), "not a small multilingual Whisper model"
        out.write(struct.pack("<I11i", 0x67676D6C, 51865, 1500, 768, 12, 12, 448, 768, 12, 12, 80, 2007) + head)  # 2007: 8-bit weights
        for key, t in tensors.items():
            if "proj_out" in key:
                continue
            key = key.removeprefix("model.")
            for a, b in RENAME:
                key = key.replace(a, b)
            t = t.astype("<f4")
            if key in ("encoder.conv1.bias", "encoder.conv2.bias"):
                t = t.reshape(-1, 1)
            kind = 0 if t.ndim < 2 or key.endswith(("positional_embedding", ".bias")) else 1 if ".conv" in key else 8
            name = key.encode()
            out.write(struct.pack("<3i", t.ndim, len(name), kind) + struct.pack(f"<{t.ndim}i", *reversed(t.shape)) + name)
            if kind == 8:
                x = t.reshape(-1, 32)
                scale = np.abs(x).max(1, keepdims=True) / 127
                q = np.round(x / np.where(scale > 0, scale, 1)).astype("i1")
                out.write(np.concatenate([scale.astype("<f2").view("u1"), q.view("u1")], 1).tobytes())
            else:
                out.write(t.astype("<f2" if kind else "<f4").tobytes())


if __name__ == "__main__":
    main(*sys.argv[1:4])
