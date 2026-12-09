# Công khai bill chuyển khoản gốc — kế hoạch triển khai

> Với agent thực thi, dùng skill `superpowers:executing-plans` hoặc `superpowers:subagent-driven-development` theo phương thức An chọn. Đánh dấu từng bước sau khi kiểm chứng.

**Mục tiêu.** Khách xem được chứng từ gốc của khoản góp đã ghi nhận trên dự án công khai. Chủ dự án xác nhận khoản góp mà không cần tạo ảnh thứ hai.

**Kiến trúc.** Lịch sử công khai trả metadata của ảnh đã lưu. Các endpoint đọc ảnh xác minh lại trạng thái dự án và khoản góp ở mỗi request. Ảnh của người góp và ảnh chủ tự góp tiếp tục nằm trong hai bảng PostgreSQL hiện có.

**Thành phần.** Express và Zod cho route/schema, Drizzle và PostgreSQL/PGlite cho truy vấn, React và HTTP/mock adapter hiện hữu cho giao diện, Node test runner và Playwright cho kiểm chứng. Nhánh `An_PublicTransferProof` tách từ `main` tại `058adab`. Ticket liên quan là [SCRUM-51](https://phaman0301.atlassian.net/browse/SCRUM-51) và [SCRUM-52](https://phaman0301.atlassian.net/browse/SCRUM-52), cùng luồng xác nhận [SCRUM-47](https://phaman0301.atlassian.net/browse/SCRUM-47).

**Trạng thái.** An đã duyệt và yêu cầu triển khai. BE và FE đã tích hợp trên nhánh này, chưa phát hành.

## Phạm vi An đã chốt

| Tình huống | Kết quả |
| --- | --- |
| Người góp gửi bill | Khoản chờ đối soát. Bill của khoản này chỉ người gửi và chủ dự án đọc được. |
| Chủ yêu cầu bổ sung và người góp nộp lại | Giữ các lần nộp trong hồ sơ đối soát. Sau khi xác nhận, chỉ bill của lần nộp cuối được công khai. |
| Chủ xác nhận khoản góp | Khách xem bill gốc đã lưu khi dự án công khai. Bỏ công cụ tô đen, bước tải bản che và ô xác nhận công khai. |
| Khoản đã xác nhận trước bản cập nhật | Áp dụng cùng quy tắc. Khoản từng hiện bản che chuyển sang bill gốc. |
| Góp ẩn danh | Lịch sử giữ nhãn `Nhà hảo tâm ẩn danh`. Bill gốc vẫn công khai sau xác nhận. Form nộp bill giữ nội dung hiện tại. |
| Chủ tự góp tiền | Nếu có bill, khách xem được ngay sau khi khoản góp được ghi nhận trên dự án công khai. |
| Lịch sử góp tiền | Hiện nút `Xem bill chuyển khoản` ở dòng có ảnh. Dòng thiếu ảnh vẫn hiện thông tin khoản góp. |

Hóa đơn chi thuộc luồng riêng. Giữ chính sách đọc file, API và giao diện ghi chi hiện hành. Giữ kiểu file upload JPEG/PNG/WebP và giới hạn 3 MiB của bill. Giữ số dư, điều kiện xác nhận, giới hạn nộp lại, idempotency, cảnh báo trùng và thông báo SSE hiện hành.

## Đề xuất kỹ thuật chờ duyệt

- Bill của người góp tiếp tục lưu tại `files.data`. Dùng `contribution_proofs.original_file_id` của bản ghi có `submission_no` lớn nhất trong đúng khoản và dự án. Số lần nộp do backend cấp nên dùng được cả khi hai timestamp bằng nhau. `latestProofFileId` là UUID của file qua quan hệ này. Nếu liên kết file không hợp lệ, lịch sử trả `publicImage: null`.
- Bill chủ tự góp tiếp tục nằm ở `owner_contribution_proofs.data`. Khóa `contribution_id` định danh ảnh. Đọc từ bảng này qua một endpoint riêng để giữ `GET /api/files/{id}` dành cho ID thật trong bảng `files`. Một khóa công khai không được dùng để tra cứu chéo hai bảng.
- Dùng `isPublicProject` hiện có cho cả lịch sử và hai đường đọc ảnh. Dự án công khai có trạng thái `published`, `in_progress`, `completed` hoặc `cancelled`, đồng thời chưa ẩn và chưa xóa. Khi ẩn, khách nhận 404 kể cả khi có ID ảnh từ trước. Khi mở lại, ảnh đủ điều kiện hiện lại. Giữ quyền xem bill gốc riêng tư của người góp và chủ ở dự án bị ẩn nếu dự án còn tra được như hiện tại.
- `confirmedAt` lấy từ khoản góp, sau đó tra audit xác nhận đúng khoản/dự án. Với khoản cũ thiếu cả hai nguồn, trả `null`, xếp sau các dòng có ngày và để trống mốc giờ trên UI. Khoản chủ tự góp dùng `createdAt` vì phát sinh trực tiếp ở trạng thái `confirmed`. Sắp theo thời điểm mới nhất, dùng ID tăng dần khi bằng nhau.
- Giữ nguyên dữ liệu và bảng của bản che cũ để bảo toàn lịch sử. API công khai ngừng phục vụ bản che qua link cũ. Giữ quyền đọc bản lưu cho chủ dự án như hiện hành. Bỏ các đường ghi bản che, trường ảnh che trong DTO đối soát và các nhánh xử lý thừa. Không cần migration, backfill hay upload lại. Giữ `sharp` vì luồng chủ tự góp dùng để kiểm tra ảnh đọc được.
- Sử dụng metadata và byte thật đã lưu, giữ MIME, dùng tên công khai chung `bill-chuyen-khoan.jpg`, `bill-chuyen-khoan.png` hoặc `bill-chuyen-khoan.webp` dựa vào MIME. Tên tệp riêng trong phần đối soát vẫn dùng tên đã lưu. Tách tên hiển thị khỏi nội dung ảnh. Tải blob theo lần mở và giải phóng URL khi đóng, để mỗi lần mở bill công khai đều kiểm quyền qua BE.

## Hợp đồng API mục tiêu

### DTO và schema

| Kiểu | Field và quy tắc |
| --- | --- |
| `MoneyHistoryItem` | `id` UUID khoản góp, `donorName` string, `amountVnd` số nguyên dương VND, `needLabel` string, `confirmedAt` ISO 8601 hoặc null, `publicImage` bắt buộc kiểu `FileMeta \| null`. `source` tùy chọn, giá trị `owner_declared` dành cho chủ tự góp. |
| `FileMeta` dùng trong lịch sử | Bắt buộc `id` UUID, `name` string, `mime` là `image/jpeg`, `image/png` hoặc `image/webp`, `size` số nguyên dương tính bằng byte. `id` là ID bảng `files` với khoản người góp và ID khoản góp với `source: "owner_declared"`. `size` của bill chủ tự góp lấy bằng `octet_length(data)`, chỉ lấy kết quả số khi tải lịch sử. |
| `MoneyActionInput` | Nhánh confirm là strict object `{ action: "confirm" }`. Bỏ `publicImageFileId`, `redactionConfirmed`. Các action còn lại giữ schema của chúng. |
| `MoneyContribution` | DTO riêng cho chủ/người góp giữ `proofs[].image`, trạng thái, lý do và cờ trùng. Bỏ `publicImage` cũ, FE lấy metadata công khai từ `MoneyHistoryItem`. |

### Endpoint, kết quả và lỗi

| Endpoint | Request và quyền | Response |
| --- | --- | --- |
| `PATCH /api/money-contributions/{id}` | UUID khoản, Bearer của chủ, JSON `{"action":"confirm"}`. Giữ điều kiện khoản `submitted` và quy tắc xác nhận hiện hành. | `200 MoneyContribution` với `status: "confirmed"`. `400 BAD_REQUEST` cho body sai schema, gồm trường che cũ. Giữ lỗi xác thực, quyền, `404 MONEY_CONTRIBUTION_NOT_FOUND`, `409 MONEY_CONTRIBUTION_NOT_SUBMITTED` và các lỗi nghiệp vụ sẵn có. |
| `GET /api/projects/{id}/money-history` | UUID dự án, không có body. Khách và mọi vai đọc trên dự án công khai. | `200 MoneyHistoryItem[]`, có thể là `[]`, `Cache-Control: no-store`. `404 PROJECT_NOT_FOUND` nếu UUID sai, dự án không tồn tại hoặc không công khai. |
| `GET /api/files/{id}` | UUID file, không có body, chấp nhận khách hoặc Bearer. | `200` byte ảnh khi đọc được. `404 FILE_NOT_FOUND` nếu ID sai, ảnh không tồn tại hoặc ngoài quyền. Hóa đơn chi vẫn đi qua cùng route theo chính sách cũ. |
| `GET /api/owner-contributions/{id}/proof` | UUID khoản chủ tự góp, không có body. Cho khách và mọi vai nếu đó là khoản tự khai đã xác nhận, thuộc hạng mục tiền VND của chính dự án công khai và có ảnh. | `200` byte ảnh, `404 FILE_NOT_FOUND` cho UUID sai, thiếu ảnh, khoản khác loại, sai trạng thái hoặc dự án không công khai. |
| `POST /api/money-contributions/{id}/public-image` | Route bỏ khỏi luồng mới. | `404 NOT_FOUND` theo middleware chung sau khi gỡ route. |

Hai route trả byte cùng dùng header `Content-Type` theo MIME, `Content-Disposition: inline`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` và CSP có `sandbox`. Giữ thuật toán encode tên trong header của route hiện có. Đọc quyền và byte cùng transaction `repeatable read`.

### Ma trận quyền đọc ảnh

| Ảnh | Chủ dự án | Người góp ảnh | Khách và mọi vai khác |
| --- | --- | --- | --- |
| Bill gốc lần cuối, khoản xác nhận, dự án công khai | 200 | 200 | 200 |
| Bill gốc lần cũ của khoản xác nhận, dự án công khai | 200 | 200 | 404 |
| Bill gốc của khoản `submitted`, `needs_info`, `rejected`, `withdrawn` | 200 theo quyền riêng hiện có | 200 theo quyền riêng hiện có | 404 |
| Bill gốc của người góp trên dự án ẩn hoặc chưa công khai | Theo quyền riêng hiện có | Theo quyền riêng hiện có | 404 |
| Bill gốc của người góp trên dự án đã xóa | 404 | 404 | 404 |
| Bill chủ tự khai, đủ điều kiện công khai | 200 | 200 như khách | 200 |
| Bill chủ tự khai trên dự án không công khai hoặc thiếu điều kiện | 404 ở route công khai mới | 404 | 404 |
| Bản che lưu từ luồng cũ | Theo quyền riêng hiện có | 404 nếu không phải chủ | 404 |

### Ví dụ tích hợp

```http
PATCH /api/money-contributions/4d814ca5-bd35-4b25-8042-ad806d8deb69
Content-Type: application/json
Authorization: Bearer <owner-token>

{"action":"confirm"}
```

Sau xác nhận, response là DTO đối soát `MoneyContribution` với `status: "confirmed"`. Ví dụ dưới đây là response riêng của `GET /api/projects/{id}/money-history`.

```json
[
  {
    "id": "4d814ca5-bd35-4b25-8042-ad806d8deb69",
    "donorName": "Nhà hảo tâm ẩn danh",
    "amountVnd": 150000,
    "needLabel": "Mua sách",
    "confirmedAt": "2026-12-09T04:25:00.000Z",
    "publicImage": {
      "id": "19a15dfb-2ff2-454b-9392-81becef443ef",
      "name": "bill-chuyen-khoan.png",
      "mime": "image/png",
      "size": 12210
    }
  },
  {
    "id": "a6cbc4ad-d1a5-4800-b2ef-04eaf8ee15a9",
    "source": "owner_declared",
    "donorName": "Chủ dự án",
    "amountVnd": 100000,
    "needLabel": "Mua sách",
    "confirmedAt": "2026-12-09T04:00:00.000Z",
    "publicImage": {
      "id": "a6cbc4ad-d1a5-4800-b2ef-04eaf8ee15a9",
      "name": "bill-chuyen-khoan.webp",
      "mime": "image/webp",
      "size": 8050
    }
  },
  {
    "id": "5aeec006-0567-46c4-9109-46aecf1abb2f",
    "donorName": "Người góp cũ",
    "amountVnd": 50000,
    "needLabel": "Mua sách",
    "confirmedAt": null,
    "publicImage": null
  }
]
```

Với ví dụ trên, FE gọi `GET /api/files/19a15dfb-2ff2-454b-9392-81becef443ef` và `GET /api/owner-contributions/a6cbc4ad-d1a5-4800-b2ef-04eaf8ee15a9/proof` khi bấm hai nút tương ứng. Dòng thứ ba không có nút. Không dùng tên gốc trong response lịch sử.

## Thứ tự triển khai và kiểm chứng

### 1. Chốt contract và chuẩn bị ca hồi quy

- [x] Sau khi An duyệt, đồng bộ `packages/domain/src/money.ts`, `be/src/modules/contributions/money-contributions.schema.ts` và mục SCRUM-47/51 cùng giai đoạn 2 trong `docs/api-contract.md`. Rà các caller theo `MoneyContribution`, `MoneyHistoryItem`, `publicImageFileId`, `redactionConfirmed`, `uploadPublicImage`. Xác nhận `source` là discriminator của đường đọc ảnh.
- [x] Trong `be/tests/integration/money-history.test.ts`, thay bộ ca công khai ảnh che bằng kiểm chứng bill gốc theo ma trận quyền. Tạo fixture của dữ liệu trước cập nhật bằng cách seed bản che cũ và khoản đã xác nhận. Giữ riêng fixture không có bill, thiếu timestamp/audit và có audit khôi phục ngày.
- [x] Trong `money-actions.test.ts`, `money-reconciliation.test.ts` và `api.test.ts`, cập nhật kỳ vọng DTO đối soát và lịch sử. Giữ các kiểm tra audit, SSE, idempotency, xác nhận lặp, tổng thu, khoản chủ tự góp và giới hạn hạng mục.
- [x] Chạy các ca đích để thấy sai khác hiện hành trước khi viết BE. Dùng fixture PGlite và HTTP test có sẵn. Không trỏ test vào Supabase deploy.

### 2. Đọc bill gốc của người góp

- [x] `be/src/modules/contributions/money-history.repository.ts` chọn proof có `submission_no` lớn nhất theo `project_id` và `contribution_id`, dùng left join để giữ dòng thiếu ảnh. Trả metadata từ file có purpose `money_proof_original`, so khớp cả dự án. Giữ logic mốc ngày và quy tắc xếp ở trên. Chia sẻ điều kiện chọn proof cuối với truy vấn quyền đọc để tránh lịch sử hiện một ảnh nhưng endpoint lại chỉ mở ảnh khác.
- [x] `be/src/modules/transparency/transparency.repository.ts` bổ sung `proofStatus` và `latestProofFileId` cho `findFile(exec, id)`. `be/src/modules/transparency/transparency.service.ts` sửa `readReceipt(deps, id, user)` để mở công khai đúng bill cuối của khoản `confirmed`, kiểm `isPublicProject` cùng đường đọc lịch sử. Giữ nhánh quyền riêng hiện có và nhánh hóa đơn chi. Giới hạn file ảnh che cũ theo ma trận.
- [x] `be/src/modules/contributions/money-contributions.service.ts` chuyển `listMoneyHistory` sang cùng rule dự án công khai. Giữ kiểm khóa dự án/khoản/hạng mục và transaction xác nhận. Không ghi file trong bước confirm, việc công khai suy ra từ bản ghi đã commit.
- [x] Kiểm byte trả về bằng so sánh với fixture ảnh gốc của lần cuối, gồm ảnh của khoản ẩn danh và khoản cũ từng có bản che. Kiểm khách truy cập trực tiếp ID của ảnh chưa duyệt, bill cũ và bản che cũ đều 404. Ẩn dự án rồi gọi lại cùng ID, mở ẩn và kiểm lại. Kiểm quyền chủ/người góp và ca xóa dự án. Chạy thêm `expense-receipt-access.test.ts`.

### 3. Đọc bill của chủ tự góp

- [x] `money-history.repository.ts` nối `ownerContributionProofs` với khoản chủ tự khai. Dùng cùng điều kiện `ownerDeclarationKey` có giá trị, `status = confirmed`, hạng mục `money/VND` và cùng dự án ở lịch sử lẫn đường đọc ảnh. Giữ chống trùng với nguồn `money_contributions` nếu có bản ghi cùng ID và dự án.
- [x] `be/src/modules/contributions/owner-contributions.ts` thêm handler đọc chứng từ công khai và giữ `readOwnerProof` hiện tại cho parser upload. `contributions.route.ts` đăng ký `GET /api/owner-contributions/:id/proof` với validator trả `FILE_NOT_FOUND`. Đọc metadata/quyền trước rồi lấy bytes cùng transaction. Dùng `contributionId` làm ID route, dùng `mime` để chọn phần mở rộng. Trích cách trả byte và header từ `transparency.controller.ts` sang hàm dùng chung nhỏ khi có hai caller.
- [x] Kiểm POST ghi khoản chủ tự góp rồi GET lịch sử và lấy byte bằng phiên khách ngay sau commit. Kiểm khoản chủ tự góp cũ đã có ảnh; từng ca thiếu ảnh, khoản đồ, khoản không có dấu tự khai, dự án ẩn/xóa và ID sai trả 404 ở route ảnh. Kiểm gửi lại cùng idempotency key giữ một khoản và một ảnh.

### 4. Gỡ luồng ảnh che và nối FE thật/mock

- [x] Gỡ route upload ảnh che, Zod refinements và hàm chuẩn hóa/draft/publish chỉ dành cho luồng đó trong `money-contributions.route.ts`, `money-contributions.schema.ts`, `money-contributions.service.ts`, `money-contributions.upload.ts` và `money-history.repository.ts`. Rà query DTO riêng trong `money-contributions.repository.ts`. Giữ dữ liệu ảnh che và cấu trúc DB. Kiểm strict confirm từ chối trường cũ với 400, request chuẩn vẫn xác nhận đúng một lần.
- [x] `fe/src/libs/api/contracts.ts`, `index.ts`, `http/money.ts` và mock exports dùng `getOwnerContributionProof(id, mode?): Promise<Blob>` cho route mới, giữ `getFile` cho file thường. Gỡ `uploadPublicImage`. Trong `mock/money.ts`, `mock/contributions.ts`, `mock/transparency.ts` và chỗ lưu mock, nối ảnh đúng khoản, đồng bộ kiểm trạng thái, dự án và file mới nhất. Giữ byte của bill chủ tự góp qua mock store ảnh hiện có hoặc kho Blob demo tương đương, tương thích bản ghi demo cũ thiếu ảnh.
- [x] `ReconcileQueue.tsx` giữ preview bill gốc và thao tác xác nhận `{ action: "confirm" }`. Bỏ canvas, checkbox và công đoạn upload che. Gỡ `RedactCanvas.tsx` sau khi rà hết caller. Giữ các tiện ích nén ảnh dùng chung với form upload.
- [x] `MoneyHistory.tsx` render nút theo `publicImage`, chọn loader theo `source`. Mở rộng `ReceiptPreview.tsx` để nhận loader tùy chọn, giữ API mặc định cho các màn khác. `useLoad.reload()` giữ trang và tab trong lúc tải. Truyền snapshot `project` hiện có từ `ProjectDetailPage.tsx` vào `MoneyHistory` và dùng nó làm dependency cho lần fetch mới sau xác nhận/tự góp. Hủy cập nhật state từ request cũ khi snapshot đổi. Bỏ mốc giờ ở Timeline nếu `confirmedAt` là null. Giữ cách hiển thị ngày của các caller có thời điểm.
- [x] Kiểm mock và Playwright trong `fe/tests/mock-api.test.ts` và `fe/e2e/project-flow.spec.ts` hoặc file E2E góp tiền phù hợp. Ca chính gồm chủ xác nhận không qua canvas, khách bấm mở đúng ảnh, khoản chủ tự góp có nút ngay sau khi tải lại dữ liệu và dòng thiếu ảnh không tạo nút. Kiểm mở ảnh thất bại vẫn hiển thị lỗi, các đường tải hóa đơn chi giữ hành vi cũ.

### 5. Đối chiếu trước khi bàn giao

- [x] Chạy `node --test be/tests/integration/money-history.test.ts be/tests/integration/money-actions.test.ts be/tests/integration/money-reconciliation.test.ts be/tests/integration/expense-receipt-access.test.ts`, rồi `npm.cmd test`, `npm.cmd run typecheck` và `npm.cmd run build`. Chạy ca Playwright đã thêm qua `npm.cmd run test:e2e -- project-flow.spec.ts` với cấu hình local cô lập. Ghi số ca, lỗi nếu có và phần đã kiểm bằng browser.
- [x] Cập nhật `docs/api-contract.md` theo route, schema, DTO và caller thực tế, ghi trạng thái sẵn sàng tích hợp ở giai đoạn 2. Chuẩn bị phát hành FE/BE cùng đợt vì FE cũ còn có thể gọi route upload ảnh che và FE mới cần route đọc ảnh của chủ. Kiểm trên môi trường thử trước khi phát hành bản thật.
- [x] Bổ sung kết quả triển khai và kiểm chứng thực tế vào mục công khai bill trong `AI_USAGE.md`. Sau lần chỉnh sửa cuối, chạy `graphify update .` từ gốc worktree và kiểm kết quả. Rà `git diff --check`, phạm vi thay đổi và các mục đã đánh dấu.


## Kết quả kiểm chứng

- Ca hồi quy được chạy trước khi sửa BE. Xác nhận bằng field ảnh che cũ trả `422 INVALID_PUBLIC_IMAGE` thay vì `400 BAD_REQUEST` theo contract đích.
- `npm.cmd test` đạt 435/435 (85 domain, 303 backend, 47 frontend). Chạy lại ca tích hợp lịch sử sau khi bổ sung kiểm tra link ảnh che cũ và tên tệp trên response, đạt 1/1.
- `npm.cmd run typecheck` và build production Next.js đã qua. Lượt build thường bị môi trường chặn kết nối Google Fonts. Lượt build có kết nối đã biên dịch và tạo đủ 21 trang.
- Hai ca Playwright trên Chrome qua với PGlite cô lập. Ca người góp đi từ nộp bill đến yêu cầu bổ sung, nộp lại, xác nhận và so sánh byte ảnh lần cuối trong phiên khách. Ca chủ tự góp mở được bill của chủ và hóa đơn chi trong phiên khách. Dòng không có ảnh được kiểm ở HTTP fixture bằng `publicImage: null` và đối chiếu điều kiện render của FE.
- Rà soát cuối nhánh xác định ba màn gửi lại bill, đối soát và lịch sử phải cùng dùng HTTP. Đã bật màn quản lý khoản góp hiện hữu trên HTTP để người góp xử lý yêu cầu bổ sung từ màn đối soát. Dòng hướng dẫn cũ khẳng định bill gốc luôn riêng tư được gỡ ở form nộp lại.
- Thử nghiệm chạy trên PGlite. Chưa chạy trên Supabase hoặc phát hành FE/BE.
