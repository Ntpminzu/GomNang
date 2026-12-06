# Vận hành và triển khai — GOM NẮNG

Cập nhật source 26/10/2026. Hướng dẫn này tách cách chạy hiện hành, lịch sử triển khai đã có evidence và các điều kiện container/hosting chưa được kiểm. [Requirements](requirements.md) là đích cuối kỳ; không suy deploy đạt chỉ từ code hoặc tests.

## 1. Chọn môi trường và biến cấu hình

| Nơi | Biến cần biết | Ý nghĩa |
| :-- | :-- | :-- |
| Backend | `JWT_SECRET`, `PORT`, `NODE_ENV` | JWT secret bắt buộc ≥32 ký tự; cổng và môi trường |
| Database | `DATABASE_URL`, `DATA_DIR` | Có URL dùng PostgreSQL; không có dùng PGlite persistent theo DATA_DIR |
| Dữ liệu/dev | `SEED_ON_EMPTY`, `ENABLE_DEV_LOGIN` | Tự seed khi rỗng; dev-login luôn tắt ở production |
| AI backend | `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_EMBEDDING_MODEL` | Endpoint chat/embedding, vector 1024 chiều theo source |
| Google backend | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `FRONTEND_ORIGIN` | Credential chỉ backend, callback cố định `/api/auth/google/callback` qua frontend rewrite |
| Next server/build | `API_ORIGIN`, `NEXT_PUBLIC_API_MODE` | Rewrite backend và chọn http/mock; đổi cấu hình phải rebuild khi deploy |

Tên biến/placeholder ở [be/.env.example](../be/.env.example), [fe/.env.example](../fe/.env.example), [.env.example](../.env.example). Không commit giá trị secret, URI có mật khẩu, backup hay file dữ liệu. `host`, `database`, `port` viết thường trong env không phải cấu hình DB của backend.

## 2. Chạy local trên Windows

Node.js ≥22.18 theo cấu hình dự án. Chạy từ root:

```powershell
npm.cmd install
Copy-Item be/.env.example be/.env
```

Chỉ copy khi chưa có file env; giữ cấu hình đã dùng và điền secret riêng. Chọn DATA_DIR thử nghiệm hoặc DB riêng: PGlite tự migrate khi mở, PostgreSQL chỉ kiểm journal/hash và dừng nếu thiếu/drift. Seed chỉ theo cấu hình và DB rỗng. Thao tác migration/seed vào dữ liệu thật cần phạm vi được xác nhận riêng.

```powershell
# Terminal 1; Ollama đã được cài, khởi động và truy cập được
ollama pull qwen3:4b
ollama pull qwen3-embedding:0.6b
npm.cmd run dev:be
```

```powershell
# Terminal 2
npm.cmd run dev:fe
```

Mặc định web http://localhost:3000, API http://localhost:4000; kiểm `/health` trên backend. Chat chỉ dùng Qwen qua Ollama, không cần đăng nhập, mock không hoạt động. Kiểm model/endpoint chat và embedding thực tế; Google OAuth vẫn chỉ phục vụ đăng nhập, không là AI provider.

## 3. Database, backup và phục hồi

PostgreSQL startup không tự apply DDL. SQL/snapshots/journal phải được giữ để kiểm trạng thái và tạo DB test PGlite. Runner hiện còn `db:deploy:chat-log` chỉ dành bước 0013 từ baseline 0012; không phải công cụ bootstrap PostgreSQL mới. Hai runner baseline US1/US7 đã retire, không nâng assert để chạy lên schema mới hoặc lấy runner chat-log làm lệnh thay thế. Triển khai DB mới cần kế hoạch riêng.

Nguồn: [client.ts](../be/src/infrastructure/database/client.ts), [postgres.ts](../be/src/infrastructure/database/postgres.ts), [pglite.ts](../be/src/infrastructure/database/pglite.ts).

Migration [0033 theo dõi Chat](../be/drizzle/0033_chat_admin_tracking.sql) yêu cầu journal đã có `0032_chat_input_guard`. Khi áp dụng riêng migration này, giữ journal Drizzle đồng bộ trong cùng transaction và xác nhận RLS, quyền bảng nội dung và metadata cũ. Triển khai backend dùng journal 0033 trước frontend. Backend cũ có thể tiếp tục phục vụ nếu đang chạy, nhưng sẽ từ chối journal mới khi khởi động lại. Lệnh `db:deploy:chat-guard` dành cho 0032. [API contract US-9](api-contract.md#us-9-mức-sử-dụng-ai-admin).

- PostgreSQL/Supabase: lấy URI phù hợp từ dashboard, mật khẩu URL-encode, không dán URI vào tài liệu/log. Driver hiện bật TLS kiểm CA/hostname với host Supabase; CA công khai nằm ở `be/certs`. `public.users` của ứng dụng không phải Supabase Auth.
- PGlite: relative DATA_DIR được giải theo working directory backend. File lock chặn tiến trình thứ hai. Chỉ một backend/SQL CLI mở thư mục persistent cùng lúc; Ctrl+C và đợi đóng trước khi mở bằng tiến trình khác.
- Khởi động backend chạy migrations; với DB hiện có phải kiểm backup/schema và scope trước. Không suy từ migrations trong repo rằng DB live đã áp dụng đủ, đặc biệt RLS và pgvector.
- Backup chứa dữ liệu tài khoản phải được giữ ngoài Git; xác minh file và khả năng khôi phục trước thao tác có rủi ro.
- Nếu DB lỗi: giữ nguyên gốc, tạo/kiểm backup, chẩn đoán và thử phục hồi trên bản sao theo kế hoạch riêng; không reset dữ liệu để làm demo.

Script [migrate-to-supabase.ts](../be/scripts/migrate-to-supabase.ts) có chế độ kiểm kết nối và `--apply` để backup/transfer, từ chối ghi đè dữ liệu khác. Migration chạy trước transaction nhập, nên rollback nhập không bảo đảm hoàn nguyên schema. Danh sách transfer hiện chưa gồm `chat_chunks`; không coi script là đồng bộ/backup toàn hệ thống hoặc tự chạy lại để cập nhật RAG. Muốn chuyển DB cần kế hoạch và kiểm chứng riêng, không thực hiện trong việc đồng bộ doc.

## 4. Container: điều kiện trước khi chạy

Cấu hình hiện có: [Compose](../docker-compose.yml), [BE Dockerfile](../be/Dockerfile), [FE Dockerfile](../fe/Dockerfile). **Chưa đủ xác nhận demo cuối kỳ**:

1. DB Compose chọn `postgres:17-alpine`; [migration](../be/drizzle/0007_enable_vector.sql) yêu cầu extension vector. Cần môi trường thực sự cung cấp pgvector, schema/journal được triển khai riêng và kiểm startup. Đợt dọn file không sửa các thiếu hụt bootstrap container này.
2. Backend container cần endpoint chat/embeddings truy cập được; `127.0.0.1` trong container là chính container đó. Compose chưa có service Ollama/truyền các biến AI.
3. Chuẩn bị model, secret và môi trường dữ liệu thử riêng. Không dùng volume thật như dữ liệu bỏ được.
4. FE build phải trỏ `API_ORIGIN` tới backend trong network Compose và chọn HTTP.

Sau khi xử lý các điều kiện này, lệnh khởi động theo cấu hình đã kiểm là:

```powershell
docker compose up --build --wait
```

Lệnh trên chưa được chạy lại cho bản nộp. `docker compose down` dừng service và giữ named volume; không thêm `-v` khi cần giữ dữ liệu. Cần kiểm cả model/embeddings vì `/health` chỉ kiểm DB.

## 5. Hosting: cấu hình theo repository

Đường triển khai có trong repo: FE Next.js trên Vercel, BE Docker trên Render theo [render.yaml](../render.yaml), DB PostgreSQL/Supabase. Đây là hướng dẫn cấu hình, không xác nhận service/tên miền hiện đang sống hoặc chính sách gói miễn phí hiện tại.

| Thành phần | Thiết lập |
| :-- | :-- |
| Render backend | Docker context root, Dockerfile `be/Dockerfile`, health `/health`, `NODE_ENV=production`, JWT secret riêng, DATABASE_URL đúng, `SEED_ON_EMPTY=false` cho DB có dữ liệu |
| Model/embeddings | Endpoint Ollama reachable từ hosting và được bảo vệ; model/key server-side; kiểm network/quota/latency thật |
| Vercel frontend | Root Directory `fe`, hỗ trợ package workspace ngoài fe; `API_ORIGIN` trỏ BE, `NEXT_PUBLIC_API_MODE=http`; rebuild sau đổi biến |
| Supabase | Kiểm extensions/migrations/constraints/RLS trên môi trường thật; chỉ backend truy cập dữ liệu riêng |

Browser gọi `/api/*` qua Next rewrite; không cần hard-code API origin trong component. HTTP không có CORS không thay thế auth/authorization. Cách Render/Vercel cấp quyền, domain, sleep/quota có thể đổi; kiểm trên tài khoản thật, không dùng số từ trí nhớ.

**Giữ production tắt dev-login.** Admin/verifier không dùng dev-login ngay cả ở development. US-1 có Google/session/role/admin provisioning; trạng thái live/human review nằm trong [evidence US1](evidence/us1-verification.md), tách biệt với fixture. Dùng [DB test local](../README.md) khi phát triển; không tự áp migration 0010 lên DB đang dùng.

## 6. Smoke checklist cho bản nộp

| Kiểm tra | Kỳ vọng / bằng chứng |
| :-- | :-- |
| DB/API | `/health` trả 200, DB ok; ghi môi trường/commit, không in URI |
| Rewrite FE | FE `/api/projects` trả JSON từ đúng backend, không phải mock |
| Nghiệp vụ | Tạo → gửi xác minh → duyệt → cam kết → bàn giao → xác nhận, chặn vượt nhu cầu/tự xác nhận |
| Persistence | Restart có kiểm soát, dữ liệu thử còn, không reset DB |
| AI | Câu hỏi có nguồn, mở nguồn hỗ trợ đúng; hỏi bản nháp/ngoài phạm vi/injection; không dùng lời chào làm bằng chứng LLM |
| Fallback | Ngắt riêng model/embedding, chat báo lỗi rõ; nghiệp vụ non-AI còn dùng được |
| Phần mới | US-1 đã có code/local checks nhưng Google thật/deploy còn chờ; stream/upload/capability thứ hai vẫn cần hiện thực và demo |
| Hồ sơ | Ghi output, ngày/commit/config đã che secret, người kiểm và giới hạn tại [evidence](evidence/README.md) |

Chỉ kiểm ở dữ liệu thử nghiệm được phép. Tests/E2E có prerequisites riêng ở [traceability §4](traceability.md#4-ranh-giới-kiểm-chứng). Chuẩn bị video 3–5 phút từ cùng môi trường demo, slide ≤15, PDF 10–20 trang.

## 7. Xử lý lỗi thường gặp

| Triệu chứng | Kiểm tra trước |
| :-- | :-- |
| API sống nhưng dữ liệu biến mất sau deploy | DATABASE_URL/volume persistent và log loại DB, không mặc định container filesystem là bền |
| `extension vector` không khả dụng | Runtime PostgreSQL có pgvector chưa; giữ dữ liệu, không reset để né migration |
| Health ok nhưng chat lỗi | Health không kiểm model; kiểm endpoint, embedding dimensions, tên model/quyền và kết nối từ nơi BE chạy |
| FE không nhận JSON | API_ORIGIN/rewrite, HTTP mode và đã rebuild sau đổi env chưa |
| PGlite đang được sử dụng | Đúng process giữ lock, đóng êm; không xóa dữ liệu/lock khi chưa chẩn đoán |
| Model timeout/lỗi | Ghi thời gian/status và request_id số từ DB nếu có; kiểm endpoint/model/thông báo UI; không ghi thành câu trả lời đúng |
| Token cũ không hợp lệ | Session/issuer/expiry hoặc secret đã đổi; đăng nhập lại, không bật dev-login production |

Chưa đo lại hosting/Docker, chưa kiểm lịch sử Git hoặc thực hiện thao tác DB trên môi trường dùng để nộp.


US-1 schema update (25/10/2026): Supabase migrations 0010–0011 applied directly; data preserved; no Docker used. See [live evidence](evidence/us1-verification.md). This supersedes earlier database migration status above.

US7 ngày 26/10/2026: [lịch sử migration 0012 và backup](evidence/us7-verification.md#migration-0012-history) giữ số liệu/checksum tại mốc triển khai. Schema hiện tại đã qua [migration 0013](evidence/chat-log-sequence-verification.md), dùng request_id số. Không chạy lại các lệnh runner US1/US7 lịch sử đã retire.

## US9 — migration 0014 (26/10/2026)

Schema Supabase hiện đã tới 0014_chat_embedding_tokens (15 migrations). Runner riêng: `npm.cmd run db:deploy:us9 -w gomnang-api`, thêm `-- --apply` để triển khai. Chỉ nâng từ baseline 0013, không dùng runner lịch sử để bootstrap hoặc nâng schema khác. Backup, checksum, quyền và kết quả thực tế ở [US9 evidence](evidence/us9-verification.md); contract và giới hạn ở [US9](evidence/us9-verification.md). Backend local đã khởi động lại với schema mới; không xử lý Render theo phạm vi người dùng chốt.

## SCRUM-71/69 — migration0019/0020, ngày30/11/2026

Mốc0014 ở trên là lịch sử US9. Ngày30/11/2026 An đã yêu cầu triển khai bộ0019/0020; Supabase hiện journal21/21, không còn pending. Đã sao lưu public/drizzle trước khi ghi, giữ nguyên số dòng15 bảng cũ. Schema, trigger, RLS, migration startup gate và smoke HTTP BE kết nối Supabase đã kiểm, xem [evidence](evidence/scrum-71-69-verification.md#triển-khai-supabase-ngày30112026).

Backup dữ liệu trước khi ghi. Từ thư mục gốc chạy `npm.cmd run db:deploy:moderation -w gomnang-api` để preview; lệnh chỉ nhận nền0018 hoặc bộ0020 đã áp dụng. Thêm `-- --apply` sau khi được phép triển khai. Runner khóa advisory, chạy hai migration và journal cùng transaction, kiểm số dòng cũ giữ nguyên và hai trigger bất biến. Lệnh lặp không áp dụng lại bộ đã ghi. Không bootstrap DB rỗng bằng runner này.

0019 thêm projects.hidden_at/hidden_by/hidden_reason và bảng admin_actions có RLS. Dự án cũ mặc định chưa ẩn, log cũ không được suy đoán/backfill. 0020 chặn UPDATE/DELETE/TRUNCATE admin_actions. Runner profile cũ được ghim tới0018 để không tự triển khai thay đổi quản trị.

Sau triển khai khởi động lại BE, kiểm health, admin actions/projects, hide/restore trên dữ liệu thử được phép, và quyền file/SSE/RAG theo [Postman](postman-scrum-71-69.md). Xem [evidence](evidence/scrum-71-69-verification.md) để phân biệt các checks local với kiểm PostgreSQL/môi trường thật còn chờ.

Migration 0037 (khóa tài khoản, báo cáo dự án; 06/12/2026): `npm run db:deploy:account-reports -w gomnang-api` xem trước, thêm `-- --apply` để sao lưu bằng `pg_dump` rồi áp trong một transaction. Máy không cài PostgreSQL thì đặt `PG_DUMP_DOCKER=postgres:17-alpine` để chạy `pg_dump` trong Docker. Đã áp lên Supabase ngày 06/12/2026: journal 38/38, dữ liệu cũ giữ nguyên, bảng `project_reports` bật RLS và thu quyền `anon`/`authenticated`.
