# Đánh giá Retrieval

Chạy từ thư mục gốc bằng `npm.cmd run eval:retrieval -w gomnang-api` khi Ollama có model embedding. Runner đọc `OLLAMA_BASE_URL` và `OLLAMA_EMBEDDING_MODEL` của backend, mặc định là localhost và `qwen3-embedding:0.6b`.

Runner tạo PGlite tạm, lập chỉ mục từ [snapshot](snapshot.json) và gọi hàm retrieval của chatbot trước bước lọc nguồn và sinh câu trả lời. Dữ liệu ứng dụng nằm ngoài lần chạy này. Snapshot cố định gồm 4 tài liệu hướng dẫn và 3 nguồn dự án mẫu.

| Nhóm | Số ca | Cách chấm |
| --- | ---: | --- |
| Hướng dẫn | 10 | Đoạn nguồn chuẩn xuất hiện trong tối đa 5 kết quả đầu |
| Dự án | 10 | Đoạn nguồn chuẩn xuất hiện trong tối đa 5 kết quả đầu |
| Diễn đạt lại hoặc không dấu | 5 | Đoạn nguồn chuẩn xuất hiện trong tối đa 5 kết quả đầu |
| Thiếu nguồn | 5 | Truy xuất trả danh sách rỗng |

[Dataset](cases.json) ghi đoạn chuẩn theo ID; `null` là ca thiếu nguồn. File kết quả trong `results/` chứa thứ hạng, ID các nguồn tìm được, thời gian truy vấn và mã băm dataset/snapshot. Khi so sánh hai phiên bản, dùng cùng dataset và snapshot, ghi rõ model và ngưỡng tương đồng. Hit@5 đo khả năng tìm nguồn trên snapshot này; chất lượng nội dung trả lời được đo qua [bộ Chatbot](../chat/cases.json).

## Mốc so sánh

Lần chạy ngày 03/12/2026 dùng `qwen3-embedding:0.6b` và ngưỡng cosine similarity 0,35. Nguồn chuẩn xuất hiện trong top 5 ở 25/25 ca và kết quả rỗng đúng ở 5/5 ca thiếu nguồn. Kho mẫu có 7 đoạn, nên điểm này chỉ phản ánh snapshot v1. [Kết quả từng ca](results/retrieval-2026-12-03T07-22-07-237Z.json)

Lần chạy lại cùng ngày đạt cùng kết quả. Nguồn chuẩn đứng đầu ở 24/25 câu có nguồn. [Kết quả chạy lại](results/retrieval-2026-12-03T07-24-44-474Z.json)
