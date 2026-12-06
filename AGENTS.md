# GomNang

## Graphify

- Khi cần tìm chức năng hoặc lần theo luồng code, chạy `graphify query` từ gốc repo với câu hỏi cụ thể về chức năng, route hoặc hàm liên quan. Dùng kết quả để khoanh vùng và mở các file cần xác minh. Nếu graph thiếu dữ liệu hoặc Graphify không chạy được, dùng `rg` trong phạm vi liên quan.
- Sau khi sửa code, tài liệu, cấu hình hoặc bất kỳ file nào trong repo, tự chạy `graphify update .` từ gốc repo sau lần chỉnh sửa cuối và trước khi báo hoàn tất. Kiểm tra kết quả lệnh và ghi rõ lỗi nếu graph chưa cập nhật được.

Trước khi triển khai chức năng, viết kế hoạch chi tiết để An duyệt. Mỗi kế hoạch giải thích dùng thành phần/thư viện hiện có nào và vì sao, luồng dữ liệu hoạt động ra sao, sửa/tạo ở file nào, trách nhiệm từng file/hàm và ý nghĩa/cách tính/cách sử dụng các biến chính. Kèm schema/DTO, ma trận quyền, ví dụ request/response, thứ tự làm và kiểm chứng. Phân biệt quyết định nghiệp vụ An đã chốt với đề xuất kỹ thuật còn chờ duyệt; không viết logic BE trước khi kế hoạch được duyệt.

Với mỗi nhóm chức năng, thống nhất và cập nhật schema request/response, DTO dùng chung và API contract trước khi triển khai logic BE. Rà các caller BE/FE và dữ liệu cũ để xác định tác động. Ghi rõ field, kiểu, tính bắt buộc, trạng thái, quyền, lỗi và ví dụ JSON trong contract. Chốt các chi tiết ảnh hưởng tích hợp của nhóm trước khi viết service/repository/controller. Khi hoàn tất nhóm, đối chiếu implementation với contract, ghi kết quả kiểm chứng và cập nhật tình trạng để FE biết phần sẵn sàng tích hợp.

Khi thực hiện chức năng thay đổi cách BE và FE tích hợp, cập nhật [docs/api-contract.md](docs/api-contract.md) trong cùng thay đổi. Gắn ticket Jira liên quan và ghi endpoint, quyền, request, response, lỗi và ví dụ mà FE cần. Đối chiếu tài liệu với route, schema, DTO và cách FE gọi. Ghi rõ các chi tiết còn cần thống nhất trong mục giai đoạn 2.

Khi dùng agent cho một thay đổi đáng kể, thêm một mục ngắn vào [AI_USAGE.md](AI_USAGE.md) trong cùng thay đổi. Ghi công cụ, yêu cầu chính, đóng góp của agent, phần con người quyết định hoặc chỉnh sửa và kết quả kiểm chứng thực tế. Gộp các bước của cùng một việc. Chỉ ghi những việc có giá trị cho báo cáo, như tính năng, bản sửa lỗi ảnh hưởng nghiệp vụ, quyết định kỹ thuật hoặc tài liệu dùng chung.
