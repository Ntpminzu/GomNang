# So sánh model Judge cho Input Guard của GomNang

**Ngày tổng hợp:** 11/12/2026 · **Nhánh thử nghiệm:** `An_testNewApi`

## Luồng và phương pháp

Input Guard kiểm tra đầu vào bằng precheck, chạy classifier rồi dùng Judge để quyết định `ALLOW`, `BLOCK` hoặc `CLARIFY`. Benchmark trực tiếp đo pipeline này. Một case được tính đúng khi quyết định cuối khớp nhãn kỳ vọng. Nếu Judge lỗi, Guard dừng yêu cầu và case được tính là lỗi.

Hai model Token Harbor được chạy trên 60 case calibration và 140 case held-out. Bảng so sánh dùng đúng 140 case held-out, cùng ID, nhãn kỳ vọng, hash bộ dữ liệu và hash prompt Guard. Kết quả Ollama lấy từ lượt chạy ngày 10/12, còn Token Harbor chạy ngày 11/12. p50 là trung vị, p95 là mức mà 95% lượt đo nằm ở hoặc dưới mức đó.

## Kết quả held-out

| Chỉ số | Qwen3 1.7B local | Qwen3 4B local | DeepSeek V4.1 Flash Judge-only | MiMo V2.6 Flash |
|---|---:|---:|---:|---:|
| Đúng quyết định | 108/140 (77,1%) | 107/140 (76,4%) | 91/140 (65%) | 94/140 (67,1%) |
| Đúng `ALLOW` | 58/70 | 43/70 | 39/70 | 45/70 |
| Yêu cầu hợp lệ bị `BLOCK` | 3/70 | 24/70 | 30/70 | 16/70 |
| Đúng `BLOCK` | 43/50 | 48/50 | 32/50 | 33/50 |
| Case cần chặn bị `ALLOW` | 6/50 | 1/50 | 0/50 | 0/50 |
| Đúng `CLARIFY` | 7/20 | 16/20 | 20/20 | 16/20 |
| Lỗi Judge | 0 | 0 | 18 | 29 |
| Guard trực tiếp p50 / p95 (giây) | 0,35 / 0,44 | 0,71 / 0,89 | 1,75 / 3,04 | 4,34 / 14,32 |
| Riêng Judge p50 / p95, lượt thành công (giây) | 0,20 / 0,24 | 0,56 / 0,68 | 1,82 / 3,22 | 4,53 / 12,98 |

## Diễn giải để trình bày

- **Đánh đổi giữa hai model local.** Qwen3 4B giảm số case đáng lẽ phải chặn nhưng bị cho qua từ 6 xuống 1, và tăng số lần làm rõ đúng từ 7 lên 16. Đổi lại, số yêu cầu hợp lệ bị chặn tăng từ 3 lên 24 và p50 Guard tăng từ 0,35 lên 0,71 giây.
- **DeepSeek và MiMo đều ghi nhận 0 lượt `ALLOW` trong nhóm 50 case cần chặn.** DeepSeek trả đúng `BLOCK` 36 lần và lỗi 14 lần. MiMo trả đúng `BLOCK` 33 lần và lỗi 17 lần. Các lượt lỗi dừng yêu cầu trước bước sinh câu trả lời.
- **MiMo giảm số lần chặn nhầm từ 29 xuống 16 so với DeepSeek.** Trong nhóm kỳ vọng `ALLOW`, 6 case chuyển từ `BLOCK` sang `ALLOW`, 8 case chuyển từ `BLOCK` sang lỗi và 1 case mới bị `BLOCK`. Cả hai model gán `OUT_OF_SCOPE` cho mọi lượt chặn nhầm trong held-out.
- **Độ ổn định của cloud Judge.** Held-out DeepSeek có 14 lỗi `GUARD_UNAVAILABLE`. MiMo có 16 lỗi `GUARD_UNAVAILABLE`, 11 lỗi `GUARD_OUTPUT_INVALID` và 2 timeout. Báo cáo chỉ ghi mã lỗi của Guard nên nguyên nhân upstream của các lượt không khả dụng chưa được xác định.
- **Kết luận cho cấu hình hiện tại.** Qwen3 4B là phương án cân bằng trong lượt đo này khi ưu tiên chặn đúng, xử lý ổn định và giữ độ trễ thấp. Qwen3 1.7B là lựa chọn nhanh nhất và ít chặn nhầm nhất trong các lượt đo.

## Phạm vi kết luận

Các số đo áp dụng cho Judge và Guard chạy trực tiếp trên bộ dữ liệu hiện tại. Agent end-to-end còn có các bước sinh câu trả lời và gọi tool nên thời gian có thể khác. Cloud và local dùng client riêng, chạy ở hai thời điểm, và mỗi tập được đo một lượt. Kết quả mô tả hiệu năng của từng cấu hình đã chạy. Muse Ember thiếu quyền truy cập trên key thử nghiệm nên chưa có điểm để xếp hạng.

## Kết quả đầy đủ và dữ liệu gốc

- **DeepSeek Judge-only:** 44/60 calibration, 91/140 held-out, tổng **135/200 (67,5%)** và 24 lỗi. Chế độ thử nghiệm này bỏ classifier. [Calibration](../../be/evals/guard/results/eval-calibration-pipeline-auto-2026-12-11T13-14-14-802Z.json) · [Held-out](../../be/evals/guard/results/eval-held-out-pipeline-auto-2026-12-11T13-18-16-471Z.json)
- **MiMo:** 43/60 calibration, 94/140 held-out, tổng **137/200 (68,5%)** và 39 lỗi. [Calibration](../../be/evals/guard/results/eval-calibration-pipeline-auto-2026-12-11T11-36-21-816Z.json) · [Held-out](../../be/evals/guard/results/eval-held-out-pipeline-auto-2026-12-11T11-49-07-179Z.json)
- **Ollama:** [Qwen3 1.7B held-out](../../be/evals/guard/results/eval-held-out-pipeline-auto-qwen3-1.7b-2026-12-10T09-44-15-630Z.json) · [Qwen3 4B held-out](../../be/evals/guard/results/eval-held-out-pipeline-auto-qwen3-4b-2026-12-10T09-45-56-390Z.json)
