# Kế hoạch đồng bộ API contract BE và FE theo phương án A

**Trạng thái 02/12/2026.** An đã duyệt phương án A với 6A và 7B. Đã triển khai và kiểm thử cục bộ trên `AN_thaydoi_chucnangtheorole_integration`, mốc trước triển khai `0020927`.

**Mục tiêu.** Đồng bộ hợp đồng HTTP và mock của SCRUM-32, 38, 39, 43 và 45 với các caller FE. Theo 7B, đồng bộ thêm tạo và sửa dự án ở SCRUM-22/23, gửi và gửi lại hồ sơ ở SCRUM-24/25. Dựa trên [quyết định phân quyền](../../quyet-dinh-phan-quyen-va-xac-minh-2026-12-01.md) và [bảng tiến độ tích hợp](2026-12-01-phan-quyen-va-duyet-truc-tiep.md). Dùng Zod, DTO và luật trong `packages/domain`, `useAction`, `apiMode`, mock store, transaction Drizzle và Playwright hiện có.

## Quyết định nghiệp vụ

| An đã chọn | Hệ quả |
|---|---|
| 1B | Mục tiêu nhận 1–2.000 ký tự sau trim. Trần 10.000.000 VND áp dụng cho chỉ tiêu của từng hạng mục tiền. |
| 2A | Giữ đường dẫn lỗi theo index trong payload. FE dùng mảng của từng lần gửi để gắn vào ô theo UUID. |
| 3B | Khi hướng dẫn không khả dụng nhưng hạng mục được gửi bill, chỉ hiện **Tôi đã góp tiền**. |
| 4A | HTTP thật hỗ trợ gửi bill và trạng thái chờ. Cấu hình tập trung ở FE điều khiển các màn thuộc các API sau SCRUM-45. |
| 5A | Mock hỗ trợ retry cùng khóa, báo xung đột cùng khóa khác nội dung và cho nộp bill khi thông tin chuyển khoản chưa khả dụng nhưng hạng mục còn mở. |
| 6A | Hạng mục hiện vật, công sức, kỹ năng và địa điểm nhận số nguyên từ 1 đến `Number.MAX_SAFE_INTEGER` (`9.007.199.254.740.991`). Cột `need_items.target_qty` dùng `bigint` ánh xạ sang `number` và đã có constraint `need_items_target_positive` áp giới hạn này. |
| 7B | Áp 1B và 6A xuyên suốt tạo dự án, sửa nháp, gửi hoặc gửi lại xác minh và đề nghị sửa sau công khai. |

**Quy ước HTTP đã áp dụng.** Với tạo, sửa nháp và đề nghị sửa, Zod trả `400 BAD_REQUEST` khi sai cấu trúc, sai kiểu hoặc mục tiêu dài hơn 2.000 ký tự sau trim. Quy tắc nghiệp vụ trả `422 VALIDATION_FAILED` cho mục tiêu trống và chỉ tiêu dạng số vi phạm giới hạn, với lỗi theo ô ở `error.details["needItems.<index>.targetQty"]`. Gửi xác minh kiểm lại dữ liệu trong DB và trả `422` nếu còn vi phạm. Giới hạn này áp cho `targetQty` của hạng mục. Số lượng từng khoản góp sử dụng quy tắc của API góp tương ứng.

## Quyền và hợp đồng dữ liệu

| Đường thao tác | Quyền và điều kiện | Request và response cần giữ |
|---|---|---|
| `POST /api/projects` | User đăng nhập. Chủ dự án lấy từ phiên. | JSON `ProjectInput`. `goal` là chuỗi bắt buộc 1–2.000 ký tự sau trim. Mỗi `needItems[i].targetQty` là JSON number bắt buộc, số nguyên từ 1 đến trần theo `kind`. Trần tiền là 10 triệu VND, ngoài tiền là `9.007.199.254.740.991`. Trả `201 ProjectDetail`, trạng thái `draft`, có header `Location`. |
| `PUT /api/projects/{id}` | User là chủ của dự án đang ở trạng thái nháp có thể sửa, gồm hồ sơ được trả về nháp. Giữ kiểm quyền đọc dự án. | Cùng JSON `ProjectInput` và quy tắc với tạo. Trả `200 ProjectDetail`. Với cả tạo và sửa, lỗi ở mục tiêu gắn key `goal`, lỗi chỉ tiêu gắn key `needItems.<index>.targetQty`. |
| `POST /api/projects/{id}/submit` | User là chủ nháp có quyền gửi. | Không cần body. Kiểm dữ liệu đã lưu dưới khóa dự án. Trả `200 ProjectDetail` với trạng thái `pending_verification` và tạo một bản chụp mới. Nếu dữ liệu không hợp lệ, trả `422 VALIDATION_FAILED` theo field, giữ trạng thái nháp và không ghi bản chụp. |
| `POST /api/projects/{id}/change-requests` | User là chủ, dự án công khai và đang nhận. | Patch JSON có ít nhất một thay đổi thật. `goal?` là chuỗi 1–2.000 sau trim. `needItems?` từ 1–30 phần tử `{id: uuid, targetQty: number}`. Cùng trần theo loại với tạo và sửa nháp. Chỉ tiêu còn phải lớn hơn hoặc bằng số đã xác nhận. Tra `kind` theo DB. Thành công `201 ChangeRequestDetail`. |
| Đọc hàng chờ và chi tiết SCRUM-32, rút và duyệt đề nghị | User là chủ gửi/rút. Verifier đủ quyền xem và xử lý đề nghị của người khác. | Hàng chờ giữ danh sách tóm tắt, FE tải chi tiết riêng. Duyệt kiểm lại patch dưới khóa. Giữ `409 CHANGE_REQUEST_NOT_PENDING`, `PROJECT_CONTENT_CHANGED`, `PROJECT_NOT_ACCEPTING` và các quyền đọc hiện hành. |
| Duyệt hồ sơ và đánh giá AI SCRUM-38 | Verifier được đọc hồ sơ đang chờ, khác ID chủ. | `expectedSubmissionNo` bắt buộc, nhận số nguyên dương trong miền hiện hành hoặc JSON `null` cho legacy. Thiếu `400`. Lệch `409 SUBMISSION_CHANGED`. |
| Cam kết và tự góp SCRUM-39 | User đủ quyền trên dự án hoặc khoản góp. Chủ tự góp theo route riêng. | Cam kết tiền mới khi dự án đang nhận trả `409 MONEY_PROOF_REQUIRED`. Tự góp tiền dùng byte ảnh bắt buộc và retry trả `200` cùng biên nhận. |
| `GET /api/projects/{id}` phần SCRUM-43 | User ngoài dự án đủ điều kiện nhận dữ liệu góp. Admin/Verifier trên dự án đang nhận có lý do `USER_ROLE_REQUIRED` và danh sách được gửi bill rỗng. | `transferInstructions` và `moneyContributionNeedIds` phục vụ hai thao tác riêng. `PAYOUT_NOT_VERIFIED` vẫn có thể đi kèm ID gửi bill. |
| `POST /api/projects/{id}/money-contributions` | User ngoài dự án, hạng mục VND mở. Dự án ẩn ngoài quyền đọc trả `404 PROJECT_NOT_FOUND`. | Multipart `metadata` JSON và `image`, `Idempotency-Key` UUID. `201` với `status:"submitted"`, `submissionNo:1`, `submittedAt`. Retry cùng dữ liệu nhận lại `201` và cùng biên nhận. Khác dữ liệu cùng khóa trả `409 IDEMPOTENCY_KEY_REUSED`. Khi khoản chờ còn mở, chốt sổ trả `409 PENDING_MONEY_CONTRIBUTIONS`. |

Ví dụ `ProjectInput` gửi tạo hoặc sửa nháp, với ngày bắt đầu còn hiệu lực. `goal` lưu là `Thêm sách`.

```json
{
  "name": "Góp sách cho học sinh",
  "goal": "  Thêm sách  ",
  "beneficiaryGroup": "Học sinh",
  "location": "Thủ Đức",
  "startDate": "2027-01-01",
  "endDate": "2027-01-02",
  "payout": null,
  "needItems": [{"label":"Sách","kind":"goods","unit":"quyển","targetQty":10000001}]
}
```

Ví dụ phần liên quan trong `201 ProjectDetail` trả về từ tạo. Trong request dùng `needItems`, trong response dùng `needs`.

```json
{
  "status": "draft",
  "goal": "Thêm sách",
  "needs": [{"label":"Sách","kind":"goods","unit":"quyển","targetQty":10000001}]
}
```

Ví dụ request đề nghị sửa cho hạng mục hiện vật. Chỉ tiêu cùng giá trị trên hạng mục tiền nhận `422`.

```json
{"goal":"Thêm sách","needItems":[{"id":"66f04d54-10a0-4ec0-a426-6813dc1743d3","targetQty":10000001}]}
```

```json
{"error":{"code":"VALIDATION_FAILED","message":"Đề nghị sửa chưa hợp lệ.","details":{"needItems.0.targetQty":"Mỗi hạng mục tiền tối đa 10.000.000 VND."}}}
```

Ví dụ `ProjectDetail` khi hạng mục đang mở và User đã chuyển tiền cần gửi bill.

```json
{"transferInstructions":null,"transferUnavailableReason":"PAYOUT_NOT_VERIFIED","moneyContributionNeedIds":["66f04d54-10a0-4ec0-a426-6813dc1743d3"]}
```

## Thứ tự triển khai và kiểm chứng

### 1. Contract, luật dùng chung và đề nghị sửa SCRUM-32

- [x] Cập nhật `docs/api-contract.md` trước logic BE. Ghi bảng và ví dụ ở trên vào SCRUM-22/23, 24/25, 32/33, 38/80, 39/40, 43/44 và 45/46. Sửa cả bảng tổng quan `expectedSubmissionNo?`, ghi chú giao hồ sơ và enum `transferUnavailableReason`. Đánh dấu sáu route sau gửi bill là contract đề xuất. Phân biệt ảnh gốc SCRUM-45 qua API file hiện có với xử lý và công khai ảnh ở ticket sau. Giữ `Idempotency-Key` và các response của route tự góp riêng. Giữ kiểu `ProjectInput`, `ProjectDetail`, `ChangeSet` và `ChangeRequestDetail`.
- [x] Thêm ca trong `packages/domain/src/validate-project.test.ts` và `be/tests/integration/project-change-requests.test.ts`. Mục tiêu `"  a  "` được chấp nhận, chuỗi chỉ có khoảng trắng trả `422`, dài 2.001 trả `400` tại schema. Hiện vật `10_000_001` thành công, tiền `10_000_001` trả `422` ở `needItems.0.targetQty`. Kiểm biên 6A, số thập phân và giá trị dưới `confirmedQty`. Kiểm thêm lượt duyệt của đề nghị đã lưu hợp lệ nhưng sau đó số đã xác nhận tăng vượt chỉ tiêu đề nghị. Dùng fixture riêng cho từng lượt để tôn trọng điều kiện mỗi dự án chỉ có một đề nghị chờ.
- [x] Trong `packages/domain/src/validate-project.ts`, dùng chung `MAX_GOAL_LENGTH = 2_000`, `MAX_MONEY_TARGET_QTY = 10_000_000` và `MAX_NON_MONEY_TARGET_QTY = Number.MAX_SAFE_INTEGER`. `validateProjectGoal(goal)` kiểm độ dài sau trim. `validateNeedTargetQty(kind, targetQty)` kiểm `Number.isSafeInteger`, mức tối thiểu 1 và trần theo loại. Mỗi hàm trả thông báo lỗi hoặc `null`. `validateProject` và `change-request.ts::validateChangeSet` gắn thông báo vào field của từng form. Cập nhật caller của `GOAL_MAX` sang hằng dùng chung.
- [x] `project-changes.schema.ts` kiểm cấu trúc, giới hạn chuỗi tối đa và kiểu số. `project-changes.service.ts::validatedChange` dùng hai luật chung. Tra `kind` từ `needById`, kiểm riêng mức sàn `confirmedByNeed[id]` từ DB. Dùng transaction khóa dự án hiện có khi tạo và áp dụng đề nghị để kiểm số đã xác nhận ở thời điểm xử lý.
- [x] Chạy lại ca HTTP và so ví dụ status, `error.code`, `details` với Postman và contract. Kiểm fixture cũ và đề nghị chờ lưu từ trước vẫn được đọc bình thường. Luật mới kiểm lại khi xử lý chúng.

### 2. Tạo, sửa nháp và gửi xác minh SCRUM-22/23 và 24/25

- [x] Trong `be/src/modules/projects/projects.schema.ts::projectBody`, dùng giới hạn `goal` chung, giữ trim và kiểu JSON number của `needItems[].targetQty`. Chuyển kiểm trần số từ Zod sang `packages/domain/src/validate-project.ts`. Schema vẫn chuẩn hóa đơn vị tiền thành VND và cho `payout` về `null` khi không có hạng mục tiền.
- [x] Dùng các caller hiện có của `projects.validation.ts::checkProjectRules`. `projects.service.ts::createProject` và `updateProject` kiểm `ProjectInput` trước khi ghi. `be/src/modules/verification/verification.service.ts::submitProject` tải `ProjectInput` đã lưu và gọi luật chung dưới khóa trước khi tạo bản chụp. `packages/domain/src/assess.ts::assessProject` tiếp tục dùng tín hiệu `GOAL_NOT_QUANTIFIED` khi mục tiêu thiếu con số để Verifier xem lúc duyệt. Giữ dữ liệu và thứ tự ghi của transaction, cả lịch sử bản chụp trước đây. DB đã chứa constraint đúng theo 6A nên nhóm này dùng schema hiện có.
- [x] `fe/src/presentation/modules/projects/components/ProjectForm.tsx` dùng giới hạn chung cho input và thông báo. `hooks/use-project-form.ts` giữ đường gọi `validateProject`. `types/project-form.ts` giữ chuỗi khi nhập, chuyển một lần sang `number` để tạo payload và kiểm tại domain trước khi gọi API. Kiểm cả `NewProjectPage.tsx`, `EditProjectPage.tsx` và caller gửi xác minh từ trang dự án. Mock ở `fe/src/libs/api/mock/projects.ts` và `verification.ts` đi qua `store.ts::checkProjectRules`, so lại mã lỗi và field với HTTP.
- [x] Thêm ca vào `be/tests/integration/project-submissions.test.ts`. Tạo `201`, sửa `200`, gửi `200` và kiểm dữ liệu trong bản chụp với mục tiêu ngắn sau trim và hiện vật trên 10 triệu. Kiểm `Number.MAX_SAFE_INTEGER` còn nguyên khi ghi và đọc. Kiểm tiền đúng 10 triệu, tiền vượt 1, ngoài tiền ở biên và vượt 1, số thập phân, 0, số âm và kiểu JSON sai. Với dữ liệu nháp cũ trong miền DB nhưng vượt trần tiền hoặc có mục tiêu trống, kiểm gửi bị `422` và số bản chụp giữ nguyên. Kiểm sửa rồi gửi lại tạo bản chụp tiếp theo, giữ dữ liệu lần trước.
- [x] Trong `fe/e2e/project-flow.spec.ts`, đi qua form tạo và sửa với mục tiêu ngắn, nhập hạng mục ngoài tiền trên 10 triệu, rồi gửi xác minh. Kiểm thông báo ở ô số lượng với hạng mục tiền vượt trần. Đối chiếu yêu cầu trong `docs/requirements.md` và SRS phân quyền đang dùng. Cập nhật các mục ghi giới hạn bị thay thế và ví dụ trong bộ Postman `Projects/create-project.request.yaml`, `Projects/update-project.request.yaml`, `Verification/submit-project.request.yaml` và `docs/postman-scrum-32.md`.

### 3. Gắn lỗi theo payload SCRUM-32

- [x] `ChangeRequestPanel.tsx` dùng `validateChangeSet` và giữ snapshot `submittedSet` của lần `submitChangeRequest` tương ứng. Với mỗi key `needItems.<index>.<field>` trong `ApiError.details`, dùng `submittedSet.needItems[index]?.id` để gắn vào `needItems.<UUID>.<field>`. Dùng lỗi tổng quát khi key không thể ánh xạ hoặc lỗi ở nhóm không có ô riêng. Hiển thị `goal`, `payout` và fallback lỗi hiện có. Giữ timeout và vòng đời `useAction` của form.
- [x] Đối chiếu `fe/src/libs/api/mock/change-requests.ts` với validation dùng chung và mã `CHANGE_REQUEST_NOT_PENDING` của BE. Kiểm trường hợp chỉ chỉnh hạng mục thứ ba, request gửi một phần tử và lỗi `.0.targetQty` đi vào đúng ô của hạng mục thứ ba. Thêm ca ở `fe/e2e/project-flow.spec.ts` dùng HTTP chặn có kiểm soát hoặc helper test riêng nếu logic ánh xạ được tách.

### 4. Điều kiện mở màn tiền SCRUM-43/45

- [x] Dùng `fe/src/libs/config/env.ts::apiMode` cho cấu hình tập trung đề xuất `moneyFeatureAvailability` gồm `reconciliation`, `myMoneyManagement`, `history`. Đặt `false` cho cả ba trong HTTP hiện tại, `true` trong mock đã có các handler demo. Nhóm đối soát bao gồm đọc hàng chờ, cập nhật và ảnh công khai. Nhóm quản lý khoản của tôi bao gồm đọc danh sách, nộp lại và rút. History chỉ mở khi API đọc lịch sử sẵn sàng.
- [x] `ProjectDetailPage.tsx` tính `shown.reconcile` từ khả năng hỗ trợ cộng quyền User là chủ, và dùng `history` khi mount `MoneyHistory`. Link `?tab=reconcile` rơi về tab hợp lệ khi tính năng chưa bật. `MyDashboardPage.tsx` chỉ mount `MyMoneyList` khi cờ tương ứng bật. HTTP vẫn hiện dòng `submitted` qua dashboard hiện có. Các caller vào lại `MoneyProofDialog` và `ReconcileQueue` chịu cùng cổng điều kiện từ màn chứa chúng.
- [x] `NeedsList.tsx` giữ hai dữ kiện từ BE. Có `eligibleNeedItemIds` thì hiện hướng dẫn. Có `moneyContributionNeedIds` thì hiện nút gửi bill. Khi payout chưa xác minh chỉ có nút **Tôi đã góp tiền**, theo 3B. Giữ role guard và form chủ tự góp tách riêng. `LifecyclePanel.tsx` tiếp tục dùng `pendingMoneyContributionCount` để giải thích chốt sổ đang bị chặn.
- [x] Trong `fe/e2e/project-flow.spec.ts`, kiểm User nộp bill ở viewport 375 px, nhận biên nhận, thấy **Chờ xác nhận** trong dashboard thật. Kiểm link `?tab=reconcile`, trang thu chi và dashboard trong chế độ HTTP không phát request tới sáu route chưa có. Kiểm Owner bị chặn chốt sổ vì bill đang chờ. Tách dự án fixture chốt sổ sang dữ liệu không có khoản chờ.

### 5. Mock gửi bill SCRUM-45

- [x] Thêm ca `fe/tests/mock-api.test.ts`. Cùng actor, project, key và nội dung tạo đúng một khoản, trả cùng biên nhận. Cùng key với số tiền hoặc byte ảnh khác trả `409 IDEMPOTENCY_KEY_REUSED`. Cùng key ở actor hoặc project khác có phạm vi riêng. Dự án có hạng mục còn nhận nhưng `PAYOUT_NOT_VERIFIED` vẫn nộp được. Người sai vai, dự án riêng và hạng mục hết nhận trả lỗi như HTTP thật.
- [x] `fe/src/libs/api/mock/money.ts::submitMoney` dùng SHA-256 qua `crypto.subtle` hiện có. Tính `fingerprint` từ `needItemId`, `amountVnd`, `anonymous ?? false`, mã giao dịch trim, thời điểm UTC và hash byte ảnh. Sau các bước async chuẩn bị ảnh, đọc store mới nhất. Trong cùng đoạn đồng bộ, tra `(projectId, contributorId, idempotencyKey)` và ghi khoản + biên nhận một lần. `Store` hoặc `MoneyRow` lưu key, fingerprint và biên nhận đầu ở dạng tương thích dữ liệu mock cũ. So key trước khi xét điều kiện tiếp nhận mới để retry hợp lệ nhận lại biên nhận đã ghi.
- [x] Dùng điều kiện hạng mục VND mở chung với BE, tách khỏi `transferReason` của hướng dẫn. Giữ kiểm quyền và bảo vệ `404` trước ghi. Mock hiện giữ ảnh trong RAM và metadata trong localStorage. Việc retry giữ biên nhận kể cả khi tải lại, nhưng bằng chứng mở ảnh qua lần tải lại vẫn theo giới hạn mock hiện có.
- [x] Chạy `node --test fe/tests/mock-api.test.ts` và đối chiếu `be/tests/integration/money-contributions.test.ts`. Cập nhật `AI_USAGE.md` với quyết định của An và kết quả đã chạy.

## Nghiệm thu trên nhánh tích hợp

- [x] Chạy kiểm tập trung với `node --test packages/domain/src/validate-project.test.ts be/tests/integration/project-submissions.test.ts be/tests/integration/project-change-requests.test.ts`. Đối chiếu quy tắc mục tiêu và chỉ tiêu qua tạo, sửa, gửi xác minh, đề nghị sửa và duyệt đề nghị. Kiểm FE gọi đúng request và đọc đúng `error.details`.
- [x] Chạy `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run build` và `npm.cmd run test:e2e -w gomnang-web -- project-flow.spec.ts` lần lượt, dùng DB tạm cho test.
- [x] Đọc lại route, schema, DTO, lỗi, FE thật và mock theo từng mục. Xác nhận 38 không gọi nhận/nhả/giao và body review/AI vẫn bắt buộc `expectedSubmissionNo`. Xác nhận 39 giữ form chủ tự góp và trạng thái/biên nhận đúng. Đánh dấu checklist và ghi bằng chứng trên nhánh tích hợp.

### Kết quả cục bộ

| Kiểm tra | Quan sát |
|---|---|
| `npm.cmd test` | 327 ca đạt. Domain 83, BE 201, FE 43. |
| `npm.cmd run typecheck` và `npm.cmd run build` | Cả hai hoàn tất, exit 0. |
| `npm.cmd run test:e2e -w gomnang-web -- project-flow.spec.ts` với Chrome | 13 ca đạt trên Next, Express và PGlite tạm. Có ca gửi bill ở màn 375 px, kiểm dashboard và chốt sổ, tạo/sửa/gửi xác minh, ánh xạ lỗi theo payload và duyệt hồ sơ. |
| Tài liệu | Kiểm YAML và JSON của ba request Postman đã sửa. SRS ngày 02/12 đã kiểm cấu trúc Word và nội dung tám đoạn. Bản 01/12 đang bị khóa khi ghi và công cụ xuất PDF Word chưa trả kết quả, nên dùng bản có ngày 02/12 và còn thiếu kiểm tra bố cục trực quan. |

FE kiểm độ dài sau trim để trình duyệt không cắt mục tiêu hợp lệ khi dán chuỗi có khoảng trắng. Dự án cũ thiếu tài khoản có thể chỉ đổi mục tiêu hoặc chỉ tiêu, vì form chỉ gửi phần tài khoản khi chủ thực sự điền dữ liệu mới.

Rà soát độc lập phát hiện mock có thể duyệt đề nghị của dự án đã chốt hoặc ghi đè dữ liệu công khai vừa đổi. Đã bổ sung ca kiểm và trả `PROJECT_NOT_ACCEPTING` hoặc `PROJECT_CONTENT_CHANGED`, giữ đề nghị chờ. Mock diễn tập gửi lại cùng khóa, xung đột nội dung và điều kiện gửi bill. Kiểm tra chi tiết định dạng UUID, mã giao dịch và thời điểm chuyển thuộc HTTP thật.
