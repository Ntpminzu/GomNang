# SCRUM-20 — Thiết kế quyền đọc chi tiết dự án

Ngày30/11/2026, nhánh `An_feature_scrum20`, nền `7ace692`. An đã chốt1A/2A/3A và duyệt triển khai kế hoạch. Kết quả test và giới hạn bàn giao được ghi riêng trong evidence sau triển khai.

Nguồn: [SCRUM-20](https://phaman0301.atlassian.net/browse/SCRUM-20), [FE-21](https://phaman0301.atlassian.net/browse/SCRUM-21), DA-03/QT-08 trong Wordv0.3, [contract](../../api-contract.md), source hiện tại và phần quyền 69 đã triển khai.

## Quyết định đã chốt và phạm vi

1. Verifier khác chỉ đọc hồ sơ riêng ở pending_verification. Draft chỉ chủ/admin đọc. Hàng chờ chung tiếp tục dùng; claim/assign triển khai ở38.
2. Guest/người ngoài không nhận đánh giá quy tắc/AI, lý do trả hồ sơ và nhật ký xác minh nội bộ, kể cả khi project đã công khai. Lọc tại BE, không chỉ giấu giao diện.
3. Giữ key DTO; trường bị hạn chế trả null hoặc mảng đã lọc. Thêm permissions để FE quyết định tab và thao tác.
4. Giữ quyết định69: hidden chỉ chủ/admin đọc, không đổi vòng đời; chủ xử lý khoản cũ/hủy hợp lệ, ghi mới bị chặn. Giữ chính sách payout của22/24 và API admin của69.
5. Chỉ BE20, shared DTO/mock, test, contract/Postman/AI_USAGE; FE21 do Khanh làm. Không thêm claim38, lịch sử submissions36, luồng tiền41/47/49, ảnh51 hoặc Agent56. Không migration hay thao tác Supabase cho thay đổi này.

## Hiện trạng và vấn đề

canViewProject hiện cho verifier và thủ quỹ cũ đọc cả draft lẫn pending. GET kiểm quyền, loadDetail nạp dữ liệu và toDetail ghép DTO; service chỉ mask payout. latestAssessment/rejectionReason/auditLog nội bộ còn được trả ra ngoài dù FE đang tự giấu một số panel. FE tự suy ra quyền từ user.role, coordinator và treasurer; response chưa có permissions.

## Ma trận đọc dự án

| Tình trạng | Guest/user khác/thủ quỹ cũ | Verifier khác | Chủ | Admin |
| --- | --- | --- | --- | --- |
| Draft, không ẩn | 404 | 404 | 200 | 200 |
| Pending, không ẩn | 404 | 200 | 200 | 200 |
| Published/in_progress/completed/cancelled, không ẩn | 200 | 200 | 200 | 200 |
| Bất kỳ vòng đời, đang ẩn | 404 | 404 | 200 | 200 |
| Xóa mềm/không tồn tại/UUID sai | 404 | 404 | 404 | 404 |

Nếu verifier/admin đồng thời là chủ, quan hệ chủ vẫn cho đọc; quyền duyệt vẫn phải qua kiểm xung đột lợi ích. Token sai/hết hạn giữ lỗi401 của auth; caller hợp lệ nhưng thiếu quyền đọc nhận404 PROJECT_NOT_FOUND.

## Dữ liệu trả theo người đọc — đề xuất kỹ thuật

privateDossier=true khi actor là chủ/admin, hoặc là verifier ở pending không ẩn. Verifier ở dự án công khai nhưng không phải chủ nhận projection công khai cho assessment/rejection/audit; điều này không hạn chế quyền payout đã chốt trước đó.

| Trường | Nhóm đọc hồ sơ riêng | Nhóm còn lại đã được phép mở project |
| --- | --- | --- |
| Mô tả, nhu cầu, tiến độ, báo cáo, bảng tin | Giữ | Giữ |
| latestAssessment | Dữ liệu hiện có hoặc null; tiếp tục lọc hidden/deleted theo69 và lọc tham chiếu hồ sơ riêng mà viewer không có quyền mở | null |
| rejectionReason | Giá trị hiện có hoặc null | null |
| auditLog | Toàn bộ audit dự án được phép đọc | Lọc nhật ký nội bộ theo quy tắc dưới |
| payout, GET thông thường | Giữ chính sách22/24: chủ hoặc verifier có quyền mở project; admin không phải chủ nhậnnull | User/guest không phải chủ nhậnnull |
| payout, API admin đã có | Admin được đọc theo69 | Không có quyền route admin |
| moderation | null nếu không ẩn; chủ/admin thấy hiddenAt/reason khi ẩn | Dự án ẩn đã bị chặn404 |

Đề xuất audit công khai: giữ sự kiện project có toState trong published/in_progress/completed/cancelled; loại sự kiện tạo/sửa/gửi/trả nháp và những bước xác minh khác. Bước công khai có fromState=pending_verification được giữ để timeline có ngày duyệt, nhưng reason=null. Chỉ reason hủy project được giữ làm lý do công khai. Audit contribution/expense giữ hiện trạng, chưa thiết kế lại lịch sử tài chính của41. Không sửa audit gốc trong DB.

## DTO permissions đề xuất

permissions bắt buộc trên mọi HTTP response ProjectDetail thuộc luồng project/verification và detail admin. Dữ liệu nội bộ được tách tên ProjectDetailData để không giả vờ có quyền người đọc khi chưa biết viewer.

```ts
type ProjectDetailPermissions = {
  view: { privateDossier: boolean; assessment: boolean; payout: boolean; moderation: boolean }
  tabs: { needs: boolean; updates: boolean; contributions: boolean; ledger: boolean; history: boolean }
  actions: {
    editDraft: boolean; deleteDraft: boolean; submit: boolean
    review: boolean; requestAi: boolean; start: boolean; complete: boolean; cancel: boolean
    postUpdate: boolean; contribute: boolean
    recordExpense: boolean; uploadReceipt: boolean; reviewExpenses: boolean
  }
}
```

view là quyền đọc dữ liệu, không khẳng định dữ liệu đã tồn tại. assessment=true vẫn có thể đi cùng latestAssessment=null nếu chưa đánh giá.

tabs.needs/history=true cho mọi caller đã được phép đọc. updates/contributions=true khi vòng đời thuộc nhóm công khai, kể cả owner/admin đang đọc project ẩn để đối soát; ledger cần thêm ít nhất một need.kind=money. Draft/pending có needs/history; assessment là panel được điều khiển qua view.assessment.

actions chỉ dùng để mở form/nút cấp dự án và phản ánh trạng thái hiện tại; không thay xác thực của POST/PUT. complete kiểm cả khoản góp treo và chi pending; contribute kiểm có ít nhất một nhu cầu nhận được lượng tối thiểu1 theo canCommit hiện tại. Điều kiện tự góp, payout thiếu và cờ moneyUnitReviewRequired giữ luật hiện có. recordExpense chỉ cho mở form theo quyền/trạng thái và có nhu cầu tiền; số dư, hạng mục và amount được kiểm khi gửi. reviewExpenses=true khi có ít nhất một khoản người đọc được quyền duyệt. Quyền xử lý từng khoản góp vẫn dùng luồng/allowedTransitions hiện có, không dùng một boolean cấp dự án để cấp quyền cho mọi khoản.

Guest có actions toàn false. Admin không là chủ không tự có quyền sửa/duyệt chỉ vì đọc được detail. Owner/verifier có xung đột lợi ích không được review/requestAi. Hidden làm false các ghi mới, nhưng cancel và reviewExpenses hợp lệ vẫn giữ theo69.

## Cách triển khai đề xuất và lý do

Dùng TypeScript/shared domain để tập trung chính sách, Express/auth middleware hiện có để lấy viewer từ JWT/session, Drizzle để nạp dữ liệu hiện tại. Không cần thư viện phân quyền hoặc bảng DB mới vì mọi yếu tố quyền đã nằm trong role/coordinatorId/status/hiddenAt và dữ liệu con.

Chọn một hàm projection dùng chung cho BE/mock. Phương án chỉ giấu panel FE vẫn lộ JSON; phương án thêm bảng quyền/cơ chế claim ngay sẽ chồng38. Chính sách trong domain giúp cùng một input tạo cùng permissions và projection ở BE/mock.

Luồng đọc: route → optionalAuth/validateId → controller lấy viewer → service gọi loadVisibleDetail → loadDetail kiểm canViewProject trên row dùng dựng DTO → toDetail tạo ProjectDetailData → projectDetailForViewer tính permissions/lọc private fields → controller trả ProjectDetail. Raw detail là dữ liệu nội bộ, không res.json trực tiếp.

Tái sử dụng viewer của69, bỏ lần findProject dư ở getProject để tránh kiểm quyền trên một snapshot rồi dựng response từ snapshot khác. loadDetail tiếp tục đọc/kiểm cùng row và bảo toàn regression hide chen giữa bước đọc. Public projection không sửa nguyên object đầu vào hay DB.

Quyền tham chiếu cũng phải theo viewer: verifier được mở hồ sơB đang pending không có nghĩa được xem tên/ID hồ sơA đã trả về draft qua similarProjects hoặc tín hiệu duplicate củaB. visibleAssessmentReferences nhận viewer, loại hidden/deleted như69 và chỉ giữ reference mà canViewProject cho phép; queue cũng truyền verifier hiện tại. Giữ verdict/snapshot gốc, trung hòa thông báo chứa reference đã loại. Owner củaB chỉ thấy reference private củaA nếu đồng thời có quyền đọcA. Admin được đọc draft reference không ẩn theo ma trận, không bỏ quy tắc lọc hidden/deleted69.

POST/PUT project và submit/review/AI đều trả ProjectDetail nên phải đi qua cùng loadVisibleDetail với actor của request. API admin truyền context='admin' từ server và actor admin; client không được tự chọn context qua query/body. Các service chỉ trích Contribution/Expense/Update từ raw detail giữ cách dùng nội bộ hiện có.

Điều chỉnh kỹ thuật khi triển khai: reject từ pending→draft khiến verifier mất quyền đọc theo1A. Vì vậy POST review reject trả200 xác nhận tối thiểu {id,status:'draft',accessLost:true} thay vì ProjectDetail; kiểu ReviewProjectResult là union. Không trả dữ liệu nháp cho verifier hoặc báo404 cho thao tác đã ghi thành công. FE21 bỏ dữ liệu cũ và về queue; GET tiếp theo nhận404. Approve vẫn trả ProjectDetail đã lọc và tính quyền theo published.

## Tiêu chí duyệt và kiểm chứng

Ma trận role/trạng thái/hidden phải có test; không lộ reason trong audit dù field rejectionReason đãnull; quyền sau submit không còn là quyền draft; admin mode không kích hoạt bằng query của guest. Giữ regression69 về hide chen lúc đọc, tham chiếu assessment, file/SSE và khoản góp cũ. Typecheck phát hiện chỗ dùng raw như HTTP DTO. Kiểm npm test/typecheck/build sau triển khai, cập nhật graph và evidence; chưa gán Pass trước khi chạy.

Kế hoạch chi tiết file/hàm/biến/test tại [implementation plan](../plans/2026-11-30-scrum-20.md). An đã duyệt ma trận field/audit và shape permissions trước khi bắt đầu BE.
