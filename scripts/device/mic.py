"""Plays a wav file into the emulator's virtual microphone. Needs the emulator started with -grpc 8554.
The stubs come from the SDK: python -m grpc_tools.protoc -I <sdk>/emulator/lib --python_out=. --grpc_python_out=. emulator_controller.proto"""
import os
import sys
import time

import av
import grpc
import numpy as np

sys.path.insert(0, os.environ["EMULATOR_STUBS"])
import emulator_controller_pb2 as pb  # noqa: E402
import emulator_controller_pb2_grpc as rpc  # noqa: E402


def packets(path, rate=44100):
    with av.open(path) as c:
        rs = av.AudioResampler(format="s16", layout="mono", rate=rate)
        pcm = np.concatenate([f.to_ndarray().reshape(-1) for fr in c.decode(audio=0) for f in rs.resample(fr)])
    pcm = np.concatenate([pcm, np.zeros(rate // 2, np.int16)])
    fmt, step, t0 = pb.AudioFormat(samplingRate=rate, channels=pb.AudioFormat.Mono, format=pb.AudioFormat.AUD_FMT_S16), rate // 50, time.time()
    for i in range(0, len(pcm), step):
        yield pb.AudioPacket(format=fmt, timestamp=int(i / rate * 1e6), audio=pcm[i:i + step].tobytes())
        time.sleep(max(0, t0 + i / rate - 0.25 - time.time()))


def play(path):
    with grpc.insecure_channel("127.0.0.1:8554") as ch:
        rpc.EmulatorControllerStub(ch).injectAudio(packets(path), timeout=120)


if __name__ == "__main__":
    play(sys.argv[1])
