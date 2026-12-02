# Postman · SCRUM-32

Chuẩn bị phiên chủ, verifier khác chủ và một người góp. Dùng dự án đang công khai với hạng mục còn nhận và ghi lại ID hạng mục từ chi tiết. Chạy local với migration 0023 và 0024.

1. Chủ gọi POST `/api/projects/{id}/change-requests`. Body mẫu `{"needItems":[{"id":"ec1fbac2-f6f0-4e91-8161-a5339a9e5b88","targetQty":60}]}` dùng ID hạng mục thật. Kiểm 201, ID đề nghị, `before` và `proposed`. GET dự án công khai vẫn trả chỉ tiêu cũ. Gửi yêu cầu thứ hai nhận 409.
2. Verifier gọi GET `/api/verification-change-requests?status=pending` rồi GET `/api/projects/{id}/change-requests/{requestId}`. Người góp thử cùng URL nhận 404. Chủ thử tự duyệt nhận 403 `CONFLICT_OF_INTEREST`.
3. Verifier thử `{"decision":"reject"}` ở POST `/api/projects/{id}/change-requests/{requestId}/review` và nhận 422. Gửi lại có lý do. Chủ đọc danh sách qua GET `/api/projects/{id}/change-requests` để kiểm lý do. Kiểm tiếp yêu cầu khác với `{"decision":"approve"}` và đối chiếu chỉ tiêu, ID nhu cầu, số thực nhận.
4. Chủ đổi tài khoản giả qua `{"payout":{"bankCode":"VCB","accountName":"CHU DU AN","accountNumber":"00123456789"}}`. Kiểm ngân hàng và số tài khoản ở màn verifier. Sau khi duyệt, GET công khai trả thời điểm cho banner. Cùng tài khoản đã có nguồn duyệt và không đổi gì khác nhận 422 khi đề nghị lại.
5. Tạo yêu cầu mới và rút qua POST `/api/projects/{id}/change-requests/{requestId}/withdraw`, body `{}`. Thử duyệt yêu cầu đã rút nhận `409 CHANGE_REQUEST_NOT_PENDING`.
6. Dùng hạng mục hiện vật và gửi `{"goal":"  Sách  ","needItems":[{"id":"ec1fbac2-f6f0-4e91-8161-a5339a9e5b88","targetQty":10000001}]}`. Kiểm `201`, mục tiêu trong đề nghị là `Sách`. Thay ID bằng ID hạng mục tiền thì nhận `422 VALIDATION_FAILED` tại `error.details["needItems.0.targetQty"]`. Chạy mỗi ca với dự án chưa có đề nghị chờ.
7. Kiểm tiền đúng 10.000.000 và ngoài tiền đúng 9.007.199.254.740.991. Thêm 1 vào từng giới hạn thì nhận `422`. Gửi `targetQty` dưới dạng chuỗi thì nhận `400`. [API contract](api-contract.md#scrum-32--fe-33--đề-nghị-sửa-dự-án-công-khai)
