"""Local CPU Kokoro bridge. The caller pins the release manifest and assets."""
import ctypes
import hashlib
import json
import sys
import time
from ctypes import wintypes
from importlib.metadata import version
from pathlib import Path

import numpy as np
import onnxruntime as ort
import soundfile as sf
from kokoro_onnx import Kokoro


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


class MemoryCounters(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("faults", wintypes.DWORD)] + [
        (name, ctypes.c_size_t) for name in
        ("peak", "working", "peak_paged", "paged", "peak_nonpaged", "nonpaged", "commit", "peak_commit")
    ]


def peak_memory():
    counters = MemoryCounters()
    counters.size = ctypes.sizeof(counters)
    ctypes.windll.kernel32.GetCurrentProcess.restype = wintypes.HANDLE
    handle = ctypes.windll.kernel32.GetCurrentProcess()
    measure = ctypes.windll.psapi.GetProcessMemoryInfo
    measure.argtypes = [wintypes.HANDLE, ctypes.POINTER(MemoryCounters), wintypes.DWORD]
    measure.restype = wintypes.BOOL
    if measure(handle, ctypes.byref(counters), counters.size):
        return counters.peak / 2**20
    return None


root, output = map(Path, sys.argv[1:3])
request = json.loads(sys.stdin.buffer.read().decode("utf-8"))
lock = root / "runtime-lock.json"
if digest(lock) != request["providerPin"]:
    raise ValueError("Kokoro runtime lock mismatch")
spec = json.loads(lock.read_text(encoding="utf-8-sig"))
if sys.version_info[:2] != (3, 12) or version("kokoro-onnx") != "0.6.1":
    raise ValueError("Unexpected Python or Kokoro version")
for dependency, expected in spec["dependencies"].items():
    if version(dependency) != expected:
        raise ValueError("Installed dependency differs from lock: " + dependency)
for asset in spec["assets"]:
    if digest(root / asset["name"]) != asset["sha256"]:
        raise ValueError("Kokoro model/voice checksum mismatch")
start = time.perf_counter()
session = ort.InferenceSession(str(root / "kokoro-v1.0.int8.onnx"), providers=["CPUExecutionProvider"])
tts = Kokoro.from_session(session, str(root / "voices-v1.0.bin"))
load_seconds = time.perf_counter() - start
start = time.perf_counter()
samples, rate = tts.create(request["text"], voice=request["preset"], speed=request["pace"], lang=request["language"])
seconds = time.perf_counter() - start
samples = np.asarray(samples)
if not samples.size or not np.isfinite(samples).all() or np.max(np.abs(samples)) >= 1:
    raise ValueError("Missing, invalid or clipped speech")
sf.write(output, samples, rate, subtype="PCM_16")
output.with_suffix(".json").write_text(json.dumps({"inferenceSeconds": seconds, "loadSeconds": load_seconds,
    "nativeSampleRate": rate, "rtf": seconds / (samples.size / rate), "peakRamMiB": peak_memory(),
    "executionProvider": session.get_providers()}), encoding="utf-8")
