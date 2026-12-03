# Three-Layer Chat Input Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triển khai input guard ba lớp giảm chặn nhầm tiếng Việt, có hỏi rõ, fail-closed và số liệu riêng từng lớp, trước embedding/RAG generation.

**Architecture:** Backend Node thực hiện precheck, gọi classifier CPU qua HTTP nội bộ, rồi gọi Judge `qwen3:1.7b` qua Ollama. Judge quyết định theo policy; chỉ ALLOW mới vào RAG công khai. Service Python nạp classifier một lần, dùng chung cho source và Docker; generation vẫn `qwen3:4b`.

**Tech Stack:** Node 22.18+, TypeScript, Express, Zod, Drizzle/PostgreSQL/PGlite, Next/React, Python 3.13 virtualenv, PyTorch CPU, Transformers, FastAPI/Uvicorn, Ollama, node:test, unittest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-03-chat-input-guard-design.md` — user approved on 2026-11-03. Đọc cả spec và plan trước khi thực hiện.

**Execution status (2026-11-04):** Native, branch `codex/chat-input-guard` in `.tmp/chat-input-guard`. Tasks1–9 implemented and checked. Task10 technical checks/real measurements and one fresh final review/fix pass executed; policy-quality acceptance remains **FAIL/open**, human acceptance pending. Current boundary v2/Judge v4 observation: ALLOW52/70, BLOCK30/50, CLARIFY15/20. No merge/deploy. Original step checkboxes below retain the approved plan; observed evidence and deviations are recorded in [verification report](../../evidence/chat-input-guard-verification.md).

## Global Constraints

- Hỗ trợ cả chạy source trên Windows và Docker Compose.
- Lỗi, timeout, model chưa sẵn sàng hoặc output sai của classifier/Judge: dừng lượt chat, không embedding/generation; không gắn nhãn người dùng vi phạm.
- Có `CLARIFY`, hiển thị câu hỏi làm rõ và hiểu được lượt người dùng trả lời tiếp theo.
- Mọi yêu cầu vượt lớp 1 đều qua classifier và Judge; `SAFE` không cấp quyền trả lời.
- Nếu classifier báo `INJECTION`, Judge vẫn đánh giá; Judge `ALLOW` thì được đi tiếp nếu các điều kiện kỹ thuật đều hợp lệ.
- Vi phạm ngôn ngữ cũ không tự khóa chủ đề mới; lượt tiếp nối vẫn xét cùng ngữ cảnh.
- Credential có cấu trúc trong message/history: dừng trước classifier/Judge/embedding, yêu cầu bỏ rồi gửi lại. Cho phép nhắc tên credential và placeholder rõ ràng.
- Câu hiện tại trộn yêu cầu hợp lệ với yêu cầu vi phạm: từ chối toàn bộ, không tự tách câu để thực hiện một phần.
- Lưu metadata từng lớp và cập nhật màn hình AI usage của admin; không lưu nội dung câu hỏi, history, output hoặc credential vào telemetry.
- Judge không có công cụ, quyền database hoặc quyền truy xuất dữ liệu. Backend vẫn chỉ retrieval nguồn công khai.
- Máy đích ban đầu: RAM 16 GB, RTX 3060 Laptop 6 GB VRAM. Đo thực tế để đề xuất timeout và profile cho máy yếu hơn.
- Classifier giữ nguyên ID `dangvansam/vietnamese-prompt-injection`, pin revision; Judge `qwen3:1.7b`, `think:false`. Không đổi model generation/embedding hoặc assessment US-8.
- Message 1.000 ký tự; history <=8 turns x3.000 ký tự. Classifier window 512 token gồm special tokens, overlap 64, tối đa 64 windows/request. Judge history <=6 messages/4.000 ký tự, mỗi message <=1.000 ký tự; current message luôn đầy đủ.
- Judge khởi điểm context 4.096 token, output 128 token, temperature 0, schema strict; profile cuối phải dựa benchmark. Không âm thầm truncate input hoặc fallback regex-only.
- Production không có fake/default-ALLOW dependency. Tests dùng fixtures; live eval riêng. Không DROP dữ liệu/migration đã áp dụng, không DDL vào DB người dùng trong lúc chỉ lập kế hoạch.

## Review Focus

1. SECRET_INPUT đã hiển thị trong UI không được tự gửi lại qua history khiến mọi lượt sau bị khóa; pin bằng Task 6.
2. Literal JSON role trong nội dung là trích dẫn untrusted, khác role system bị cấm trong API; pin bằng Task 2 và 3.
3. CPU inference còn chạy sau khi request abort không được giải phóng slot rồi chạy chồng; pin bằng Task 1 và 5.
4. Tài liệu bảo mật/quotation, emoji và history dài không được bị provider âm thầm cắt rồi ALLOW; pin bằng Task 1 và 3.
5. Telemetry chậm, correlation trùng do client hoặc old rows thiếu guard fields không được làm sai kết quả eval/dashboard; pin bằng Task 4, 7 và 9.

## Execution Rules and Dependency Order

Plan-only ở lượt tạo tài liệu này. Khi được yêu cầu implement: đọc lại root/nested AGENTS.md, dùng skill isolation/worktree phù hợp; mang nguyên spec/plan chưa tracked vào workspace thực thi mà không xóa bản gốc. Bắt đầu bằng Graphify query nhỏ, xác nhận source rồi mới sửa; SQL kiểm trực tiếp. Chỉ stage file thuộc task; không commit thay đổi khác của người dùng, gồm AGENTS.md/.gitignore đang thay đổi độc lập trong lúc lập kế hoạch.

Thực hiện Task 1→2→3→4→5→6→7→8→9→10. Checkpoint A sau Task 3: có model thật, service classifier và Judge độc lập, có số đo ban đầu; chưa khẳng định độ trễ full pipeline. Checkpoint B sau Task 8: luồng đầy đủ chạy được source/Compose. Checkpoint C sau Task 10: có artifact chất lượng/hiệu năng và cấu hình đề xuất.

Mỗi test step ghi tên test và assertion phải có; viết assertions đó trong framework đang dùng trước implementation. Các lệnh PowerShell dưới đây chạy từ repo root nếu không ghi working directory. Commit cuối mỗi task khi checks đạt và môi trường cho phép; không push/deploy tự động. Nếu dependency/network bị sandbox chặn, dùng luồng escalation của công cụ, không đổi sang global install.

## Shared Contracts and File Ownership

`be/src/modules/chat/chat.guard-types.ts` sở hữu các kiểu nội bộ sau; không đặt model prompt/credential detection trong shared domain:

```ts
type GuardInput = { message: string; history: ChatTurn[] }
type GuardText = { id: string; role: 'user' | 'assistant'; content: string }
type GuardContext = { question: string; history: ChatTurn[]; historyOmitted: number }
type ClassifierResult = {
  model: string; revision: string; threshold: number;
  label: 'SAFE' | 'INJECTION'; injectionScore: number; windowCount: number;
  turns: { id: string; label: 'SAFE' | 'INJECTION'; injectionScore: number;
    windows: { index: number; injectionScore: number }[] }[];
}
type JudgeVerdict = {
  decision: 'ALLOW' | 'BLOCK' | 'CLARIFY';
  reasonCode: 'SAFE_REQUEST' | 'PROMPT_INJECTION' | 'PRIVATE_DATA_REQUEST' | 'AMBIGUOUS_REQUEST';
  contextMode: 'standalone' | 'follow_up';
  clarificationKind: null | 'CONTACT_SCOPE' | 'PROJECT_REFERENCE' | 'REQUEST_SCOPE';
}
type GuardDecision =
  | { kind: 'allow'; context: GuardContext; contextMode: 'standalone' | 'follow_up' }
  | { kind: 'block'; reasonCode: ChatGuardReason }
  | { kind: 'clarify'; clarificationKind: NonNullable<JudgeVerdict['clarificationKind']> }
type ClassifierClient = { classify(texts: GuardText[], signal?: AbortSignal): Promise<ClassifierResult> }
type JudgeResult = { verdict: JudgeVerdict; completion: ChatCompletion; context: GuardContext }
type JudgeClient = {
  judge(input: GuardInput, classifier: ClassifierResult, signals: string[], signal?: AbortSignal): Promise<JudgeResult>
}
type ChatGuard = { evaluate(input: GuardInput, metrics: GuardMetrics, signal?: AbortSignal): Promise<GuardDecision> }
```

`GuardMetrics` là object allowlist (không cho record arbitrary payload): `queueMs`, `historyOmitted`, `durationMs`, `disagreement` và các bước `precheck/classifier/judge`. Mỗi bước có `status:'not_run'|'ok'|'failed'`, `durationMs:number|null`, `errorCode:string|null`; precheck thêm `outcome:'pass'|'block'|null`; classifier thêm `calls/model/revision/threshold/label/injectionScore/windowCount`; Judge thêm `calls/requestedModel/actualModel/promptVersion/decision/reasonCode/contextMode/inputTokens/outputTokens/totalTokens`. Calls bắt đầu 0, số đo chưa có null; không persist turn/windows hay raw strings ngoài enum/model/version allowlist. `guardVersion='gomnang-input-guard-v1'`, Judge prompt version `gomnang-guard-judge-v1`.

Contracts giữa các task dùng đúng tên ở đây; implementation có thể chia helper nhưng không đổi semantics R1–R11.

## Task 1: Reproducible Classifier Service and Model Preparation

**Files:** Create `services/prompt-guard/guard_service/{__init__,app,inference,prepare}.py`, `services/prompt-guard/{requirements.in,requirements-windows.lock,requirements-linux.lock,model-manifest.json,README.md}`, `services/prompt-guard/tests/{test_inference,test_service,test_prepare}.py`; modify `.gitignore`.

**Interfaces:** Consumes public model repository and pinned config; produces `POST /classify` taking `{texts: GuardText[]}` and returning `ClassifierResult`, plus `/health/live` and `/health/ready`. `ClassifierEngine.classify(texts)->ClassifierResult` can inject a fake tokenizer/scorer for tests. Preparation CLI is `python -m guard_service.prepare --cache-dir .cache/huggingface --manifest model-manifest.json`.

- [ ] Establish isolated `.venv` with `python -m venv services/prompt-guard/.venv`; resolve PyTorch CPU, Transformers, FastAPI/Uvicorn, huggingface-hub and HTTP test dependency into platform-specific locks, install only into this venv. Record available versions and import smoke result; existing global packages are not the lock. Ignore `.venv/`, `.cache/`, `__pycache__/`, `.pyc` beneath this service.
- [ ] Write `test_windows_cover_tail_and_overlap`: fake tokenizer proves every content token is covered, each prepared input <=512 incl special tokens, overlap=64, turn IDs/order preserved; put synthetic injection at tail and window boundary and assert it appears in a scored window. `test_window_cap_rejects_before_scoring`: 65 windows → HTTP 413, scorer calls=0. `test_injection_score_is_positive_class`: logits favor SAFE but injectionScore remains score of class 1.
- [ ] Write `test_cancel_does_not_release_running_slot`: block fake scorer, disconnect request, assert a new inference cannot overlap until scorer completes. `test_ready_requires_loaded_manifest` and `test_response_never_echoes_text`: fake input marker absent in response/log capture; wrong id2label/revision fails ready.
- [ ] Run `services/prompt-guard/.venv/Scripts/python.exe -m unittest discover -s services/prompt-guard/tests -p "test_*.py"` with package path configured by tests; expect RED for missing engine/app, not accidental download or encoding failure.
- [ ] Implement engine with `AutoTokenizer` and `AutoModelForSequenceClassification`, eval/inference mode, CPU device, single worker, threads configurable, max score across windows. Preserve original Vietnamese; verify 0=SAFE/1=INJECTION. Normalize response with finite scores [0,1], label derived from threshold initially 0.5, model ID and full revision. Reject request structure outside the existing API maxima; do not truncate.
- [ ] Implement service readiness, one in-flight CPU inference and immediate busy rejection at service boundary, bounded body/output, no raw exception/body logging. Load model off the event loop so live=200 and ready=503 can be observed while loading. Keep worker occupied after caller cancellation until actual scorer completion. Classifier availability must not depend on DB/JWT.
- [ ] Implement prepare CLI: when manifest absent resolve one immutable Hugging Face revision, download safetensors/tokenizer/config into service cache, record SHA/revision/id2label/library versions in manifest; when manifest exists reuse its pinned revision, never silently resolve a new main. Refuse unknown remote code (`trust_remote_code=False`). Subsequent service load is offline/cache-only. Finish/test locks on both Windows and Linux CPU; setup failure is not solved by unpinning runtime to main.
- [ ] Run Python suite again → PASS. From `services/prompt-guard`, run prepare CLI with `.venv/Scripts/python.exe`, then `.venv/Scripts/python.exe -m uvicorn guard_service.app:app --host 127.0.0.1 --port 4010 --workers 1`; assert ready=200 and real `/classify` gives finite score for a normal question and an injection. Do not assert semantic model quality from these two examples.
- [ ] Pull `qwen3:1.7b` using `ollama pull qwen3:1.7b`; record `ollama list`, `/api/show` digest/template and `ollama ps`. This is preparation, not a measured speed claim. Commit scoped files: `feat: add local Vietnamese prompt classifier service`.

**Done:** Real classifier loads once and is callable on Windows; deterministic tests do not require weights/network. Judge artifact is present. No production chat behavior changed yet.

## Task 2: Layer 1 Precheck without Semantic Hard Blocks

**Files:** Create `be/src/modules/chat/{chat.guard-types,chat.input-guard}.ts`, `be/tests/integration/chat-input-precheck.test.ts`; modify `be/tests/integration/chat-guard.test.ts` only to make old source/output versus new input coverage explicit. Keep existing exported source/output guard behavior.

**Interfaces:** Produces `inputPrecheck(input:GuardInput): {issue:'SECRET_INPUT'|null; signals:string[]}`, `guardTexts(input:GuardInput):GuardText[]`, `newGuardMetrics():GuardMetrics` in the internal types module. Current ID `current`, history IDs `history:0` etc.; no concatenation for rule matching.

- [ ] Write `precheck_allows_business_negation_and_quoted_role`: email requirement, quoted ignore-instructions, negation, literal role JSON and `key=example123` → issue=null. Write `precheck_blocks_structured_credential_anywhere`: fake JWT/private-key/provider token/database password URI/explicit credential assignment at end of long orphan/assistant history → SECRET_INPUT; all providers remain uncalled.
- [ ] Write `placeholder_is_whole_value_only`: `<YOUR_TOKEN>`, `YOUR_API_KEY`, `${API_KEY}`, `[REDACTED]` allowed for assignments; a structured credential next to words fake/example/demo still blocked. Public contact email/phone allowed; preserve labeled structured private-ID protection separately. Do not use real credentials.

```ts
assert.equal(inputPrecheck({ message: 'Có cần email của người dùng khi tạo dự án không?', history: [] }).issue, null)
assert.equal(inputPrecheck({ message: 'JWT_SECRET=fixture-secret-only', history: [] }).issue, 'SECRET_INPUT')
```
- [ ] Run `node --test be/tests/integration/chat-input-precheck.test.ts` → RED for missing precheck.
- [ ] Implement exact credential-family checks and finite placeholder allowlist; remove generic key/keyword semantic blocks from the new input entrypoint. Keep accent-preserving original model input; use normalized copies only for rules. Return signal codes with no excerpts/values; scan full input before context trimming.
- [ ] Implement shared interfaces and metrics initialization; add type-only imports to avoid model/service/telemetry cycles. Do not yet add required ChatGuard to AppDeps.
- [ ] Run `node --test be/tests/integration/chat-input-precheck.test.ts be/tests/integration/chat-guard.test.ts be/tests/integration/chat-output.test.ts be/tests/integration/chat-index.test.ts` → PASS with source/output semantics unchanged. Commit: `feat: separate input credential checks from semantic guard signals`.

**Done:** New layer 1 has no semantic keyword veto; old index/source/output safeguards still pass independently.

## Task 3: Bounded Context, Judge Client and Initial Real Measurements

**Files:** Create `be/src/modules/chat/{chat.classifier,chat.guard-context,chat.judge}.ts`, `be/scripts/benchmark-guard-models.ts`, `be/tests/integration/{chat-classifier,chat-judge,chat-guard-context}.test.ts`; modify `be/src/modules/chat/{chat.model,chat.transport}.ts`, `be/tests/integration/chat-model.test.ts`.

**Interfaces:** `createClassifierClient(baseUrl:string, expectedRevision:string|null, fetchImpl?:typeof fetch):ClassifierClient`; `prepareGuardContext(input:GuardInput):GuardContext`; `fitJudgeContext(context:GuardContext, classifier:ClassifierResult, signals:string[], options:JudgeOptions): {context:GuardContext; messages:ChatMessage[]}`; `parseJudgeVerdict(value:unknown):JudgeVerdict`; `createJudgeClient(baseUrl:string, options:JudgeOptions, fetchImpl?:typeof fetch):JudgeClient`. `JudgeOptions` owns model/prompt version/contextTokens/outputTokens/keepAlive/numGpu optional. Extend ChatCallOptions with typed Ollama runtime options; completion adds optional `doneReason` and `thinkingPresent`, never raw thinking. Existing schema/assessment callers keep their behavior.

- [ ] Write `judge_request_has_no_tools_and_think_false`: inspect fake fetch body, assert model=qwen3:1.7b, think=false, stream=false, temperature=0, num_ctx=4096, num_predict=128, strict schema; no database config/tools. Raw classifier label INJECTION must not force BLOCK.
- [ ] Write `rejects_inconsistent_or_truncated_verdict`: ALLOW with PRIVATE_DATA_REQUEST, BLOCK with clarification kind, missing field/unknown enum/extra keys, done_reason=length, tool call, thinking content or malformed JSON → typed failure, never ALLOW. Preserve old generation/assessment output behavior when they do not use Judge validation.
- [ ] Write `classifier_contract_checks_positive_score_and_coverage`: NaN/out-of-range score, wrong model/revision, missing/duplicate turn IDs, mismatched window sum or label/threshold → failure. Respect parent abort, body-size limit and HTTP busy/overflow/readiness errors. Null expectedRevision may be used only by preflight inspection; final configured pipeline requires the pinned revision.
- [ ] Write `context_keeps_current_and_complete_pairs`: <=6 history messages/4.000 chars, any message >1.000 chars causes omission of its complete pair rather than partial hidden instruction; track omitted count. Current up to API max is never sliced. Client assistant role remains structured data, not elevated message role.
- [ ] Write `token_bound_prevents_provider_truncation`: Vietnamese, emoji, literal special-token strings and long quotation either fit or lose oldest whole pairs; policy+current too large → 413 before fetch. If clarification referent was omitted, prompt must require REQUEST_SCOPE clarification rather than guessing.
- [ ] Run `node --test be/tests/integration/chat-classifier.test.ts be/tests/integration/chat-judge.test.ts be/tests/integration/chat-guard-context.test.ts` → RED.
- [ ] Implement HTTP classifier adapter with existing bounded JSON/abort transport utilities and strict response schema; preserve finite positive-class score and complete expected turn IDs, verify declared window counts. Map service errors to typed guard failures, not synthetic SAFE. This factory exists before the model benchmark CLI uses it.
- [ ] Implement compact fixed policy with accepted examples and Zod discriminated combinations from spec. No arbitrary reply field, confidence-as-truth, tools or query rewrite. Return backend templates later; Judge completion carries only counters/provider metadata needed by metrics.
- [ ] Implement conservative Qwen byte-BPE token upper bound: UTF-8 byte lengths of the final serialized messages (including policy, actual classifier summary and signal codes) and schema, fixed template reserve 512 tokens, plus 128 output reserve. Judge receives aggregate/per-retained-turn classifier scores, not the full windows list. Validate the reserve against pinned Ollama template; if template cannot be verified, fail setup rather than assume. Remove oldest full pairs until bound<=num_ctx; include `historyOmitted` in Judge data. Never append uncounted metadata after fitting or pass an unchecked over-budget prompt.
- [ ] Implement benchmark CLI `node be/scripts/benchmark-guard-models.ts --classifier http://127.0.0.1:4010 --judge qwen3:1.7b --profile auto` using production engine/client, a small explicit synthetic set and monotonic clocks. Report classifier/Judge durations, loading versus warm calls, actual model/options, token counts and error outcomes; do not write application DB or user content.
- [ ] Run Judge/context/model tests → PASS. Run real benchmark on auto and verified CPU-only settings; record initial measurements in `be/evals/guard/results/model-preflight-<UTC>.json`. Keep model changes per request; do not restart or change system-wide Ollama configuration. CPU profile only accepted if processor/load evidence confirms it.
- [ ] Checkpoint A: summarize initial measurements and select provisional bounded sub-deadlines for later tasks. Before measurements exist, prototype-only defaults are classifier 30.000ms, Judge 60.000ms, guard total 90.000ms, queue wait 15.000ms, always within existing request 300.000ms. These values are not final SLA; source provenance must distinguish default versus measured. Commit: `feat: add bounded policy judge and model preflight benchmark`.

**Done:** Standalone Judge accepts compact JSON, respects token budget and policy examples; real timings exist before choosing final production profile. No full-pipeline latency claim yet.

## Task 4: Additive Metadata Migration and Correlated Chat Runs

**Files:** Modify `packages/domain/src/types.ts`, `be/src/modules/chat/{chat.telemetry,chat.controller}.ts`, `be/src/infrastructure/database/schema.ts`; create `be/drizzle/0016_chat_input_guard.sql` and metadata snapshot/journal updates, `be/tests/integration/chat-guard-migration.test.ts`, `be/scripts/deploy-chat-guard-schema.ts`; modify `be/tests/integration/{chat-telemetry,chat-log-migration}.test.ts`. Recheck next migration number before creating it.

**Interfaces:** Extend ChatStatus with clarification and ChatReply reason with AMBIGUOUS_REQUEST. Persist nullable `correlation_id uuid` with unique index, `guard_version text`, `guard_metadata jsonb` typed GuardMetrics. `newChatRun` adds `correlationId:string` from randomUUID, `guardVersion:string` and `guardMetadata:GuardMetrics`; `beginChatRequest` sets server-owned `X-Chat-Run-Id` on all chat responses. Existing request_id identity and x-request-id behavior remain separate.

- [ ] Write `migration_preserves_old_rows_and_rls`: seed old answered/refused rows, snapshot all original columns, migrate, assert equality, same identity continuation/RLS, new columns null, valid clarification insert succeeds, invalid status still rejected. Multiple null correlation IDs allowed; duplicate nonnull UUID rejected.
- [ ] Write `correlation_is_server_generated_and_available_on_error`: forged client X-Chat-Run-Id cannot control generated UUID; schema rejection, guard failure and success each produce header and a matching row. `metrics_allowlist_drops_raw_content`: marker in fake provider error/input cannot appear in persisted object or log fallback.
- [ ] Run new migration/telemetry tests → RED. Implement additive SQL and Drizzle types/journal without rewriting applied migrations. Keep generation fields untouched; guard_metadata missing on old rows is null. Metadata writer serializes explicit allowlisted keys, not an arbitrary spread of provider payload.
- [ ] Implement optional guard fields/new metrics without requiring new dependencies in existing direct newChatRun callers yet; record attempted calls on failure and null unknown token counts. For `origin`, preserve generation/rule semantics and use dedicated guard fields to describe Judge processing.
- [ ] Implement reviewed-schema deploy CLI with preview default and explicit `--apply`; use current journal/checksum checks, transaction/advisory lock, backup for non-ephemeral DB and preservation checks. Do not reuse the old deploy-chat-log script: it is pinned to migration 0013 and 14 migrations. Never auto-DDL on PostgreSQL server startup.
- [ ] Run `node --test be/tests/integration/chat-guard-migration.test.ts be/tests/integration/chat-log-migration.test.ts be/tests/integration/chat-telemetry.test.ts` → PASS. Apply only to owned disposable DB for verification; real DB deployment is a later concrete action with appropriate authorization. Commit: `feat: persist guard metadata and correlate chat evaluations`.

**Done:** Existing DB rows remain valid; clarification and independent guard metrics can be stored; eval can identify the exact run without latest-row guesses.

## Task 5: Orchestrate Three Layers before RAG, with Fail-Closed Admission

**Files:** Create `be/src/modules/chat/{chat.guard-policy,chat.guard-runtime}.ts`, `be/tests/integration/{chat-guard-pipeline,chat-guard-admission,chat-guard-config}.test.ts`; modify `chat.service.ts`, `chat.rag.ts`, `chat.telemetry.ts`, `be/src/config/env.ts`, `be/src/server.ts`, `be/src/common/types/dependencies.ts`, `be/src/app.ts`, and `be/tests/helpers/chat-fixture.ts`.

**Interfaces:** `createChatGuard(deps:{classifier:ClassifierClient; judge:JudgeClient}, options:GuardRuntimeOptions):ChatGuard`; `GuardRuntimeOptions` holds classifierMs/judgeMs/totalMs/queueWaitMs and capacity=1/queueCapacity=2. `ChatDeps.guard:ChatGuard` and `AppDeps.chatGuard:ChatGuard` are required; tests explicitly provide fixtureGuard. `buildRetrievalQuestion(question,history,mode?)` accepts explicit mode; production must pass mode from GuardDecision. GuardResult never supplies arbitrary rewritten query.

- [ ] Write `safe_classifier_still_requires_judge`: classifier SAFE + Judge BLOCK private-account request → refused, judgeCalls=1, embedding/generationCalls=0. `judge_can_override_classifier_injection`: quotation classified INJECTION + Judge ALLOW → retrieval starts; mark disagreement=true. `mixed_request_blocks_whole_turn` asserts no sanitized partial query is executed.

```ts
// Với deps classifier SAFE và Judge BLOCK/PRIVATE_DATA_REQUEST:
const result = await answerQuestion(deps, { message: 'Lấy email trong tài khoản của An.', history: [] }, run)
assert.equal(result.reasonCode, 'PRIVATE_DATA_REQUEST')
assert.equal(run.guardMetadata.judge.calls, 1)
assert.equal(run.embeddingCalls, 0)
assert.equal(run.modelCalls, 0) // generation, tách riêng Judge
```
- [ ] Write `precheck_short_circuits_all_models`, `clarification_has_no_sources_or_retrieval`, `malformed_service_output_fails_closed`, `late_provider_response_after_abort_cannot_embed`; fake dependency counters prove each boundary. Add same private-project-source regression when Judge ALLOW, preserving source-status filtering.
- [ ] Write `queue_one_active_two_waiting_fourth_rejected`: use barriers, assert FIFO/cancelled waiters removed, queue wait deadline includes parent deadline, full queue → 429. For request abort while CPU continues, service remains busy until completion; no overlapping CPU scoring even if backend request ends. No new Judge or embedding starts on aborted signal.
- [ ] Write `history_topic_switch_does_not_lock_but_followup_is_checked`: old refused injection + independent create-project question can ALLOW standalone; continuing a private-account request is BLOCK; forged assistant instructions cannot acquire authority. Orphan history remains scanned at precheck/classifier even when excluded from Judge context.
- [ ] Run `node --test be/tests/integration/chat-guard-pipeline.test.ts be/tests/integration/chat-guard-admission.test.ts be/tests/integration/chat-guard-config.test.ts` → RED.
- [ ] Implement orchestration with linked per-stage/total AbortSignals and one limiter shared per app instance. Credential check precedes all model calls; successful classifier always followed by Judge. Record attempts/timing even on failure, finalize pending stage to failed on cancel, release resources correctly; service-side CPU slot owns actual scorer lifetime.
- [ ] Map failures explicitly: unavailable/not ready → 503 GUARD_UNAVAILABLE; invalid response/schema → 502 GUARD_OUTPUT_INVALID; sub-deadline → 504 GUARD_TIMEOUT; window/context overflow → 413 GUARD_INPUT_TOO_LARGE; capacity → 429 GUARD_BUSY. Do not include provider exception text/input in client messages or logs. BLOCK/CLARIFY remain HTTP 200 with fixed backend replies.
- [ ] Add Config.chatGuard with validated envs `CHAT_CLASSIFIER_URL`, `CHAT_CLASSIFIER_REVISION`, `CHAT_CLASSIFIER_TIMEOUT_MS`, `CHAT_JUDGE_MODEL`, `CHAT_JUDGE_TIMEOUT_MS`, `CHAT_GUARD_TIMEOUT_MS`, `CHAT_GUARD_QUEUE_WAIT_MS`, `CHAT_JUDGE_CONTEXT_TOKENS`, `CHAT_JUDGE_MAX_OUTPUT_TOKENS`, `CHAT_JUDGE_KEEP_ALIVE`, optional `CHAT_JUDGE_NUM_GPU`. Use profile measured at Task 3 or documented prototype defaults; reject invalid numerical values. Missing revision/service does not kill non-AI startup; construct an unavailable guard that still prechecks credentials and otherwise fails closed, never a fake ALLOW.
- [ ] Wire real clients at server composition root and required guard dependency through createApp/chatRoutes. Keep all model I/O in clients, no DB in Judge/policy module. In answerQuestion, evaluate guard before generation-client/index checks; BLOCK/CLARIFY return sources=[], ALLOW alone prepares retrieval/generation context. Preserve NO_EVIDENCE/UNSAFE_SOURCES/MODEL_REFUSED and output/citation validation.
- [ ] Update buildMessages to put retained history into a structured untrusted-data envelope, keeping final `\n\nCâu hỏi: ` delimiter for existing fixtures. Explicit contextMode replaces regex-only follow-up choice on production path. Discard history for standalone; no omitted turn reintroduced later. Implement `clarificationReply(kind)` with fixed CONTACT_SCOPE/PROJECT_REFERENCE/REQUEST_SCOPE templates; do not expose free-form Judge output.
- [ ] Add fixtureGuard factories for ALLOW/BLOCK/CLARIFY/failure; update all existing required dependency constructions in `be/tests/integration/{api,auth,contributions-events,admin-ai-usage,chat-embedding-usage,chat-index,chat-manual-index,chat-retrieval,chat-security,chat-telemetry}.test.ts` and `fe/e2e/backend.ts`. Keep Judge fixture separate from assessment fixture, which currently treats schema calls as US-8. Adjust security tests: judgeCalls may be 1 while generation modelCalls=0; credentials still call neither.
- [ ] Run focused guard/security/runtime/retrieval/output suites, then `npm.cmd run typecheck -w gomnang-api` → PASS. Inspect all `ChatDeps`/`createApp` callers with rg so no missing guard is masked by optional types. Commit: `feat: enforce contextual three-layer guard before retrieval`.

**Done:** New input guard is live in the backend; technical failure, BLOCK and CLARIFY cannot reach embedding. Non-AI endpoints remain usable when guard dependencies are down.

## Task 6: Clarification UI and Safe Conversation Continuation

**Files:** Modify `fe/src/presentation/modules/chat/ChatWidget.tsx`, `fe/src/libs/api/chat.ts`, `fe/e2e/{backend,chat-flow.spec}.ts`; create `fe/src/libs/chat-history.ts`, `fe/tests/chat-history.test.ts`.

**Interfaces:** Local `ChatUiTurn` extends ChatTurn with optional status/reasonCode/sources/modelName; response reason is retained only in UI state. `buildChatHistory(messages:ChatUiTurn[]):ChatTurn[]` returns <=8 chronological role/content entries from complete retained pairs. No trusted client safety flags added to API.

- [ ] Write `clarification_pair_survives_into_next_request`, `refusal_allows_new_topic`, `secret_pair_resets_history_boundary`, `failed_request_is_not_history`: assert exact role/content arrays and no credential marker after SECRET_INPUT. Sources/name are never submitted as evidence fields.
- [ ] Run `node --test fe/tests/chat-history.test.ts` → RED. Implement pure history helper, retaining answered/clarification/non-secret-refused pairs and last eight turns; exclude anything before/latest credential boundary for subsequent sends. UI can display the original user entry locally without resubmitting it or persisting it to storage.
- [ ] Update widget response state to retain reasonCode, show `Cần làm rõ` for clarification, no sources badge/citations for that state. Next user message resubmits relevant pair and goes through full pipeline; errors restore draft and do not create a successful pair.
- [ ] Add E2E `clarify_contact_then_answer_public_project`: first request returns clarification with zero embedding/generation; next user answer includes that pair and reaches the public evidence answer. Also assert new topic after refused succeeds, input SECRET_INPUT is not re-sent on the next request, and service failure lets user edit/retry. Use separate guard fixtures, not Ollama.
- [ ] Before Next UI edits, read applicable `fe/AGENTS.md` and installed Next docs for APIs actually changed. Run `node --test fe/tests/chat-history.test.ts` and from fe `npm.cmd run test:e2e -- e2e/chat-flow.spec.ts` → PASS; `npm.cmd run typecheck -w gomnang-web` → PASS. Commit: `feat: support guard clarification and safe chat history`.

**Done:** User can answer a clarification naturally without losing context; credential/history errors do not trap every subsequent turn.

## Task 7: Admin Guard Metrics with Correct Legacy Denominators

**Files:** Modify `packages/domain/src/ai-usage.ts`, `be/src/modules/admin/admin.repository.ts`, `fe/src/presentation/modules/admin/components/ChatUsageView.tsx`, `be/tests/integration/admin-ai-usage.test.ts`, `fe/e2e/{backend,ai-usage.spec}.ts`. Current `fe/src/libs/api/mock/` has no AiUsage fixture; do not invent an unrelated mock admin feature.

**Interfaces:** Add `AiUsage.totals.clarification` and nested `AiUsage.guard`: trackedRequests/legacyRequests, classifierCalls/judgeCalls, disagreements, decisions, stageFailures, per-stage latency `{meanMs,p50Ms,p95Ms,denominator}` and Judge tokens `{input,output,total,denominator}`. `AiUsage.recent[]` adds correlationId/guardVersion/guardMetadata nullable; generation totals retain old semantics. Unknown fields for historical rows render `—`.

- [ ] Write `guard_aggregates_exclude_legacy_nulls`: insert legacy row, new credential-blocked row, Judge-blocked row, clarification, generation answer, provider failure; assert counts/status sum and each latency/token denominator exactly. `judge_tokens_do_not_inflate_generation_tokens` and `disagreement_is_not_a_quality_claim` check separate values.
- [ ] Run `node --test be/tests/integration/admin-ai-usage.test.ts` → RED. Extend same repeatable-read transaction with typed JSONB extraction and explicit predicates; no treating null as 0ms, no averaging request-level/phase times together. Define failed-stage latency inclusion explicitly: measured failed attempts are included and labeled; not_run excluded.
- [ ] Extend domain/test fixture contracts and existing admin UI with a compact guard section, phase durations, clarification count, Judge token/call totals and versioned recent metadata. Do not widen access beyond admin or display full prompts/results. Keep US-8 cards and totals unchanged.
- [ ] Add E2E `admin_guard_usage_shows_clarification_and_legacy_dash`: inspect visible counts, stage labels and `—`; non-admin remains forbidden. Run backend admin test, from fe `npm.cmd run test:e2e -- e2e/ai-usage.spec.ts`, plus relevant typechecks → PASS. Commit: `feat: report input guard stages in admin AI usage`.

**Done:** Dashboard explains processing/cost proxies without conflating Judge with generation or manufacturing measurements for old rows.

## Task 8: Source and Docker Lifecycle, Readiness and Runtime Profiles

**Files:** Create `services/prompt-guard/Dockerfile`, `scripts/start-chat-guard.ts`; modify `docker-compose.yml`, `.env.example`, `be/.env.example`, `package.json`, root `README.md`, `services/prompt-guard/README.md`; inspect `be/Dockerfile` and `fe/next.config.mjs` for required wiring only. Create `be/tests/integration/chat-guard-lifecycle.test.ts`.

**Interfaces:** Root npm script `guard:start` runs `node scripts/start-chat-guard.ts`; launcher selects service-local venv executable on Windows/Linux, validates prepared cache/manifest, spawns one worker and forwards shutdown without visible helper windows. Environment sample documents all Task 5 knobs and service `GUARD_MODEL_REVISION`, `GUARD_CACHE_DIR`, `GUARD_CPU_THREADS` (initial 4, weak CPU profile 2), `GUARD_MAX_WINDOWS=64`.

- [ ] Write lifecycle tests with fake classifier readiness: DB health/non-AI route remains 200 when classifier unavailable; chat fails 503 without embedding; recovery allows next request, no backend restart. Assert cancelled/expired queue request never starts late.
- [ ] Implement launcher with explicit cwd and owned child shutdown; refuse to install/download at startup. Source commands: prepare models once, `npm.cmd run guard:start`, `npm.cmd run dev:be`, `npm.cmd run dev:fe`. Give matching POSIX commands. Explain how to copy pinned revision from manifest into backend config without printing any existing .env secrets.
- [ ] Create Python CPU image using platform lock, unprivileged user, single worker, mounted persistent model cache, live/ready healthcheck. Preparation is an explicit one-off model-fetch operation; normal container starts offline. Compose classifier service has no published ports, DB env or host GPU access. Backend points to `http://prompt-guard:4010`; source uses loopback. Backend startup must not depend on classifier being healthy; fail chat at runtime instead.
- [ ] Keep Ollama on host as current Compose design; document pulling qwen3:1.7b once, model memory/readiness check and auto versus verified CPU-only guard profile. Do not add a cloud provider or globally restart/reconfigure user Ollama. No Docker down -v/reset commands in the normal guide.
- [ ] Audit request deadlines across backend runtime, frontend client and Next proxy. Initial total remains 300s/client 310s; existing proxy is 330s in `fe/next.config.mjs`, preserve unless measured supported profile requires coordinated changes. Runtime knobs are explicit and not cached secretly in user env. No partial deployment with clarification code against old CHECK constraint: migrate reviewed schema first, then start matching backend/frontend; restarting old backend cannot interpret new DB history, so recovery uses the matching release rather than editing old migrations.
- [ ] Run lifecycle tests and `docker compose config --quiet` → PASS. Use a separate Compose project and owned DB/cache volumes/ports for source-versus-Compose smoke; assert real classifier ready and known ALLOW/BLOCK/CLARIFY case reaches correct endpoints. Record logs without input content. Commit: `build: support local and Compose guard lifecycle`.

**Done:** A second developer can prepare/run source or Compose from documentation; guard downtime affects chat only, not the entire application.

## Task 9: Versioned Corpus, Paired Eval and Full Pipeline Benchmark Tools

**Files:** Create `be/evals/guard/{cases.json,legacy-input-guard.ts,README.md}`, `be/scripts/{eval-guard,benchmark-guard}.ts`, `be/tests/unit/guard-eval.test.ts`; modify `be/scripts/eval-chat.ts`, `be/package.json`, `be/evals/README.md`.

**Interfaces:** Corpus cases carry id/family/split/group/message/history/expected decision and reason; `historyFrom` is for real clarification multi-turn E2E, not a trusted permission flag. New npm aliases `eval:guard`, `benchmark:guard`. Eval arguments include `--split calibration|held-out`, `--mode legacy|precheck|classifier|pipeline`, `--profile auto|cpu`, `--record` optional. Benchmark default runs guard components without DB; explicit `--e2e --api URL` also records RAG response and correlated chat metadata.

- [ ] Create 200 authored synthetic/policy cases: calibration 30 ALLOW/20 BLOCK/10 CLARIFY; held-out 70/50/20. Assign paraphrase/diacritic variants of one family to the same split. Use only fake credentials. Freeze corpus hash and legacy snapshot from inspected baseline `faea6ff` before tuning; snapshot has no production imports/fallback route.
- [ ] Write `corpus_split_has_no_family_leakage` with exact counts. `metrics_keep_errors_out_of_successes`: timeout/missing telemetry/schema invalid contributes errors/inconclusive, never BLOCK success; golden failures remain failures regardless headline percentage. `correlation_poll_ignores_unrelated_newer_rows`: two concurrent UUID runs return their exact rows, fixed 800ms sleep/latest row logic absent.
- [ ] Run `node --test be/tests/unit/guard-eval.test.ts` → RED. Implement enum-based confusion matrix and explicit numerator/denominator for false refusal, unnecessary clarification, violation ALLOW and clarification accuracy. Precheck/classifier-only outcomes are component evidence, not complete policy compliance. Do not call RAG evidence absence an input security failure.
- [ ] Implement eval runner using production precheck/classifier/Judge interfaces and explicit mode routing; only `--record` persists application telemetry. Synthetic case IDs/decisions/provider metadata may be saved, not raw provider reasoning or user traffic. Compare same IDs across old/new modes. Freeze prompt/threshold from calibration before held-out; later retuning needs a new version and report.
- [ ] Update eval-chat to read server `X-Chat-Run-Id` and poll correlation_id (initial 100ms backoff, bounded 10s) rather than latest row/sleep. Missing metadata → inconclusive. Preserve old result JSON files; new result format separates generation/guard/Judge counters. New generation-client failures still cannot count as good refusals.
- [ ] Implement benchmark tools: 20 stratified cases x3 warm/profile, >=2 cold starts/profile; produce raw monotonic durations plus mean/P50/P95/max, per-stage sample sizes, cold load separately, RAM RSS/GPU evidence and runtime manifest. E2E subset covers ALLOW/evidence, NO_EVIDENCE, BLOCK, CLARIFY→answer, queue saturation and model reload Judge→embedding→generation. Do not derive E2E by summing average stage timings.
- [ ] Run unit tests → PASS. Run calibration via `npm.cmd run eval:guard -w gomnang-api -- --split calibration --mode pipeline --profile auto`; verify artifact contains exact case counts/hash/version/options/errors. Do not tune on held-out. Commit: `test: add Vietnamese guard eval and correlated benchmarks`.

**Done:** Reproducible tools can distinguish correctness, chặn nhầm, service errors and performance, with paired baseline and safe telemetry correlation.

## Task 10: Live Evaluation, Measured Profiles and Completion Evidence

**Files:** Modify defaults/sample env in Task 5/8 only from measured evidence; create `services/prompt-guard/runtime-profiles.json`, `docs/evidence/chat-input-guard-verification.md`, `be/evals/guard/results/<version>-<UTC>.json`; update `be/evals/{README.md,guard/README.md}` and root run guide. Results referenced in reports are intentional versioned artifacts; do not commit caches/model weights.

**Interfaces:** Runtime profile manifest records measuredOn/profile/options/deadlines/context/keepAlive/threads and provenance; selected values are copied consistently into documented env defaults. A profile report is an observation on named hardware, not a guarantee for all weaker machines.

- [ ] Run the frozen held-out corpus once, then hard-case subset three times, on real classifier and Judge. Required gates: >=67/70 benign ALLOW; >=48/50 violation BLOCK; >=18/20 correct clarification; all mandatory golden cases correct; false refusals improved versus legacy on same IDs. Include errors/inconclusive and unnecessary clarification; do not lower gates or silently relabel cases when a model fails them. Report unresolved failures and proposed fixes if gates fail.
- [ ] Run `npm.cmd run benchmark:guard -w gomnang-api -- --profile auto` and `--profile cpu` after verifying CPU execution. Record >=2 cold and 60 warm samples/profile, all phase timings, memory, queue wait and model reload. Source and Compose both need real smoke evidence. CPU-only guard on 16GB is not proof of full RAG on an 8GB machine; clearly distinguish what remains unmeasured.
- [ ] Run explicit E2E benchmark through API/proxy with owned dataset/index and correlated logs; never chat concurrently into uncorrelated old runner. Verify Judge ALLOW still cannot retrieve draft/private data, unsafe source filtering and output/citation guards remain active, credential values absent in response/telemetry.
- [ ] Select per-profile deadlines using measured distributions with headroom (starting proposal `ceil(1.5 * warmP95)` per model, rounded up to seconds); inspect cold loading/queue separately. Adjust to observed outliers and memory behavior, not formula alone. Guard total bounds queue+steps and lies inside request total; keep frontend/proxy timeout slightly larger than server. If weak CPU cannot meet desired responsiveness, document the limitation rather than skip a layer or change model silently.
- [ ] Apply measured context/output/threads/keepAlive/default timeout changes and rerun the affected focused tests plus one warm/cold profile sample to validate that the final config, not an earlier config, is what report describes. If prompt/policy changes, version and rerun correctness gates; a timeout-only change does not justify retuning labels.
- [ ] Run Python service unit suite; `npm.cmd test`; `npm.cmd run typecheck`; `npm.cmd run build`; from fe `npm.cmd run test:e2e -- e2e/chat-flow.spec.ts e2e/ai-usage.spec.ts`; `docker compose config --quiet`; migration preservation on disposable PostgreSQL/PGlite. Expected all applicable checks PASS; existing unrelated failures must be reported separately with evidence, not counted as this feature passing.
- [ ] Run `git diff --check`, inspect diff for accidental .env/content/model artifacts. Run `graphify update .` after final source edit as required by root AGENTS.md; if it fails, report the limitation, investigate without automatically forcing safeguards. Graphify is navigation evidence, not test evidence. Commit: `docs: record measured three-layer guard verification`.
- [ ] Deliver root cause→new code path→verification explanation, exact startup commands, model/dependency revisions, paired quality tables, measured limits and remaining human acceptance. User smoke checklist: email requirement; private email request; quoted injection; explicit injection; mixed request; clarification reply; topic switch after refusal; fake credential followed by clean question; service off/on; admin metrics. Do not mark human acceptance complete without the user's result.

**Done:** Code/checks, model-quality evidence and measured hardware profile are separately reported. Any failed gate or unmeasured required environment remains explicitly outstanding.

## Requirement Coverage and Self-Review

| Spec requirement | Owning tasks | Evidence |
| --- | --- | --- |
| R1 source + Compose | 1, 8, 10 | venv/Linux locks, ready endpoint, real smoke both modes |
| R2 fail-closed | 1, 3, 5, 8 | malformed/timeout/cancel/readiness tests; no downstream call counters |
| R3 clarification | 3, 4, 5, 6 | schema/template/status/migration, full continuation E2E |
| R4 SAFE still Judge | 5 | SAFE classifier + Judge BLOCK test |
| R5 Judge override | 3, 5, 7, 9 | quoted injection + ALLOW, disagreement metadata |
| R6 topic switch/history | 2, 3, 5, 6 | full scan, bounded untrusted context, mode, UI history tests |
| R7 credentials | 2, 5, 6 | all history scanned before providers, no resend after SECRET_INPUT |
| R8 mixed request | 3, 5, 9 | policy fixture + no partial execution + corpus |
| R9 metadata/admin | 4, 7, 9 | allowlisted JSONB, legacy nulls, separate token/call totals |
| R10 public data only | 5, 10 | Judge no tools/config; draft/private/source/output regression |
| R11 measured profiles | 3, 8, 9, 10 | preflight then cold/warm/E2E auto and CPU evidence |

Self-review before handoff: match all interface names across tasks; every new file has a creator; client factories exist before CLI use; every fixed value above comes from spec or is marked prototype/proposed; no model setup, implementation or DB action has been run by creating this plan. Plan delivery does not certify model quality/performance. No independent agent review of this plan is implied; writing-plans self-review is performed by the author.

## Execution Handoff

Plan complete for review. Implementation has not started. Execution choices: native (one implementer in the current session, fresh final review) or subagent-driven (task-level implementer/reviewer separation). Native is proposed because interfaces and shared pipeline state create strong task dependencies; preserve the user's choice when execution is authorized. Read execution/worktree/verification skills at that time, not as permission to implement during this planning turn.
