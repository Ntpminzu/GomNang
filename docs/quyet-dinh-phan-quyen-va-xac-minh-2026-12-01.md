# Phân quyền tài khoản và hàng chờ xác minh

Tài liệu ghi yêu cầu mục tiêu đã chốt ngày 01/12/2026. Mẫu API và triển khai cần được An duyệt kế hoạch chi tiết trước khi sửa code.

## Quyết định nghiệp vụ

- Chỉ tài khoản User được tạo, điều hành và tham gia dự án. Khi thực hiện thao tác của chủ dự án hoặc người góp, User phải có quyền trên bản ghi tương ứng.
- Verifier đủ điều kiện xem hàng chờ chung và duyệt hoặc trả trực tiếp hồ sơ đang Chờ xác minh. Kiểm xung đột lợi ích và đúng lần nộp. Mỗi lần nộp chỉ ghi một quyết định. Quyết định đầu tiên được lưu thành công có hiệu lực.
- Admin quản lý tài khoản và dự án. Cấp Verifier tạo tài khoản riêng theo luồng hiện có. Admin thực hiện ẩn/khôi phục, xử lý báo cáo và tra nhật ký theo quyền quản trị. Việc quyết định hồ sơ thuộc Verifier.
- Chấm dứt phạm vi C9b về nhận, nhả, hết hạn 24 giờ và giao lại hồ sơ. Ràng buộc quyền dùng AI/Agent chuyển sang quyền trên hồ sơ của Verifier tại thời điểm truy cập. AI/Agent hỗ trợ đánh giá, tra cứu và soạn nháp.
- Kiểm quyền trên API và dùng quyền từ API khi hiển thị thao tác. Quyền đọc công khai và phạm vi dữ liệu riêng tiếp tục áp dụng theo contract từng chức năng.

Chủ dự án được ghi khoản tự đóng góp bằng tiền, hiện vật hoặc công sức với nguồn “chủ tự khai”. Tiền đã đưa vào quỹ tăng tổng thu và tiến độ một lần. Hiện vật/công sức tăng thực nhận khi ghi đã bàn giao/hoàn thành. Chủ phải đính kèm ảnh chứng từ khi tự góp tiền. Hiện vật và công sức được ghi nhận khi không có ảnh. Khoản tự khai không vào hàng chờ đối soát của chủ.

## Nội dung cần thống nhất trước khi triển khai

- Rà môi trường đã áp migration 0022, lịch sử giao hồ sơ và dữ liệu cũ có tài khoản Admin/Verifier đứng tên dự án hoặc có khoản góp đang mở.
- Cơ chế xung đột hiện hành dựa vào ID tài khoản. Nhận diện hai tài khoản của cùng người là quyết định nghiệp vụ riêng.
- An duyệt kế hoạch file/hàm, DTO, lỗi, cách cập nhật nhánh phụ thuộc và kiểm thử trước khi sửa logic.

Đối chiếu [API contract](api-contract.md), [Jira SCRUM-7](https://phaman0301.atlassian.net/browse/SCRUM-7), [SCRUM-38](https://phaman0301.atlassian.net/browse/SCRUM-38) và [SCRUM-80](https://phaman0301.atlassian.net/browse/SCRUM-80).

[Bản SRS cập nhật](GomNang_SRS_v2.0_phan-quyen-2026-12-01.docx) · [Bảng mô tả chức năng cập nhật](GomNang_Bang_Mo_Ta_Chuc_Nang_v0.3_phan-quyen-2026-12-01.docx).
