# Rà soát SCRUM-38, 32, 39, 43 và 45

Tài liệu này ghi bằng chứng trên nhánh ticket cũ `An_feature_scrum45`. Chức năng đã được kiểm lại với hàng chờ chung và quy tắc mới trên nhánh tích hợp. [Bảng tiến độ và kết quả kiểm mới](../superpowers/plans/2026-12-01-phan-quyen-va-duyet-truc-tiep.md#bảng-theo-dõi-triển-khai)

Rà từ `9440ff0` đến bản triển khai SCRUM-45 `3276e01`. Hai subagent rà quyền, dữ liệu cũ, khóa giao dịch và các điểm giao giữa ticket. Các sửa đổi sau rà nằm trong commit tiếp theo trên `An_feature_scrum45`.

| Ticket | Sửa ở đâu | Vì sao sửa |
|---|---|---|
| 38 | [Service xác minh](../../be/src/modules/verification/verification.service.ts), [mock](../../fe/src/libs/api/mock/verification.ts), [trang dự án](../../fe/src/presentation/modules/projects/pages/ProjectDetailPage.tsx) | Kiểm lượt giữ trước lý do trả. Đổi lần nộp hoặc ID lượt sẽ đặt lại checklist và lý do trong form. Mock áp cùng quyền đọc lịch sử để giới hạn tài khoản trong bản chụp cho chủ và verifier đủ điều kiện. |
| 32 | [Service đề nghị sửa](../../be/src/modules/projects/project-changes.service.ts), [repo tài khoản](../../be/src/modules/projects/project-payout.repository.ts) | Đổi tên hàm giữ khóa để người đọc biết nó dùng `FOR UPDATE`. So bản trước với dữ liệu mới nhất trước khi xét thay đổi rỗng. Kiểm nguồn duyệt và giá trị tài khoản khi đọc để bản ghi tham chiếu một đề nghị bị trả không thể mở hướng dẫn. |
| 39 | [Service đóng góp](../../be/src/modules/contributions/contributions.service.ts), [sidebar](../../fe/src/presentation/modules/projects/components/ProjectSidebar.tsx) | Route cam kết tiền cũ xét vòng đời trước khi hướng sang form bill. Chủ dự án chỉ thấy thao tác phù hợp. Bỏ nội dung gắn việc nhận tiền với thủ quỹ cũ. |
| 43 | [Quy tắc chuyển khoản](../../packages/domain/src/money-transfer.ts), [thẻ hướng dẫn](../../fe/src/presentation/modules/contributions/components/TransferInstructions.tsx), [độ phủ nhu cầu](../../packages/domain/src/catalog.ts) | BE và mock dùng chung điều kiện và lý do. Thẻ tải lại dữ liệu khi mở trước khi hiện tài khoản. Tiến độ của hạng mục tiền dựa trên số đã xác nhận để trang chi tiết và danh sách hiển thị thống nhất. |
| 45 | [Repo khai tiền](../../be/src/modules/contributions/money-contributions.repository.ts), [service dự án](../../be/src/modules/projects/projects.service.ts), [dashboard](../../packages/domain/src/dashboard.ts), [repo admin](../../be/src/modules/admin/admin.projects.repository.ts) | Giữ nguyên biên nhận sau khi chuẩn hóa UUID. Chỉ cập nhật cờ trùng ở những dòng chưa được đánh dấu. Khoản chờ xuất hiện trong số cần đối soát của chủ/admin và chặn chốt sổ ngay dưới khóa dự án. |

Bỏ import dư ở repository đóng góp và hai adapter mock để thấy rõ phụ thuộc lúc đọc luồng.

## Kiểm chứng tại máy

- `npm test` qua 311/311 ca trên domain, BE và FE. `npm run typecheck` và build production của FE qua.
- Playwright qua 13/14 ca trong lượt chạy chung. Ca còn lại sửa locator để kiểm đúng banner trả hồ sơ, vì lý do cũng hiển thị trong lịch sử. Lần chạy riêng đầu tiên quá thời gian ở trang đăng nhập. Lần chạy riêng tiếp theo qua toàn bộ ca trả và nộp lại.
- Các ca trình duyệt đã chạy gồm nhận, nhả và nhận lại lượt xác minh, sao chép số tài khoản, gửi bill trên màn 375 px, và giữ kết nối cập nhật đóng góp qua nhiều vòng làm mới.

## Phạm vi bàn giao

Năm nhánh dựa lần lượt lên commit của ticket trước. Commit rà soát ở ngọn nhánh SCRUM-45. Mỗi kế hoạch ghi nhánh, bằng chứng kiểm và phần chờ Khanh/An nghiệm thu. SCRUM-47 tiếp nhận phần chủ xem hàng chờ và xác nhận tiền, SCRUM-49 phụ trách bổ sung/rút, SCRUM-51 phụ trách lịch sử công khai.
