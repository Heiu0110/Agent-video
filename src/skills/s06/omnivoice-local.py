"""Offline OmniVoice adapter for owner-selected synthetic references."""
import hashlib
from importlib.metadata import version
import json
import os
from pathlib import Path
import sys
import time


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


root, output = (Path(value).resolve() for value in sys.argv[1:3])
request = json.loads(sys.stdin.buffer.read().decode("utf-8"))
inventory = root / "runtime-pins.json"
if digest(inventory) != request["runtimePin"]:
    raise ValueError("Custom runtime inventory mismatch")
for item in json.loads(inventory.read_text(encoding="utf-8")):
    if digest(root / item["file"]) != item["sha256"]:
        raise ValueError("Custom runtime file checksum mismatch: " + item["file"])
for line in (root / "package-lock.txt").read_text(encoding="utf-8-sig").splitlines():
    name, expected = line.split("==", 1)
    if version(name) != expected:
        raise ValueError("Custom dependency version mismatch: " + name)
profile = request["profile"]
reference = root / profile["syntheticReference"]
if digest(reference) != profile["referenceSha256"]:
    raise ValueError("Custom speaker reference checksum mismatch")
os.environ.update(HF_HOME=str(root / ".cache"), HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
import numpy as np
from omnivoice import OmniVoice
import psutil
import soundfile as sf
import torch

torch.set_num_threads(min(6, os.cpu_count() or 1))
torch.manual_seed(profile["seed"] + request["take"])
start = time.perf_counter()
model = OmniVoice.from_pretrained(str(root / "model"), device_map="cpu", dtype=torch.float32)
prompt = model.create_voice_clone_prompt(ref_audio=str(reference), ref_text=profile["referenceText"])
loaded = time.perf_counter()
with torch.inference_mode():
    audio = np.asarray(model.generate(text=request["text"], num_step=profile["numStep"],
                                      voice_clone_prompt=prompt)[0], dtype=np.float32)
elapsed = time.perf_counter() - loaded
if not audio.size or not np.isfinite(audio).all() or np.max(np.abs(audio)) >= 1:
    raise ValueError("Invalid or clipped custom speech")
sf.write(output, audio, model.sampling_rate, subtype="FLOAT")
seconds = audio.size / model.sampling_rate
output.with_suffix(".json").write_text(json.dumps({
    "generationSeconds": elapsed, "loadSeconds": loaded - start, "seconds": seconds,
    "realTimeFactor": elapsed / seconds, "peakWorkingSetBytes": getattr(psutil.Process().memory_info(), "peak_wset", None)
}), encoding="utf-8")
