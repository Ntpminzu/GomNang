# Kế hoạch phân quyền tài khoản và duyệt hồ sơ trực tiếp

**Trạng thái ngày 01/12/2026 — An đã chốt nghiệp vụ và bốn lựa chọn tích hợp. An đã yêu cầu triển khai kế hoạch.** Nhánh sửa chính là `AN_thaydoi_chucnangtheorole`, tại `599db48` khi lập kế hoạch. An phụ trách BE, Khanh tích hợp FE. Khi triển khai trực tiếp theo từng bước có thể dùng skill `executing-plans`.

**Mục tiêu.** User tạo, điều hành và tham gia dự án theo quyền trên từng bản ghi. Verifier mở hồ sơ trong hàng chờ chung và quyết định đúng lần nộp. Admin quản trị tài khoản và dự án, bao gồm cấp tài khoản Verifier riêng. Đối chiếu [quyết định nghiệp vụ](../../quyet-dinh-phan-quyen-va-xac-minh-2026-12-01.md), [contract mục tiêu](../../api-contract.md) và [SRS đang dùng](../../GomNang_SRS_v2.0_phan-quyen-2026-12-01.docx).

**Phạm vi.** Sửa chức năng đã có trên nhánh role và hòa giải phần đã viết trên chuỗi nhánh ticket 32–45. Riêng quyết định “Chủ dự án tự đóng góp” cần form, API và lưu ảnh tiền tự góp vì luồng cam kết hiện hành chỉ ghi đóng góp của người khác. Với các ticket ngoài chuỗi, bảng chỉ ghi tiêu chí cần giữ khi triển khai về sau.

## Bảng theo dõi triển khai

| Công việc | Trạng thái | Bằng chứng hoặc điều kiện hoàn thành |
|---|---|---|
| 1. Contract, DTO, caller | Đã đồng bộ | Contract, DTO, HTTP, mock, form và mẫu Postman. 8 mục Jira về chủ tự góp được đọc lại sau khi sửa. |
| 2. Kiểm kê DB và dữ liệu cũ | Đã kiểm kê, chờ An duyệt | DB cấu hình có 5 dự án Verifier đứng tên, 2 quan hệ phụ trách tài chính và 3 khoản góp chưa đóng. Cần An duyệt từng trường hợp trước khi bật quyền. |
| 3. Phân quyền User trên BE/FE | Đã kiểm BE và FE | Chặn sai vai cả mutation và form. E2E kiểm từng vai và giữ luồng Admin cấp Verifier. Kiểm fixture DB với ID chủ là Verifier cũ. |
| 4. Xác minh trực tiếp và đúng lần nộp | Đã kiểm | HTTP và E2E duyệt/trả, AI, legacy null, lệch lần nộp và hai Verifier cùng xem hồ sơ. PostgreSQL 18 cho một quyết định và một audit. |
| 5. Chủ dự án tự đóng góp | Đã kiểm API và sổ thu | Ảnh hợp lệ được lưu riêng, ảnh hỏng trả 415. Hiện vật và công sức gửi body rỗng. Retry giữ biên nhận và tổng thu 500.000đ. Có E2E cho form hiện vật. |
| 6. Tích hợp 32, 39, 43, 45 | Đã tích hợp cục bộ | SCRUM-32 `b1cc4e1` (2/2), 39 `3465332` (14/14), 43 `56696dd` (2/2), 45 `6b8122f` (45/45 API cùng ca hồi quy), rà chéo `3952b5f` và sửa sau review `4bb5672`. Đã chạy bộ E2E và kiểm lại nhóm trang dự án sau rà chéo. |
| 7. Hồi quy, Postman và bàn giao | Đã kiểm kỹ thuật | 312 test nhánh role và 319 test nhánh tích hợp đạt. Typecheck và build đạt cả hai nhánh. E2E theo các lượt trong phần kiểm chứng. An/Khanh có thể review từng commit. Dữ liệu cũ chờ An duyệt trước phát hành. |

### Kiểm kê chỉ đọc ngày 01/12/2026

Journal trên DB PostgreSQL cấu hình cho BE có 22 mục, đối chiếu đúng hash và thứ tự đến `0021_verification_decisions`. Cột claim, bảng khai tiền SCRUM-45 và audit giao hồ sơ chưa xuất hiện. DB hiện có 10 quan hệ thuộc 3 tài khoản Verifier. Không tìm thấy quan hệ Admin trong ba cột được rà. Một dự án đã hủy, chín quan hệ cần đối chiếu trước khi áp phân quyền. Phương án dưới đây để An duyệt từng dòng. Chạy lại truy vấn trước phát hành.

| ID tài khoản Verifier | ID dự án | ID bản ghi | Quan hệ | Trạng thái | Đề nghị An xem xét |
|---|---|---|---|---|---|
| `00000000-0000-4000-8000-000000000005` | `11000000-0000-4000-8000-000000000004` | Dự án | coordinator | published | Chọn User tiếp quản hoặc kết thúc theo hồ sơ |
| `00000000-0000-4000-8000-000000000005` | `11000000-0000-4000-8000-000000000010` | Dự án | coordinator | published | Chọn User tiếp quản hoặc kết thúc theo hồ sơ |
| `00000000-0000-4000-8000-000000000005` | `11000000-0000-4000-8000-000000000013` | Dự án | coordinator | cancelled | Giữ lịch sử |
| `00000000-0000-4000-8000-000000000005` | `11000000-0000-4000-8000-000000000008` | Dự án | treasurer | in_progress | Đối chiếu tiền đang mở, chọn User phụ trách |
| `00000000-0000-4000-8000-000000000005` | `11000000-0000-4000-8000-000000000011` | Dự án | treasurer | pending_verification | Đối chiếu tiền đang mở, chọn User phụ trách |
| `0c301cf8-f0f1-4c62-a445-344f2905fb1a` | `808967bd-a4ac-4cbf-b327-adba9796dcbf` | Dự án | coordinator | pending_verification | Chọn User tiếp quản hoặc kết thúc theo hồ sơ |
| `1c14944c-da3a-4980-90d8-3504177ab0d0` | `10000000-0000-4000-8000-000000000001` | `00d5c9be-4666-41fb-afe2-9809a2131a7e` | contributor | delivered | Chủ đối chiếu phần đã bàn giao |
| `1c14944c-da3a-4980-90d8-3504177ab0d0` | `10000000-0000-4000-8000-000000000001` | `a8f13c55-0080-4bc1-9586-06bb6c308f9c` | contributor | delivered | Chủ đối chiếu phần đã bàn giao |
| `1c14944c-da3a-4980-90d8-3504177ab0d0` | `10000000-0000-4000-8000-000000000003` | `b82f2cbe-3faf-486c-815b-d008cbaf0e55` | contributor | committed | Đối chiếu cam kết với người góp |
| `1c14944c-da3a-4980-90d8-3504177ab0d0` | `a3c7a71c-823c-4f74-8284-d921e1cc18fd` | Dự án | coordinator | pending_verification | Chọn User tiếp quản hoặc kết thúc theo hồ sơ |

## 1. Ranh giới đã chốt và đề xuất cần duyệt

| An đã chốt | Hệ quả khi triển khai |
|---|---|
| Sửa trên nhánh role hiện tại, kiểm riêng từng ticket 32–45 | Phần đang có trên nhánh role được bàn giao độc lập. Tạo nhánh tích hợp thử từ kết quả đã kiểm. Các nhánh ticket gốc tiếp tục phục vụ An review. |
| So xung đột theo ID tài khoản | `actor.id === project.coordinatorId` chặn Verifier tự xác minh. Hai tài khoản riêng của cùng một người được xử lý theo quy tắc vận hành. Ghi giới hạn này tại XM-05/XM-08 và BR-005 trong bản SRS đang dùng. |
| Dữ liệu cũ rà theo từng trường hợp | Chạy kiểm kê chỉ đọc. Nếu có Admin/Verifier đứng tên dự án hoặc có khoản đang mở, An quyết định cách xử lý từng trường hợp trước khi bật giới hạn tại môi trường đó. |
| Số lần nộp bắt buộc cho duyệt, trả và đánh giá AI | FE và Postman gửi trường rõ ràng. Thiếu trường trả 400. Gửi khác lần hiện hành khi hồ sơ còn chờ trả 409. Legacy thiếu snapshot gửi JSON `null`. |

**Đề xuất kỹ thuật để An duyệt cùng kế hoạch:** dùng mã `403 USER_ROLE_REQUIRED` cho thao tác riêng của User khi actor có thể biết tài nguyên; thêm lý do cùng tên cho phần hướng dẫn chuyển khoản ngoài quyền trên trang chi tiết. Dùng lại các mã 401/403/404/409/422 đã có cho những điều kiện khác. Đề xuất phát hành BE, FE và Postman cùng phiên bản vì bắt buộc trường mới sẽ làm client cũ nhận 400.

## 2. Ma trận quyền mục tiêu

| Thao tác | Guest | User | Verifier | Admin |
|---|---|---|---|---|
| Đọc dự án công khai, bảng đóng góp và chứng từ công khai | Theo trạng thái và phạm vi công khai | Như Guest, thêm quyền trên dữ liệu của mình | Theo quyền đọc | Theo quyền đọc/quản trị |
| Tạo dự án | 401 | Có | 403 | 403 |
| Sửa/xóa nháp, gửi, bắt đầu, cập nhật, hoàn thành, hủy, đề nghị sửa | 401 | Chủ dự án, đúng trạng thái | Từ chối | Từ chối |
| Cam kết hiện vật/công sức, mở hướng dẫn chuyển khoản, khai tiền/gửi bill | Cần đăng nhập để thực hiện | Người góp đủ điều kiện, kiểm tự góp theo nghiệp vụ | Từ chối | Từ chối |
| Bàn giao, rút/nộp lại, đối soát, xác nhận, ghi chi và tải chứng từ | 401 | Đúng người góp hoặc chủ, đúng thao tác/trạng thái | Từ chối | Từ chối |
| Hàng chờ xác minh, duyệt/trả, gọi AI | Cần phiên | Từ chối | Có khi đủ quyền, dự án hiện, đúng trạng thái/lần nộp | Từ chối |
| Duyệt đề nghị sửa dự án đã công khai (32/33) | Từ chối | Chủ gửi/rút đề nghị | Verifier đủ quyền xử lý đề nghị | Từ chối |
| Cấp tài khoản Verifier riêng, quản trị tài khoản/dự án, ẩn/khôi phục, nhật ký | Từ chối | Từ chối | Từ chối | Theo quyền quản trị hiện có |

Phân quyền đọc và quyền ghi được tính riêng. Ví dụ Admin xem tài khoản nhận tiền trong chi tiết quản trị theo quyền hiện có, nhưng trang đó không mở luồng góp tiền. Khi tài nguyên riêng ngoài phạm vi đọc, BE giữ ngữ nghĩa 404 theo SCRUM-20/34. Các mục Agent 59/60, khóa tài khoản 67/68 và đối soát chưa có trên nhánh mục tiêu sẽ nhận tiêu chí tích hợp ở ticket sở hữu chúng.

### Chủ dự án tự đóng góp

**An đã chốt.** Tiền tự góp bắt buộc ảnh chứng từ. Hiện vật và công sức không yêu cầu ảnh. User là chủ có thể ghi tiền, hiện vật hoặc công sức với nguồn “Chủ dự án tự đóng góp · chủ tự khai”. Tiền đã đưa vào quỹ tăng tổng thu và tiến độ hạng mục tiền một lần. Hiện vật/công sức tăng thực nhận theo đơn vị của nhu cầu khi chủ ghi đã bàn giao/hoàn thành. Khoản này không vào hàng chờ đối soát.

**Đề xuất kỹ thuật để An/Khanh duyệt trước khi viết BE:**

- Tách cờ `recordOwnContribution` khỏi quyền cam kết của người ngoài. Kiểm phiên User trùng `coordinatorId`, trạng thái dự án và hạng mục đang tiếp nhận. FE hiện “Ghi nhận tiền tự góp” hoặc “Ghi nhận hiện vật/công sức đã thực hiện”.
- Đề xuất `POST /api/projects/{id}/owner-contributions` nhận ID hạng mục, số tiền VND hoặc số lượng theo loại nhu cầu và khóa chống ghi lặp. BE lấy chủ từ phiên, kiểm loại nhu cầu trên DB và gắn nguồn `owner_declared`. Tiền cần một ảnh chứng từ. Hiện vật/công sức không yêu cầu ảnh.
- Ghi khoản và audit trong một giao dịch. Các màn lịch sử, tiến độ và sổ thu dùng cùng bản ghi. Kiểm gửi lại cùng khóa nhận cùng biên nhận, cùng khóa khác nội dung trả 409. Dữ liệu cũ cần đối chiếu nguồn trước khi gắn nhãn.
- Kiểm chủ tự ghi 500.000đ rồi gửi lại: tổng thu và tiến độ chỉ tăng 500.000đ, không sinh bill chờ. Kiểm hiện vật/công sức tăng đúng số lượng đã thực hiện và tổng tiền giữ nguyên. Kiểm User khác, Admin và Verifier gọi API riêng của chủ bị từ chối. Chạy hồi quy 39/40, 43–48 và 51–54.

## 3. Contract và đường đi dữ liệu

| Field / kiểu | Nguồn và cách dùng |
|---|---|
| `actor: {id, role}` | BE lấy tài khoản từ phiên xác thực. `role` xét quyền hệ thống, `id` so với chủ dự án/người góp trên DB. Body không cấp quyền. |
| `permissions.actions.*: boolean` | `buildProjectPermissions` tính từ actor, quan hệ, trạng thái và dữ liệu dự án. FE dùng để mở form/nút. BE kiểm lại khi ghi. |
| `expectedSubmissionNo: number ⎮ null` | Bắt buộc có key trong body review và AI. Số nguyên 1–2147483647 hoặc null. FE chép từ `submissionHistory.activeSubmissionNo` của bản chi tiết xác minh đã tải. Khi chưa tải được history, chờ hoặc tải lại, tuyệt đối tránh tự điền null. |
| `currentSubmissionNo: number ⎮ null` | BE lấy số lần nộp mới nhất dưới khóa dòng dự án. So bằng nghiêm ngặt với giá trị client gửi, kể cả null. |
| `decision: "approve" ⎮ "reject"`, `reason?: string` | Quyết định bắt buộc. Reject cần lý do sau trim dài 1–1000. `reviewedBy` lấy từ phiên Verifier thắng giao dịch. |
| `transferInstructions`, `transferUnavailableReason` và danh sách ID nhu cầu tiền | 43/44 trả hướng dẫn khi User đủ quyền, có nhu cầu VND mở và payout hợp lệ. Sai vai nhận hướng dẫn null, lý do theo contract và danh sách ID rỗng. |

**Các đường đọc/ghi** (tiền tố `/api`):

- `GET /verification-queue` và `GET /projects/{id}?view=verification` trả danh sách/chi tiết và quyền hiện hành. Bỏ field `claim` và bỏ yêu cầu gọi nhận/nhả/giao trước review. Ba đường POST cũ `/projects/{id}/claim`, `/projects/{id}/release`, `/admin/projects/{id}/assign` rời API mục tiêu. Giữ GET/POST `/admin/verifiers` cho quản trị tài khoản.
- `POST /projects/{id}/review` nhận `{"decision":"approve","expectedSubmissionNo":2}` → 200 ProjectDetail với status published. Với `{"decision":"reject","reason":"Bổ sung chứng từ.","expectedSubmissionNo":2}` → 200, ví dụ `{"id":"a5c48ea5-3ad2-4ae8-83cd-49ab97b54a5c","status":"draft","accessLost":true}`.
- `POST /projects/{id}/ai-assessment` nhận `{"expectedSubmissionNo":null,"model":"ollama"}` cho hồ sơ legacy, hoặc số lần nộp hiện tại. `model` tùy chọn theo schema hiện có. 200 ProjectDetail có kết quả đánh giá. Model lỗi vẫn cho duyệt thủ công.
- Phiên hợp lệ có body thiếu trường/sai kiểu → 400 BAD_REQUEST. Phiên, quyền, khả năng nhìn thấy và trạng thái được xét theo contract của route. Hồ sơ đã được quyết định → 409 PROJECT_NOT_PENDING. Hồ sơ đã nộp lại còn chờ nhưng lệch lần → ví dụ `{"error":{"code":"SUBMISSION_CHANGED","message":"Hồ sơ đã được nộp lại. Hãy tải lại trước khi xử lý."}}`. Xung đột ID → 403 CONFLICT_OF_INTEREST. Reject với lý do rỗng ở hồ sơ hợp lệ → 422 REASON_REQUIRED.
- `POST /projects` đúng body nhưng Admin/Verifier gọi → ví dụ đề xuất `{"error":{"code":"USER_ROLE_REQUIRED","message":"Chỉ tài khoản User được thực hiện thao tác này."}}` với 403. User hợp lệ → 201 theo DTO tạo dự án hiện hành. Áp cùng nguyên tắc cho cam kết, khai tiền và thao tác của chủ. GET chi tiết dự án công khai vẫn có thể trả 200 với cờ hành động false.

## 4. Thứ tự triển khai và nghiệm thu từng nhóm

### Bước 1 — Chốt contract và kiểm kê trước khi sửa BE

- [x] Chụp HEAD, trạng thái hai worktree, journal migration và danh sách caller ở thời điểm bắt đầu. Worktree `.tmp/scrum-delivery` đang có tài liệu sửa riêng. Dùng các commit đã biết để kiểm tích hợp, giữ các thay đổi đang làm của người dùng.
- [x] An/Khanh đồng bộ mục giai đoạn 2 trong `docs/api-contract.md`, SRS, DTO `packages/domain/src/verification.ts`, `types.ts`, các chữ ký `fe/src/libs/api/contracts.ts`. `VerificationRoundInput` bắt buộc key, gỡ `claimId`. Gắn SCRUM-22/23, 34–40, 43–50, 59/60, 69–72 và 80 vào nhóm tương ứng. Liệt kê caller TypeScript, mock, E2E gửi HTTP thẳng và cả ba mẫu Postman approve/reject/AI. Đánh dấu contract mục tiêu đang triển khai.
- [x] Trên từng DB đích được phép đọc, đối chiếu journal và schema thật trước khi truy vấn bảng theo phiên bản. Join tài khoản role admin/verifier với `projects.coordinator_id`, người phụ trách tài chính cũ nếu có, người góp trên cam kết và khoản tiền. Kiểm dự án đang hoạt động/nháp/ẩn, khoản chưa kết thúc và các thao tác còn phải thực hiện. Đếm riêng bản ghi lịch sử đã đóng. Báo cáo ID nội bộ, vai, loại quan hệ, trạng thái, việc sẽ bị chặn và phương án chờ An duyệt. Không đưa email, bill hay số tài khoản vào bằng chứng.
- [ ] Nếu có trường hợp đang mở, tách xử lý dữ liệu và bật quyền tại môi trường đó thành bước phê duyệt riêng. Kiểm lại danh sách ngay trước phát hành để bao phủ thay đổi phát sinh sau lần rà đầu. **Đầu ra:** contract đủ cho FE, danh sách caller và kết quả theo từng môi trường.

### Bước 2 — Quyền User trên code hiện tại

- [x] Thêm ca thất bại cho Admin/Verifier tạo dự án, góp hiện vật/công sức và thao tác với fixture có ID trùng chủ/người góp cũ. Thêm ca đối chứng cho User đúng chủ, User ngoài dự án, Guest và Verifier được xác minh.
- [x] `packages/domain/src/rules.ts` dùng `Actor` hiện có. Đề xuất thêm `requireProjectUser(actor): RuleResult` dùng lại dạng lỗi của module. `canCommit` nhận cả role và ID. Áp điều kiện User vào các hàm ghi của chủ/người góp, sau kiểm phạm vi nhìn thấy khi route cần che tài nguyên. `project-permissions.ts` dùng chính các quy tắc đó cho `editDraft/submit/start/complete/cancel/postUpdate/contribute/recordExpense/uploadReceipt` và các cờ ghi liên quan. Giữ logic đọc/tabs riêng.
- [x] Trong `be/src/modules/projects/projects.service.ts`, kiểm vai trong `createProject` trước khi insert. Rà update/delete/start/complete/cancel, `verification.service.ts::submitProject`, `contributions.service.ts` và `transparency.service.ts` để đường ghi qua service đều dùng luật mới. Đường upload kiểm quyền sớm và kiểm lại trước khi lưu. Giữ middleware xác thực dùng chung cho cả ba vai để Admin và Verifier vẫn gọi được nghiệp vụ của mình.
- [x] Khanh sửa `AppShell.tsx`, `ProjectListPage.tsx`, `NewProjectPage.tsx`, `MyDashboardPage.tsx`, `ProjectSidebar.tsx` và các panel của chủ. Kiểm cả link trực tiếp, đổi tài khoản, dữ liệu đang tải và CTA ở danh sách trống. Đồng bộ `fe/src/libs/api/mock/{projects,contributions,transparency,money,change-requests}.ts` tại các thao tác tương ứng. `mock/store.ts::requireUser` hiện chỉ kiểm đăng nhập, nên giữ chức năng đó cho các caller cần mọi vai.
- [x] **Kiểm chứng:** HTTP sai vai trả lỗi và không phát sinh dự án/khoản góp/file/audit nghiệp vụ thành công. FE không hiện nút ghi ngoài quyền. Admin vẫn tạo được tài khoản Verifier riêng, Verifier vẫn mở được hàng chờ. Đối chiếu response với mock và contract.

### Bước 3 — SCRUM-38/80 và đúng lần nộp trên nhánh role

- [x] Trong `verification.schema.ts` dùng Zod hiện có, bỏ `.optional()` trên trường lần nộp, giữ nullable và min/max. `ensureSameSubmission(expected,current)` chỉ nhận số hoặc null và luôn so sánh. Trong `rules.ts`, giới hạn tham số của luật kiểm lý do vào decision/reason thực sự dùng, hoặc dùng `canVerifyProject` cho cờ mở form. Hiện `buildProjectPermissions` truyền `{decision:'approve'}` giả lập để tính quyền; không chế số lần nộp chỉ để typecheck.
- [x] `reviewProject` giữ transaction Drizzle và `findProject(...,{lock:true})`: kiểm quyền/trạng thái → lấy lần nộp → đối chiếu → ghi decision, trạng thái và audit → commit → trả DTO phù hợp. Tái dùng hai unique index ở migration 0021 cho số lần nộp thật và bản legacy null. Request thứ hai sau commit thấy trạng thái mới. Nếu audit lỗi, cả giao dịch rollback. `requestAiAssessment` giữ hai transaction ngắn bao quanh lời gọi model. Trước khi lưu kiểm lại quyền, trạng thái và lần nộp ban đầu. Log chi phí cuộc gọi thật và kết quả đánh giá hồ sơ có vòng đời riêng.
- [x] Tại `ReviewPanel.tsx`, `AssessmentPanel.tsx`, `ProjectDetailPage.tsx` lấy số từ history của đúng hồ sơ. Khi lệch lần, vô hiệu form cũ, tải lại, đặt lại checklist/lý do theo ID và số lần nộp. Khi đã xử lý chuyển về hàng chờ. Gỡ `ClaimBar.tsx`, `AssignDialog.tsx`, cột người giữ, đếm ngược và các caller trong queue, admin, HTTP/mock. Rà `packages/domain/src/{claim,views,types,verification}.ts` và export sau khi bỏ caller. Chỉ dọn claim xác minh dự án.
- [x] Cập nhật `fe/src/libs/api/http/verification.ts`, `mock/verification.ts` và adapter: AI cần input bắt buộc, mock đối chiếu số thật thay vì mặc định body rỗng. Postman sửa `review-project.request.yaml`, `reject-project.request.yaml`, `ai-assessment.request.yaml` trong collection Verification. Hướng dẫn lấy số từ GET xác minh, truyền JSON number/null, không bọc trong dấu nháy.
- [x] **Kiểm chứng:** thiếu key, chuỗi, 0, số âm, phân số hoặc vượt max → 400. Legacy null/null hợp lệ, null/số và số/null → 409 khi còn chờ. Verifier tự xác minh trùng ID → 403. Chạy hai kết nối PostgreSQL độc lập duyệt/trả cùng hồ sơ → đúng một 200, một 409, một decision và một audit chuyển trạng thái. AI trả về sau reject/nộp lại hoặc sau khi bị ẩn → không ghi assessment vào hồ sơ. Kiểm cả việc mở cùng hồ sơ để đọc của hai Verifier.

### Bước 4 — Tích hợp trên nhánh tạm, kiểm theo từng ticket

Tạo nhánh tích hợp từ commit đã qua bước 2–3. Dùng diff từng commit so với cha để lấy thay đổi nghiệp vụ; so cả đầu nhánh role để tránh đưa lại code cũ. Mỗi hàng bên dưới có diff và kết quả kiểm riêng cho An. Lần rà này xác định mốc chung `9440ff0` và ngọn bàn giao `da85bc5`.

| Mốc | File/hành vi cần hòa giải | Bằng chứng trước khi chuyển ticket |
|---|---|---|
| 38 · `cdde4d3` | Rà diff như danh sách xung đột. Nhánh bàn giao có `verification-claims.repository.ts`, route assign, `AssignVerificationForm.tsx` và type audit `project_assigned`. Chọn phần còn phù hợp với quyết định mới. | Hàng chờ chung, 3 API cũ hết phục vụ thao tác, Admin vẫn tra được nhật ký lịch sử và cấp Verifier. |
| 32 · `538f17d` | `project-changes.service.ts`: User là chủ gửi/rút; Verifier đủ quyền so sánh và quyết định trên **đề nghị sửa**. Kiểm ID và trạng thái đề nghị theo contract riêng của 32/33. | Hai Verifier xử lý một đề nghị, chỉ một thay đổi được áp dụng và có audit. Kiểm cả hiển thị hàng chờ đề nghị sửa. |
| 39 · `b2b822c` | Giữ luật cam kết của người ngoài trong `canPledgeForProject`. Bổ sung quyền và luồng chủ tự khai riêng. Rà service đóng góp và cờ quyền FE. | Chủ tự khai đúng một lần, có nhãn nguồn. User ngoài dự án dùng luồng góp thường. Admin/Verifier bị chặn qua HTTP. |
| 43 · `336ac0c` | `money-transfer.ts::moneyTransferEligibility` nhận actor có role thay cho riêng viewerId. `projects/transfer-instructions.ts::getTransferState` kiểm quyền trước khi dựng mã chuyển và đọc payout phục vụ góp tiền. Đồng bộ sidebar và mock. | GET công khai đúng quyền đọc. Admin/Verifier thấy hướng dẫn null, ID nhu cầu góp tiền rỗng. User hợp lệ nhận đúng tài khoản đã duyệt và mã gợi ý. |
| 45 · `3276e01` | `money-contributions.route.ts` kiểm phiên/vai trước xử lý upload; `money-contributions.service.ts::declareMoneyContribution` kiểm lại điều kiện trong transaction. Giữ cơ chế idempotency và chống ghi nửa chừng. | Admin/Verifier không tạo file hoặc biên nhận. User retry cùng dữ liệu/key nhận cùng biên nhận. Chờ đối soát chưa tăng tiến độ. |
| Rà chéo · `da85bc5` | Xét từng hunk sửa quyền, lịch sử, payout, form và bill; bỏ phụ thuộc lượt giữ. Giữ các sửa có giá trị của 32/39/43/45. | Chạy lại toàn bộ nhóm. Đối chiếu từng diff trước khi đề nghị merge từng ticket. |

- [x] **Migration:** truy vấn chỉ đọc journal, cột/constraint và số audit `project_assigned` ở từng môi trường. Nếu 0022 đã áp, giữ lịch sử migration và khả năng đọc audit cũ, dừng tạo audit giao mới. Đề xuất dọn cột claim bằng migration tiến riêng sau khi mọi caller cũ ngừng dùng. Nếu chưa áp, kiểm dựng DB sạch với toàn chuỗi 0023–0027, snapshot và journal trước khi chốt giữ 0022 rồi dọn hay tái lập chuỗi chưa phát hành. Không suy trạng thái DB chung từ file trong nhánh. Kiểm cả nâng DB có dữ liệu và tạo DB mới.
- **Tiêu chí của ticket tương lai:** 47–50 kiểm User + chủ/khoản góp ở từng mutation khi triển khai; 51–55 kiểm đọc công khai/chứng từ riêng và quyền ghi chi; 59/60 kiểm role, trạng thái, xung đột mỗi lượt tool, FE phản ứng khi mất quyền; 67/68 kiểm phiên bị thu hồi khi có chức năng khóa; 69–72 kiểm ẩn/khôi phục và audit. Ghi ticket phụ trách và phần sẵn sàng ở API contract.

## Kết quả thử migration và PostgreSQL tại máy

- Dựng PGlite mới đến migration tích hợp 0027 qua bộ tích hợp. Thử nâng từ 0021 và từ 0022 của nhánh role, mỗi đường với dự án và khoản góp đã tồn tại. Mỗi lượt đủ 28 mục journal, giữ đúng khoản góp và cấp mã chuyển cho dự án cũ. `drizzle-kit check` đạt.
- Nhánh tích hợp dành số 0022 cho luồng tự góp và xếp migration 0023–0027 ngay sau nó. Nếu gặp DB đã áp bản 0022 có claim của nhánh ticket, journal sẽ phát hiện lệch và môi trường đó cần đường nâng riêng giữ audit cũ. DB cấu hình đang ở 0021 nên không cần đường nâng riêng.
- PostgreSQL 18.3, hai pool độc lập và hai phiên Verifier. Cả hai cùng đọc lần nộp 1. Một request 200, một 409 `PROJECT_NOT_PENDING`, đúng một quyết định và một audit trên cả hai nhánh. PostgreSQL cục bộ thiếu pgvector nên riêng bài kiểm khóa dùng cột mảng thay cho vector của schema chat thử. PGlite chạy SQL migration nguyên bản.

## Kiểm chứng theo nhánh

| Nhánh | Bộ test, typecheck và build | E2E |
|---|---|---|
| `AN_thaydoi_chucnangtheorole` | 80 domain, 195 BE, 37 FE. Typecheck và build đạt. Chạy lại riêng API lịch sử 8/8 và khoản tự góp 1/1 sau rà soát. | Lượt chung 25/25. Sau rà soát, chạy lại nhóm trang dự án 9/9, gồm ghi hiện vật tự góp. |
| `AN_thaydoi_chucnangtheorole_integration` | 81 domain, 200 BE, 38 FE. Typecheck và build đạt. Chạy lại riêng API lịch sử 8/8 và khoản tự góp 1/1 sau rà soát. | 17/17 ca ngoài nhóm trang dự án đạt trong lượt chung sau rà soát. Backend khởi động lại quá thời gian khi chuyển nhóm. Cùng mã ứng dụng đã đạt 11/11 ca trang dự án khi chạy riêng, gồm tự góp và so sánh đề nghị sửa. Tổng phạm vi đạt 28 ca qua hai lượt. |

Các mẫu Postman được kiểm cú pháp YAML và sáu body JSON khi thay lần nộp bằng số hoặc null. HTTP được kiểm qua bộ test. Hai file Word đã đối chiếu nội dung XML. Bố cục từng trang Word còn cần kiểm trực quan. 8 ticket Jira liên quan được đọc lại sau khi sửa tiêu chí, kèm trạng thái hiện tại.

## 5. Chốt kiểm chứng và bàn giao

- [x] Đầu mỗi nhóm thêm ca hồi quy đang thiếu, chạy để thấy đúng nguyên nhân trước khi sửa. Dùng bộ test domain, integration PGlite và FE mock hiện có; bổ sung ca tranh chấp PostgreSQL thật cho khóa giao dịch. Rà `verification-history.test.ts`, `project-submissions.test.ts`, `project-detail-visibility.test.ts`, `api.test.ts`, `fe/e2e/{project-flow,contributions-realtime}.spec.ts` và fixture review cũ.
- [x] Tại gốc nhánh role và nhánh tích hợp chạy `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd run test:e2e`. Ghi branch/commit, môi trường DB, kết quả thực tế và ca chưa chạy. Smoke 3 phiên riêng User/Verifier/Admin, thêm Verifier thứ hai cho tranh chấp và ca URL trực tiếp. Mẫu Postman legacy null được kiểm cấu trúc, ca HTTP tương ứng chạy qua bộ test.
- [x] Đối chiếu route, schema, DTO, FE, Postman và SRS. Cập nhật bảng trạng thái contract, bằng chứng theo ticket và một mục tổng hợp trong AI_USAGE.md. Chuyển trạng thái sẵn sàng tích hợp theo kết quả thực tế và ghi rõ môi trường An/Khanh đã nghiệm thu.

**Cổng phát hành.** An duyệt từng trường hợp dữ liệu cũ trong bảng kiểm kê và review các commit theo ticket. Môi trường có journal khác 0021 hoặc 0022 của nhánh role cần kiểm đường nâng riêng trước khi áp migration. Mốc kiểm hiện tại là kiểm thử cục bộ.
