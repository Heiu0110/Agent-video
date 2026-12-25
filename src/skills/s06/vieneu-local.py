"""Offline bridge for the pinned B02 Vietnamese model."""
import hashlib
import json
import os
import sys
from importlib.metadata import distribution, version
from pathlib import Path


def sha(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


root, output = map(lambda value: Path(value).resolve(), sys.argv[1:3])
request = json.loads(sys.stdin.buffer.read().decode("utf-8"))
manifest = root / "model-codec-checksums.json"
if sha(manifest) != request["providerPin"]:
    raise ValueError("Provider manifest digest mismatch")
for pin in json.loads(manifest.read_text(encoding="utf-8-sig")):
    codec = not pin["repository"].startswith("pnnbao")
    folder = root / ("codec" if codec else "model")
    paths = [folder / pin["file"]]
    if codec:
        paths.append(root / "offline-hf/hub/models--OpenMOSS-Team--MOSS-Audio-Tokenizer-Nano-ONNX/snapshots"
                     / pin["revision"] / pin["file"])
    if any(sha(path) != pin["sha256"] for path in paths):
        raise ValueError("Provider payload digest mismatch: " + pin["file"])
if version("vieneu") != "3.8.7" or version("onnxruntime") != "1.32.0":
    raise ValueError("Unverified local VieNeu dependency version")
preset = Path(distribution("vieneu").locate_file("vieneu/assets/voices_v3_turbo.json"))
if sha(preset) != "16c4fb501f6ce07a3a39f6a85cc745c76879c163f1470b7ef579ffac2cef8832":
    raise ValueError("Voice preset payload mismatch")
os.environ.update(HF_HOME=str(root / "offline-hf"), HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")

import numpy as np
import soundfile as sf
from vieneu import Vieneu

if request["pace"] != 1 or request["preset"] not in ("Ngọc Linh", "Xuân Vĩnh", "Ngọc Huyền"):
    raise ValueError("This pinned VieNeu adapter supports only registered presets at natural pace")
tts = Vieneu(mode="v3turbo", device="cpu", backend="onnx", precision="fp32", threads=4,
             backbone_repo=str(root / "model"), onnx_dir=str(root / "model/onnx_update"))
if tts.backend != "onnx" or tts.sample_rate != 48000:
    raise ValueError("Unexpected VieNeu backend/output rate")
samples = np.asarray(tts.infer(request["text"], voice=request["preset"]), dtype=np.float32).reshape(-1)
if not samples.size or not np.isfinite(samples).all() or np.max(np.abs(samples)) >= 1:
    raise ValueError("Missing, invalid or clipped generated speech")
sf.write(output, np.column_stack([samples, samples]), 48000, subtype="PCM_16")
