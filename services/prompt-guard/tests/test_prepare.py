import importlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


class PrepareTests(unittest.TestCase):
    def test_offline_runtime_uses_same_snapshot_filter_as_prepare(self):
        from guard_service.inference import load_engine
        with patch('huggingface_hub.snapshot_download', side_effect=RuntimeError('stop after snapshot lookup')) as fetch:
            with self.assertRaises(RuntimeError):
                load_engine()
            self.assertEqual(fetch.call_args.kwargs.get('allow_patterns'), ['*.json', '*.safetensors', '*.model', '*.txt'])

    def test_existing_manifest_pins_revision(self):
        try:
            module = importlib.import_module('guard_service.prepare')
        except ModuleNotFoundError:
            module = None
        self.assertIsNotNone(module, "Explicit model preparation is required")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'config.json').write_text(json.dumps({'id2label': {'0': 'SAFE', '1': 'INJECTION'}}))
            manifest = root / 'manifest.json'
            manifest.write_text(json.dumps({'model': 'dangvansam/vietnamese-prompt-injection', 'revision': 'a' * 40}))
            before = manifest.read_bytes()
            with patch('huggingface_hub.HfApi', side_effect=AssertionError('must not resolve main')), \
                 patch('huggingface_hub.snapshot_download', return_value=directory) as fetch, \
                 patch('importlib.metadata.version', return_value='fixture'):
                module.prepare(str(root / 'cache'), manifest)
                self.assertEqual(fetch.call_args.kwargs['revision'], 'a' * 40)
                self.assertEqual(manifest.read_bytes(), before, 'Pinned image manifest must not require write permission')

