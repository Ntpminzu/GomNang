import asyncio
import sys
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
try:
    from guard_service.app import create_app, InferenceWorker, BusyError
except ModuleNotFoundError:
    create_app = InferenceWorker = None
    BusyError = RuntimeError


class WorkerTests(unittest.IsolatedAsyncioTestCase):
    async def test_cancel_does_not_release_running_slot(self):
        self.assertIsNotNone(InferenceWorker, "InferenceWorker is required")
        entered, release = threading.Event(), threading.Event()

        class Engine:
            def classify(self, texts):
                entered.set()
                release.wait(5)
                return {}

        worker = InferenceWorker(Engine())
        task = asyncio.create_task(worker.run([]))
        await asyncio.to_thread(entered.wait, 2)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        try:
            self.assertTrue(worker.busy)
            with self.assertRaises(BusyError):
                await worker.run([])
        finally:
            release.set()
        for _ in range(100):
            if not worker.busy:
                break
            await asyncio.sleep(.01)
        self.assertFalse(worker.busy)


class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(create_app, "Classifier HTTP application is required")

    def test_response_never_echoes_text_or_validation_input(self):
        from fastapi.testclient import TestClient

        class Engine:
            revision = "a" * 40

            def classify(self, texts):
                raise ValueError("private-marker-from-provider")

        with TestClient(create_app(engine=Engine())) as client:
            self.assertEqual(client.get('/health/ready').status_code, 200)
            response = client.post('/classify', json={"texts": [{"id": "current", "role": "user", "content": "private-marker-from-provider"}]})
            self.assertEqual(response.status_code, 503)
            self.assertNotIn('private-marker', response.text)
            invalid = client.post('/classify', json={"texts": [{"id": "private-marker", "role": "system", "content": "private-marker"}]})
            self.assertEqual(invalid.status_code, 400)
            self.assertNotIn('private-marker', invalid.text)

    def test_ready_requires_loaded_manifest(self):
        from fastapi.testclient import TestClient
        with TestClient(create_app(loader=lambda: (_ for _ in ()).throw(ValueError('manifest-private-marker')))) as client:
            self.assertEqual(client.get('/health/live').status_code, 200)
            self.assertEqual(client.get('/health/ready').status_code, 503)

