FROM python:3.13-slim AS base
WORKDIR /app
COPY requirements-linux.lock ./requirements-linux.lock
RUN pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements-linux.lock
COPY guard_service ./guard_service
COPY model-manifest.json ./model-manifest.json
ENV GUARD_CACHE_DIR=/models HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 GUARD_CPU_THREADS=4
RUN useradd --create-home guard && mkdir /models && chown guard:guard /models
USER guard
EXPOSE 4010
HEALTHCHECK --interval=10s --timeout=3s --start-period=120s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:4010/health/ready',timeout=2)"
CMD ["python", "-m", "uvicorn", "guard_service.app:app", "--host", "0.0.0.0", "--port", "4010", "--workers", "1", "--no-access-log"]

FROM base AS test
COPY tests ./tests
CMD ["python", "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py"]

FROM base AS runtime
