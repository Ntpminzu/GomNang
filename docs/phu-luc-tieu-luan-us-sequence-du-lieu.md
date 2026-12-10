# Phụ lục tiểu luận — Đặc tả nghiệp vụ và thiết kế GOM NẮNG

Phụ lục dùng để đối chiếu yêu cầu với chức năng đã hiện thực: mục 1 bổ sung cho chương Phân tích yêu cầu; mục 2–3 bổ sung cho chương Thiết kế; kết quả chạy và ảnh minh chứng nằm trong [biên bản kiểm thử](ke-hoach/2026-12-10-journey-va-trai-nghiem.md). Mã US tham chiếu [backlog](backlog.md) và các nhóm triển khai trong [biên bản bàn giao giai đoạn 2](ke-hoach/ban-giao-giai-doan-2.md). Nếu tài liệu kế hoạch cũ khác hiện trạng, dùng [API contract](api-contract.md) và mã nguồn; ví dụ US-15 hiện công khai bill gốc đã đủ điều kiện, không còn bước tạo bản che.

## 1. Đặc tả User Story

Có ba vai đăng nhập: **User** (có thể là chủ dự án hoặc người góp, tùy dự án), **Verifier**, **Admin**. Khách là trạng thái chưa đăng nhập, không phải một vai lưu trong tài khoản. Ký hiệu kiểm nhận: **Cho trước → Thao tác → Kết quả quan sát được**.

| Mã | Nhu cầu và giá trị | Tiền điều kiện và luồng chính | Luồng khác và tiêu chí chấp nhận |
|---|---|---|---|
| US-1 | Là người truy cập, tôi muốn đăng nhập hoặc đăng ký để dùng đúng chức năng theo vai. | Đăng ký bằng mật khẩu hoặc đăng nhập Google nếu được bật; tài khoản tự đăng ký thuộc vai User. Admin cấp tài khoản Verifier. | Sai thông tin đăng nhập → từ chối; đăng xuất → phiên cũ không còn dùng được. User thường không thấy công cụ xác minh hay quản trị. |
| US-2 | Là chủ dự án, tôi muốn bỏ bản nháp không dùng mà vẫn giữ dấu vết. | Dự án còn nháp và chính chủ → xác nhận xóa → xóa mềm, về Việc của tôi. | Quay lại trước khi xác nhận → nháp vẫn tồn tại; mở lại URL nháp đã xóa → không tìm thấy. Không đánh đồng với hủy một dự án đã công khai. |
| US-3 | Là khách hoặc User, tôi muốn tìm dự án theo từ khóa và loại nhu cầu để chọn đúng nơi đóng góp. | Mở danh mục → tìm theo tên, địa điểm hoặc nhóm thụ hưởng; lọc loại, trạng thái, chọn thứ tự, phân trang. | `Hồ Chí Minh` khớp địa chỉ `Quận 3, TP.HCM`; địa chỉ hiển thị không đổi. URL giữ bộ lọc khi tải lại; từ khóa không khớp → rỗng và có nút xóa bộ lọc. Dự án ẩn, xóa mềm, nháp hoặc chờ xác minh không nằm trong danh mục. |
| US-4 / US-12 | Là Verifier, tôi muốn xét đúng bản hồ sơ; là chủ dự án, tôi muốn biết cần sửa gì. | Chủ tạo nháp hợp lệ → gửi xác minh → hệ thống lưu bản chụp. Verifier mở hàng chờ, xem hồ sơ, kiểm danh mục trên UI rồi duyệt hoặc trả lại. | Trả lại phải có lý do. Chủ sửa và gửi lại → có lần nộp mới, lịch sử cũ còn nguyên. Nếu quyết định dùng số phiên bản đã cũ, API trả `409 SUBMISSION_CHANGED`; người xem phải tải lại. |
| US-6 | Là User, tôi muốn xem Việc của tôi và dùng hồ sơ công khai để người khác biết tôi đang tham gia dự án nào. | Đăng nhập → xem phần dự án, cam kết, khoản tiền và việc cần xử lý của chính tài khoản; mở hồ sơ công khai theo liên kết. | Đổi tài khoản → thay dữ liệu cá nhân. Hồ sơ công khai không trả email, số điện thoại hoặc chi tiết chứng từ riêng. |
| US-PL-01 (cam kết và bàn giao) | Là User, tôi muốn nhận một phần nhu cầu, báo bàn giao và biết khi chủ đã xác nhận. | Dự án còn mở, người góp không phải chủ → chọn hạng mục và số lượng → cam kết → báo bàn giao → chủ xác nhận. | Góp vượt phần còn thiếu → từ chối; số xác nhận chỉ đổi khi chủ xác nhận. Chưa bàn giao thì có thể hủy theo quy tắc; chủ dùng luồng tự góp thay vì cam kết cho chính dự án. |
| US-PL-02 (đề nghị sửa) | Là chủ dự án, tôi muốn sửa thông tin công khai qua một đề nghị để người góp vẫn xem được bản đã duyệt. | Gửi phần đề nghị → Verifier đối chiếu bản hiện hành và đề nghị → duyệt hoặc trả lại. | Trong lúc chờ, nội dung công khai không đổi; chỉ một đề nghị chờ trên mỗi dự án. Có thể rút đề nghị còn chờ. |
| US-10 | Là người có quyền xem bảng đóng góp, tôi muốn bảng tự cập nhật mà không tải lại trang. | Mở bảng → kết nối SSE theo dự án → nhận `ready` và đọc snapshot; thay đổi sau commit chỉ gửi tín hiệu cập nhật. | Giao dịch rollback không phát tín hiệu. Mất kết nối → nối lại và lấy snapshot mới. Dự án bị ẩn → khách/người ngoài mất quyền; phiên bị thu hồi → cần đăng nhập lại. |
| US-11 | Là chủ dự án, tôi muốn khai thông tin nhận tiền để người góp có hướng dẫn đúng. | Tạo hạng mục tiền → khai ngân hàng, tên và tài khoản → gửi xác minh. Khi đủ điều kiện, người góp mở hướng dẫn và sao chép thông tin cần dùng. | Không có hạng mục tiền thì không lưu thông tin nhận tiền mới; dữ liệu thủ quỹ cũ vẫn được đọc khi xem lịch sử. Đề nghị sửa thông tin nhận tiền của dự án công khai không thay nội dung hiện hành trước khi được duyệt. |
| US-13 | Là người góp, tôi muốn khai khoản đã chuyển và nộp bill để chủ dự án đối chiếu. | User không phải là chủ dự án, hạng mục còn nhận → nhập `125000` hoặc `125.000`, chọn ảnh hợp lệ → nhận khoản chờ đối soát. | `-125.000`, `1,5`, số 0 hoặc vượt miền số nguyên an toàn → báo lỗi đúng ô, giữ ảnh, không gửi. Retry cùng khóa và nội dung không tạo khoản thứ hai. Hệ thống không trực tiếp chuyển tiền. |
| US-14 | Là chủ dự án, tôi muốn xác nhận, yêu cầu bổ sung hoặc từ chối bill theo kết quả đối soát. | Mở tab Đối soát của chính dự án → xem lần nộp mới nhất → xử lý. Chỉ khi xác nhận thì tổng thu công khai thay đổi. | Yêu cầu bổ sung → người góp có thể nộp lại trong giới hạn; khoản chưa có kết cục hợp lệ có thể được rút. Không coi nộp bill là xác nhận tiền đã đến. |
| US-15 / US-5 | Là người xem, tôi muốn kiểm chứng số liệu bằng bill và chứng từ được phép xem. | Dự án công khai → mở Thu chi → chọn bill của khoản đã xác nhận hoặc chứng từ khoản chi hợp lệ. | Khoản nộp lại rồi xác nhận → bill công khai dùng ảnh gốc của lần nộp cuối; bill đang chờ không công khai. Bill chủ tự góp có đường đọc riêng. Khi dự án bị ẩn, bề mặt công khai không tự cấp quyền đọc tệp. |
| US-16 | Là chủ dự án, tôi muốn ghi chi và chốt hoặc hủy có giải trình để người xem đối chiếu được số dư. | Ghi chi theo hạng mục tiền, nhập mục đích và tải chứng từ → khoản chi mới có hiệu lực ngay. Khi đã bắt đầu và không còn mục cần xử lý → chốt sổ kèm báo cáo. | Không ghi chi vượt số dư; không chốt khi còn giao dịch cần xử lý theo quy tắc. Hủy phải có lý do; nếu đã nhận tiền hoặc hiện vật thì khai phương án xử lý. Hủy không phải là xóa bản ghi. |
| US-17–19 | Là Admin, tôi muốn quản lý tài khoản và xử lý nội dung mà vẫn truy vết được quyết định. | Tìm tài khoản/dự án, xem trạng thái → khóa/mở khóa hoặc ẩn/khôi phục kèm lý do → đọc lịch sử thao tác. | Khóa → thu hồi phiên cũ; mở khóa không khôi phục phiên cũ. Ẩn không xóa dự án; sau khôi phục quyền xem công khai phụ thuộc trạng thái dự án. Người ngoài không vào các màn quản trị. |
| US-7 / US-8 / US-20–23 | Là User hoặc Verifier, tôi muốn AI hỗ trợ tra cứu và thao tác có kiểm soát; là Admin, tôi muốn biết hệ thống đã xử lý ra sao. | Người xem hỏi trợ lý → Guard và quyền giới hạn luồng; RAG trích nguồn được phép. Verifier yêu cầu AI đánh giá hồ sơ; Agent có thể chuẩn bị nháp theo quyền; Admin xem thống kê/lượt xử lý. | AI không tự duyệt hồ sơ hoặc tự ghi góp sức. Thao tác ghi qua Agent phải do người dùng xác nhận và vẫn được BE kiểm quyền/trạng thái. Lỗi model có thông báo và đường thử lại; kết quả fixture không thay phép đánh giá model thật. |

## 2. Sequence diagram

Các sơ đồ mô tả lời gọi và điểm thay đổi dữ liệu; không mô tả mọi thành phần UI. Các URL dùng `id` của tài nguyên trong luồng. Có thể xem trực tiếp trên trình hỗ trợ Mermaid.

### Hình PL-01 — Gửi hồ sơ, trả lại và duyệt đúng phiên bản (US-4/12)

```mermaid
sequenceDiagram
    actor C as Chủ dự án
    actor V as Người xác minh
    participant W as Web
    participant A as API xác minh
    participant D as PostgreSQL
    C->>W: Hoàn tất bản nháp và gửi xác minh
    W->>A: POST /api/projects/:id/submit
    A->>D: Ghi bản chụp số n và chuyển trạng thái trong giao dịch
    A-->>W: Chờ xác minh
    V->>W: Đọc hồ sơ số n và tự kiểm danh mục
    W->>A: POST /api/projects/:id/review với expectedSubmissionNo
    A->>D: Đọc lần nộp hiện hành và kiểm quyền
    alt Phiên bản không còn hiện hành
        A-->>W: 409 SUBMISSION_CHANGED, tải lại
    else Trả lại kèm lý do
        A->>D: Ghi quyết định, lý do và trạng thái đã trả lại
        A-->>W: Hiện lý do và lịch sử cho chủ
        C->>W: Sửa hồ sơ và gửi lại
        W->>A: POST /api/projects/:id/submit
        A->>D: Lưu bản chụp số n + 1, không sửa bản cũ
    else Duyệt hồ sơ hiện hành
        A->>D: Ghi quyết định và công khai dự án
        A-->>W: Hiện Đang kêu gọi
    end
```

### Hình PL-02 — Khai khoản tiền, đối soát và mở bill (US-13/14/15)

```mermaid
sequenceDiagram
    actor G as Người góp
    actor C as Chủ dự án
    actor K as Khách
    participant W as Web
    participant A as API đóng góp
    participant D as PostgreSQL
    G->>W: Chuyển khoản bên ngoài, nhập số tiền và chọn bill
    W->>A: POST /api/projects/:id/money-contributions (multipart, Idempotency-Key)
    A->>D: Ghi khoản submitted, tệp gốc và lần nộp
    A-->>W: 201, chờ xác nhận; chưa tính vào thu công khai
    C->>W: Mở đối soát
    W->>A: GET /api/projects/:id/money-contributions
    A-->>W: Danh sách và minh chứng theo quyền
    alt Cần bổ sung
        W->>A: PATCH /api/money-contributions/:id (request_info)
        G->>W: Chọn ảnh mới
        W->>A: POST /api/money-contributions/:id/proofs
        A->>D: Thêm lần nộp và chuyển về submitted
    else Xác nhận
        W->>A: PATCH /api/money-contributions/:id (confirm)
        A->>D: Ghi confirmed trong giao dịch
        A-->>W: Trả trạng thái mới sau commit
        K->>W: Mở Thu chi và chọn bill
        W->>A: GET money-history và GET /api/files/:id
        A->>D: Kiểm quyền xem dự án và bill của lần nộp cuối
        A-->>W: Trả bill theo quyền
    end
```

### Hình PL-03 — SSE làm mới bảng sau thay đổi (US-10/18)

```mermaid
sequenceDiagram
    participant O as Phiên thao tác
    participant V as Phiên đang xem bảng
    participant A as API + bộ phát sự kiện
    participant D as PostgreSQL
    V->>A: GET /api/projects/:id/contributions/events
    A->>D: Kiểm phiên và quyền xem dự án
    A-->>V: ready, sau đó Web đọc snapshot
    O->>A: Ghi thay đổi đóng góp hoặc quản trị
    A->>D: Kiểm quyền và commit
    alt Còn quyền xem
        A-->>V: contributions-changed (projectId)
        V->>A: Đọc lại snapshot của dự án
    else Mất quyền xem hoặc mất phiên
        A-->>V: access-lost hoặc auth-required
        A-->>V: Đóng stream
    end
    Note over A,V: Sự kiện không mang chi tiết bill hay dữ liệu cá nhân
```

### Hình PL-04 — Agent tư vấn và xác nhận nháp (US-20/21)

```mermaid
sequenceDiagram
    actor U as User hoặc Verifier
    participant W as Widget
    participant A as API Agent
    participant M as Guard + Ollama
    participant D as PostgreSQL
    U->>W: Nhập yêu cầu trong ngữ cảnh hiện hành
    W->>A: POST /api/agent/chat
    A->>M: Kiểm đầu vào và gọi model theo quyền
    alt Không hợp lệ hoặc thiếu thông tin
        A-->>W: Từ chối hoặc hỏi lại, không thực hiện nghiệp vụ
    else Yêu cầu nghiệp vụ được phép và đủ dữ liệu
        A->>D: Tạo bản nháp thao tác, chưa ghi nghiệp vụ
        A-->>W: Hiện bản nháp để kiểm tra
        U->>W: Xác nhận bản nháp
        W->>A: POST /api/agent/drafts/:id/confirm
        A->>D: Kiểm lại quyền, phiên bản, trạng thái rồi mới ghi
        A-->>W: Kết quả hoặc xung đột cần tải lại
    end
```

## 3. Bảng mô tả phân hệ nghiệp vụ (ERP) và dữ liệu (ERD)

GOM NẮNG không phải bộ ERP tổng quát, không giữ tiền và không thay sổ kế toán. Bảng dưới mô tả các phân hệ quản lý nguồn lực của **dự án thiện nguyện**; cột thực thể chỉ ra bảng dữ liệu tạo nên mỗi phân hệ.

| Phân hệ | Đầu vào → xử lý → đầu ra | Thực thể chính | Kiểm soát |
|---|---|---|---|
| Tài khoản | Đăng ký/đăng nhập → xác thực và mở phiên → phân quyền truy cập | `users`, `auth_sessions`, `oauth_identities` | Kiểm vai và phiên; khóa tài khoản thu hồi phiên. |
| Dự án và nhu cầu | Hồ sơ, người thụ hưởng, địa điểm, ngày và nhu cầu → lập nháp và xác minh → danh mục dự án công khai | `projects`, `need_items`, `verification_submissions`, `verification_decisions`, `project_change_requests`, `project_payout_versions` | Lưu lịch sử lần gửi; đề nghị sửa không áp dụng trước quyết định; lọc ẩn/xóa mềm. |
| Đóng góp phi tiền | Nhu cầu và số lượng → cam kết, bàn giao, xác nhận → phần đã nhận và còn thiếu | `need_items`, `contributions`, `audit_log` | Giới hạn theo hạng mục; số cam kết không đồng nghĩa số đã xác nhận. |
| Đối soát tiền | Khoản chuyển ngoài hệ thống và bill → chủ đối soát → tổng thu xác nhận và lịch sử bill | `money_contributions`, `contribution_proofs`, `files`, `owner_contribution_proofs`, `project_transfer_codes`, `user_transfer_codes` | Khóa thử lại không tạo trùng; tệp và hạng mục thuộc đúng dự án; chỉ công khai bill đủ điều kiện. |
| Ghi chi và minh bạch | Hạng mục, số chi, mục đích, chứng từ → kiểm số dư và ghi chi → sổ thu chi, báo cáo tổng kết và bảng tin | `expenses`, `files`, `project_updates`, `projects`, `audit_log` | Không cộng đều các đơn vị khác nhau; chứng từ chi chỉ gắn một khoản; ghi chi không được vượt số dư được phép. |
| Quản trị và AI | Báo cáo vi phạm hoặc yêu cầu AI → xử lý/quản lý và ghi dấu vết → trạng thái kiểm duyệt, thống kê và nhật ký | `project_reports`, `admin_actions`, `chat_requests`, `agent_requests`, `agent_request_steps`, `ai_requests`, `assessments` | Giới hạn quyền đọc; tách hỗ trợ AI khỏi quyết định nghiệp vụ có hiệu lực. |

### 3.1. Khóa và quan hệ dữ liệu trọng tâm

`PK`: khóa chính; `FK`: khóa ngoại. Bảng tóm lược các quan hệ dùng trong bốn sơ đồ, không thay toàn bộ từ điển cột. Nguồn vật lý: [schema Drizzle](../be/src/infrastructure/database/schema.ts) và [migrations](../be/drizzle/).

| Bảng | PK / FK quan trọng | Quan hệ và ràng buộc nghiệp vụ |
|---|---|---|
| `users`, `auth_sessions`, `oauth_identities` | `users.id`; các bảng phiên/định danh tham chiếu `users.id` | Một người có nhiều phiên; định danh Google duy nhất theo cặp provider/subject. |
| `projects`, `need_items` | `projects.id`, `projects.coordinator_id → users.id`; `need_items.id`, `need_items.project_id → projects.id` | Một chủ có thể quản lý nhiều dự án; một dự án có nhiều hạng mục. Ngày kết thúc không trước ngày bắt đầu. |
| `verification_submissions`, `verification_decisions` | Mỗi bảng có `id`; quyết định tham chiếu `(project_id, submission_no)` của lần nộp khi có phiên bản | Mỗi dự án có nhiều lần nộp; mỗi số lần nộp là duy nhất trong dự án, mỗi phiên bản có tối đa một quyết định; `submission_no` rỗng dành cho lịch sử cũ. |
| `project_change_requests`, `project_payout_versions` | `id`; `project_id → projects.id`; phiên bản nhận tiền tham chiếu đúng một nguồn duyệt | Tối đa một đề nghị sửa đang chờ trên mỗi dự án. Phiên bản nhận tiền gắn cùng dự án với quyết định xác minh hoặc đề nghị sửa đã duyệt. |
| `contributions`, `owner_contribution_proofs` | `contributions.id`; `owner_contribution_proofs.contribution_id` vừa là PK vừa là FK | Bản ghi đóng góp có dự án, hạng mục và người góp; một bản ghi chủ tự góp có tối đa một bill riêng. |
| `money_contributions` | `id`; FK ghép `(project_id, need_item_id)` và FK người góp | Số tiền là số nguyên dương VND, không quá `9.007.199.254.740.991`. Khóa thử lại duy nhất theo dự án, người góp và mã yêu cầu. |
| `contribution_proofs`, `files` | `id`; FK ghép đến khoản tiền và tệp gốc cùng dự án | Một khoản có nhiều lần nộp; `(contribution_id, submission_no)` duy nhất. Bill gốc cuối cùng được đọc theo trạng thái và quyền. `money_public_images` còn trong lược đồ cũ, không phải bước bắt buộc của luồng hiện hành. |
| `expenses` | `id`; FK dự án, hạng mục, người ghi và `receipt_file_id` | Một chứng từ không được gắn hai khoản chi; khoản chi mới có hiệu lực ngay sau khi được API chấp nhận. |
| `project_reports`, `admin_actions`, `audit_log` | `id`; FK dự án/tài khoản theo từng bảng; `admin_actions.target_id` theo `target_type` | Mỗi người có tối đa một báo cáo đang chờ cho cùng dự án; nhật ký quản trị và diễn tiến phục vụ đối chiếu việc đã xảy ra. Không coi `target_id` đa loại là FK cứng tới cả hai bảng. |
| `agent_conversations`, `agent_requests`, `agent_request_steps`, `agent_action_drafts` | Quan hệ hội thoại–lượt chạy–bước tool; bản nháp gắn chủ thể và phiên bản | Dấu vết AI không phải dữ liệu nghiệp vụ. Chỉ xác nhận bản nháp hợp lệ mới đi qua quy tắc nghiệp vụ để ghi kết quả. |

### Hình PL-05 — ERD rút gọn của luồng dự án và tài chính

```mermaid
erDiagram
    USERS ||--o{ PROJECTS : dieu_phoi
    PROJECTS ||--o{ NEED_ITEMS : co
    PROJECTS ||--o{ VERIFICATION_SUBMISSIONS : luu_ban_chup
    VERIFICATION_SUBMISSIONS o|--o| VERIFICATION_DECISIONS : duoc_xet
    NEED_ITEMS ||--o{ CONTRIBUTIONS : nhan_hien_vat_hoac_cong_suc
    NEED_ITEMS ||--o{ MONEY_CONTRIBUTIONS : nhan_khoan_tien
    MONEY_CONTRIBUTIONS ||--o{ CONTRIBUTION_PROOFS : co_lan_nop
    FILES ||--o| CONTRIBUTION_PROOFS : la_bill_goc
    NEED_ITEMS ||--o{ EXPENSES : theo_doi_chi
    FILES o|--o| EXPENSES : chung_tu
    PROJECTS ||--o{ PROJECT_REPORTS : duoc_bao_cao
```

Quan hệ optional thể hiện ràng buộc lược đồ: quyết định cũ có thể thiếu bản chụp, khoản chi lịch sử có thể thiếu tệp. Các bước ghi mới vẫn áp dụng điều kiện nghiệp vụ ở mục 1, chặt hơn khả năng biểu diễn của lược đồ.

## 4. Liên kết bằng chứng

- [Kết quả chạy Chrome, tình huống nhập sai và ảnh UI](ke-hoach/2026-12-10-journey-va-trai-nghiem.md#kết-quả-chrome).
- [Hành trình liên vai và log bước tự động](../fe/e2e/user-journey.spec.ts); [kiểm thử từng luồng dự án, bill và kiểm duyệt](../fe/e2e/project-flow.spec.ts).
- [Bộ đối soát tiền](../be/tests/integration/money-reconciliation.test.ts), [bộ quyền SSE](../be/tests/integration/project-visibility-events.test.ts), [kiểm thời gian telemetry](../be/tests/unit/guard-eval.test.ts#L56). Các kết quả trên dữ liệu thử không xác nhận việc chuyển tiền, chất lượng AI hoặc quyền truy cập ở môi trường triển khai thật.
