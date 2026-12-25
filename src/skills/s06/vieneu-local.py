"""Offline bridge for the pinned B02 Vietnamese model."""
import hashlib
import json
import os
import sys
from importlib.metadata import distribution, version
from pathlib import Path
import platform


def sha(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


root, output = map(lambda value: Path(value).resolve(), sys.argv[1:3])
request = json.loads(sys.stdin.buffer.read().decode("utf-8"))
runtime_pin = request.get("runtimeManifestSha256")
if runtime_pin is not None:
    runtime_file = root / "runtime-manifest.json"
    if sha(runtime_file) != runtime_pin:
        raise ValueError("Runtime identity mismatch")
    runtime = json.loads(runtime_file.read_text(encoding="utf-8"))
    if runtime["modelCodecSha256"] != request["providerPin"]:
        raise ValueError("Runtime model manifest binding mismatch")
    if runtime["python"] != platform.python_version() or runtime["machine"] != platform.machine():
        raise ValueError("Unexpected runtime Python identity")
    if sha(root / "requirements.lock") != runtime["lockSha256"]:
        raise ValueError("Runtime wheel lock mismatch")
    codec_ref = root / "offline-hf/hub/models--OpenMOSS-Team--MOSS-Audio-Tokenizer-Nano-ONNX/refs/main"
    if codec_ref.read_text(encoding="ascii").strip() != runtime["codecRevision"]:
        raise ValueError("Offline codec reference does not match the runtime pin")
    for package, pinned_version in runtime["packages"].items():
        if version(package) != pinned_version:
            raise ValueError("Runtime dependency version mismatch: " + package)
    g2p = distribution("sea-g2p")
    native_files = {
        entry.name: sha(Path(g2p.locate_file(entry)))
        for entry in g2p.files or ()
        if entry.name.startswith("sea_g2p_rs") and entry.suffix == ".pyd"
    }
    expected_native = {entry["file"]: entry["sha256"] for entry in runtime["nativeG2p"]}
    if not expected_native or native_files != expected_native:
        raise ValueError("Native G2P binary checksum mismatch")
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
