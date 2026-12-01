# Kiểm SCRUM-34 và SCRUM-36 bằng Postman

> **Duyệt trực tiếp.** Dùng review/AI với `expectedSubmissionNo` từ chi tiết xác minh. Giá trị là JSON number, hoặc JSON `null` cho hồ sơ legacy. Mở mẫu **Open verification dossier** để Postman điền lần nộp vào collection. [Quyết định mới](quyet-dinh-phan-quyen-va-xac-minh-2026-12-01.md).

Dùng BE cục bộ đã có migration `0021_verification_decisions` và bốn phiên thử nghiệm `ownerToken`, `verifierToken`, `otherVerifierToken`, `outsiderToken`. Hai phiên verifier thuộc hai người khác nhau và khác chủ dự án. `outsiderToken` là phiên người dùng thường ngoài dự án. Các request dưới đây dùng `{{baseUrl}}` và dữ liệu tài khoản giả.

## Tạo hồ sơ và kiểm quyền xem

1. Với `ownerToken`, tạo nháp bằng `POST /api/projects` có một nhu cầu tiền rồi lưu `id` thành `projectId`. Có thể dùng nháp đã có và chỉnh ngày bắt đầu phù hợp với ngày kiểm. Mẫu payload và mã ngân hàng nằm trong [contract nháp](api-contract.md#contract-2224-đã-triển-khai-kiểm-chứng-local).
2. Với `ownerToken`, gọi `POST /api/projects/{{projectId}}/submit`. Kỳ vọng `200`, `status` là `pending_verification`.
3. Với `verifierToken`, gọi `GET /api/projects/{{projectId}}?view=verification`. Kỳ vọng `200`, có `payout`, `payoutBankName`, `submissionHistory.activeSubmissionNo = 1`, lần đầu có `status: "pending"` và `decision: null`. Kiểm `Cache-Control: no-store`.
4. Dùng `outsiderToken` gọi `GET /api/projects/{{projectId}}/submissions`. Kỳ vọng `404 PROJECT_NOT_FOUND`. Bỏ token nhận `401 AUTH_REQUIRED`.
5. Kiểm `POST /api/projects` bằng `verifierToken` trả `403 USER_ROLE_REQUIRED`. Để thử xung đột lợi ích, dùng fixture DB thử nghiệm có hồ sơ đang chờ mang cùng ID chủ và Verifier. Phiên đó gọi GET thường nhận `200`. Gọi GET với `?view=verification`, POST `/review` hoặc POST `/ai-assessment` với body hợp lệ nhận `403 CONFLICT_OF_INTEREST`.

## Trả lại, sửa và duyệt lần nộp mới

1. Dùng `verifierToken` gọi `POST /api/projects/{{projectId}}/review`.

   ```json
   { "decision": "reject", "reason": "Bổ sung giờ phát cơm.", "expectedSubmissionNo": 1 }
   ```

   Kỳ vọng `200` với `status: "draft"` và `accessLost: true`. GET chi tiết và `/submissions` với `otherVerifierToken` nhận `404`. Gửi lại POST `/review` hoặc POST `/ai-assessment` với phiên này nhận `409 PROJECT_NOT_PENDING` chỉ có lỗi.

2. Dùng `ownerToken` gọi `GET /api/projects/{{projectId}}/submissions`. Kỳ vọng `items[0].status = "rejected"`, đúng lý do, người xử lý và tài khoản lúc nộp. Sửa nháp qua `PUT /api/projects/{{projectId}}` bằng body đầy đủ, đổi `payout.accountNumber` sang một chuỗi giả có số 0 đầu. Gửi lại qua `/submit`.
3. Dùng `otherVerifierToken` mở GET xác minh, đọc `activeSubmissionNo = 2`. Gửi POST `/review` với `{"decision":"approve","expectedSubmissionNo":1}` và kiểm `409 SUBMISSION_CHANGED`. Đổi giá trị sang `2`, gửi lại và kiểm `200`, `status: "published"`.
4. Với `verifierToken`, gọi `/submissions` sau công khai. Kỳ vọng hai phần tử theo thứ tự `[2, 1]`, trạng thái `["approved", "rejected"]`, mỗi phần tử giữ số tài khoản và quyết định của lần đó. `activeSubmissionNo` là `null`. Dùng `ownerToken` kiểm cùng lịch sử.

Nếu có nháp cũ chỉ còn `rejection_reason`, chủ dự án sẽ nhận `items: []` và `legacyRejectionReason` chứa lý do để hiển thị banner. Đối chiếu quyền và các trường đầy đủ tại [API contract](api-contract.md#scrum-3436-và-fe-3537--hồ-sơ-xác-minh-và-lịch-sử-nộp).
