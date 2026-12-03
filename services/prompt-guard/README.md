# Vietnamese prompt classifier

Python 3.13, CPU only. Không có database, tools hoặc credential ứng dụng.

## Source (Windows PowerShell)

Chạy từ thư mục này:

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements-windows.lock
.venv/Scripts/python.exe -m guard_service.prepare --cache-dir .cache/huggingface --manifest model-manifest.json
Set-Location ../..
npm.cmd run guard:start
```

Linux: dùng `.venv/bin/python` và `requirements-linux.lock`. Model revision đã pin trong `model-manifest.json`; prepare tải đúng revision đó, không tự nâng cấp main. Normal runtime chỉ dùng cache offline, không tải trong request. Không dùng package Python global.

`GET /health/live` báo process sống; `/health/ready` chỉ 200 khi model đã nạp. `/classify` nhận `{texts:[{id:"current",role:"user",content:"..."},...]}`; history IDs `history:0` đến `history:7`. Bản API dùng JSON có dấu ngoặc kép chuẩn. Response chỉ có model/revision/nhãn/điểm/count theo từng turn/window; không echo nội dung.

Mỗi cửa sổ tối đa 512 token (gồm special tokens), overlap 64, tối đa 64 windows/request. Score luôn của lớp INJECTION, không phải confidence của nhãn trả về. SAFE vẫn phải được Judge kiểm theo policy GomNang. Không có classifier-only fallback khi service lỗi.

Một CPU inference tại một thời điểm. Hủy HTTP không hủy được ngay phép tính trong thread; slot chỉ rảnh khi phép tính kết thúc. `GUARD_CPU_THREADS` mặc định 4, có thể thử 2 trên máy yếu; phải đo lại trước khi kết luận nhanh hơn.

## Tests

Từ repo root: `services/prompt-guard/.venv/Scripts/python.exe -m unittest discover -s services/prompt-guard/tests -p "test_*.py"`. Unit tests không tải model hay truy cập mạng. Docker target `test` chạy cùng suite trên Linux; target `runtime` không chứa tests. Cache/venv không commit.

## Launcher and Linux

From repo root after preparation: `npm run guard:start`. Launcher refuses missing cache or venv; it never installs or downloads. Only service runtime environment is inherited; JWT/database variables are excluded. Windows uses the service-local Python, one worker, loopback 4010, no access log. Linux setup:

```sh
cd services/prompt-guard
python3.13 -m venv .venv
.venv/bin/python -m pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements-linux.lock
.venv/bin/python -m guard_service.prepare --cache-dir .cache/huggingface --manifest model-manifest.json
cd ../..
npm run guard:start
```

The CPU classifier requires its pinned manifest revision. Set backend `CHAT_CLASSIFIER_REVISION` from `model-manifest.json`; this file contains no application secrets. Source uses `CHAT_CLASSIFIER_URL=http://127.0.0.1:4010`. Configure backend env in `be/.env`; the launcher uses the shell's `GUARD_CPU_THREADS` (4, or candidate 2 for a weak CPU), `GUARD_MAX_WINDOWS=64`, optional absolute `GUARD_CACHE_DIR`. It does not read backend secrets.

## Compose

From repo root after creating root .env:

```sh
docker compose build prompt-guard
docker compose run --rm -e HF_HUB_OFFLINE=0 prompt-guard python -m guard_service.prepare --cache-dir /models --manifest model-manifest.json
docker compose up --build --wait
```

Preparation is the only network/model-fetch step. Pinned image manifest is read-only; only named cache volume is populated. Normal service is offline, CPU, unprivileged, one worker, no published port, no DB/JWT environment and no GPU devices. Backend connects to internal `http://prompt-guard:4010`; it does not depend on classifier readiness for startup. Use `/health/live` and `/health/ready` inside the service; ready returns 503 until weights are loaded.

Judge: `ollama pull qwen3:1.7b` once on host. Only Judge uses think=false; generation/assessment retain their own options. `CHAT_JUDGE_NUM_GPU=0` requests CPU; `-1` requests auto but actual `ollama ps`/api/ps must confirm where it runs. No automatic global Ollama restart or config edits. Measured defaults: classifier35s/Judge20s/guard70s/queue15s, one active/two waiting. See [runtime profiles](runtime-profiles.json) and [verification](../../docs/evidence/chat-input-guard-verification.md). Request300s < client310s < Next proxy330s. The selected Judge has **not passed the policy quality gate**.

On the integrated main branch, the Guard migration is `0032_chat_input_guard`, after the existing main migrations through `0031`. Schema must precede matching API/UI: fresh disposable Compose init migrates; existing PostgreSQL uses `node --env-file-if-exists=.env scripts/deploy-chat-guard-schema.ts` preview from be, then reviewed `--apply` with backup. Never point Compose init at a shared application DB. Old CHECK constraints reject clarification, so deploy matching backend/frontend after migration. Recovery uses the matching release; do not edit applied migrations. Guard outages return retryable technical errors rather than accusing the user; stopping guard must leave /health and non-AI routes working. `docker compose down` preserves volumes.
