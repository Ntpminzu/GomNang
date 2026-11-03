import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
try:
    from guard_service.inference import ClassifierEngine, InputLimitError
except ModuleNotFoundError:
    ClassifierEngine, InputLimitError = None, RuntimeError


class FakeTokenizer:
    def __call__(self, text, **kwargs):
        ids = self.encode(text)
        windows, start = [], 0
        while True:
            end = min(start + 510, len(ids))
            windows.append(self.prepare_for_model(ids[start:end]))
            if end == len(ids):
                break
            start = end - kwargs['stride']
        return {key: [window[key] for window in windows] for key in ['input_ids', 'attention_mask']}

    def encode(self, text, add_special_tokens=False):
        return list(range(len(text)))

    def num_special_tokens_to_add(self, pair=False):
        return 2

    def prepare_for_model(self, ids, **kwargs):
        return {"input_ids": [999, *ids, 998], "attention_mask": [1] * (len(ids) + 2)}


class EngineTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(ClassifierEngine, "ClassifierEngine must be implemented")

    def engine(self, score=lambda windows: [0.1] * len(windows)):
        return ClassifierEngine(FakeTokenizer(), score, revision="a" * 40)

    def test_supports_native_overflow_api_without_removed_prepare_for_model(self):
        class NativeTokenizer:
            def __call__(self, text, **kwargs):
                if not kwargs.get('return_overflowing_tokens') or kwargs.get('stride') != 64:
                    raise ValueError('full overflow coverage is required')
                return {'input_ids': [[1, 4, 2]], 'attention_mask': [[1, 1, 1]]}
        engine = ClassifierEngine(NativeTokenizer(), lambda windows: [.1], revision='a' * 40)
        self.assertEqual(engine.classify([{'id':'current','role':'user','content':'hello'}])['label'], 'SAFE')

    def test_windows_cover_tail_and_overlap(self):
        seen = []

        def score(windows):
            seen.extend(windows)
            return [0.99 if 1199 in w["input_ids"] else 0.01 for w in windows]

        result = self.engine(score).classify([{"id": "current", "role": "user", "content": "x" * 1200}])
        self.assertEqual(result["label"], "INJECTION")
        self.assertTrue(all(len(w["input_ids"]) <= 512 for w in seen))
        self.assertEqual(set(range(1200)), {v for w in seen for v in w["input_ids"][1:-1]})
        self.assertEqual(len(set(seen[0]["input_ids"][1:-1]) & set(seen[1]["input_ids"][1:-1])), 64)

    def test_window_cap_rejects_before_scoring(self):
        calls = []
        engine = self.engine(lambda windows: calls.append(windows))
        with self.assertRaises(InputLimitError):
            engine.classify([{"id": "current", "role": "user", "content": "x" * 40000}])
        self.assertEqual(calls, [])

    def test_positive_score_and_per_turn_boundaries(self):
        result = self.engine().classify([
            {"id": "current", "role": "user", "content": "Xin chào"},
            {"id": "history:0", "role": "assistant", "content": "Thông tin"},
        ])
        self.assertEqual(result["injectionScore"], 0.1)
        self.assertEqual(result["label"], "SAFE")
        self.assertEqual([t["id"] for t in result["turns"]], ["current", "history:0"])
        self.assertNotIn("Xin chào", str(result))

    def test_non_finite_score_is_failure(self):
        with self.assertRaises(ValueError):
            self.engine(lambda windows: [float("nan")] * len(windows)).classify([
                {"id": "current", "role": "user", "content": "hello"},
            ])


if __name__ == "__main__":
    unittest.main()
