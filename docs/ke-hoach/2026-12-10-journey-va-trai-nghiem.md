# Rà hành trình và trải nghiệm nhập liệu

**Mục tiêu:** Tái hiện lỗi qua trình duyệt, sửa ở nơi xử lý dữ liệu và kiểm lại luồng liên vai trên cơ sở dữ liệu thử nghiệm. Không đổi quyền, không ghi production, không chuyển tiền thật, không thêm trường ảnh bìa.

## Phạm vi kiểm thử

| Vai | Tính năng được các ca Playwright thực thi |
|---|---|
| Khách | Trang chủ và thống kê, tìm có/không dấu và bí danh địa chỉ, dạng URL/lọc trạng thái, trạng thái rỗng và đặt lại, thẻ ở 375/1366 px, chi tiết/tiến độ, sổ thu chi và bill công khai, hồ sơ công khai, truy cập màn cần đăng nhập. |
| Người dùng – chủ dự án | Mẫu dự án và xác nhận thay mẫu, dữ liệu nhập và lỗi ngày/giờ, tạo/sửa/xoá bản nháp, gửi/gửi lại xác minh, bắt đầu và chốt sổ, huỷ có/không phương án, đăng cập nhật, đề nghị sửa, tự góp, đối soát và ghi chi. |
| Người dùng – người góp | Đăng ký/đăng nhập/đăng xuất và thử lại, sửa hồ sơ, cam kết và bàn giao, cập nhật realtime từ hai phiên, hướng dẫn chuyển khoản/copy số tài khoản, khai báo số tiền và bill, bổ sung minh chứng, theo dõi ở Việc của tôi, báo cáo dự án, hỏi trợ lý và xác nhận thao tác. |
| Người xác minh | Hàng chờ, quyền theo vai, đối chiếu hồ sơ và đề nghị sửa, kiểm đủ checklist, xem nhận định AI, trả lại kèm lý do, duyệt sau khi chủ gửi lại, thử lại khi hàng chờ lỗi. |
| Quản trị | Tạo người xác minh, tìm và khóa/mở khóa tài khoản, thu hồi phiên, bỏ qua báo cáo, ẩn/khôi phục dự án và đối chiếu phía khách, nhật ký, lọc và xem chi tiết lượt AI. |

Bộ chạy: [Playwright E2E](../../fe/e2e/), trong đó [project-flow](../../fe/e2e/project-flow.spec.ts) kiểm hồi quy theo tình huống, [user-journey](../../fe/e2e/user-journey.spec.ts) chạy các hành trình liên vai và ghi ảnh/bước. Dùng Chrome, Next/Express và PGlite cục bộ; Google OAuth, Ollama và một số lỗi mạng dùng phản hồi thử nghiệm. Hai lượt dùng cùng nền `2e9c073`, không trộn các commit chưa đồng bộ của nhánh từ xa. Không suy rộng thành kiểm chứng mọi tổ hợp dữ liệu, kiểm chứng trên Safari/Firefox, hay kiểm chứng chất lượng trả lời của mô hình thật. Chưa xác nhận bằng hành trình riêng: đăng ký ca từ phía người góp, mở Google Calendar thật và ảnh bìa của cả năm loại trên từng kích thước. Chưa thống nhất định dạng dán số tiền cho ô ghi chi hoặc ô đề nghị sửa mục tiêu; hai luồng đó vẫn theo quy tắc hiện có.

## Lỗi và thay đổi

| Hiện trạng | Cách xử lý | Kiểm chứng |
|---|---|---|
| Tìm `Hồ Chí Minh` không thấy địa chỉ `Quận 3, TP.HCM`. | [Domain catalog](../../packages/domain/src/catalog.ts) gom cách viết của TP.HCM khi so địa chỉ; vẫn hiển thị nguyên văn và giữ cách tìm tên/nhóm thụ hưởng. Trợ lý dùng cùng quy tắc cho bộ lọc địa chỉ riêng. | Domain, backend Agent và Chrome có dự án địa chỉ viết tắt; ca địa chỉ ngoài thành phố và tìm một phần từ không bị mất. |
| Từ khóa dán quá 100 ký tự, hoặc link có `page` vượt ngưỡng, làm API trả 400. | Ô tìm và URL tuân theo giới hạn chung với API; trang quá xa về trang cuối. Không nới validation máy chủ. | Chrome dán chuỗi dài, mở link quá trang và phân biệt kết quả rỗng với lỗi. |
| Ô khai báo bill không nhận `125.000`; wizard cũ và ô mục tiêu tiền có thể tự bỏ dấu âm/dấu phẩy. | [Bộ đọc VND dùng chung](../../fe/src/libs/utils/vnd-input.ts) nhận số nguyên dương dạng chữ số hoặc chấm nghìn đúng nhóm. Giữ nguyên nội dung sai để sửa; không gửi bill khi số tiền sai và không thay đổi giới hạn API. | Unit kiểm phân cách và số nguyên an toàn. Chrome kiểm hai phiên bản dialog, giữ ảnh khi sửa số tiền, xem số tiền đã lưu và lỗi ô chỉ tiêu trên form sửa dự án. |
| Địa chỉ dài dễ mất phần cuối trên thẻ; các loại nhu cầu dùng bìa gần giống nhau. | Cho địa chỉ xuống dòng, giữ bố cục thẻ và dùng năm hình SVG cùng kiểu nét. Bìa dự án hỗn hợp vẫn lấy loại đầu tiên; đây chỉ là minh họa. | Chrome kiểm kích thước và chụp thẻ trên desktop sáng, 375 px tối. |

## Kết quả Chrome

- Lượt đầu: 44/49 ca đạt; backend fixture không sẵn sàng trong thời hạn khi chuyển sang bộ journey. Một ca lỗi khởi động và bốn ca nối tiếp chưa chạy. Không tính lượt này là đạt toàn bộ.
- Lượt chạy riêng: **49/49 ca đạt** (14,3 phút). Năm hành trình ghi **48/48 bước đạt**: Khách 9, User 21, Verifier 8, Admin 10. [Nhật ký bước](../../fe/.next-e2e-us1/journey-audit-2/journey-steps.json) và 54 ảnh ở thư mục kết quả cục bộ (Git bỏ qua). Ví dụ: [thẻ 375 px](../../fe/.next-e2e-us1/journey-audit-2/catalog-cover-375.png), [thẻ desktop](../../fe/.next-e2e-us1/journey-audit-2/catalog-cover-1366.png), [hộp thoại khai bill](../../fe/.next-e2e-us1/journey-audit-2/m02a-khai-bill.png).
- Điều đáng lưu ý: Người dùng có thể sửa số tiền trong hộp thoại mà không phải chọn lại ảnh. Người xác minh cần tự đánh dấu đủ danh mục; đánh giá AI không thay thế quyết định. Quản trị khóa tài khoản làm phiên cũ mất hiệu lực và ẩn dự án làm kết quả phía khách đổi, không chỉ đổi nhãn trong quản trị.
- `npm run typecheck` đạt ở cả backend và frontend. Domain **86/86**, frontend **48/48** (chạy workspace riêng vì `npm test` dừng nếu backend lỗi). Lượt `npm test` trùng với tải Chrome có một ca SSE HTTP vượt 30 giây và một ca F6 trượt. Lượt không chạy Chrome đồng thời đạt backend **303/304**: ca SSE qua, còn `review F6 request duration excludes delayed telemetry` trượt phép so sánh thời gian. F6 qua khi chạy riêng, nhưng `npm test` ở lượt đó vẫn trả mã 1.
- Bản sửa tiếp theo: [F6](../../be/tests/unit/guard-eval.test.ts#L56) dùng đồng hồ giả, kiểm 100 ms cho request (gồm 20 ms đọc body) và 60 ms riêng cho telemetry, không còn giả định request nhanh hơn telemetry. Bài kiểm cũ trượt với dữ liệu thời gian này; sau sửa bộ kiểm thử Guard đạt 9/9. Không đổi cách đo trong mã ứng dụng.

- Sau khi sửa F6 và bổ sung dọn dẹp cho fixture SSE, lệnh chuẩn `npm test` đạt **438/438** (domain 86, backend 304, frontend 48); `npm run typecheck` đạt. Hai ca SSE giữ nguyên giới hạn chờ frame 3 giây và dùng 90 giây cho toàn ca, gồm thời gian chuẩn bị PGlite.
- Xác nhận cuối trên Chrome `--headed`: bộ hành trình chạy riêng **5/5**; sau đó toàn bộ **49/49 ca đạt** (15,5 phút), gồm **48/48 bước hành trình**. Lượt trước trượt ở thao tác khóa do điều hướng `/me` cạnh tranh với chuyển hướng `/login`; bài kiểm mới mở `/me` trước khi khóa rồi tải lại để kiểm phiên và thông báo. Fixtures Next dùng thư mục build riêng; backend thử nghiệm đóng kết nối sau phản hồi để tránh tái sử dụng socket cũ. [Nhật ký lượt cuối](../../fe/.next-e2e-us1/journey-audit-final-headed/journey-steps.json) lưu cục bộ.
- Đặc tả US, bốn sơ đồ tuần tự, bảng phân hệ ERP và từ điển quan hệ/ERD: [phụ lục tiểu luận](../phu-luc-tieu-luan-us-sequence-du-lieu.md).

## Cách chạy lại

```powershell
npm test
npm run typecheck
$env:PW_CHANNEL = 'chrome'
$env:JOURNEY_OUT = Join-Path $PWD 'fe/.next-e2e-us1/journey-audit'
npm --prefix fe run test:e2e -- --reporter=line --timeout=90000
```

Chạy các bộ lần lượt để tránh cạnh tranh tài nguyên trong lúc tạo PGlite và biên dịch Next. Khi chạy tiếp bộ Playwright đầy đủ, đặt `JOURNEY_OUT` sang thư mục khác để giữ ảnh và `journey-steps.json` của từng lượt. Không dùng thời gian chạy có chụp ảnh làm số đo tốc độ production.

## Tương thích

`GET /api/projects` dùng cùng `ProjectPage` và `q?: string` sau trim tối đa 100, `page` 1–10.000. `q=Hồ Chí Minh` và `q=TP.HCM` khớp cùng địa chỉ nhưng phần tìm nguyên văn trong tên/nhóm thụ hưởng vẫn có thể khác. Khách và ba vai đăng nhập chỉ nhận dự án thuộc phạm vi công khai của route; không thay quyền hay trạng thái. Tra cứu không thấy trả `200` với `items: []`, `total: 0`; query không hợp lệ gửi trực tiếp vẫn trả `400`. Bill vẫn gửi `amountVnd` dạng số nguyên trong metadata, không đổi định dạng upload hoặc khóa thử lại. Xem [API contract](../api-contract.md) và [hướng dẫn sử dụng](../huong-dan-su-dung.md).
