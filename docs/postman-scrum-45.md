# Postman · SCRUM-45

Tạo request POST `/api/projects/{id}/money-contributions`. Dùng Bearer token của người góp và header `Idempotency-Key` là UUID. Trong Body chọn **form-data**:

| Key | Loại | Giá trị |
|---|---|---|
| `metadata` | Text | `{"needItemId":"948064e3-f401-4e26-af83-2b55f27c0188","amountVnd":250000}`. Dùng UUID hạng mục tiền đang mở của dự án thử. |
| `image` | File | Một ảnh bill thử JPEG, PNG hoặc WebP dưới 3 MiB. |

1. Gửi request. Kiểm 201, `status:"submitted"`, `submissionNo:1`. Gửi lại cùng key và bytes để nhận cùng ID. Đổi số tiền mà giữ key nhận 409 `IDEMPOTENCY_KEY_REUSED`.
2. Đặt key mới và gửi lại cùng bill. Vẫn nhận 201 và response riêng của chính người góp. Đối chiếu hash và cờ trùng trong DB local bằng fixture. GET chi tiết công khai giữ nguyên thực nhận và lịch sử.
3. Dùng chủ dự án để gửi cùng form. Kỳ vọng 403 `SELF_PLEDGE`. Dùng file rỗng, quá cỡ và PDF giả PNG để kiểm 400/413/415.
4. Với ID ảnh lấy từ fixture thử, GET `/api/files/{id}` chỉ người góp hoặc chủ dự án nhận 200. Người khác, admin không liên quan và khách nhận 404.
5. Admin ẩn dự án. Gửi POST hợp lệ nhận 409 `PROJECT_NOT_ACCEPTING`. GET dashboard riêng người đã tham gia có `availability:"unavailable"` trên dòng của chính mình. Người chưa có bản ghi tham gia không có dòng này.

[API contract](api-contract.md#scrum-45--fe-46--khai-tiền-và-gửi-ảnh-giao-dịch)
