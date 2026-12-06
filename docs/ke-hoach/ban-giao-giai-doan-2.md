# Bàn giao GomNang — 06/12/2026

| Nhóm | Trạng thái | Cách nghiệm thu |
| --- | --- | --- |
| 1 · Hủy, sửa dự án, sổ chi | Đã push `40383af` | Hủy dự án đã nhận hiện vật; duyệt đề nghị sửa; ghi chi và mở chứng từ bằng phiên khách. |
| 2 · Quản trị tài khoản | Đã gộp với main của An (06/12), migration `0037` | Admin → **Quản lý tài khoản** → tìm/lọc (giữ trên URL) → **Xem chi tiết** → khóa rồi mở khóa có lý do. Người bị khóa bị đưa về màn đăng nhập với banner ở lần gọi API kế tiếp; mở khóa phải đăng nhập lại. |
| 3 · Báo cáo dự án | Đã gộp với main của An (06/12), migration `0037` | User chọn **Báo cáo dự án** trên dự án công khai không thuộc mình. Admin vào **Báo cáo dự án**, lọc trạng thái/loại, bỏ qua hoặc ẩn; người gửi theo dõi ở **Báo cáo của tôi**. |
| 4–5 · Agent User/Verifier | An phụ trách theo phân công | Nối Agent với quyền hiện tại, ID hội thoại và thống kê lượt chạy. |
| 6 · Hội thoại cá nhân | An đã làm trên main (`abf14c1`, migration `0036`) | Bản cục bộ của Khanh (lưu tùy chọn, tự xóa, `/me/conversations`) bị bỏ vì An chốt lại: User chỉ đọc lịch sử, hệ thống tự xóa sau 90 ngày. |
| 7 · Theo dõi AI | An đã làm phần chính trên main (`bc47c8b`, `abf14c1`) | Ticket 76/77 chốt lại: Admin mở chi tiết trực tiếp, không cần lý do và không ghi lượt mở, nên bỏ bản "mở có lý do" và trang **Lượt chạy AI** cục bộ. |

## Kiểm chứng cục bộ

- Build FE, typecheck BE/FE và bộ hồi quy domain/BE/FE đạt (chạy lại sau khi sửa các fixture dùng schema trước `0032`). Ca Playwright Chrome trên DB cô lập đạt: gửi báo cáo, xem lịch sử, tra tài khoản, mở hội thoại theo lý do và xóa hội thoại (390×844 và 1280×800).
- Tệp kiểm thử HTTP cô lập chạy lại thành công, gồm quyền quản trị, thu hồi phiên, báo cáo trùng, quyền sở hữu hội thoại, audit khi mở, xóa nội dung hết hạn và quyền tra lượt AI. Chưa nghiệm thu Agent, môi trường production hoặc migrate DB chung.

## Việc An cần làm khi tích hợp

1. Nhận diff Nhóm 2, 3, 6 và phần Nhóm 7 lên nhánh chung; kiểm tra thứ tự [migration](../../be/drizzle/) `0032`–`0035` trước khi triển khai. Chạy trên DB thử trước; chưa áp dụng lên DB chung hoặc production.
2. Chốt dữ liệu Agent theo [H6/H7](2026-12-03-nhom-3-6-7.md): ID lượt chạy, `conversationId` nếu có, vai trò, tên tool, thứ tự, thời điểm, độ trễ, kết quả `ok/denied/error` và mã lỗi. Không lưu đối số hay kết quả thô. Thêm lượt đánh giá và số liệu Agent vào đường đọc quản trị khi có dữ liệu thật; không tạo bước giả cho lượt cũ.
3. Kiểm flow Agent User/Verifier, mở trace bằng Admin, và kiểm hội thoại ngoài quyền/hết hạn trước khi đánh dấu Nhóm 7 hoàn tất.

Không có thông báo nào được gửi thay người dùng. Nhóm 2, 3 đã commit trên nhánh `feature/fe-scrum-group-1-3`; chưa áp migration `0037` lên DB chung hay production.
