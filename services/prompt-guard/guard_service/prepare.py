"""Explicit model preparation; runtime loads only from the pinned local cache."""
import argparse
import importlib.metadata
import json
import re
from pathlib import Path
from .inference import MODEL_ID


def prepare(cache_dir, manifest_path):
    from huggingface_hub import HfApi, snapshot_download
    target = Path(manifest_path)
    pinned = json.loads(target.read_text(encoding="utf-8")) if target.exists() else None
    revision = pinned["revision"] if pinned else HfApi().model_info(MODEL_ID).sha
    if not re.fullmatch(r"[0-9a-f]{40}", revision) or (pinned and pinned["model"] != MODEL_ID):
        raise ValueError("GUARD_MANIFEST_INVALID")
    local = snapshot_download(MODEL_ID, revision=revision, cache_dir=cache_dir,
                              allow_patterns=["*.json", "*.safetensors", "*.model", "*.txt"])
    labels = json.loads((Path(local) / "config.json").read_text(encoding="utf-8"))["id2label"]
    if labels != {"0": "SAFE", "1": "INJECTION"}:
        raise ValueError("GUARD_LABELS_INVALID")
    manifest = {"model": MODEL_ID, "revision": revision, "id2label": labels,
                "versions": {name: importlib.metadata.version(name) for name in ["torch", "transformers", "huggingface-hub"]}}
    if not pinned:
        target.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": "prepared", "model": MODEL_ID, "revision": revision}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache-dir", default=".cache/huggingface")
    parser.add_argument("--manifest", default="model-manifest.json")
    options = parser.parse_args()
    prepare(options.cache_dir, options.manifest)
