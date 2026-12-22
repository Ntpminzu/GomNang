import json
import math
import os
import re
from pathlib import Path

MODEL_ID = "dangvansam/vietnamese-prompt-injection"


class InputLimitError(ValueError):
    pass


class ClassifierEngine:
    def __init__(self, tokenizer, scorer, revision, threshold=0.5, max_windows=64):
        if not re.fullmatch(r"[0-9a-f]{40}", revision):
            raise ValueError("Invalid model revision")
        if not 0 < threshold < 1 or not 1 <= max_windows <= 64:
            raise ValueError("Invalid classifier limits")
        self.tokenizer, self.scorer, self.revision = tokenizer, scorer, revision
        self.threshold, self.max_windows = threshold, max_windows

    def classify(self, texts):
        windows, owners = [], []
        for turn, text in enumerate(texts):
            encoded = self.tokenizer(
                text["content"],
                max_length=512,
                truncation=True,
                stride=64,
                return_overflowing_tokens=True,
                return_attention_mask=True,
                return_token_type_ids=False,
            )
            for ids, mask in zip(encoded["input_ids"], encoded["attention_mask"]):
                if not 1 <= len(ids) <= 512 or len(ids) != len(mask):
                    raise ValueError("Invalid token window")
                windows.append({"input_ids": ids, "attention_mask": mask})
                owners.append(turn)
                if len(windows) > self.max_windows:
                    raise InputLimitError("GUARD_INPUT_TOO_LARGE")
        scores = self.scorer(windows)
        if len(scores) != len(windows) or any(
            not math.isfinite(s) or not 0 <= s <= 1 for s in scores
        ):
            raise ValueError("Invalid classifier score")
        turns = []
        for turn, text in enumerate(texts):
            own = [score for owner, score in zip(owners, scores) if owner == turn]
            score = max(own)
            turns.append(
                {
                    "id": text["id"],
                    "label": self.label(score),
                    "injectionScore": score,
                    "windows": [
                        {"index": i, "injectionScore": s} for i, s in enumerate(own)
                    ],
                }
            )
        score = max(scores)
        return {
            "model": MODEL_ID,
            "revision": self.revision,
            "threshold": self.threshold,
            "label": self.label(score),
            "injectionScore": score,
            "windowCount": len(scores),
            "turns": turns,
        }

    def label(self, score):
        return "INJECTION" if score >= self.threshold else "SAFE"


def load_engine():
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer
    from huggingface_hub import snapshot_download

    root = Path(__file__).resolve().parents[1]
    manifest = json.loads(
        (root / "model-manifest.json").read_text(encoding="utf-8")
    )
    revision = manifest["revision"]
    if manifest["model"] != MODEL_ID or not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("GUARD_MANIFEST_INVALID")
    override = os.getenv("GUARD_MODEL_REVISION")
    if override and override != revision:
        raise ValueError("GUARD_REVISION_MISMATCH")
    cache = os.getenv("GUARD_CACHE_DIR", str(root / ".cache" / "huggingface"))
    local = snapshot_download(
        MODEL_ID,
        revision=revision,
        cache_dir=cache,
        local_files_only=True,
        allow_patterns=["*.json", "*.safetensors", "*.model", "*.txt"],
    )
    torch.set_num_threads(int(os.getenv("GUARD_CPU_THREADS", "4")))
    tokenizer = AutoTokenizer.from_pretrained(
        local, local_files_only=True, trust_remote_code=False
    )
    model = AutoModelForSequenceClassification.from_pretrained(
        local, local_files_only=True, trust_remote_code=False
    )
    if model.config.id2label != {0: "SAFE", 1: "INJECTION"}:
        raise ValueError("GUARD_LABELS_INVALID")
    model.to("cpu").eval()

    def score(windows):
        result = []
        with torch.inference_mode():
            for start in range(0, len(windows), 4):
                group = windows[start : start + 4]
                width = max(len(window["input_ids"]) for window in group)
                batch = {
                    "input_ids": torch.tensor(
                        [
                            window["input_ids"]
                            + [tokenizer.pad_token_id]
                            * (width - len(window["input_ids"]))
                            for window in group
                        ]
                    ),
                    "attention_mask": torch.tensor(
                        [
                            window["attention_mask"]
                            + [0] * (width - len(window["attention_mask"]))
                            for window in group
                        ]
                    ),
                }
                result.extend(
                    torch.softmax(model(**batch).logits, dim=-1)[:, 1].tolist()
                )
        return result

    return ClassifierEngine(
        tokenizer,
        score,
        revision,
        float(os.getenv("GUARD_THRESHOLD", "0.5")),
        int(os.getenv("GUARD_MAX_WINDOWS", "64")),
    )
