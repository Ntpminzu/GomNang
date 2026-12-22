import asyncio
from contextlib import asynccontextmanager
from typing import Literal
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from .inference import InputLimitError, MODEL_ID, load_engine


class BusyError(Exception):
    pass


class InferenceWorker:
    """Caller cancellation cannot release a slot still occupied by a CPU thread."""

    def __init__(self, engine):
        self.engine, self.busy = engine, False

    async def run(self, texts):
        if self.busy:
            raise BusyError()
        self.busy = True

        async def complete():
            try:
                return await asyncio.to_thread(self.engine.classify, texts)
            finally:
                self.busy = False

        task = asyncio.create_task(complete())
        task.add_done_callback(
            lambda t: t.exception() if not t.cancelled() else None
        )
        return await asyncio.shield(task)


class Text(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^(current|history:[0-7])$")
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=3000)


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    texts: list[Text] = Field(min_length=1, max_length=9)


def create_app(engine=None, loader=load_engine):
    state = {"worker": InferenceWorker(engine) if engine else None}

    @asynccontextmanager
    async def lifespan(app):
        async def load():
            try:
                state["worker"] = InferenceWorker(await asyncio.to_thread(loader))
            except Exception:
                pass  # Ready remains 503; never log model/config exceptions with input.

        task = asyncio.create_task(load()) if state["worker"] is None else None
        yield
        if task:
            await task

    app = FastAPI(
        lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None
    )

    def fail(code, status):
        return JSONResponse({"error": {"code": code}}, status_code=status)

    @app.get("/health/live")
    async def live():
        return {"status": "ok"}

    @app.get("/health/ready")
    async def ready():
        worker = state["worker"]
        return (
            {
                "status": "ready",
                "model": MODEL_ID,
                "revision": worker.engine.revision,
            }
            if worker
            else fail("GUARD_NOT_READY", 503)
        )

    @app.post("/classify")
    async def classify(request: Request):
        body = bytearray()
        async for chunk in request.stream():
            body.extend(chunk)
            if len(body) > 100_000:
                return fail("GUARD_INPUT_TOO_LARGE", 413)
        try:
            texts = [
                turn.model_dump()
                for turn in Payload.model_validate_json(body).texts
            ]
            current = [turn for turn in texts if turn["id"] == "current"]
            if (
                len(current) != 1
                or current[0]["role"] != "user"
                or len(current[0]["content"]) > 1000
            ):
                return fail("GUARD_INPUT_INVALID", 400)
            if len({turn["id"] for turn in texts}) != len(texts):
                return fail("GUARD_INPUT_INVALID", 400)
        except (ValidationError, ValueError):
            return fail("GUARD_INPUT_INVALID", 400)
        worker = state["worker"]
        if worker is None:
            return fail("GUARD_NOT_READY", 503)
        try:
            return await worker.run(texts)
        except BusyError:
            return fail("GUARD_BUSY", 429)
        except InputLimitError:
            return fail("GUARD_INPUT_TOO_LARGE", 413)
        except Exception:
            return fail("GUARD_INFERENCE_FAILED", 503)

    return app


app = create_app()
