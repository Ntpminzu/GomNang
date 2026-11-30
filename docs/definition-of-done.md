# Definition of Done — GomNang

Dùng checklist này cùng tiêu chí nghiệm thu và phần kiểm chứng riêng trên ticket Jira trước khi chuyển ticket sang Done.

- [ ] Thay đổi đã được review. Gắn liên kết PR hoặc commit vào ticket để truy vết.
- [ ] Ghi kết quả kiểm thử các tiêu chí nghiệm thu áp dụng, gồm luồng chính, lỗi, quyền và chuyển trạng thái có liên quan. Ghi rõ môi trường kiểm chứng và đính kèm bằng chứng.
- [ ] Với thay đổi tích hợp BE/FE, cập nhật [API contract](api-contract.md) trong cùng thay đổi. Đối chiếu route, schema, DTO và caller; kiểm luồng tích hợp với contract đã chốt và ghi kết quả vào ticket.
- [ ] Với thay đổi dữ liệu, kiểm dữ liệu tạo mới và dữ liệu có sẵn. Với migration hoặc thao tác có thể chạy lại, kiểm kết quả khi chạy lại nếu áp dụng.
- [ ] Bằng chứng kiểm chứng riêng của ticket đã được ghi. Nếu còn tiêu chí chờ kiểm chứng, ghi rõ phần còn lại và giữ ticket ở trạng thái làm việc phù hợp.
